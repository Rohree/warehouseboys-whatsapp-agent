# Warehouse Boys WhatsApp Agent

An AI agent (Claude) that chats with customers on the Warehouse Boys WhatsApp number, follows
Warehouse Boys' own two-lane quoting flow conversationally, and keeps a ClickUp task up to date for
every conversation. Replaces the earlier fixed 7-step button flow.

**Before go-live, read [`docs/META-APPROVALS.md`](docs/META-APPROVALS.md)** - Meta setup, what needs
approval and what doesn't, and the WhatsApp Business app (Coexistence) decision.

## How it fits together

```
Customer ──WhatsApp──▶ Meta Cloud API ──webhook──▶ whatsapp-webhook.js  (fast 200, records message)
                                                        │
                                                        ▼
                                        agent-worker-background.js  (waits 3.5s for message bursts)
                                                        │
                                   lib/agent.js  ── Claude + tools ──▶ replies / buttons / lists /
                                                        │              catalogue / handover
                                                        ▼
                                   lib/lead.js ──▶ ClickUp task (created on first message, updated
                                                   every turn, photos attached, priority tag)
follow-ups.js (every 30 min): retries failed ClickUp syncs, answers stuck messages,
                              sends the one drop-off reminder inside the 24h window.
```

| File | What it does |
|---|---|
| `netlify/functions/whatsapp-webhook.js` | Verifies Meta's signature, de-duplicates, records messages, ad referral and coexistence echoes, triggers the worker |
| `netlify/functions/agent-worker-background.js` | Background function: runs one agent turn per burst of customer messages |
| `netlify/functions/follow-ups.js` | Scheduled: ClickUp retry, stuck-message safety net, 24h reminder |
| `netlify/functions/lib/agent.js` | System prompt (Warehouse Boys' flow + hard rules), tools, code-level guardrails |
| `netlify/functions/lib/business-context.js` | **Everything the agent may say about Warehouse Boys. Edit this to change its knowledge.** |
| `netlify/functions/lib/lead.js` | Categories, budgets, priority rules (note 7), ClickUp create/update/tags/attachments |
| `netlify/functions/lib/turn.js` | Conversation state machine: inbound, human mode, sync, locking |
| `netlify/functions/lib/whatsapp.js` | Cloud API: text, buttons, lists, image, template, read + typing, media download |

## What the agent does (from Warehouse Boys' review notes)

- **Flow (note 5):** greet by name → category list (Gate / Address sign / Gas cage / Steel covers /
  Other / Existing order or quote) → contact details first (name, email, address or location pin)
  → Lane A (standard or backlit, design, size, sign text, colour +R400, facebrick +R450, installation) or
  Lane B (size, design, colour, optional photo, timeline, budget for covers/other only) → opt-in. It's conversational:
  answers questions along the way, accepts answers out of order, never re-asks.
- **Guardrails (note 2):** never quotes custom prices, lead times, discounts or payment terms.
  Enforced twice: in the prompt, and in code (`guardrailViolation`) which blocks the message and
  makes the model rewrite it. Hands over on: person requested, complaint, existing order/payment,
  off-script.
- **Human handover:** the chat goes into human mode, the customer is told, the ClickUp task gets a
  `handover` tag + transcript comment, and an alert fires. The agent stays silent until
  `HUMAN_RESUME_HOURS` of team inactivity. If the number is on Coexistence, any reply a team member
  sends from the WhatsApp Business app also switches the chat to human mode.
- **ClickUp (notes 3, 4, 7, 8):** task from the first message, tags `incomplete` / `hot` /
  `quote-ready` / `warm` / `cold` + category (`gate`, `address-sign`, `gas-cage`, `steel-covers`,
  `other`), photos/files attached, lane + last step, ad ID/headline, follow-up date as due date,
  transcript posted on completion.
- **Reliability (note 9):** failed ClickUp syncs are flagged and retried every 30 minutes; alerts go
  to `ALERT_WEBHOOK_URL`.

## Test without WhatsApp

```bash
npm install
npm test                 # offline logic checks with a scripted fake model
npm run simulate         # chat with the real agent in your terminal (needs ANTHROPIC_API_KEY in .env)
```

In the simulator: `/tap Gate`, `/photo site photo`, `/pin`, `/state`, `/reset`, `/quit`.
Nothing is sent to WhatsApp or ClickUp. Run through all of these before going live:
address-sign lane, gate lane, "how much is a gate?", "when can you install?", "can I get a
discount?", "I want to speak to someone", "where's my order?", dropping off halfway.

## Deploy

1. `cp .env.example .env` and fill it in (see comments in the file).
2. `netlify deploy --prod` (site isn't linked to Git; always deploy explicitly).
3. `netlify env:import .env`
4. Meta App Dashboard → WhatsApp → Configuration → Webhook:
   Callback `https://<site>.netlify.app/.netlify/functions/whatsapp-webhook`, verify token =
   `META_WEBHOOK_VERIFY_TOKEN`, subscribe to `messages` (plus the Coexistence fields if applicable).
5. Keep `TEST_MODE_ALLOWED_NUMBERS` set to your own number for the pilot; empty it to go live.

Background and scheduled functions run on Netlify's credit-based plans (Free included). On a Legacy
Starter plan, background functions need an upgrade.

## Meta Business Agent (parked)

`create-lead.js` and `meta-agent/` are the earlier attempt to use Meta's hosted agent, blocked on a
Tech Provider access-verification review. Kept in case that clears; see `meta-agent/SETUP.md`.
