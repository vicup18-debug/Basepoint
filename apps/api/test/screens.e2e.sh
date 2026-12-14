#!/usr/bin/env bash
# The API behind the shopper screens: sign in (code, password, reset), account, addresses, saved items,
# orders (tabs, tracking, reorder, cancel with refund), staff status updates, product pages, search and pickup.
# Needs: the seeded API with AUTH_EXPOSE_CODES=true and the fake Paystack (as in CI), psql and DATABASE_URL,
# SEED_STAFF_PASSWORD (the seed's store manager) and API_LOG (the API's log file, for the reset email).
source "$(dirname "$0")/lib.sh"
restock
P="${FAKE_PAYSTACK_URL:-http://localhost:4010}"
STAFF_EMAIL="${SEED_STAFF_EMAIL:-manager@sidiandsons.example}"
STAFF_PASSWORD="${SEED_STAFF_PASSWORD:?set SEED_STAFF_PASSWORD (and seed with it)}"
API_LOG="${API_LOG:?set API_LOG to the API log file}"

PRODUCTS=$(curl -sf "$B/products?limit=60")
variant() { echo "$PRODUCTS" | json "[p['variantId'] for p in d['items'] if p['slug']=='$1'][0]"; }
product_id() { echo "$PRODUCTS" | json "[p['id'] for p in d['items'] if p['slug']=='$1'][0]"; }
MUG=$(variant ceramic-mug); APPLE=$(variant green-apples)

echo "--- Sign in"
PHONE=$(random_phone)
S=$(call POST /auth/start "{\"identifier\":\"$PHONE\"}")
check "unknown number goes to Create your account" "$(echo "$S" | json "d['next']")" create_account
check "number shown as the design writes it" "$(echo "$S" | json "d['displayPhone'][:5]")" "0809 "
NUM=$(echo "$S" | json "d['phone']")
S=$(call POST /auth/sign-up "{\"phone\":\"$NUM\",\"fullName\":\"Chidi Eze\",\"email\":\"chidi.$RANDOM$RANDOM@example.com\",\"marketingOptIn\":true}")
check "sign-up texts a code" "$(echo "$S" | json "d['next']")" code
CODE=$(echo "$S" | json "d['devCode']")
check "wrong code refused" "$(status_of POST /auth/verify "{\"phone\":\"$NUM\",\"code\":\"000000\"}")" 400
NEW="$JARS/new"
R=$(call POST /auth/verify "{\"phone\":\"$NUM\",\"code\":\"$CODE\"}" "$NEW")
check "right code signs in" "$(echo "$R" | json "d['shopper']['firstName']")" Chidi
check "code can't be used twice" "$(status_of POST /auth/verify "{\"phone\":\"$NUM\",\"code\":\"$CODE\"}")" 400
check "session cookie works" "$(call GET /me "" "$NEW" | json "d['shopper']['phoneVerified']")" True
check "new shopper gets the first-order offer" "$(call GET /me "" "$NEW" | json "d['shopper']['isNewCustomer']")" True

S=$(call POST /auth/start '{"identifier":"ada.okafor@gmail.com"}')
check "known email asks for the password" "$(echo "$S" | json "d['next']") $(echo "$S" | json "d['firstName']")" "password Ada"
check "wrong password refused" "$(status_of POST /auth/password '{"email":"ada.okafor@gmail.com","password":"nope"}')" 401
ADA=$(signin_ada)
check "password signs in" "$(call GET /me "" "$ADA" | json "d['shopper']['fullName']")" "Ada Okafor"
S=$(call POST /auth/start '{"identifier":"0803 123 4567"}')
check "known number gets a code" "$(echo "$S" | json "d['next']")" code

check "reset link request always answers ok" "$(call POST /auth/forgot '{"email":"nobody@example.com"}' | json "d['ok']")" True
call POST /auth/forgot "{\"email\":\"$(call GET /me "" "$NEW" | json "d['shopper']['email']")\"}" >/dev/null
sleep 1
TOKEN=$(grep -o 'reset-password?token=[A-Za-z0-9_-]*' "$API_LOG" | tail -1 | cut -d= -f2)
check "reset email written to the log" "$([[ ${#TOKEN} -gt 20 ]] && echo yes)" yes
RESET="$JARS/reset"
R=$(call POST /auth/reset "{\"token\":\"$TOKEN\",\"password\":\"NewPassw0rd!\"}" "$RESET")
check "reset sets the password and signs in" "$(echo "$R" | json "d['shopper']['hasPassword']")" True
check "old session signed out after reset" "$(call GET /me "" "$NEW" | json "d['shopper']")" None
check "reset link works once" "$(status_of POST /auth/reset "{\"token\":\"$TOKEN\",\"password\":\"Another1!\"}")" 400
NEW=$RESET
check "sign out ends the session" "$(call POST /auth/sign-out "" "$RESET" >/dev/null; call GET /me "" "$RESET" | json "d['shopper']")" None
NEW=$(signin_phone "$PHONE")

echo "--- Account"
A=$(call GET /me/account "" "$ADA")
check "account counts (saved items, addresses)" "$(echo "$A" | json "d['counts']['savedItems'], d['counts']['addresses']")" "7 2"
check "saved Visa from the design" "$(echo "$A" | json "d['cards'][0]['brand'], d['cards'][0]['last4']")" "visa 4417"
check "signed-out account refused" "$(status_of GET /me/account)" 401
R=$(call PATCH /me/profile '{"fullName":"Chidi Okeke Eze","email":"chidi.new.'$RANDOM'@example.com"}' "$NEW")
check "profile saved" "$(echo "$R" | json "d['shopper']['fullName']")" "Chidi Okeke Eze"
check "email already used by someone else refused" \
  "$(status_of PATCH /me/profile '{"fullName":"Chidi","email":"ada.okafor@gmail.com"}' "$NEW")" 409
R=$(call PATCH /me/notifications '{"deals":false,"whatsapp":false}' "$NEW")
check "notification switches saved" "$(echo "$R" | json "d['deals'], d['whatsapp'], d['sms']")" "False False True"
check "password change needs the current one" \
  "$(status_of POST /me/password '{"currentPassword":"wrong","newPassword":"Brandnew1!"}' "$NEW")" 400
check "password changed" "$(call POST /me/password '{"currentPassword":"NewPassw0rd!","newPassword":"Brandnew1!"}' "$NEW" | json "d['ok']")" True

ADDR='{"label":"Home","fullName":"Chidi Eze","phone":"08091112222","line1":"3 Ahmadu Bello Way","area":"Kaduna Central","city":"Kaduna","state":"Kaduna","isDefault":true}'
A1=$(call POST /me/addresses "$ADDR" "$NEW" | json "d['id']")
A2=$(call POST /me/addresses '{"label":"Other","name":"Mum'"'"'s place","fullName":"Mrs Eze","phone":"08093334444","line1":"8 Kachia Road","area":"Barnawa","city":"Kaduna","state":"Kaduna"}' "$NEW" | json "d['id']")
L=$(call GET /me/addresses "" "$NEW")
check "two addresses, default first" "$(echo "$L" | json "len(d), d[0]['id'] == '$A1', d[0]['isDefault']")" "2 True True"
call POST "/me/addresses/$A2/default" "" "$NEW" >/dev/null
check "set as default moves the default" "$(call GET /me/addresses "" "$NEW" | json "[a['isDefault'] for a in d if a['id']=='$A2'][0]")" True
R=$(call PUT "/me/addresses/$A1" '{"label":"Work","fullName":"Chidi Eze","phone":"08091112222","line1":"5 Ahmadu Bello Way","area":"Kaduna Central","city":"Kaduna","state":"Kaduna","landmark":"Opposite the park"}' "$NEW")
check "edit address" "$(echo "$R" | json "d['line1'], d['label'], d['landmark']")" "5 Ahmadu Bello Way Work Opposite the park"
check "someone else's address can't be edited" "$(status_of PUT "/me/addresses/$A1" "$ADDR" "$ADA")" 404
call DELETE "/me/addresses/$A1" "" "$NEW" >/dev/null
check "delete address" "$(call GET /me/addresses "" "$NEW" | json "len(d)")" 1

OJ=$(product_id fresh-orange-juice); TRAIL=$(product_id trail-mix)
call PUT "/me/saved/$OJ" "" "$NEW" >/dev/null
check "merge saved items from this device" "$(call POST /me/saved/merge "{\"productIds\":[\"$TRAIL\",\"$OJ\"]}" "$NEW" | json "len(d)")" 2
call DELETE "/me/saved/$OJ" "" "$NEW" >/dev/null
check "un-save" "$(call GET /me/saved "" "$NEW" | json "[p['slug'] for p in d]")" "['trail-mix']"

echo "--- Orders"
O=$(call GET "/me/orders?tab=active" "" "$ADA")
check "Active tab: SS-1043 being prepared, SS-1042 on the way" \
  "$(echo "$O" | json "[(o['orderNumber'], o['statusLabel']) for o in d['orders']]")" \
  "[('SS-1043', 'Being prepared'), ('SS-1042', 'On the way')]"
check "+1 product beyond the three thumbnails" "$(echo "$O" | json "d['orders'][0]['productCount'] - len(d['orders'][0]['thumbnails'])")" 1
D=$(call GET "/me/orders?tab=delivered" "" "$ADA")
check "Delivered tab includes a collected pickup" "$(echo "$D" | json "'Collected' in [o['statusLabel'] for o in d['orders']]")" True
T=$(call GET /me/orders/SS-1042 "" "$ADA")
check "tracking: rider Chinedu (Riders frame)" "$(echo "$T" | json "d['rider']['name']")" Chinedu
check "tracking: five steps done or current" "$(echo "$T" | json "[s['state'] for s in d['steps']]")" \
  "['done', 'done', 'done', 'done', 'current', 'upcoming']"
check "tracking: paid by bank transfer" "$(echo "$T" | json "d['paymentLabel']")" "Paid by bank transfer"
check "tracking: rider has it, so no cancel" "$(echo "$T" | json "d['canCancel']")" False
check "another shopper's order is hidden" "$(status_of GET /me/orders/SS-1042 "" "$NEW")" 404
R=$(call POST /me/orders/SS-1042/reorder "" "$ADA")
check "reorder returns cart lines" "$(echo "$R" | json "len(d['lines']) > 0")" True

# A paid order the shopper cancels: refunded through Paystack, stock put back.
STOCK_BEFORE=$(sql "select quantity_available from inventory i join branches b on b.id = i.branch_id where i.product_variant_id = '$MUG' order by b.name limit 1")
ORD=$(call POST /orders "{\"fulfillmentType\":\"pickup\",\"lines\":[{\"variantId\":\"$MUG\",\"quantity\":2}],\"paymentMethod\":\"card\",\"customer\":{\"fullName\":\"Chidi Eze\",\"phone\":\"$PHONE\"}}" "$NEW")
ON=$(echo "$ORD" | json "d['orderNumber']"); REF=$(echo "$ORD" | json "d['paymentReference']")
curl -sf -X POST "$P/__control/$REF/succeed" >/dev/null
check "paid order shows Being prepared" "$(call GET "/me/orders/$ON" "" "$NEW" | json "d['statusLabel'], d['canCancel']")" "Being prepared True"
check "paid by card shows the card" "$(call GET "/me/orders/$ON" "" "$NEW" | json "d['paidWith'] is not None")" True
C=$(call POST "/me/orders/$ON/cancel" "" "$NEW")
check "cancelled" "$(echo "$C" | json "d['status']")" cancelled
check "refund sent to Paystack" "$(curl -sf "$P/__control/$REF" | json "d.get('refundedAmount')")" "$(echo "$ORD" | json "d['total']")"
check "payment marked refunded" "$(sql "select status from payments where gateway_reference = '$REF'")" refunded
check "Cancelled tab" "$(call GET "/me/orders?tab=cancelled" "" "$NEW" | json "d['orders'][0]['orderNumber']")" "$ON"
check "can't cancel twice" "$(status_of POST "/me/orders/$ON/cancel" "" "$NEW")" 409

echo "--- Staff moves an order along"
STAFF="$JARS/staff"
call POST /auth/password "{\"email\":\"$STAFF_EMAIL\",\"password\":\"$STAFF_PASSWORD\"}" "$STAFF" >/dev/null
check "shoppers can't move orders" "$(status_of POST /staff/orders/SS-1043/status '{"status":"packed"}' "$ADA")" 403
ORD=$(call POST /orders "{\"fulfillmentType\":\"delivery\",\"lines\":[{\"variantId\":\"$APPLE\",\"quantity\":1}],\"paymentMethod\":\"bank_transfer\",\"customer\":{\"fullName\":\"Chidi Eze\",\"phone\":\"$PHONE\"},\"addressId\":\"$A2\"}" "$NEW")
ON=$(echo "$ORD" | json "d['orderNumber']"); REF=$(echo "$ORD" | json "d['paymentReference']")
curl -sf -X POST "$P/__control/$REF/succeed" >/dev/null
check "can't skip packing" "$(status_of POST "/staff/orders/$ON/status" '{"status":"delivered"}' "$STAFF")" 400
check "packed" "$(call POST "/staff/orders/$ON/status" '{"status":"packed"}' "$STAFF" | json "d['statusLabel']")" Packed
check "dispatched with a rider" "$(call POST "/staff/orders/$ON/status" '{"status":"dispatched"}' "$STAFF" | json "d['statusLabel'], d['rider'] is not None")" "On the way True"
check "shopper can't cancel once dispatched" "$(status_of POST "/me/orders/$ON/cancel" "" "$NEW")" 409
call POST "/staff/orders/$ON/status" '{"status":"delivered"}' "$STAFF" >/dev/null
T=$(call GET "/me/orders/$ON" "" "$NEW")
check "delivered, every step timed" "$(echo "$T" | json "d['statusLabel'], all(s['at'] for s in d['steps'])")" "Delivered True"
check "status updates queued for SMS" \
  "$(sql "select count(distinct event_type) >= 3 from notifications n join orders o on o.id = n.order_id where o.order_number = '$ON'")" t

echo "--- Catalogue, search and pickup"
PD=$(curl -sf "$B/products/fresh-beef-cuts")
check "product page: pack sizes in order" "$(echo "$PD" | json "[v['optionValue'] for v in d['variants']]")" "['500g', '1kg', '2kg']"
check "product page: gallery and specs" "$(echo "$PD" | json "len(d['images']), d['boxLabel'], d['isPerishable']")" "4 In the pack True"
check "product page: related products" "$(echo "$PD" | json "len(d['related'])")" 6
check "unknown product 404" "$(status_of GET /products/no-such-thing)" 404
M=$(curl -sf "$B/categories/menu")
check "category menu: Home and kitchen groups" \
  "$(echo "$M" | json "[g['name'] for m in d if m['slug']=='home-and-kitchen' for g in m['groups']]")" \
  "['Kitchen', 'Home', 'Cleaning and laundry']"
S=$(curl -sf "$B/products?q=fresh&limit=20")
check "search facets: Fresh food (5)" "$(echo "$S" | json "[(f['label'], f['count']) for f in d['facets']['categories']][0]")" "('Fresh food', 5)"
S2=$(curl -sf "$B/products?q=fresh&chip=fresh-food&limit=20")
check "category chip narrows, counts stay" "$(echo "$S2" | json "d['total'], len(d['facets']['categories'])")" "5 3"
G=$(curl -sf "$B/search/suggest?q=veg")
check "suggestions while typing" "$(echo "$G" | json "d['suggestions'][0]['term'].startswith('veg'), len(d['products']) > 0")" "True True"
check "popular searches" "$(curl -sf "$B/search/popular" | json "d[:2]")" "['Rice', 'Cooking oil']"
B1=$(call GET /checkout/pickup-branches "" "$ADA")
check "pickup branches nearest first, closest marked" "$(echo "$B1" | json "d[0]['closest'], d[0]['distanceKm'] <= d[1]['distanceKm']")" "True True"
echo "All $pass screen checks passed."
