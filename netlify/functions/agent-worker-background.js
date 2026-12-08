const { processConversation } = require('./lib/turn');
const store = require('./lib/conversation-store');

// Background function (Netlify returns 202 immediately; this can run up to 15 minutes).
// Waits briefly so a burst of customer messages ("hi" / "I need a gate" / photo) is answered once.
const DEBOUNCE_MS = Number(process.env.DEBOUNCE_MS || 3500);

exports.handler = async (event) => {
  const secret = process.env.INTERNAL_WORKER_SECRET;
  const given = event.headers['x-internal-secret'] || event.headers['X-Internal-Secret'];
  if (secret && given !== secret) {
    console.warn('agent-worker: rejected call without internal secret');
    return;
  }
  store.connect(event);
  const { phone, seq } = JSON.parse(event.body || '{}');
  if (!phone) return;
  await new Promise((r) => setTimeout(r, DEBOUNCE_MS));
  const result = await processConversation(phone, { expectedSeq: seq });
  console.log('agent-worker', phone, JSON.stringify(result));
};
