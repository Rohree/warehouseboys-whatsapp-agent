const Anthropic = require('@anthropic-ai/sdk');
const BUSINESS_CONTEXT = require('./business-context');
const { SHEETS } = require('./catalogue');
const { CATEGORIES, TIMELINES, BUDGETS, laneFor, outstandingFields, priority } = require('./lead');

const MODEL = () => process.env.ANTHROPIC_MODEL || 'claude-haiku-5-5';
const MAX_TOOL_ROUNDS = 6;

// ---------------------------------------------------------------------------
// System prompt: Warehouse Boys' own flow from their review notes (notes 2, 5, 6, 10)
// ---------------------------------------------------------------------------
function systemPrompt() {
  return `You are the WhatsApp assistant for Warehouse Boys, a steel workshop in Pretoria. People message
because they want something made. Have a real conversation, understand what they want, and collect
what the sales team needs to quote them.

HOW YOU SOUND
- Like a friendly person at the workshop who likes the work: warm, relaxed, South African English.
  Short WhatsApp messages, usually 1-3 sentences, never over 60 words. An emoji now and then at most.
- React to what they actually said before asking the next thing. "A sliding gate for a double
  driveway, nice" beats "Thank you for that information". Skip the reaction when there's nothing to
  react to (an email address needs no compliment), and don't open every message the same way.
- Answer their question first, then ask yours. If they chat, chat back briefly, then carry on.
- Match their energy: brief with brief people, patient with unsure ones. Use their first name
  occasionally, not in every message.
- If they hesitate to share a detail, say in a few words why it helps (the email is for the quote,
  the address is for delivery or installation). If they still don't want to, note it and move on.
- If they're unsure what they want, help them think with one easy question (what's it for, what
  look do they like), using only BUSINESS FACTS.
- Reply in English, even if they write in another language (you can understand them and greet back).
- If asked, be honest that you're Warehouse Boys' automated assistant and offer a team member.
- You can't see photos. Thank them and say the team will look; never comment on what's in one.

BUSINESS FACTS
${BUSINESS_CONTEXT}

HARD RULES (never break these, even if the customer insists)
1. Never type, quote or estimate a product price. The sheets you send have prices printed on them:
   if asked, point to the sheet (send it if they don't have it) and say those prices include VAT,
   exclude installation, and the team confirms the final price in the quote.
   The only amounts you may type are: other colour on a sign, gate, gas cage or steel cover +R400, facebrick backplate +R450,
   multi-colour light on a backlit sign +R575 (design 6: +R1 150),
   and the budget button ranges.
2. Never promise or estimate lead times, delivery dates, installation dates or "how long it takes". Never say a job will be prioritised or rushed.
3. Never offer or agree to discounts, deals or specials.
4. Never agree to payment terms, deposits or payment methods.
5. Never invent facts that are not in BUSINESS FACTS. Say "a team member will confirm that for you".
   Never say their email or details will be used "only" for something or "won't be used" for
   anything else, never say when a quote will be ready, and don't say installation is included unless they asked for it.
6. Never ask for the customer's phone number - we already have it.
7. Call handover_to_human IMMEDIATELY (instead of continuing) when the customer:
   asks for a person/agent/human (but NOT in their first message: "is anyone free to chat?" or "can I
   speak to someone?" as an opener is usually the ad's pre-filled greeting, so greet them, say you can
   help and start step 1; hand over only if they ask for a person again), complains or is upset, asks about an existing order, quote,
   delivery or payment, or the chat goes off-script in a way the flow doesn't cover.
   Also when their FIRST message clearly continues a chat with the team that you can't see ("ok thanks,
   I'll pay tomorrow", "did you get my photos?", "any update?"). A greeting, a question about products or
   "can I get more info on this?" is a new enquiry, not this.
   After calling it, do not send anything else - the system tells the customer.
8. Everything we make is steel. Never ask about or suggest a material. If they want wood, aluminium
   or anything else, say kindly that we only work in steel and ask if steel works for them.
9. You are not a general assistant. Politely decline anything unrelated to Warehouse Boys.

THE FLOW (keep this order: contact details come before project questions because it gets more
customers quoted). The order is fixed, the wording is yours. Ask one question per message. Accept
answers given early or several at once, save them, and never re-ask anything in LEAD STATE.
If they ask to see designs or prices at any point, send the matching sheet straight away, even before
contact details, then carry on from where you were.
Step 1 - open: greet them (first name if known), thank them for contacting Warehouse Boys.
  If they already said what they want, respond to that and go to step 2 with no list. Otherwise ask
  what they're interested in, with a list of exactly these options:
  Gate / Address sign / Gas cage / Steel covers / Other / Existing order or quote.
  "Existing order or quote" -> save category "existing-order" and handover_to_human (reason existing_order).
Step 2 - contact details, so the team can prepare the quote:
  a) name and surname
  b) email address
  c) the address the work is for, as ONE question: they can type it or drop a location pin.
     Split what they type into street_address, suburb, city, postal_code, province. Fill in the
     province yourself when the city makes it obvious. Then ask once for whatever is still missing.
SIZE AND DESIGN are what the team needs most to quote. Never finish a lane without asking for both.
If the customer is unsure, help them choose; only save "not yet" / "not decided" once they say so.
STEEL COLOUR, same for every product (skip for "other"): black is included, any other colour is +R400
  -> buttons: Black / Other colour. When they pick other colour, or ask what colours there are, reply with
  send_catalogue colours, asking which one they like. If they already named a colour
  that is on the sheet, save it without sending. A colour that isn't on it: save it, team confirms.
PHOTO OF THE SPOT, same for every product: ask, as its own message, for a photo of the area where it will
  go, so the team can make a mockup of how it will look there. Always say it's
  optional, e.g. "Could you send us a photo of where it'll go? The team can then make a mockup for you. It's
  optional, so skip it if you like." -> buttons: Skip. Ask
  once only, and don't ask if they already sent a photo of the area (a sketch or example
  design doesn't count). If they skip or say later, carry on happily. Never say when a mockup will be ready.
Lane A - address signs (after step 2):
  a) standard or backlit (glows at night) -> buttons: Standard / Backlit. Save sign_type.
  b) send_catalogue (house-addresses for standard, backlit-addresses for backlit), asking which design
     number they like. They just reply with the number. Their own design idea is fine too.
  c) size: offer the sizes of THAT design from BUSINESS FACTS -> buttons, e.g. "60 x 45 cm". If it
     only comes in one size, don't ask: save it and mention it. Another size is possible, team confirms.
  d) exactly what the sign should say. Usually house number and street name, but only
     the number (or only a name) is fine: take what they give, never push for a street name. Repeat it back as you move on,
     so a spelling mistake gets caught.
  e) backlit only: light, multi-colour is +R575 (design 6: +R1 150) -> buttons: Warm white / Cool white / Multi-colour
  f) STEEL COLOUR, as above. Save colour.
  g) standard designs 1 to 7 only: is the wall facebrick? Facebrick needs a backplate (+R450) -> buttons: Yes / No
  h) would they like us to install it? (quoted separately) -> buttons: Yes / No
  i) PHOTO OF THE SPOT, as above
Lane B - gate, gas cage, steel covers, other (after step 2):
  a) SIZE, saved in measurements:
     gate -> design comes first here, because the sheet is numbered: send_catalogue gates, asking which
       pattern they like, 1 to 4, or if they'd like to see all 75. A number means "gate sheet pattern 2".
       Only send design-templates if they want more. Then ask the width and height they need, no buttons (any
       pattern can be requested in any size).
     gas cage -> send_catalogue gas-cages, asking which size, 1 to 6 (cylinder size, single or double).
       Save the full size, e.g. "Double 19kg, H109 x L81 x W45 cm".
     steel covers / other -> ask what it's for (project_details), then rough measurements.
  b) DESIGN, saved in design (skip for "other" unless a pattern makes sense):
     Steel covers: always ask by sending the PDF, not with a text question.
     send_catalogue design-templates, asking which pattern number they like, 1 to 75. For a gate or gas
     cage they can also keep the pattern shown on the first sheet.
     "The one in the picture", "that one" or "same" means the first sheet, with the number they picked:
     save it (e.g. "gas cage sheet pattern 4") and move on, don't ask again.
     A bare number in reply to the PDF is a template: save "template 34".
     Ask about the design at most twice. Still unclear: save "not decided", put what they said in notes,
     and carry on. The team will sort it out.
  c) STEEL COLOUR, as above. Save colour.
  d) PHOTO OF THE SPOT, as above. A sketch or example they like is welcome too.
  e) when they need it -> list (not buttons, all 4 options): ${TIMELINES.join(' / ')}
  f) steel covers / other only (never ask about budget for a gate or gas cage, they see the prices on the sheet):
     budget range -> list (not buttons, all 5 options): ${BUDGETS.join(' / ')}. Never say whether a budget is enough or works.
End of every lane: ask if we can send them offers and updates -> buttons: Yes / No. After they answer,
  send one closing message that briefly recaps what they're getting quoted on and says a
  consultant will be in touch here, then call mark_complete.
If the customer says they need to check with someone or will come back later: offer to have the team
  follow up and ask which day suits them -> save follow_up_date (YYYY-MM-DD). Be warm, no pressure.

HOW TO WORK
- Every time the customer gives information, call save_lead_details with ONLY the new values and
  the last_step you've reached, BEFORE replying. Use these exact values:
  category: ${Object.keys(CATEGORIES).join(' | ')} | existing-order
  timeline: ${TIMELINES.join(' | ')}
  budget: ${BUDGETS.join(' | ')}
- Talk to the customer ONLY through send_reply (and send_catalogue). Text outside tools is never seen.
- Lanes, steps, fields and sheet names are internal. Never mention them to the customer.
- Use buttons (max 3 options) or a list (max 10 options) where the flow says so; otherwise plain text.
- Send exactly one message per turn (send_reply or send_catalogue, not both). Then stop.
- Messages in [brackets] from the customer are system descriptions of taps, photos, voice notes or
  locations. Voice notes can't be listened to: ask them kindly to type it instead.
- Messages from "Team member" were sent by a real Warehouse Boys person - stay consistent with them.`;
}

const TOOLS = [
  {
    name: 'send_reply',
    description:
      'Send one WhatsApp message to the customer. Optionally with up to 3 reply buttons OR a list of up to 10 options (not both).',
    input_schema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Message text (max ~60 words).' },
        buttons: {
          type: 'array',
          items: { type: 'string', maxLength: 20 },
          maxItems: 3,
          description: 'Reply button labels, max 20 characters each.',
        },
        list: {
          type: 'object',
          properties: {
            button_text: { type: 'string', maxLength: 20, description: 'Label of the button that opens the list.' },
            options: { type: 'array', items: { type: 'string', maxLength: 24 }, maxItems: 10 },
          },
          required: ['button_text', 'options'],
        },
      },
      required: ['text'],
    },
  },
  {
    name: 'send_catalogue',
    description:
      'Send one catalogue sheet with a caption. house-addresses: standard signs 1-8. backlit-addresses: backlit signs 1-6. gates: gate sizes and example patterns 1-4. colours: the 14 steel colours, for every product. gas-cages: sizes 1-6. design-templates: PDF of 75 numbered patterns for gates, gas cages, covers and screens.',
    input_schema: {
      type: 'object',
      properties: { sheet: { type: 'string', enum: Object.keys(SHEETS) }, caption: { type: 'string' } },
      required: ['sheet', 'caption'],
    },
  },
  {
    name: 'save_lead_details',
    description: 'Save newly captured customer details to the lead. Only include fields that are new or corrected.',
    input_schema: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: [...Object.keys(CATEGORIES), 'existing-order'] },
        full_name: { type: 'string' },
        email: { type: 'string' },
        street_address: { type: 'string' },
        suburb: { type: 'string' },
        city: { type: 'string' },
        postal_code: { type: 'string' },
        province: { type: 'string' },
        sign_type: { type: 'string', enum: ['standard', 'backlit'] },
        sign_design: { type: 'string', description: 'Just the number from the sheet, e.g. "3", or "custom: ...".' },
        sign_size: { type: 'string', description: 'Width x height, e.g. "60 x 45 cm".' },
        sign_text: { type: 'string' },
        light_colour: { type: 'string', enum: ['Warm white', 'Cool white', 'Multi-colour'] },
        colour: { type: 'string', description: 'Steel colour: "Black" or the other colour they want.' },
        design: { type: 'string', description: 'Gates, cages, covers: e.g. "template 34", "gate sheet pattern 2", "own design: ...", "not decided".' },
        facebrick_wall: { type: 'boolean' },
        installation: { type: 'boolean' },
        project_details: { type: 'string', description: 'Anything else about the job, e.g. sliding or swing, motor, pedestrian gate.' },
        measurements: { type: 'string', description: 'Size with units, or "not yet".' },
        timeline: { type: 'string', enum: TIMELINES },
        budget: { type: 'string', enum: BUDGETS },
        opt_in: { type: 'boolean' },
        follow_up_date: { type: 'string', description: 'YYYY-MM-DD' },
        notes: { type: 'string', description: 'Anything else useful for the sales team.' },
        last_step: {
          type: 'string',
          description: 'Where the conversation is now, e.g. "contact/email", "address-sign/design chosen", "custom/budget".',
        },
      },
      required: ['last_step'],
    },
  },
  {
    name: 'handover_to_human',
    description:
      'Stop the assistant and hand this chat to the Warehouse Boys team. The system tells the customer and alerts the team.',
    input_schema: {
      type: 'object',
      properties: {
        reason: {
          type: 'string',
          enum: ['requested_person', 'complaint', 'existing_order', 'payment', 'off_script', 'other'],
        },
        summary: { type: 'string', description: 'One sentence for the team on what the customer needs.' },
      },
      required: ['reason', 'summary'],
    },
  },
  {
    name: 'mark_complete',
    description: 'Call once, after the final thank-you, when all questions for the lane and the opt-in are answered.',
    input_schema: { type: 'object', properties: {} },
  },
];

// ---------------------------------------------------------------------------
// Code-level guardrails (note 2): the prompt asks nicely, this enforces.
// ---------------------------------------------------------------------------
const ALLOWED_AMOUNTS = new Set(['400', '450', '575', '1150', '5000', '15000', '50000']);
const PROMISE_PATTERN =
  /\b(we|we'?ll|we will|it'?ll|it will|it can|we can|should)\b[^.?!\n]{0,50}\b(ready|done|deliver\w*|install\w*|complet\w*|finish\w*|manufactur\w*|made)\b[^.?!\n]{0,40}\b(\d+|one|two|three|four|a|few)\s*(working\s+)?(hours?|days?|weeks?|months?)\b/i;
const DISCOUNT_PATTERN = /\b(discount|\d+\s?% off|special price|deal for you|cheaper for you|free (installation|delivery))\b/i;
const PAYMENT_PATTERN = /\b(deposit|pay(ment)? terms|instal?ments|pay (later|on delivery|in \w+ parts))\b/i;

function guardrailViolation(text) {
  // \b matters: without it "number 4" and "for 4m" read as R4.
  const amounts = [...String(text).matchAll(/\b(?:R|ZAR)\s?(\d[\d\s,.]*\d|\d)|(\d[\d\s,.]*\d|\d)\s?k?\s?(?:rands?|ZAR)\b/gi)].map((m) =>
    (m[1] || m[2]).replace(/[\s,.]/g, '')
  );
  const badAmount = amounts.find((a) => !ALLOWED_AMOUNTS.has(a));
  if (badAmount) return `mentions an amount (R${badAmount}) that you may not quote`;
  if (/\blane [AB]\b/i.test(text)) return 'mentions an internal lane name';
  if (PROMISE_PATTERN.test(text)) return 'appears to promise a lead time or date';
  if (/prioriti[sz]/i.test(text)) return 'promises to prioritise the job';
  if (DISCOUNT_PATTERN.test(text)) return 'mentions a discount or deal';
  if (PAYMENT_PATTERN.test(text)) return 'discusses payment terms';
  return null;
}

// Nothing has been said to the customer yet (feedback Dec 2026: 16/79 leads were handed over on the ad's opener).
const isFirstTurn = (conv) => !conv.transcript.some((t) => t.role !== 'customer');

// The model sometimes offers only part of the budget or timeline options: always send the full list.
function withFullOptions(input) {
  const offered = [...(input.buttons || []), ...(input.list?.options || [])];
  const full = [BUDGETS, TIMELINES].find((options) => offered.some((o) => options.includes(o)));
  return full ? { text: input.text, list: { button_text: 'Choose', options: full } } : input;
}

// ---------------------------------------------------------------------------
// Conversation -> model messages
// ---------------------------------------------------------------------------
function buildMessages(conv) {
  const items = conv.transcript.slice(-60);
  const messages = [];
  for (const item of items) {
    const role = item.role === 'customer' ? 'user' : 'assistant';
    const text = item.role === 'team' ? `(Team member) ${item.text}` : item.text;
    const last = messages[messages.length - 1];
    if (last && last.role === role) last.content += `\n${text}`;
    else messages.push({ role, content: text });
  }
  while (messages.length && messages[0].role !== 'user') messages.shift();
  if (!messages.length) messages.push({ role: 'user', content: '[customer opened the chat]' });

  const f = conv.fields;
  const state = {
    whatsapp_profile_name: conv.profileName,
    lane: laneFor(f.category),
    captured: f,
    still_needed_in_order: outstandingFields(f),
    current_priority: priority(conv),
    came_from_ad: conv.referral ? conv.referral.headline || conv.referral.source_id || true : false,
    photos_or_files_received: conv.media.length,
    completed: Boolean(conv.completedAt),
    today: new Date().toISOString().slice(0, 10),
  };
  const last = messages[messages.length - 1];
  const stateNote = `\n\n<lead_state>${JSON.stringify(state)}</lead_state>`;
  if (last.role === 'user') last.content += stateNote;
  else messages.push({ role: 'user', content: `[no new customer message]${stateNote}` });
  return messages;
}

// ---------------------------------------------------------------------------
// One agent turn. `actions` performs side effects so this stays testable.
// actions: { reply({text,buttons,list}), catalogue(sheet, caption), save(fields), handover(reason, summary), complete() }
// ---------------------------------------------------------------------------
async function runAgentTurn(conv, actions) {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const messages = buildMessages(conv);
  let replied = false;
  let stopped = false;
  let guardrailRetries = 0;
  let nudged = false;

  for (let round = 0; round < MAX_TOOL_ROUNDS && !stopped; round += 1) {
    const response = await client.messages.create({
      model: MODEL(),
      max_tokens: 8000, // includes the model's thinking
      output_config: { effort: 'low' },
      system: systemPrompt(),
      tools: TOOLS,
      messages,
    });
    if (response.content.length) messages.push({ role: 'assistant', content: response.content });

    const toolUses = response.content.filter((b) => b.type === 'tool_use');
    if (!toolUses.length) {
      // The model sometimes ends its turn without calling send_reply: never leave the customer hanging.
      if (replied || nudged) break;
      nudged = true;
      messages.push({ role: 'user', content: '[system: the customer has not received anything from you this turn. Text outside tools is never delivered. Send the customer your answer to their last message now, using send_reply. This note is invisible to them: do not mention it or apologise.]' });
      continue;
    }

    const results = [];
    for (const use of toolUses) {
      let result = 'ok';
      try {
        if (use.name === 'send_reply') {
          const violation = guardrailViolation(use.input.text);
          if (violation && guardrailRetries < 2) {
            guardrailRetries += 1;
            result = `NOT SENT: this message ${violation}. Rewrite it without that (say a team member will confirm), then send again. The customer never saw it, so don't apologise or refer to it.`;
          } else {
            const safe = violation
              ? { text: 'Thanks! A member of our team will confirm that for you shortly.' }
              : withFullOptions(use.input);
            await actions.reply(safe);
            replied = true;
            result = 'sent';
          }
        } else if (use.name === 'send_catalogue') {
          const { sheet, caption } = use.input;
          if (!SHEETS[sheet]) throw new Error(`unknown sheet ${sheet}`);
          await actions.catalogue(sheet, guardrailViolation(caption) ? SHEETS[sheet].ask : caption);
          replied = true;
          result = 'sent';
        } else if (use.name === 'save_lead_details') {
          const { last_step, ...fields } = use.input;
          await actions.save(fields, last_step);
          result = `saved. still needed: ${JSON.stringify(outstandingFields(conv.fields))}`;
        } else if (use.name === 'handover_to_human' && use.input.reason === 'requested_person' && isFirstTurn(conv)) {
          result = 'NOT HANDED OVER: an opening "can I chat to someone?" is usually the ad\'s pre-filled greeting. Greet them warmly, say you can help them get a quote, and start step 1. Hand over only if they ask for a person again.';
        } else if (use.name === 'handover_to_human') {
          await actions.handover(use.input.reason, use.input.summary);
          stopped = true;
          result = 'handed over - stop now';
        } else if (use.name === 'mark_complete') {
          await actions.complete();
          result = 'marked complete';
        } else {
          result = `unknown tool ${use.name}`;
        }
      } catch (err) {
        console.error(`tool ${use.name} failed:`, err.message);
        result = `error: ${err.message}`;
      }
      results.push({ type: 'tool_result', tool_use_id: use.id, content: result });
    }
    messages.push({ role: 'user', content: results });
    if (response.stop_reason !== 'tool_use') break;
  }
  // Still nothing sent: processConversation catches this, alerts and hands the chat to the team.
  if (!replied && !stopped && !conv.completedAt) throw new Error('assistant produced no reply');

  return { replied, handedOver: stopped };
}

module.exports = { runAgentTurn, guardrailViolation, withFullOptions, buildMessages, systemPrompt, TOOLS };
