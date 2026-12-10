const crypto = require('crypto');
const { recordInbound, recordTeamEcho } = require('./lib/turn');
const store = require('./lib/conversation-store');

// Receives Cloud API webhooks, records them, and hands the slow work (Claude + ClickUp)
// to the agent-worker background function so Meta always gets a fast 200.

function isAllowedNumber(from) {
  const allowed = (process.env.TEST_MODE_ALLOWED_NUMBERS || '')
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean);
  return allowed.length === 0 || allowed.includes(from);
}

// Meta signs every webhook POST with the app secret (X-Hub-Signature-256).
function validSignature(event) {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return true; // not configured yet - accept (README says to set it)
  const header = event.headers['x-hub-signature-256'] || event.headers['X-Hub-Signature-256'] || '';
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64') : Buffer.from(event.body || '', 'utf8');
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`;
  return header.length === expected.length && crypto.timingSafeEqual(Buffer.from(header), Buffer.from(expected));
}

async function triggerWorker(phone, seq) {
  const base = process.env.URL || 'http://localhost:8889';
  const res = await fetch(`${base}/.netlify/functions/agent-worker-background`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-secret': process.env.INTERNAL_WORKER_SECRET || '' },
    body: JSON.stringify({ phone, seq }),
  });
  if (!res.ok && res.status !== 202) console.error('worker trigger failed:', res.status, await res.text());
}

exports.handler = async (event) => {
  if (event.httpMethod === 'GET') {
    const params = event.queryStringParameters || {};
    const token = process.env.META_WEBHOOK_VERIFY_TOKEN;
    if (token && params['hub.mode'] === 'subscribe' && params['hub.verify_token'] === token) {
      return { statusCode: 200, body: params['hub.challenge'] || '' };
    }
    return { statusCode: 403, body: 'Verification failed' };
  }
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method Not Allowed' };
  if (!validSignature(event)) return { statusCode: 401, body: 'Bad signature' };
  store.connect(event);

  let payload;
  try {
    payload = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body);
  } catch (err) {
    return { statusCode: 400, body: 'Invalid JSON' };
  }

  try {
    const triggers = new Map();
    for (const entry of payload.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value || {};

        if (change.field === 'messages') {
          const names = Object.fromEntries((value.contacts || []).map((c) => [c.wa_id, c.profile?.name]));
          for (const message of value.messages || []) {
            if (!isAllowedNumber(message.from)) continue;
            const { conv, duplicate } = await recordInbound(message.from, message, {
              profileName: names[message.from],
              referral: message.referral || null,
            });
            if (!duplicate) triggers.set(message.from, conv.inboundSeq);
          }
          for (const status of value.statuses || []) {
            if (status.status === 'failed') console.error('delivery failed:', JSON.stringify(status.errors));
          }
        }

        // Coexistence only: a team member replied from the WhatsApp Business app.
        if (change.field === 'smb_message_echoes') {
          for (const echo of value.message_echoes || []) {
            if (isAllowedNumber(echo.to)) await recordTeamEcho(echo.to, echo);
          }
        }

        if (change.field === 'account_update') console.warn('account_update:', JSON.stringify(value));
      }
    }
    await Promise.all([...triggers].map(([phone, seq]) => triggerWorker(phone, seq)));
  } catch (err) {
    // Still ack: a non-200 makes Meta re-deliver, which would repeat whatever failed.
    console.error('whatsapp-webhook: error processing payload:', err);
  }
  return { statusCode: 200, body: 'EVENT_RECEIVED' };
};
