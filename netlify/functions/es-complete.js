const axios = require('axios');
const { getStore, connectLambda } = require('@netlify/blobs');

// Finishes Coexistence onboarding after the Embedded Signup popup (public/onboard.html):
// 1. exchange the code for a business integration token
// 2. subscribe our app to the customer's WABA webhooks
// 3. start the two one-time syncs (contacts, then chat history) - must happen within 24h
// Per Meta's docs, do NOT call /register: the number is already registered on the Business app.
const V = () => process.env.GRAPH_API_VERSION || 'v23.0';
const g = (path) => `https://graph.facebook.com/${V()}/${path}`;
const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  if (event.blobs) connectLambda(event);
  const { key, code, session = {} } = JSON.parse(event.body || '{}');
  if (!process.env.ONBOARDING_KEY || key !== process.env.ONBOARDING_KEY) return json(401, { error: 'Invalid onboarding link' });
  if (!code) return json(400, { error: 'Missing code' });

  const store = getStore('wa-onboarding');
  const record = { at: new Date().toISOString(), session, steps: {} };
  const save = () => store.setJSON(`onboarding-${record.at}`, record).then(() => store.setJSON('latest', record));

  try {
    const tokenRes = await axios.get(g('oauth/access_token'), {
      params: { client_id: process.env.META_APP_ID, client_secret: process.env.META_APP_SECRET, code },
      timeout: 15000,
    });
    record.businessToken = tokenRes.data.access_token;
    record.steps.token = 'ok';

    const wabaId = session.waba_id || process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
    let phoneId = session.phone_number_id;
    if (!phoneId && wabaId) {
      const phones = await axios.get(g(`${wabaId}/phone_numbers`), {
        params: { fields: 'id,display_phone_number,verified_name,is_on_biz_app,platform_type' },
        headers: { Authorization: `Bearer ${record.businessToken}` },
      });
      record.phones = phones.data.data;
      phoneId = (phones.data.data.find((p) => p.is_on_biz_app) || phones.data.data[0] || {}).id;
    }
    record.wabaId = wabaId;
    record.phoneNumberId = phoneId;
    if (!wabaId || !phoneId) throw new Error('Could not determine WABA / phone number ID from the signup session');

    const auth = { headers: { Authorization: `Bearer ${record.businessToken}` }, timeout: 15000 };
    await axios.post(g(`${wabaId}/subscribed_apps`), {}, auth);
    record.steps.subscribed = 'ok';

    // Contacts first, then history. Each sync type can only run once.
    for (const syncType of ['smb_app_state_sync', 'history']) {
      const r = await axios.post(g(`${phoneId}/smb_app_data`), { messaging_product: 'whatsapp', sync_type: syncType }, auth);
      record.steps[syncType] = r.data.request_id || 'ok';
    }
    await save();
    console.log('Coexistence onboarding complete', JSON.stringify({ wabaId, phoneId, steps: record.steps }));
    return json(200, {
      message: 'Your WhatsApp Business app is connected. Chat history is syncing in the background; keep the app open for a few minutes.',
    });
  } catch (err) {
    record.error = err.response?.data?.error || err.message;
    await save().catch(() => {});
    console.error('Coexistence onboarding failed', JSON.stringify({ steps: record.steps, error: record.error }));
    return json(500, { error: record.error?.message || String(record.error) });
  }
};
