#!/usr/bin/env bash
# The rider app API (apps/rider): SMS sign-in for in-house riders, the duty switch, a new
# delivery from assignment to "Confirm delivered" with pay on delivery, "Can't deliver",
# history and account. Needs the seeded API with AUTH_EXPOSE_CODES=true and the fake Paystack
# (as in CI), psql and DATABASE_URL.
source "$(dirname "$0")/lib.sh"
restock
P="${FAKE_PAYSTACK_URL:-http://localhost:4010}"
MUSA_PHONE="08035521180"
sql "update riders set on_duty = false, on_duty_since = null where full_name = 'Musa Ibrahim'" >/dev/null
sql "delete from verification_codes where phone in ('+2348035521180', '+2348051132290')" >/dev/null
# Deliveries a stopped earlier run left with Musa.
sql "update deliveries set status = 'delivered', delivered_at = now() where rider_id = (select id from riders where full_name = 'Musa Ibrahim') and status in ('assigned', 'accepted', 'at_branch', 'picked_up', 'en_route')" >/dev/null

PRODUCTS=$(curl -sf "$B/products?limit=60")
variant() { echo "$PRODUCTS" | json "[p['variantId'] for p in d['items'] if p['slug']=='$1'][0]"; }
MUG=$(variant ceramic-mug); APPLE=$(variant green-apples)
GM=$(mktemp -p "$JARS")
call POST /admin/auth/sign-in "{\"email\":\"grace@sidiandsons.ng\",\"password\":\"SidiStaff2026!\"}" "$GM" >/dev/null
new_order() { # METHOD LINES -> order number (a Malali delivery, paid through the fake Paystack unless pay on delivery)
  local ph o ref
  ph=$(random_phone)
  o=$(curl -sf -X POST "$B/orders" -H 'content-type: application/json' \
    -d "{\"fulfillmentType\":\"delivery\",\"lines\":$2,\"paymentMethod\":\"$1\",\"customer\":{\"fullName\":\"Halima Rider-Test\",\"phone\":\"$ph\"},\"address\":{\"label\":\"Home\",\"fullName\":\"Halima Rider-Test\",\"phone\":\"$ph\",\"line1\":\"14 Isa Kaita Road\",\"area\":\"Malali\",\"city\":\"Kaduna\",\"state\":\"Kaduna\",\"landmark\":\"Opposite the mosque\",\"latitude\":10.574052,\"longitude\":7.43}}")
  ref=$(echo "$o" | json "d.get('paymentReference') or ''")
  [[ -n "$ref" ]] && curl -sf -X POST "$P/__control/$ref/succeed" >/dev/null
  echo "$o" | json "d['orderNumber']"
}
order_id() { sql "select id from orders where order_number = '$1'"; }
MUSA_ID=$(sql "select id from riders where full_name = 'Musa Ibrahim'")
pick_and_pack() { # ORDER_ID
  call POST "/admin/orders/$1/start-picking" "" "$GM" >/dev/null
  local o
  o=$(call GET "/admin/orders/$1" "" "$GM")
  for item in $(echo "$o" | json "' '.join(i['id'] for i in d['items'])"); do
    call POST "/admin/orders/$1/items/$item/pick" '{"picked":true}' "$GM" >/dev/null
  done
  call POST "/admin/orders/$1/packed" '{}' "$GM" >/dev/null
}

echo "--- Sign in"
RJ="$JARS/rider-musa"
check "no session: 401" "$(status_of GET /rider/home)" 401
check "unknown number refused" "$(status_of POST /rider/auth/start "{\"phone\":\"$(random_phone)\"}")" 401
sql "update riders set user_id = null where full_name = 'Sani Abdullahi'" >/dev/null
check "any rider staff registered can sign in (account made on first use)" "$(call POST /rider/auth/start '{"phone":"08051132290"}' | json "len(d['devCode'])")" 6
check "Sani's rider account" "$(sql "select u.role from riders r join users u on u.id = r.user_id where r.full_name = 'Sani Abdullahi'")" rider
sql "update riders set is_active = false where full_name = 'Kabiru Lawal'" >/dev/null
check "a rider staff removed can't" "$(status_of POST /rider/auth/start '{"phone":"07038841027"}')" 401
sql "update riders set is_active = true where full_name = 'Kabiru Lawal'" >/dev/null
CODE=$(call POST /rider/auth/start "{\"phone\":\"$MUSA_PHONE\"}" | json "d['devCode']")
check "code sent" "${#CODE}" 6
check "wrong code refused" "$(status_of POST /rider/auth/verify "{\"phone\":\"$MUSA_PHONE\",\"code\":\"000000\"}")" 400
H=$(call POST /rider/auth/verify "{\"phone\":\"$MUSA_PHONE\",\"code\":\"$CODE\"}" "$RJ")
check "verify and start: on duty" "$(echo "$H" | json "d['me']['name'], d['me']['onDuty'], d['me']['kindLabel']")" "Musa Ibrahim True [Dispatch company A] rider"
check "shopper session doesn't open the rider app" "$(status_of GET /rider/home "" "$(signin_ada)")" 401
check "rider session doesn't open the admin" "$(status_of GET /admin/me "" "$RJ")" 401
check "nothing assigned yet" "$(echo "$H" | json "d['incoming'], d['current']")" "None None"
BEFORE=$(echo "$H" | json "d['me']['stats']['collected']")

echo "--- New delivery, pay on delivery"
NUM=$(new_order pay_on_delivery "[{\"variantId\":\"$MUG\",\"quantity\":1},{\"variantId\":\"$APPLE\",\"quantity\":2}]")
ID=$(order_id "$NUM")
call POST "/admin/orders/$ID/start-picking" "" "$GM" >/dev/null
call POST "/admin/orders/$ID/assign-rider" "{\"riderId\":\"$MUSA_ID\"}" "$GM" >/dev/null
H=$(call GET /rider/home "" "$RJ")
check "New delivery screen: the incoming order" "$(echo "$H" | json "d['incoming']['orderNumber'], d['incoming']['stage']")" "$NUM assigned"
check "pickup at Malali, packing" "$(echo "$H" | json "d['incoming']['branch']['name'], d['incoming']['packingBadge']")" "Malali Packing, 5 min"
check "drop-off with landmark" "$(echo "$H" | json "d['incoming']['dropOff']['line'], '|', d['incoming']['dropOff']['landmark']")" "14 Isa Kaita Road, Malali | Opposite the mosque"
check "4.2km, about 15 minutes away" "$(echo "$H" | json "d['incoming']['distanceKm'], d['incoming']['awayLabel']")" "4.2 About 15 minutes away"
check "what's in the bags" "$(echo "$H" | json "[(l['name'], l['quantity']) for l in d['incoming']['lines']], d['incoming']['items']")" "[('Ceramic mug', 1), ('Green apples', 2)] 3"
check "Call the branch: the manager until the branch has a line" "$(echo "$H" | json "d['incoming']['branch']['phone']")" "$(sql "select coalesce(b.phone, (select u.phone from users u join user_branch_assignments a on a.user_id = u.id where a.branch_id = b.id and u.role = 'store_admin' and u.phone is not null limit 1)) from branches b where b.name = 'Malali'")"
check "collect on delivery" "$(echo "$H" | json "d['incoming']['payOnDelivery'], d['incoming']['collect'] > 0")" "True True"
D=$(call POST "/rider/deliveries/$ID/accept" "" "$RJ")
check "accepted: heading to the branch" "$(echo "$D" | json "d['stage']")" accepted
check "can't go off duty mid-delivery" "$(status_of POST /rider/duty '{"onDuty":false}' "$RJ")" 409
D=$(call POST "/rider/deliveries/$ID/at-branch" "" "$RJ")
check "at the branch" "$(echo "$D" | json "d['stage']")" at_branch
check "staff told Musa is waiting" "$(sql "select title from staff_alerts where type = 'rider_waiting' and order_id = '$ID'")" "Musa is waiting for $NUM"
check "can't start before it's packed" "$(status_of POST "/rider/deliveries/$ID/start" "" "$RJ")" 409
O=$(call GET "/admin/orders/$ID" "" "$GM")
for item in $(echo "$O" | json "' '.join(i['id'] for i in d['items'])"); do
  call POST "/admin/orders/$ID/items/$item/pick" '{"picked":true}' "$GM" >/dev/null
done
call POST "/admin/orders/$ID/packed" '{}' "$GM" >/dev/null
check "packed: ready to collect" "$(call GET "/rider/deliveries/$ID" "" "$RJ" | json "d['packed'], d['readyLabel']")" "True Packed and ready"
D=$(call POST "/rider/deliveries/$ID/start" "" "$RJ")
check "start delivery: on the way" "$(echo "$D" | json "d['stage']")" en_route
check "shopper sees it on the way" "$(sql "select status from orders where id = '$ID'")" dispatched
check "activity log has the rider's steps" "$(sql "select count(*) from audit_logs where action = 'order_activity' and entity_id = '$ID' and (details->>'text') in ('Musa Ibrahim accepted the delivery', 'Musa Ibrahim arrived at Malali branch', 'Handed to Musa Ibrahim')")" 3
COLLECT=$(echo "$D" | json "d['collect']")
check "pay on delivery needs a method" "$(status_of POST "/rider/deliveries/$ID/delivered" '{"handedTo":"customer"}' "$RJ")" 400
check "no cash: transfer or POS only" "$(status_of POST "/rider/deliveries/$ID/delivered" '{"method":"cash","handedTo":"customer"}' "$RJ")" 400
H=$(call POST "/rider/deliveries/$ID/delivered" '{"method":"transfer","handedTo":"customer"}' "$RJ")
check "delivered: back to waiting" "$(echo "$H" | json "d['current'], d['me']['stats']['delivered'] >= 1")" "None True"
check "added to what Musa collected today" "$(echo "$H" | json "d['me']['stats']['collected']")" "$((BEFORE + COLLECT))"
check "payment recorded as a transfer" "$(sql "select channel from payments where order_id = '$ID' and gateway = 'rider'")" bank_transfer
check "order delivered" "$(sql "select status from orders where id = '$ID'")" delivered
check "someone else's delivery: 404" "$(status_of GET "/rider/deliveries/$(order_id SS-1042)" "" "$RJ")" 404

echo "--- Can't deliver"
NUM=$(new_order card "[{\"variantId\":\"$MUG\",\"quantity\":1}]")
ID=$(order_id "$NUM")
pick_and_pack "$ID"
call POST "/admin/orders/$ID/assign-rider" "{\"riderId\":\"$MUSA_ID\"}" "$GM" >/dev/null
call POST "/rider/deliveries/$ID/accept" "" "$RJ" >/dev/null
check "already packed: no waiting alert" "$(call POST "/rider/deliveries/$ID/at-branch" "" "$RJ" >/dev/null; sql "select count(*) from staff_alerts where type = 'rider_waiting' and order_id = '$ID'")" 0
D=$(call POST "/rider/deliveries/$ID/start" "" "$RJ")
check "paid online: nothing to collect" "$(echo "$D" | json "d['payOnDelivery'], d['collect']")" "False 0"
D=$(call POST "/rider/deliveries/$ID/problem" '{"reason":"not_answering"}' "$RJ")
check "problem reported" "$(echo "$D" | json "d['stage']")" problem
check "branch alerted" "$(sql "select detail from staff_alerts where type = 'delivery_problem' and order_id = '$ID'")" "Halima is not answering"
H=$(call POST "/rider/deliveries/$ID/delivered" '{"handedTo":"someone_else"}' "$RJ")
check "delivered after all (handed to someone else)" "$(sql "select o.status, d.handed_to from orders o join deliveries d on d.order_id = o.id where o.id = '$ID'")" "delivered|someone_else"

echo "--- History and account"
HI=$(call GET /rider/history "" "$RJ")
check "today's history lists both" "$(echo "$HI" | json "d['delivered'] >= 2, d['rows'][0]['orderNumber']")" "True $NUM"
check "history: transfer collected" "$(echo "$HI" | json "d['collected'] >= $COLLECT, [r['amountLabel'].endswith('transfer') for r in d['rows'] if r['collected']][:1]")" "True [True]"
check "week range" "$(call GET "/rider/history?range=week" "" "$RJ" | json "d['range'], d['delivered'] >= 2")" "week True"
AC=$(call GET /rider/account "" "$RJ")
check "account: usual area and phones" "$(echo "$AC" | json "bool(d['usualArea']), d['me']['phone']")" "True 0803 552 1180"
check "account: dispatch company" "$(echo "$AC" | json "d['me']['kindLabel']")" "[Dispatch company A] rider"

echo "--- Sign out"
check "sign out" "$(status_of POST /rider/auth/sign-out "" "$RJ")" 200
check "off duty after signing out" "$(sql "select on_duty from riders where id = '$MUSA_ID'")" f
check "session closed" "$(status_of GET /rider/home "" "$RJ")" 401
# Leave Musa on duty as the seed has him, for the other suites.
sql "update riders set on_duty = true, on_duty_since = now() where id = '$MUSA_ID'" >/dev/null

echo "All $pass rider checks passed."
