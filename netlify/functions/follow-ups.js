const wa = require('./lib/whatsapp');
const store = require('./lib/conversation-store');
const { syncLead, hoursSince, processConversation } = require('./lib/turn');
const { priority } = require('./lib/lead');
const { alert } = require('./lib/alert');

// Scheduled (see netlify.toml). Three jobs:
// 0. Answer any customer message whose background worker never ran.
// 1. Retry any ClickUp sync that failed, so no lead is lost (note 9).
// 2. One reminder to customers who stopped mid-way (note 7). Free-form messages can only be sent
//    inside the 24h customer service window, so the reminder goes out ~20-23h after their last
//    message rather than exactly at 24h. After that, the team follows up from ClickUp.
const REMINDER =
  process.env.REMINDER_MESSAGE ||
  'Hi {name}, just checking in. Would you like to finish your Warehouse Boys quote request? Reply here any time and we\'ll carry on where we left off.';

exports.handler = async (event) => {
  store.connect(event);
  const phones = await store.listConversationPhones();
  let retried = 0;
  let reminded = 0;
  for (const phone of phones) {
    const conv = await store.getConversation(phone);
    if (!conv) continue;
    let changed = false;

    // Safety net: a message whose worker never ran (trigger failed) gets answered now.
    const oldest = conv.pending?.[0]?.at;
    if (oldest && hoursSince(oldest) > 0.05) {
      await processConversation(phone).catch((err) => alert(`Stuck message for +${phone}: ${err.message}`));
      continue;
    }

    // No task for people the team messaged who never wrote back (suppliers, friends).
    if (conv.lastCustomerAt && (conv.clickup?.dirty || !conv.clickup?.taskId)) {
      await syncLead(conv);
      retried += 1;
      changed = true;
    }

    const idle = hoursSince(conv.lastCustomerAt);
    if (
      conv.mode === 'agent' &&
      !conv.completedAt &&
      !conv.reminderSentAt &&
      !conv.fields.follow_up_date &&
      priority(conv) === 'incomplete' &&
      idle >= 20 &&
      idle < 23.5
    ) {
      const name = (conv.fields.full_name || conv.profileName || '').split(' ')[0] || 'there';
      const text = REMINDER.replace('{name}', name);
      try {
        await wa.sendText(phone, text);
        conv.transcript.push({ role: 'agent', text, at: new Date().toISOString() });
        conv.reminderSentAt = new Date().toISOString();
        reminded += 1;
        changed = true;
      } catch (err) {
        await alert(`Reminder to +${phone} failed: ${err.response?.data?.error?.message || err.message}`);
      }
    }
    if (changed) await store.saveConversation(conv);
  }
  console.log(`follow-ups: ${phones.length} conversations, ${retried} synced, ${reminded} reminders`);
  return { statusCode: 200 };
};
