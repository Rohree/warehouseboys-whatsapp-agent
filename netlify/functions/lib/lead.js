const axios = require('axios');
const { alert } = require('./alert');

// ---------------------------------------------------------------------------
// Vocabulary agreed with Warehouse Boys (review notes 4, 5, 6, 7)
// ---------------------------------------------------------------------------
const CATEGORIES = {
  gate: 'Gate',
  'address-sign': 'Address sign',
  'gas-cage': 'Gas cage',
  'steel-covers': 'Steel covers',
  other: 'Other',
};
const TIMELINES = ['ASAP', 'Within a month', '1-3 months', 'Just exploring'];
const BUDGETS = ['Under R5 000', 'R5 000–R15 000', 'R15 000–R50 000', 'R50 000+', 'Not sure yet'];

const CONTACT_FIELDS = ['full_name', 'email', 'street_address', 'suburb', 'city', 'postal_code', 'province'];

// These customers see sizes and prices on the sheet, so they're never asked for a budget.
const PRICED_ON_SHEET = ['gate', 'gas-cage'];

// Size and design matter most to the team's quote, so they come first. Everything is steel: material is never asked.
function laneFields(f) {
  if (f.category === 'address-sign') {
    const backlit = f.sign_type === 'backlit';
    const looseLetters = !backlit && String(f.sign_design) === '8';
    return [
      'sign_type', 'sign_design', 'sign_size', 'sign_text',
      ...(backlit ? ['light_colour'] : []),
      'colour',
      ...(backlit || looseLetters ? [] : ['facebrick_wall']),
      'installation',
    ];
  }
  return [
    ...(PRICED_ON_SHEET.includes(f.category) ? [] : ['project_details']),
    'measurements',
    ...(f.category === 'other' ? [] : ['design', 'colour']),
    'timeline',
    ...(PRICED_ON_SHEET.includes(f.category) ? [] : ['budget']),
  ];
}

function laneFor(category) {
  if (!category) return null;
  return category === 'address-sign' ? 'A' : 'B';
}

function missing(fields, keys) {
  return keys.filter((k) => fields[k] === undefined || fields[k] === null || fields[k] === '');
}

function hasAddress(f) {
  return Boolean(f.location_pin) || missing(f, ['street_address', 'suburb', 'city']).length === 0;
}

// Fields still to collect, in the order Warehouse Boys wants them asked.
function outstandingFields(f) {
  if (!f.category) return ['category'];
  if (f.category === 'existing-order') return [];
  const contact = missing(f, CONTACT_FIELDS).filter(
    (k) => !(f.location_pin && ['street_address', 'suburb', 'city', 'postal_code', 'province'].includes(k))
  );
  const lane = missing(f, laneFields(f));
  const end = f.opt_in === undefined || f.opt_in === null ? ['opt_in'] : [];
  return [...contact, ...lane, ...end];
}

function isQualified(f) {
  if (!f.category || f.category === 'existing-order') return false;
  if (missing(f, ['full_name', 'email']).length || !hasAddress(f)) return false;
  return missing(f, laneFields(f)).length === 0;
}

// Existing clients, not leads: their handovers go to the admin list (feedback Dec 2026).
const ADMIN_REASONS = ['existing_order', 'complaint', 'payment'];
const isAdmin = (conv) =>
  ADMIN_REASONS.includes(conv.handover?.reason) || conv.fields?.category === 'existing-order';

const WITHIN_3_MONTHS = ['ASAP', 'Within a month', '1-3 months'];
const HIGH_BUDGET = ['R15 000–R50 000', 'R50 000+'];

// Note 7. Thresholds are expected to be refined with Warehouse Boys during the pilot.
function priority(conv) {
  const f = conv.fields || {};
  if (conv.handover?.reason === 'complaint') return 'complaint';
  if (isAdmin(conv)) return 'existing-order';
  if (!isQualified(f)) return 'incomplete';
  if (laneFor(f.category) === 'A') return 'quote-ready';

  const { budget, timeline } = f;
  const notSure = !budget || budget === 'Not sure yet'; // gates and gas cages aren't asked
  const soon = WITHIN_3_MONTHS.includes(timeline);
  const exploring = timeline === 'Just exploring';

  if ((HIGH_BUDGET.includes(budget) || (notSure && f.category === 'gate')) && soon) return 'hot';
  if (budget === 'R5 000–R15 000' || (HIGH_BUDGET.includes(budget) && exploring)) return 'warm';
  if (budget === 'Under R5 000' || (notSure && exploring)) return 'cold';
  // Combinations the notes don't cover (e.g. "not sure" for a non-gate needed soon): treat as warm.
  return 'warm';
}

const ACTION = {
  hot: 'Contact the same day',
  'quote-ready': 'Send quote within 2 working hours',
  warm: 'Contact within 2 working days',
  cold: 'Nurture (only if opted in)',
  incomplete: 'Customer stopped before finishing - follow up',
  'existing-order': 'Existing client (order, quote or payment) - admin to reply',
  complaint: 'COMPLAINT - admin to reply urgently',
};

function tagsFor(conv) {
  const f = conv.fields || {};
  const tags = [isAdmin(conv) ? 'whatsapp-admin' : 'whatsapp-lead', priority(conv)];
  if (f.category && f.category !== 'existing-order') tags.push(f.category);
  if (conv.handover) tags.push('handover');
  if (f.follow_up_date) tags.push('follow-up');
  if (f.opt_in === true) tags.push('opted-in');
  return [...new Set(tags)];
}

function show(v) {
  if (v === true) return 'Yes';
  if (v === false) return 'No';
  return v === undefined || v === null || v === '' ? '-' : String(v);
}

function taskName(conv) {
  const f = conv.fields || {};
  const who = f.full_name || conv.profileName || `+${conv.phone}`;
  if (isAdmin(conv)) {
    const what = { complaint: 'Complaint', payment: 'Payment' }[conv.handover?.reason] || 'Existing order/quote';
    return `WhatsApp Client: ${who} (${what})`;
  }
  return `WhatsApp Lead: ${who} (${CATEGORIES[f.category] || 'New enquiry'})`;
}

function taskDescription(conv) {
  const f = conv.fields || {};
  const p = priority(conv);
  const lines = [
    `Lead status: ${p.toUpperCase()} - ${ACTION[p]}`,
    conv.handover ? `HANDED TO TEAM: ${conv.handover.reason} - ${conv.handover.summary || ''}` : null,
    '',
    'CONTACT',
    `Name: ${show(f.full_name || conv.profileName)}`,
    `WhatsApp: +${conv.phone}`,
    `Email: ${show(f.email)}`,
    `Address: ${[f.street_address, f.suburb, f.city, f.postal_code, f.province].filter(Boolean).join(', ') || '-'}`,
    f.location_pin ? `Location pin: ${f.location_pin}` : null,
    '',
    'ENQUIRY',
    `Category: ${show(CATEGORIES[f.category] || f.category)}`,
    `Lane: ${show(laneFor(f.category))}`,
    `Last step reached: ${show(conv.lastStep)}`,
  ];
  if (laneFor(f.category) === 'A') {
    lines.push(
      `Sign type: ${show(f.sign_type)}`,
      `Design #: ${show(f.sign_design)}`,
      `Size: ${show(f.sign_size)}`,
      `Sign text: ${show(f.sign_text)}`,
      f.sign_type === 'backlit' ? `Light colour: ${show(f.light_colour)}` : null,
      `Colour: ${show(f.colour)}`,
      `Facebrick wall (backplate): ${show(f.facebrick_wall)}`,
      `Installation wanted: ${show(f.installation)}`
    );
  } else if (f.category && f.category !== 'existing-order') {
    lines.push(
      `Size: ${show(f.measurements)}`,
      `Design: ${show(f.design)}`,
      `Colour: ${show(f.colour)}`,
      'Material: Steel',
      `Other details: ${show(f.project_details)}`,
      `Timeline: ${show(f.timeline)}`,
      PRICED_ON_SHEET.includes(f.category) && !f.budget ? null : `Budget: ${show(f.budget)}`
    );
  }
  lines.push(
    `Photos/files received: ${(conv.media || []).length}`,
    `Opted in to offers: ${show(f.opt_in)}`,
    `Follow-up date requested: ${show(f.follow_up_date)}`,
    `Notes: ${show(f.notes)}`
  );
  if (conv.referral) {
    lines.push(
      '',
      'AD',
      `Ad ID: ${show(conv.referral.source_id)}`,
      `Headline: ${show(conv.referral.headline)}`,
      `URL: ${show(conv.referral.source_url)}`
    );
  }
  lines.push('', `First contact: ${conv.createdAt}`, `Last update: ${new Date().toISOString()}`);
  return lines.filter((l) => l !== null).join('\n');
}

function clickupHeaders() {
  return { Authorization: process.env.CLICKUP_API_TOKEN, 'Content-Type': 'application/json' };
}

function dueDateMs(dateStr) {
  if (!dateStr) return undefined;
  const t = Date.parse(`${dateStr}T09:00:00+02:00`);
  return Number.isNaN(t) ? undefined : t;
}

// Creates the ClickUp task on first sync, updates it afterwards. Mutates conv.clickup.
async function upsertLeadTask(conv) {
  if (process.env.DRY_RUN === '1' && process.env.DRY_RUN_CLICKUP !== '1') {
    console.log('[DRY_RUN clickup]', taskName(conv), tagsFor(conv).join(','));
    conv.clickup.taskId = conv.clickup.taskId || 'dry-run-task';
    conv.clickup.tags = tagsFor(conv);
    conv.clickup.dirty = false;
    return conv.clickup.taskId;
  }
  const token = process.env.CLICKUP_API_TOKEN;
  const leadsList = process.env.CLICKUP_LIST_ID_WHATSAPP_LEADS;
  if (!token || !leadsList) throw new Error('Missing CLICKUP_API_TOKEN or CLICKUP_LIST_ID_WHATSAPP_LEADS');
  const listId = (isAdmin(conv) && process.env.CLICKUP_LIST_ID_WHATSAPP_ADMIN) || leadsList;

  const tags = tagsFor(conv);
  const due = dueDateMs(conv.fields?.follow_up_date);
  const base = {
    name: taskName(conv),
    description: taskDescription(conv),
    ...(due ? { due_date: due } : {}),
    ...(priority(conv) === 'complaint' ? { priority: 1 } : {}), // 1 = Urgent
  };

  if (!conv.clickup.taskId) {
    const res = await axios.post(`https://api.clickup.com/api/v2/list/${listId}/task`, { ...base, tags }, {
      headers: clickupHeaders(),
      timeout: 10000,
    });
    conv.clickup.taskId = res.data.id;
    conv.clickup.tags = tags;
    conv.clickup.listId = listId;
  } else {
    // Became an existing-client chat after the task was made in Leads: move it to the admin list.
    if ((conv.clickup.listId || leadsList) !== listId) {
      // Fails if the admin list lacks the task's status: then it stays in Leads (tagged whatsapp-admin) and we alert once.
      try {
        const task = await axios.get(`https://api.clickup.com/api/v2/task/${conv.clickup.taskId}`, { headers: clickupHeaders(), timeout: 10000 });
        // Already there (e.g. moved by hand): skip, so ClickUp doesn't reject a move to its own list.
        if (String(task.data.list?.id) !== String(listId)) {
          await axios.put(
            `https://api.clickup.com/api/v3/workspaces/${task.data.team_id}/tasks/${conv.clickup.taskId}/home_list/${listId}`,
            {},
            { headers: clickupHeaders(), timeout: 10000 }
          );
        }
      } catch (err) {
        await alert(`Could not move ClickUp task ${conv.clickup.taskId} (+${conv.phone}) to the admin list: ${err.response?.data?.err || err.message}`);
      }
      conv.clickup.listId = listId;
    }
    await axios.put(`https://api.clickup.com/api/v2/task/${conv.clickup.taskId}`, base, {
      headers: clickupHeaders(),
      timeout: 10000,
    });
    const current = conv.clickup.tags || [];
    for (const tag of tags.filter((t) => !current.includes(t))) {
      await axios.post(`https://api.clickup.com/api/v2/task/${conv.clickup.taskId}/tag/${encodeURIComponent(tag)}`, {}, {
        headers: clickupHeaders(),
        timeout: 10000,
      });
    }
    for (const tag of current.filter((t) => !tags.includes(t))) {
      await axios.delete(`https://api.clickup.com/api/v2/task/${conv.clickup.taskId}/tag/${encodeURIComponent(tag)}`, {
        headers: clickupHeaders(),
        timeout: 10000,
      });
    }
    conv.clickup.tags = tags;
  }
  conv.clickup.dirty = false;
  conv.clickup.lastError = null;
  return conv.clickup.taskId;
}

async function attachFileToTask(taskId, buffer, filename, mimeType) {
  if (process.env.DRY_RUN === '1' && process.env.DRY_RUN_CLICKUP !== '1') {
    console.log('[DRY_RUN clickup attach]', filename);
    return;
  }
  const form = new FormData();
  form.append('attachment', new Blob([buffer], { type: mimeType || 'application/octet-stream' }), filename);
  const res = await fetch(`https://api.clickup.com/api/v2/task/${taskId}/attachment`, {
    method: 'POST',
    headers: { Authorization: process.env.CLICKUP_API_TOKEN },
    body: form,
  });
  if (!res.ok) throw new Error(`ClickUp attachment failed: ${res.status} ${await res.text()}`);
}

async function addTaskComment(taskId, text) {
  if (process.env.DRY_RUN === '1' && process.env.DRY_RUN_CLICKUP !== '1') {
    console.log('[DRY_RUN clickup comment]', text.slice(0, 200));
    return;
  }
  await axios.post(
    `https://api.clickup.com/api/v2/task/${taskId}/comment`,
    { comment_text: text.slice(0, 50000), notify_all: false },
    { headers: clickupHeaders(), timeout: 10000 }
  );
}

// Kept for the parked Meta Business Agent connector (create-lead.js).
async function createClickUpTask(lead) {
  const conv = {
    phone: String(lead.phone || '').replace(/^\+/, ''),
    createdAt: new Date().toISOString(),
    profileName: lead.customer_name,
    fields: { ...lead, full_name: lead.customer_name },
    media: [],
    clickup: { taskId: null, tags: [] },
  };
  const taskId = await upsertLeadTask(conv);
  return { taskId, status: priority(conv) };
}

module.exports = {
  CATEGORIES,
  TIMELINES,
  BUDGETS,
  laneFor,
  outstandingFields,
  isQualified,
  priority,
  tagsFor,
  taskDescription,
  upsertLeadTask,
  attachFileToTask,
  addTaskComment,
  createClickUpTask,
};
