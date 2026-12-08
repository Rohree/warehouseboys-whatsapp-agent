#!/usr/bin/env bash
# Read-only checks against Meta's Graph API using the values in .env. Changes nothing.
#   bash scripts/check-meta-setup.sh
set -a; . "$(dirname "$0")/../.env"; set +a
V=${GRAPH_API_VERSION:-v23.0}
T="Authorization: Bearer $META_SYSTEM_USER_ACCESS_TOKEN"
WABA=${WHATSAPP_BUSINESS_ACCOUNT_ID:-109113721786072}
echo "== Phone number (is_on_biz_app=true means coexistence with the WhatsApp Business app)"
curl -s "https://graph.facebook.com/$V/$WHATSAPP_PHONE_NUMBER_ID?fields=display_phone_number,verified_name,name_status,platform_type,is_on_biz_app,quality_rating,messaging_limit_tier,throughput" -H "$T"; echo
echo "== WhatsApp Business Account (owner = whose business portfolio owns it)"
curl -s "https://graph.facebook.com/$V/$WABA?fields=name,owner_business_info,on_behalf_of_business_info,account_review_status,business_verification_status" -H "$T"; echo
echo "== Apps subscribed to the WABA's webhooks"
curl -s "https://graph.facebook.com/$V/$WABA/subscribed_apps" -H "$T"; echo
echo "== Token: which app it belongs to, and its scopes"
curl -s "https://graph.facebook.com/$V/debug_token?input_token=$META_SYSTEM_USER_ACCESS_TOKEN" -H "$T"; echo
echo "== App: which business owns it (compare with the WABA owner above)"
APP=$(curl -s "https://graph.facebook.com/$V/debug_token?input_token=$META_SYSTEM_USER_ACCESS_TOKEN" -H "$T" | sed -n 's/.*"app_id":"\([0-9]*\)".*/\1/p')
curl -s "https://graph.facebook.com/$V/$APP?fields=name,business" -H "$T"; echo
echo "== Meta Business Agent eligibility (only matters if you ever go back to Meta's hosted agent)"
curl -s "https://api.facebook.com/$WHATSAPP_PHONE_NUMBER_ID/agent_eligibility" -H "$T" -H "X-API-Version: 2.0.0"; echo
