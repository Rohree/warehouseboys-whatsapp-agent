const axios = require('axios');

// Thin wrapper around the WhatsApp Cloud API. With DRY_RUN=1 nothing is sent to Meta;
// outgoing messages are printed instead (used by scripts/simulate.js).
const GRAPH_VERSION = process.env.GRAPH_API_VERSION || 'v23.0';
const DRY_RUN = () => process.env.DRY_RUN === '1';

function graph(path) {
  return `https://graph.facebook.com/${GRAPH_VERSION}/${path}`;
}

function authHeaders() {
  return { Authorization: `Bearer ${process.env.META_SYSTEM_USER_ACCESS_TOKEN}` };
}

function clip(text, max) {
  const s = String(text ?? '').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

async function send(payload) {
  const body = { messaging_product: 'whatsapp', recipient_type: 'individual', ...payload };
  if (DRY_RUN()) {
    console.log('[DRY_RUN send]', JSON.stringify(body, null, 2));
    return { dryRun: true };
  }
  const response = await axios.post(graph(`${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`), body, {
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    timeout: 15000,
  });
  return response.data;
}

function sendText(to, body) {
  return send({ to, type: 'text', text: { body: clip(body, 4096), preview_url: false } });
}

// options: array of strings, max 3, each max 20 chars (WhatsApp reply-button limits)
function sendButtons(to, bodyText, options) {
  return send({
    to,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: clip(bodyText, 1024) },
      action: {
        buttons: options.slice(0, 3).map((title, i) => ({
          type: 'reply',
          reply: { id: `btn_${i}`, title: clip(title, 20) },
        })),
      },
    },
  });
}

// rows: [{ title, description? }], max 10, title max 24 chars (WhatsApp list limits)
function sendList(to, bodyText, buttonText, rows) {
  return send({
    to,
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text: clip(bodyText, 1024) },
      action: {
        button: clip(buttonText || 'Choose', 20),
        sections: [
          {
            title: 'Options',
            rows: rows.slice(0, 10).map((row, i) => ({
              id: `row_${i}`,
              title: clip(row.title, 24),
              ...(row.description ? { description: clip(row.description, 72) } : {}),
            })),
          },
        ],
      },
    },
  });
}

function sendImage(to, link, caption) {
  return send({ to, type: 'image', image: { link, ...(caption ? { caption: clip(caption, 1024) } : {}) } });
}

function sendDocument(to, link, filename, caption) {
  return send({ to, type: 'document', document: { link, filename, ...(caption ? { caption: clip(caption, 1024) } : {}) } });
}

// Marks the customer's message as read and shows "typing…" for up to 25s (or until we reply).
async function markReadWithTyping(messageId) {
  if (DRY_RUN() || !messageId) return;
  try {
    await axios.post(
      graph(`${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`),
      { messaging_product: 'whatsapp', status: 'read', message_id: messageId, typing_indicator: { type: 'text' } },
      { headers: { ...authHeaders(), 'Content-Type': 'application/json' }, timeout: 8000 }
    );
  } catch (err) {
    console.warn('markReadWithTyping failed (non-fatal):', err.response?.data || err.message);
  }
}

// Media URLs from Meta expire after a few minutes, so download as soon as the message arrives.
async function downloadMedia(mediaId) {
  if (DRY_RUN()) return { buffer: Buffer.from('dry-run'), mimeType: 'text/plain' };
  const meta = await axios.get(graph(mediaId), { headers: authHeaders(), timeout: 10000 });
  const file = await axios.get(meta.data.url, {
    headers: authHeaders(),
    responseType: 'arraybuffer',
    timeout: 30000,
  });
  return { buffer: Buffer.from(file.data), mimeType: meta.data.mime_type, size: meta.data.file_size };
}

// Template messages are the only thing that can be sent outside the 24h customer service window.
function sendTemplate(to, name, languageCode, bodyParams = []) {
  return send({
    to,
    type: 'template',
    template: {
      name,
      language: { code: languageCode || 'en' },
      ...(bodyParams.length
        ? { components: [{ type: 'body', parameters: bodyParams.map((text) => ({ type: 'text', text: String(text) })) }] }
        : {}),
    },
  });
}

module.exports = { sendText, sendButtons, sendList, sendImage, sendDocument, sendTemplate, markReadWithTyping, downloadMedia, clip };
