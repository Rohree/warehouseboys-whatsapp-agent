const wa = require('./whatsapp');
const store = require('./conversation-store');
const { upsertLeadTask, attachFileToTask, addTaskComment, priority } = require('./lead');
const { runAgentTurn } = require('./agent');
const { alert } = require('./alert');
const { sheetUrl } = require('./catalogue');

const RESET_DAYS = Number(process.env.CONVERSATION_RESET_DAYS || 30);
const HUMAN_RESUME_HOURS = Number(process.env.HUMAN_RESUME_HOURS || 72);
const HANDOVER_MESSAGE =
  process.env.HANDOVER_MESSAGE ||
  "Thanks, I'm passing you to one of our team members now. They'll reply right here as soon as they can.";

const now = () => new Date().toISOString();
const hoursSince = (iso) => (iso ? (Date.now() - Date.parse(iso)) / 36e5 : Infinity);

// ---------------------------------------------------------------------------
// Inbound: turn a Cloud API message into transcript text (+ download media)
// ---------------------------------------------------------------------------
function describe(message) {
  switch (message.type) {
    case 'text':
      return message.text.body;
    case 'interactive': {
      const i = message.interactive;
      const reply = i.button_reply || i.list_reply;
      return `[tapped: ${reply?.title ?? 'option'}]`;
    }
    case 'button':
      return `[tapped: ${message.button?.text}]`;
    case 'location': {
      const l = message.location;
      return `[shared location pin: ${[l.name, l.address].filter(Boolean).join(', ') || 'no address'} (${l.latitude}, ${l.longitude})]`;
    }
    case 'image':
    case 'document':
    case 'video': {
      const m = message[message.type];
      const what = message.type === 'image' ? 'a photo' : message.type === 'video' ? 'a video' : `a file (${m.filename || 'document'})`;
      return `[sent ${what}${m.caption ? `: "${m.caption}"` : ''}]`;
    }
    case 'audio':
      return '[sent a voice note - cannot be listened to]';
    case 'sticker':
      return '[sent a sticker]';
    case 'reaction':
      return null; // ignore reactions
    default:
      return `[sent an unsupported message type: ${message.type}]`;
  }
}

async function recordInbound(phone, message, { profileName, referral } = {}) {
  const text = describe(message);
  if (text === null) return { conv: null, duplicate: true };

  // Download media BEFORE loading state, to keep the read-modify-write window short.
  let mediaEntry = null;
  if (['image', 'document', 'video'].includes(message.type)) {
    const m = message[message.type];
    const ext = (m.mime_type || 'bin').split('/')[1]?.split(';')[0] || 'bin';
    mediaEntry = {
      id: m.id,
      kind: message.type,
      mimeType: m.mime_type,
      filename: m.filename || `${message.type}-${m.id}.${ext}`,
      caption: m.caption || null,
      uploaded: false,
    };
    try {
      const { buffer, mimeType } = await wa.downloadMedia(m.id);
      await store.saveMedia(`${phone}/${m.id}`, buffer);
      mediaEntry.mimeType = mimeType || mediaEntry.mimeType;
    } catch (err) {
      mediaEntry.downloadError = err.message;
      await alert(`Could not download media ${m.id} from +${phone}: ${err.message}`);
    }
  }

  let conv = await store.getConversation(phone);
  // Stale -> new lead. A team message counts as activity: the team may have written first.
  if (conv && Math.min(hoursSince(conv.lastCustomerAt), hoursSince(conv.humanSince)) > RESET_DAYS * 24) conv = null;
  if (!conv) conv = store.newConversation(phone);

  if (conv.seenMessageIds.includes(message.id)) return { conv, duplicate: true };
  conv.seenMessageIds = [...conv.seenMessageIds.slice(-49), message.id];
  if (profileName) conv.profileName = profileName;
  if (referral && !conv.referral) conv.referral = referral;

  if (message.type === 'location') {
    const l = message.location;
    conv.fields.location_pin = `${[l.name, l.address].filter(Boolean).join(', ')} https://maps.google.com/?q=${l.latitude},${l.longitude}`;
  }
  if (mediaEntry) {
    conv.media.push(mediaEntry);
    conv.clickup.dirty = true;
  }

  conv.inboundSeq += 1;
  conv.pending.push({ id: message.id, text, at: now() });
  conv.lastCustomerAt = now();
  conv.reminderSentAt = null;
  await store.saveConversation(conv);
  return { conv, duplicate: false };
}

// A team member replied from the WhatsApp Business app (coexistence echo): agent steps back.
async function recordTeamEcho(phone, echo) {
  const conv = (await store.getConversation(phone)) || store.newConversation(phone);
  const text = echo.type === 'text' ? echo.text.body : `[team sent ${echo.type}]`;
  conv.transcript.push({ role: 'team', text, at: now() });
  conv.mode = 'human';
  conv.humanSince = now();
  conv.pending = [];
  await store.saveConversation(conv);
}

// ---------------------------------------------------------------------------
// ClickUp sync (note 3: a task for every conversation; note 9: never lose a lead)
// ---------------------------------------------------------------------------
async function syncLead(conv) {
  try {
    await upsertLeadTask(conv);
    for (const media of conv.media.filter((m) => !m.uploaded && !m.downloadError)) {
      const buf = await store.loadMedia(`${conv.phone}/${media.id}`);
      if (!buf) continue;
      await attachFileToTask(conv.clickup.taskId, buf, media.filename, media.mimeType);
      media.uploaded = true;
    }
  } catch (err) {
    conv.clickup.dirty = true;
    conv.clickup.lastError = `${now()} ${err.response?.data?.err || err.message}`;
    await alert(`ClickUp sync failed for +${conv.phone} (will retry): ${conv.clickup.lastError}`);
  }
}

function transcriptText(conv) {
  return conv.transcript
    .map((t) => `${t.at.slice(0, 16).replace('T', ' ')} ${t.role.toUpperCase()}: ${t.text}`)
    .join('\n');
}

// ---------------------------------------------------------------------------
// Process everything pending for one customer
// ---------------------------------------------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOCK_MS = 120000;

// Only one worker per customer at a time. Blobs has no transactions, so this is a soft lock;
// fine at Warehouse Boys' volume, and saveMerged() below protects messages that arrive mid-turn.
async function acquire(phone) {
  for (let i = 0; i < 50; i += 1) {
    const conv = await store.getConversation(phone);
    if (!conv) return null;
    if (!conv.lockUntil || Date.parse(conv.lockUntil) < Date.now()) {
      conv.lockUntil = new Date(Date.now() + LOCK_MS).toISOString();
      await store.saveConversation(conv);
      return conv;
    }
    await sleep(1500);
  }
  return null;
}

// Re-read before saving so anything the webhook recorded during this turn isn't overwritten.
async function saveMerged(conv, processedIds) {
  const latest = await store.getConversation(conv.phone);
  if (latest) {
    conv.pending = (latest.pending || []).filter((p) => !processedIds.includes(p.id));
    conv.seenMessageIds = latest.seenMessageIds;
    conv.inboundSeq = latest.inboundSeq;
    conv.lastCustomerAt = latest.lastCustomerAt;
    conv.profileName = latest.profileName || conv.profileName;
    const known = new Set(conv.media.map((m) => m.id));
    for (const m of latest.media || []) if (!known.has(m.id)) conv.media.push(m);
    if (latest.fields?.location_pin && !conv.fields.location_pin) conv.fields.location_pin = latest.fields.location_pin;
    const teamNew = (latest.transcript || []).filter(
      (t) => t.role === 'team' && !conv.transcript.some((x) => x.at === t.at && x.text === t.text)
    );
    if (teamNew.length) {
      conv.transcript.push(...teamNew);
      conv.mode = 'human';
      conv.humanSince = latest.humanSince;
    }
  }
  conv.lockUntil = null;
  await store.saveConversation(conv);
  return conv.pending.length;
}

async function processConversation(phone, { expectedSeq } = {}) {
  const peek = await store.getConversation(phone);
  if (!peek || !peek.pending.length) return { skipped: 'nothing pending' };
  if (expectedSeq !== undefined && peek.inboundSeq !== expectedSeq) return { skipped: 'newer message will handle it' };
  const conv = await acquire(phone);
  if (!conv) return { skipped: 'could not acquire lock' };
  if (!conv.pending.length) {
    await saveMerged(conv, []);
    return { skipped: 'handled by another worker' };
  }

  // Move pending messages into the transcript.
  const processedIds = conv.pending.map((p) => p.id);
  const lastPendingId = conv.pending[conv.pending.length - 1].id;
  for (const p of conv.pending) conv.transcript.push({ role: 'customer', text: p.text, at: p.at });
  conv.pending = [];

  if (conv.mode === 'human') {
    if (HUMAN_RESUME_HOURS > 0 && hoursSince(conv.humanSince) > HUMAN_RESUME_HOURS) {
      conv.mode = 'agent';
      conv.handover = null;
    } else {
      // A human owns this chat - stay silent, just keep the record up to date.
      conv.clickup.dirty = true;
      await syncLead(conv);
      await saveMerged(conv, processedIds);
      return { skipped: 'human mode' };
    }
  }

  await wa.markReadWithTyping(lastPendingId);
  const fieldsBefore = JSON.stringify(conv.fields);
  let handedOver = false;

  const actions = {
    async reply({ text, buttons, list }) {
      if (list?.options?.length) {
        await wa.sendList(phone, text, list.button_text, list.options.map((title) => ({ title })));
      } else if (buttons?.length) {
        await wa.sendButtons(phone, text, buttons);
      } else {
        await wa.sendText(phone, text);
      }
      const extra = list?.options?.length ? ` [list: ${list.options.join(' / ')}]` : buttons?.length ? ` [buttons: ${buttons.join(' / ')}]` : '';
      conv.transcript.push({ role: 'agent', text: `${text}${extra}`, at: now() });
    },
    async catalogue(sheet, caption) {
      const url = sheetUrl(sheet);
      if (url.endsWith('.pdf')) await wa.sendDocument(phone, url, 'Warehouse Boys design templates.pdf', caption);
      else await wa.sendImage(phone, url, caption);
      conv.transcript.push({ role: 'agent', text: `[sent sheet: ${sheet}] ${caption}`, at: now() });
    },
    async save(fields, lastStep) {
      Object.assign(conv.fields, Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)));
      if (lastStep) conv.lastStep = lastStep;
    },
    async handover(reason, summary) {
      conv.mode = 'human';
      conv.humanSince = now();
      conv.handover = { reason, summary, at: now() };
      await wa.sendText(phone, HANDOVER_MESSAGE);
      conv.transcript.push({ role: 'agent', text: HANDOVER_MESSAGE, at: now() });
      handedOver = true;
    },
    async complete() {
      if (!conv.completedAt) conv.completedAt = now();
    },
  };

  try {
    await runAgentTurn(conv, actions);
  } catch (err) {
    console.error('agent turn failed:', err);
    await alert(`Agent error for +${phone}: ${err.message}. Customer handed to team.`);
    if (!handedOver) {
      await actions.handover('other', `Assistant error: ${err.message}`).catch(() => {});
      handedOver = true;
    }
  }

  if (JSON.stringify(conv.fields) !== fieldsBefore || handedOver || conv.clickup.dirty || !conv.clickup.taskId) {
    await syncLead(conv);
  }
  if (handedOver && conv.clickup.taskId) {
    await addTaskComment(conv.clickup.taskId, `Handed to team (${conv.handover?.reason}).\n\n${transcriptText(conv)}`).catch(() => {});
    await alert(`Handover: +${phone} (${conv.handover?.reason}) - ${conv.handover?.summary || ''}`);
  }
  if (conv.completedAt && !conv.transcriptPosted && conv.clickup.taskId) {
    await addTaskComment(conv.clickup.taskId, `Conversation transcript (${priority(conv).toUpperCase()}):\n\n${transcriptText(conv)}`)
      .then(() => {
        conv.transcriptPosted = true;
      })
      .catch(() => {});
  }
  const leftover = await saveMerged(conv, processedIds);
  // Messages that arrived mid-turn: answer them now (their own worker may have given up on the lock).
  if (leftover && conv.mode === 'agent') return processConversation(phone);
  return { handedOver, priority: priority(conv) };
}

module.exports = { recordInbound, recordTeamEcho, processConversation, syncLead, transcriptText, hoursSince };
