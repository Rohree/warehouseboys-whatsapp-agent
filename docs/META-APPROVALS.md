# Meta setup and approvals for the Warehouse Boys WhatsApp agent

Checked against Meta's developer docs, December 2026. Run `bash scripts/check-meta-setup.sh`
first: it answers most of the "which case are we in?" questions below without changing anything.

## 1. Is an AI agent allowed on WhatsApp?

Yes, for this use case. Since 15 January 2026 the WhatsApp Business Solution Terms bar
*AI providers* from using the API when a general-purpose assistant is the main thing being offered
(ChatGPT-style bots). A business using AI to qualify its own customers' enquiries is not in that
category. Keep it that way: the system prompt refuses off-topic requests (rule 8).

## 2. Do we need App Review / Tech Provider?

It depends on **who owns the Meta app vs who owns the WhatsApp Business Account (WABA)**:

| Setup | What Meta requires |
|---|---|
| App and WABA both in **Warehouse Boys' business portfolio** (you work as admin/developer inside it) | Direct developer. **No App Review, no Advanced access, no Tech Provider.** Standard access is enough. |
| App in **your** portfolio, WABA in Warehouse Boys' | You are a Tech Provider: your business must be **verified**, then the app needs **App Review for Advanced access** to `whatsapp_business_messaging` and `whatsapp_business_management`, plus access verification. Without it, calls on a WABA you don't own fail with error 200. |

The check script prints the WABA owner and the app's owning business. If they match, you're in row 1
and nothing here is waiting on Meta review. That is the main reason this build moved off Meta
Business Agent: the hosted agent was stuck behind the Tech Provider access-verification review.

## 3. The WhatsApp Business app question (review note 1) - decide this before go-live

Warehouse Boys' sales team quotes and follows up from the **WhatsApp Business app** on this number.
A number can only be on the Cloud API *and* the Business app at the same time through **Coexistence**:

- Onboarding is done through **Embedded Signup by a Solution Partner or Tech Provider**. A business
  can't currently onboard its own number through an app it owns (the Embedded Signup business picker
  disables the portfolio that owns the app). So either Rory becomes a Tech Provider (section 2, row 2),
  or Warehouse Boys onboards through a BSP that supports Coexistence (e.g. 360dialog).
- Business app needs to be version 2.24.17+, and its contacts/history must be synced within 24h.
- Team replies from the app arrive at our webhook as `smb_message_echoes`. **This code already
  handles them**: a team reply puts the chat in human mode and the agent goes quiet.
- What changes in the app after Coexistence: group chats aren't synced, broadcast lists become
  read-only, disappearing and view-once messages and live location aren't supported, and the
  WhatsApp for Windows companion isn't supported. 1:1 chats, quick replies, labels and catalog stay
  as they are in the app (they just aren't available to the API), so the team can keep quoting and
  sending PDFs from the app.
- **Turn off the app's greeting and away messages** once the agent is live, or customers get both.
- The app must be opened regularly (Meta disconnects after ~14 days of primary-device inactivity).
- Throughput is fixed at 20 messages/sec (far above Warehouse Boys' volume).
- **Rollback (note 1):** in the WhatsApp Business app, Settings > Account > Business Platform >
  Disconnect. The number carries on in the app as before. Takes minutes.

### How to connect Warehouse Boys with Coexistence (built into this repo)

Prerequisites (one-time, in **your** Tech Provider app, i.e. the app owned by your business portfolio,
not Warehouse Boys'):
1. App Dashboard > Facebook Login for Business > Configurations > create one from the
   **WhatsApp Embedded Signup** template. Copy its ID to `META_ES_CONFIG_ID`; app ID to `META_APP_ID`.
2. App settings: add the Netlify site domain to App Domains and to the JS SDK allowed domains
   (Facebook Login for Business > Settings > "Allowed Domains for the JavaScript SDK"), HTTPS only.
3. Set `ONBOARDING_KEY` to a long random string, `META_APP_SECRET`, deploy.
4. Subscribe the app to `messages`, `smb_message_echoes`, `history`, `smb_app_state_sync`,
   `account_update`.

Then send Warehouse Boys `https://<site>/onboard.html?k=<ONBOARDING_KEY>`. Someone with the phone
and the Facebook login opens it, clicks **Connect WhatsApp**, chooses to connect the existing
WhatsApp Business app, and approves it on the phone. The page then calls `es-complete`, which:
- exchanges the code for a business token,
- subscribes the app to their WABA,
- starts the contacts sync and then the history sync (each can run only once, and must happen
  within 24h of onboarding, otherwise they must disconnect and redo it),
- does **not** call `/register` (Meta's docs: the number is already registered on the app).

The business token and IDs are saved in Netlify Blobs. Read them with
`netlify blobs:get wa-onboarding latest`, then set `META_SYSTEM_USER_ACCESS_TOKEN`,
`WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_BUSINESS_ACCOUNT_ID` from it and redeploy.

`is_on_biz_app` in the check script tells you whether the number is currently in Coexistence.
If it's `false`/missing and the number is registered on the Cloud API, the Business app is **not**
working on that number today, which contradicts what note 1 asks us to confirm in writing.

Webhook fields to subscribe (App Dashboard > WhatsApp > Configuration):
`messages` always; with Coexistence also `smb_message_echoes`, `history`, `smb_app_state_sync`,
`account_update`.

## 4. Things Warehouse Boys' admin must do in Meta (no review queue, just setup)

1. **Payment method on the WABA** (WhatsApp Manager). Since 1 Oct 2026, service messages are free
   only for the first 1,000 per number per month; without a payment method, messages past the free
   tier are not delivered.
2. **Business verification** of Warehouse Boys' portfolio (raises messaging limits, and is needed for
   a Tech Provider setup). Note: Classic Business Verification isn't available for Coexistence
   numbers; Meta handles verification differently there.
3. **Display name** approved (check script: `name_status`).
4. App switched to **Live** mode with a privacy policy URL, and the system-user token assigned to
   the WABA with both WhatsApp permissions.
5. Copy the **App secret** into `META_APP_SECRET` so webhooks are signature-checked.

## 5. Message templates (only needed outside the 24h window)

Free-form replies (everything the agent sends) are only allowed within 24h of the customer's last
message. The code works inside that rule: the drop-off reminder (note 7) goes out ~20-23h after the
last message, not at 24h. Anything later (e.g. the follow-up day in note 10) is either:
- sent by the team from the WhatsApp Business app (no window applies to app messages), or
- a Meta-approved **utility template** (create in WhatsApp Manager, approval usually minutes-hours).
  `sendTemplate()` in `lib/whatsapp.js` is ready for it.

## 6. Costs to put in the quote (note 9)

- **WhatsApp (Meta):** first 1,000 service messages per number per month free; after that charged
  at the published South Africa rate (check WhatsApp Manager rate card). Chats that start from a
  click-to-WhatsApp ad on mobile are free for up to 7 days. App-sent messages (Business app) are free.
- **AI (Anthropic):** billed per token to the Anthropic account whose key is in `ANTHROPIC_API_KEY`.
  Haiku keeps a full qualifying conversation to a few cents.
- For comparison, Meta's own Business Agent bills $2 per million tokens, ~4-5 US cents *per message*,
  with no free tier.

## 7. POPIA note (note 9)

Customer messages are processed by Meta (WhatsApp), Netlify (state + files, Blobs), Anthropic (the
model) and ClickUp (leads). List all four as sub-operators in the operator agreement, with where each
stores data.

## Meta Business Agent (parked)

If the hosted agent is ever wanted instead: eligibility is per number via
`GET https://api.facebook.com/{phone_number_id}/agent_eligibility` (header `X-API-Version: 2.0.0`);
Meta publishes no country list. It's closed to finance, government, health, alcohol, gambling, OTC
drugs and matrimony. `meta-agent/SETUP.md` still has the registration steps.
