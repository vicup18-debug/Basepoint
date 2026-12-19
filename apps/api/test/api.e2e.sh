#!/usr/bin/env bash
# Smoke test against a running, seeded API (see lib.sh). Checks the figures the Figma checkout
# shows, coupon rules, stock checks and order creation.
source "$(dirname "$0")/lib.sh"
restock

PRODUCTS=$(curl -sf "$B/products?limit=60")
variant() { echo "$PRODUCTS" | json "[p['variantId'] for p in d['items'] if p['slug']=='$1'][0]"; }
APPLE=$(variant green-apples); MUG=$(variant ceramic-mug); VEG=$(variant mixed-vegetables)
VIT=$(variant vitamin-d3-supplement); SPICE=$(variant ground-spice-mix)
LINES="[{\"variantId\":\"$APPLE\",\"quantity\":2},{\"variantId\":\"$MUG\",\"quantity\":1},{\"variantId\":\"$VEG\",\"quantity\":1},{\"variantId\":\"$VIT\",\"quantity\":1}]"
check "store products have no seller" "$(echo "$PRODUCTS" | json "all(p['seller'] is None for p in d['items'] if p['slug']=='ceramic-mug')")" True

Q=$(curl -sf -X POST "$B/checkout/quote" -H 'content-type: application/json' \
  -d "{\"fulfillmentType\":\"delivery\",\"lines\":$LINES,\"couponCode\":\"base10\",\"address\":{\"latitude\":10.574052,\"longitude\":7.43}}")
check "design cart subtotal ₦20,280" "$(echo "$Q" | json "d['subtotal']")" 2028000
check "BASE10 discount ₦2,028" "$(echo "$Q" | json "d['discount']")" 202800
check "4.2km by road from the nearest branch" "$(echo "$Q" | json "d['distanceKm']")" 4.2
check "sent to the nearest branch (Malali)" "$(echo "$Q" | json "d['branchName']")" Malali
check "delivery fee ₦1,200" "$(echo "$Q" | json "d['deliveryFee']")" 120000
check "total ₦19,452" "$(echo "$Q" | json "d['total']")" 1945200

ADA=$(signin_ada)
Q=$(call POST /checkout/quote "{\"fulfillmentType\":\"delivery\",\"lines\":$LINES,\"couponCode\":\"BASE10\",\"address\":{\"area\":\"Barnawa\",\"city\":\"Kaduna\"}}" "$ADA")
check "first-order coupon refused for a returning shopper" "$(echo "$Q" | json "d['couponError']")" first_order_only
check "area-based distance when no coordinates" "$(echo "$Q" | json "d['distanceKm'] is not None")" True
check "Barnawa address goes to Barnawa branch" "$(echo "$Q" | json "d['branchName']")" Barnawa
R=$(call POST /checkout/quote "{\"fulfillmentType\":\"delivery\",\"lines\":$LINES,\"address\":{\"area\":\"Maitama\",\"city\":\"Abuja\"}}")
check "no delivery to Abuja (pickup only)" "$(echo "$R" | json "d.get('code')")" outside_delivery_area

Q=$(curl -sf -X POST "$B/checkout/quote" -H 'content-type: application/json' \
  -d "{\"fulfillmentType\":\"pickup\",\"lines\":[{\"variantId\":\"$APPLE\",\"quantity\":1}],\"couponCode\":\"BASE10\"}")
check "coupon below ₦10,000 minimum not applied" "$(echo "$Q" | json "d['couponError']")" below_minimum
check "pickup has no delivery fee" "$(echo "$Q" | json "d['deliveryFee']")" 0

Q=$(curl -sf -X POST "$B/checkout/quote" -H 'content-type: application/json' \
  -d "{\"fulfillmentType\":\"pickup\",\"lines\":[{\"variantId\":\"$SPICE\",\"quantity\":1}]}")
check "out-of-stock line flagged" "$(echo "$Q" | json "d['lines'][0]['available']")" False

STATUS=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/orders" -H 'content-type: application/json' \
  -d "{\"fulfillmentType\":\"pickup\",\"lines\":[{\"variantId\":\"$SPICE\",\"quantity\":1}],\"paymentMethod\":\"card\",\"customer\":{\"fullName\":\"Test Shopper\",\"phone\":\"08095551234\"}}")
check "ordering an out-of-stock item is refused (409)" "$STATUS" 409

STATUS=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/orders" -H 'content-type: application/json' \
  -d "{\"fulfillmentType\":\"delivery\",\"lines\":[],\"paymentMethod\":\"cash\",\"customer\":{\"fullName\":\"X\",\"phone\":\"123\"}}")
check "invalid order body rejected (400)" "$STATUS" 400

PHONE="0809$(printf '%07d' $((RANDOM * 30 % 10000000)))"
O=$(curl -sf -X POST "$B/orders" -H 'content-type: application/json' \
  -d "{\"fulfillmentType\":\"delivery\",\"lines\":$LINES,\"couponCode\":\"BASE10\",\"paymentMethod\":\"bank_transfer\",\"customer\":{\"fullName\":\"Test Shopper\",\"phone\":\"$PHONE\"},\"address\":{\"label\":\"Home\",\"fullName\":\"Test Shopper\",\"phone\":\"$PHONE\",\"line1\":\"3 Ahmadu Bello Way\",\"area\":\"Kaduna Central\",\"city\":\"Kaduna\",\"state\":\"Kaduna\",\"isDefault\":true}}")
check "new shopper's order created and awaiting payment" "$(echo "$O" | json "d['status']")" pending_payment
check "order number follows SS-1042" "$(echo "$O" | json "int(d['orderNumber'].split('-')[1]) > 1042")" True
GUEST=$(signin_phone "$PHONE")
ACTIVE=$(call GET "/me/orders?tab=active" "" "$GUEST")
check "guest order shows once they sign in with that number" "$(echo "$ACTIVE" | json "d['orders'][0]['orderNumber']")" "$(echo "$O" | json "d['orderNumber']")"
check "unpaid order counts as active" "$(call GET /me/active-order "" "$GUEST" | json "d['activeCount']")" 1

HOME_FEED=$(call GET /home "" "$ADA")
check "Buy again uses the delivered order" "$(echo "$HOME_FEED" | json "sorted(p['name'] for p in d['sections'][0]['products'])")" \
  "['Green apples', 'Ground spice mix', 'Household bleach', 'Mixed vegetables', 'Vitamin D3 supplement']"

echo "All $pass checks passed."
