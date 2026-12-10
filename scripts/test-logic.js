// Offline checks: priority rules, guardrails, and one full webhook->agent->ClickUp turn with a
// scripted fake model. No network calls. Run: npm test
process.env.DRY_RUN = '1';
const assert = require('assert');
const Module = require('module');

// Scripted fake of the Anthropic SDK.
let script = [];
class FakeAnthropic {
  constructor() {
    this.messages = { create: async () => script.shift() || { content: [], stop_reason: 'end_turn' } };
  }
}
const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === '@anthropic-ai/sdk') return FakeAnthropic;
  return origLoad.call(this, request, ...rest);
};

const { priority, outstandingFields } = require('../netlify/functions/lib/lead');
const { guardrailViolation, withFullOptions } = require('../netlify/functions/lib/agent');
const { recordInbound, recordTeamEcho, processConversation } = require('../netlify/functions/lib/turn');
const store = require('../netlify/functions/lib/conversation-store');

const contact = { full_name: 'Thabo M', email: 't@x.co', street_address: '1 Main', suburb: 'Hatfield', city: 'Pretoria', postal_code: '0083', province: 'Gauteng' };
const c = (fields) => ({ fields });

// Priority (note 7)
assert.equal(priority(c({ category: 'gate' })), 'incomplete');
assert.equal(priority(c({ ...contact, category: 'gate', project_details: 'x', measurements: '4 x 1.8 m', design: 'template 34', colour: 'Black', timeline: 'ASAP', budget: 'R15 000–R50 000' })), 'hot');
assert.equal(priority(c({ ...contact, category: 'gate', project_details: 'x', measurements: '4 x 1.8 m', design: 'template 34', colour: 'Black', timeline: '1-3 months', budget: 'Not sure yet' })), 'hot');
assert.equal(priority(c({ ...contact, category: 'gas-cage', project_details: 'x', measurements: '4 x 1.8 m', design: 'template 34', colour: 'Black', timeline: 'Just exploring', budget: 'R50 000+' })), 'warm');
assert.equal(priority(c({ ...contact, category: 'gas-cage', project_details: 'x', measurements: '4 x 1.8 m', design: 'template 34', colour: 'Black', timeline: 'ASAP', budget: 'R5 000–R15 000' })), 'warm');
assert.equal(priority(c({ ...contact, category: 'steel-covers', project_details: 'x', measurements: '4 x 1.8 m', design: 'template 34', colour: 'Black', timeline: 'ASAP', budget: 'Under R5 000' })), 'cold');
assert.equal(priority(c({ ...contact, category: 'other', project_details: 'x', measurements: '4 x 1.8 m', design: 'template 34', colour: 'Black', timeline: 'Just exploring', budget: 'Not sure yet' })), 'cold');
assert.equal(priority(c({ ...contact, category: 'address-sign', sign_type: 'standard', sign_design: '3', sign_size: '45 x 60 cm', sign_text: '12 Oak St', colour: 'Black', facebrick_wall: false, installation: true })), 'quote-ready');
assert.equal(priority(c({ ...contact, category: 'address-sign', sign_design: 3 })), 'incomplete');
assert.deepEqual(outstandingFields({ category: 'gate', full_name: 'A' }).slice(0, 2), ['email', 'street_address']);
assert.equal(outstandingFields({ category: 'gate', location_pin: 'x', ...{ full_name: 'A', email: 'e' } })[0], 'measurements');
// Gates and gas cages are never asked for a budget
const gate = { ...contact, category: 'gate', measurements: '4 x 1.8 m', design: 'template 34', colour: 'Black' };
assert.deepEqual(outstandingFields(gate), ['timeline', 'opt_in']);
assert.equal(priority(c({ ...gate, timeline: 'ASAP' })), 'hot');
assert.equal(priority(c({ ...gate, timeline: 'Just exploring' })), 'cold');
assert.equal(priority(c({ ...gate, category: 'gas-cage', timeline: 'ASAP' })), 'warm');
assert.equal(priority(c({ ...gate, category: 'gas-cage', timeline: 'Just exploring' })), 'cold');
// Size and design are always needed; facebrick only for standard signs 1-7
assert.deepEqual(outstandingFields({ ...contact, category: 'gas-cage' }), ['measurements', 'design', 'colour', 'timeline', 'opt_in']);
assert.ok(!outstandingFields({ category: 'address-sign', sign_type: 'backlit' }).includes('facebrick_wall'));
assert.ok(!outstandingFields({ category: 'address-sign', sign_type: 'standard', sign_design: '8' }).includes('facebrick_wall'));
// Every sheet the agent can send exists
for (const { file } of Object.values(require('../netlify/functions/lib/catalogue').SHEETS)) assert.ok(require('fs').existsSync(`${__dirname}/../public/${file}`), file);

// Budget and timeline always go out as the full list; other buttons are untouched
assert.equal(withFullOptions({ text: 'x', buttons: ['Under R5 000', 'More options'] }).list.options.length, 5);
assert.equal(withFullOptions({ text: 'x', buttons: ['ASAP', 'Within a month', '1-3 months'] }).list.options.length, 4);
assert.deepEqual(withFullOptions({ text: 'x', buttons: ['Yes', 'No'] }), { text: 'x', buttons: ['Yes', 'No'] });

// Guardrails (note 2)
assert.ok(guardrailViolation('A gate like that is usually around R12 000.'));
assert.ok(guardrailViolation("We'll have it installed within 2 weeks!"));
assert.ok(guardrailViolation('I can give you a 10% off discount.'));
assert.ok(guardrailViolation('A 50% deposit is fine.'));
assert.equal(guardrailViolation('Black is included. Would you like another colour? (+R400)'), null);
assert.equal(guardrailViolation('Facebrick needs a backplate (+R450).'), null);
assert.equal(guardrailViolation('Do you have a budget range in mind? R5 000–R15 000 is fine to pick.'), null);
assert.equal(guardrailViolation('When do you need this by?'), null);
assert.equal(guardrailViolation('Which design number 1 to 8? A gate for 4m, your 2 signs.'), null);
assert.equal(guardrailViolation('Multi-colour light is +R575, or +R1 150 on design 6.'), null);
assert.ok(guardrailViolation("Good to know, we'll prioritise it."));
assert.ok(guardrailViolation('This is for the lane B photos.'));
assert.ok(guardrailViolation('Around 9 000 rand.'));
assert.ok(guardrailViolation('About 12k rand, or ZAR 12000.'));

(async () => {
  // Full turn: customer says hi -> agent saves + replies with list; then asks for a person -> handover.
  const tool = (name, input, id) => ({ type: 'tool_use', id, name, input });
  script = [
    { stop_reason: 'tool_use', content: [tool('save_lead_details', { last_step: 'greeting' }, 't1'), tool('send_reply', { text: 'Hello Thabo, thank you for contacting Warehouse Boys. What are you interested in?', list: { button_text: 'Choose', options: ['Gate', 'Address sign', 'Gas cage', 'Steel covers', 'Other', 'Existing order or quote'] } }, 't2')] },
    { stop_reason: 'end_turn', content: [{ type: 'text', text: '' }] },
    // Second turn: model tries to quote a price first -> blocked -> rewrites
    { stop_reason: 'tool_use', content: [tool('save_lead_details', { category: 'gate', last_step: 'category' }, 't3'), tool('send_reply', { text: 'Gates start at R9 000.' }, 't4')] },
    { stop_reason: 'tool_use', content: [tool('send_reply', { text: 'Great, a gate! Please confirm your full details so we can prepare your quote. What is your name and surname?' }, 't5')] },
    { stop_reason: 'end_turn', content: [] },
    // Third turn: handover
    { stop_reason: 'tool_use', content: [tool('handover_to_human', { reason: 'requested_person', summary: 'Wants to speak to someone about a gate.' }, 't6')] },
  ];
  const phone = '27820000000';
  const msg = (id, body) => ({ id, from: phone, type: 'text', text: { body } });

  await recordInbound(phone, msg('m1', 'hi'), { profileName: 'Thabo' });
  await processConversation(phone);
  let conv = await store.getConversation(phone);
  assert.equal(conv.transcript.length, 2);
  assert.ok(conv.clickup.taskId, 'task created on first message (note 3)');

  // duplicate delivery ignored
  const dup = await recordInbound(phone, msg('m1', 'hi'));
  assert.ok(dup.duplicate);

  await recordInbound(phone, { id: 'm2', from: phone, type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 'row_0', title: 'Gate' } } });
  await processConversation(phone);
  conv = await store.getConversation(phone);
  assert.equal(conv.fields.category, 'gate');
  assert.ok(!conv.transcript.some((t) => /R9 000/.test(t.text)), 'blocked price never sent');

  await recordInbound(phone, msg('m3', 'can I just talk to a real person'));
  await processConversation(phone);
  conv = await store.getConversation(phone);
  assert.equal(conv.mode, 'human');
  assert.ok(conv.clickup.tags.includes('handover'));

  // In human mode the agent stays silent
  const before = conv.transcript.length;
  await recordInbound(phone, msg('m4', 'hello?'));
  const r = await processConversation(phone);
  assert.equal(r.skipped, 'human mode');
  conv = await store.getConversation(phone);
  assert.equal(conv.transcript.length, before + 1);

  // Model forgets send_reply: nudged once and recovers; if it stays silent, the team gets the chat.
  const silent = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'White it is!' }] };
  const phone2 = '27820000001';
  script = [silent, { stop_reason: 'tool_use', content: [tool('send_reply', { text: 'White it is!' }, 't7')] }, { stop_reason: 'end_turn', content: [] }];
  await recordInbound(phone2, { ...msg('n1', 'white'), from: phone2 });
  await processConversation(phone2);
  conv = await store.getConversation(phone2);
  assert.equal(conv.transcript.at(-1).text, 'White it is!');
  assert.equal(conv.mode, 'agent');
  script = [silent, silent];
  await recordInbound(phone2, { ...msg('n2', 'hello'), from: phone2 });
  await processConversation(phone2);
  conv = await store.getConversation(phone2);
  assert.equal(conv.mode, 'human');

  // Team wrote first: when the customer answers, the agent stays out of it.
  const phone3 = '27820000002';
  await recordTeamEcho(phone3, { type: 'text', text: { body: 'Hi, here is your quote' } });
  await recordInbound(phone3, { ...msg('o1', 'thanks, looks good'), from: phone3 });
  assert.equal((await processConversation(phone3)).skipped, 'human mode');

  // Ad opener "is anyone free to chat?": first-turn person request is refused, agent starts the flow instead.
  const phone4 = '27820000003';
  script = [
    { stop_reason: 'tool_use', content: [tool('handover_to_human', { reason: 'requested_person', summary: 'Wants to chat.' }, 'a1')] },
    { stop_reason: 'tool_use', content: [tool('send_reply', { text: 'Hi! Happy to help. What are you interested in?' }, 'a2')] },
    { stop_reason: 'end_turn', content: [] },
    { stop_reason: 'tool_use', content: [tool('handover_to_human', { reason: 'requested_person', summary: 'Asked again.' }, 'a3')] },
  ];
  await recordInbound(phone4, { ...msg('p1', 'is anyone free to chat?'), from: phone4 });
  await processConversation(phone4);
  conv = await store.getConversation(phone4);
  assert.equal(conv.mode, 'agent', 'opener does not hand over');
  await recordInbound(phone4, { ...msg('p2', 'I want a real person please'), from: phone4 });
  await processConversation(phone4);
  conv = await store.getConversation(phone4);
  assert.equal(conv.mode, 'human', 'second ask hands over');
  assert.ok(conv.clickup.tags.includes('whatsapp-lead'));

  // Existing clients go to the admin list; complaints are urgent.
  const phone5 = '27820000004';
  script = [{ stop_reason: 'tool_use', content: [tool('handover_to_human', { reason: 'complaint', summary: 'Gate install is crooked.' }, 'b1')] }];
  await recordInbound(phone5, { ...msg('q1', 'the gate you installed is crooked'), from: phone5 });
  await processConversation(phone5);
  conv = await store.getConversation(phone5);
  assert.equal(conv.mode, 'human', 'complaints still hand over on the first message');
  assert.equal(priority(conv), 'complaint');
  assert.ok(conv.clickup.tags.includes('whatsapp-admin') && !conv.clickup.tags.includes('whatsapp-lead'));
  assert.equal(priority({ fields: {}, handover: { reason: 'payment' } }), 'existing-order');
  assert.equal(priority({ fields: { category: 'gate' }, handover: { reason: 'requested_person' } }), 'incomplete');

  console.log('\nAll logic checks passed.');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
