const axios = require('axios');

// Operational alerts (ClickUp failures, handovers, agent errors). Always logged; also POSTed
// to ALERT_WEBHOOK_URL if set (Slack/Discord/Google Chat incoming webhook, or any URL that
// accepts {"text": "..."}).
async function alert(text) {
  console.error(`[ALERT] ${text}`);
  const url = process.env.ALERT_WEBHOOK_URL;
  if (!url || process.env.DRY_RUN === '1') return;
  try {
    await axios.post(url, { text: `[WB WhatsApp agent] ${text}`, content: `[WB WhatsApp agent] ${text}` }, { timeout: 5000 });
  } catch (err) {
    console.error('alert webhook failed:', err.message);
  }
}

module.exports = { alert };
