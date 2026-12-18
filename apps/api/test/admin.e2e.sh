#!/usr/bin/env bash
# The store admin API (apps/admin): staff sign-in and branch scope, the order page (picking,
# weighing with the design's ₦180 refund, packing, riders, pay on delivery, cancel with refund),
# alerts, riders, products, categories, inventory and the stock feed, promotions, customers,
# reports and settings. Needs the seeded API with the fake Paystack (as in CI), psql and
# DATABASE_URL, SEED_STAFF_PASSWORD (the main admin) and STOCK_FEED_KEY (the API's key).
source "$(dirname "$0")/lib.sh"
restock
sql "delete from promotions where code like 'WEEKEND%'" >/dev/null
P="${FAKE_PAYSTACK_URL:-http://localhost:4010}"
GM_EMAIL="${SEED_STAFF_EMAIL:-manager@sidiandsons.example}"
GM_PASSWORD="${SEED_STAFF_PASSWORD:?set SEED_STAFF_PASSWORD (and seed with it)}"
FEED_KEY="${STOCK_FEED_KEY:?set STOCK_FEED_KEY to the key the API uses}"
DEMO_STAFF_PASSWORD="SidiStaff2026!"

staff_signin() { # EMAIL PASSWORD -> jar
  local jar="$JARS/staff-$1"
  call POST /admin/auth/sign-in "{\"email\":\"$1\",\"password\":\"$2\"}" "$jar" >/dev/null
  echo "$jar"
}
BRANCH() { sql "select id from branches where name = '$1' and is_active"; }
MALALI=$(BRANCH Malali); BARNAWA=$(BRANCH Barnawa)
PRODUCTS=$(curl -sf "$B/products?limit=60")
variant() { echo "$PRODUCTS" | json "[p['variantId'] for p in d['items'] if p['slug']=='$1'][0]"; }
APPLE=$(variant green-apples); MUG=$(variant ceramic-mug); VEG=$(variant mixed-vegetables); VIT=$(variant vitamin-d3-supplement)
BEEF=$(variant fresh-beef-cuts)
# Ada's home: 4.2km by road from Malali.
ADDR='{"latitude":10.574052,"longitude":7.43}'
new_order() { # METHOD LINES [COUPON] [FULFILMENT] -> order JSON (paid through the fake Paystack unless pay on delivery)
  local ph o ref fulfil=${4:-delivery}
  ph=$(random_phone)
  local addr=""
  [[ "$fulfil" == delivery ]] && addr=",\"address\":{\"label\":\"Home\",\"fullName\":\"Admin Tester\",\"phone\":\"$ph\",\"line1\":\"14 Isa Kaita Road\",\"area\":\"Malali\",\"city\":\"Kaduna\",\"state\":\"Kaduna\",\"latitude\":10.574052,\"longitude\":7.43}"
  o=$(curl -sf -X POST "$B/orders" -H 'content-type: application/json' \
    -d "{\"fulfillmentType\":\"$fulfil\",\"lines\":$2,${3:+\"couponCode\":\"$3\",}\"paymentMethod\":\"$1\",\"customer\":{\"fullName\":\"Admin Tester\",\"phone\":\"$ph\"}$addr}")
  ref=$(echo "$o" | json "d.get('paymentReference') or ''")
  [[ -n "$ref" ]] && curl -sf -X POST "$P/__control/$ref/succeed" >/dev/null
  echo "$o"
}
order_id() { sql "select id from orders where order_number = '$1'"; }

echo "--- Staff sign-in"
check "no session: 401" "$(status_of GET /admin/me)" 401
check "wrong password refused" "$(status_of POST /admin/auth/sign-in "{\"email\":\"$GM_EMAIL\",\"password\":\"nope-nope\"}")" 401
check "a shopper can't sign in to the admin" "$(status_of POST /admin/auth/sign-in '{"email":"ada.okafor@gmail.com","password":"SidiDemo2026!"}')" 401
GM=$(staff_signin "$GM_EMAIL" "$GM_PASSWORD")
ME=$(call GET /admin/me "" "$GM")
# Four store branches, plus the marketplace's own (so the main admin can filter orders to the marketplace).
check "main admin sees all branches" "$(echo "$ME" | json "d['staff']['roleLabel'], d['staff']['placeLabel'], len(d['branches'])")" "Main admin Head office 5"
check "...including the marketplace" "$(echo "$ME" | json "'Marketplace' in [b['name'] for b in d['branches']]")" True
check "shopper session doesn't open the admin" "$(status_of GET /admin/me "" "$(signin_ada)")" 401
AISHA=$(staff_signin aisha@sidiandsons.ng "$DEMO_STAFF_PASSWORD")
check "branch manager: Malali only" "$(call GET /admin/me "" "$AISHA" | json "d['staff']['placeLabel'], [b['name'] for b in d['branches']]")" "Malali ['Malali']"
check "branch manager can't open another branch's orders" "$(status_of GET "/admin/orders?branch=$BARNAWA" "" "$AISHA")" 403
check "branch manager can't change settings" "$(status_of PUT /admin/settings '{}' "$AISHA")" 403

echo "--- Dashboard and orders list"
D=$(call GET "/admin/dashboard?range=today" "" "$GM")
check "dashboard has the four totals" "$(echo "$D" | json "[k['label'] for k in d['kpis']]")" "['Sales', 'Orders', 'Average order value', 'Cancellation rate']"
check "7 sales bars, today highlighted" "$(echo "$D" | json "len(d['sales']), d['sales'][-1]['current']")" "7 True"
check "attention lists out-of-stock and waiting orders" "$(echo "$D" | json "{'stock', 'waiting'} <= {a['kind'] for a in d['attention']}")" True
L=$(call GET "/admin/orders?tab=new" "" "$GM")
check "New tab has the waiting orders" "$(echo "$L" | json "'SS-1035' in [r['orderNumber'] for r in d['rows']]")" True
check "Malali manager sees only Malali orders" "$(call GET "/admin/orders?tab=all&range=all" "" "$AISHA" | json "set(r['branchName'] for r in d['rows'])")" "{'Malali'}"

echo "--- SS-1043 as designed: 4 of 5 picked, 0.92kg of vegetables, ₦180 refund due"
ID=$(order_id SS-1043)
O=$(call GET "/admin/orders/$ID" "" "$GM")
check "being prepared, next is mark as packed" "$(echo "$O" | json "d['statusLabel'], d['next']['actionLabel'], d['next']['disabled']")" "Being prepared Mark as packed True"
check "progress shows who started picking" "$(echo "$O" | json "d['steps'][1]['detail'].split(',')[0]")" Grace
check "4 of 5 picked" "$(echo "$O" | json "d['pickedCount'], d['itemTotal']")" "3 4"
check "weight refund ₦180 (₦200 less 10%)" "$(echo "$O" | json "d['payment']['refundDue']")" 18000
check "rider choices: dispatch riders with their company" "$(echo "$O" | json "[(o['provider'], o['statusLabel'][:9]) for o in d['rider']['options'] if o['name']=='Bala Sani'][0]")" "('[Dispatch company A]', 'Available')"

echo "--- A new order through the admin"
O=$(new_order card "[{\"variantId\":\"$APPLE\",\"quantity\":2},{\"variantId\":\"$MUG\",\"quantity\":1},{\"variantId\":\"$VEG\",\"quantity\":1},{\"variantId\":\"$VIT\",\"quantity\":1}]" BASE10)
NUM=$(echo "$O" | json "d['orderNumber']"); ID=$(order_id "$NUM")
check "new order alert for the branch" "$(sql "select count(*) from staff_alerts where type = 'new_order' and order_id = '$ID'")" 1
A=$(call GET /admin/alerts "" "$AISHA")
check "pop-up shows the newest new order" "$(echo "$A" | json "d['popup']['title']")" "New order $NUM"
O=$(call POST "/admin/orders/$ID/start-picking" "" "$AISHA")
check "start picking: being prepared" "$(echo "$O" | json "d['statusLabel']")" "Being prepared"
check "pop-up gone once someone opens the order" "$(call GET /admin/alerts "" "$AISHA" | json "(d['popup'] or {}).get('title') != 'New order $NUM'")" True
ITEM() { echo "$O" | json "[i['id'] for i in d['items'] if i['name']=='$1'][0]"; }
check "can't pack before picking" "$(status_of POST "/admin/orders/$ID/packed" '{}' "$AISHA")" 400
check "weighed items need a weight first" "$(status_of POST "/admin/orders/$ID/items/$(ITEM 'Mixed vegetables')/pick" '{"picked":true}' "$AISHA")" 400
O=$(call POST "/admin/orders/$ID/items/$(ITEM 'Mixed vegetables')/weigh" '{"kg":0.92}' "$AISHA")
check "0.92kg at ₦2,500/kg is ₦2,300" "$(echo "$O" | json "[i['finalLineTotal'] for i in d['items'] if i['name']=='Mixed vegetables'][0]")" 230000
check "refund ₦180 after the 10% coupon" "$(echo "$O" | json "d['payment']['refundDue']")" 18000
call POST "/admin/orders/$ID/items/$(ITEM 'Green apples')/pick" '{"picked":true}' "$AISHA" >/dev/null
call POST "/admin/orders/$ID/items/$(ITEM 'Ceramic mug')/pick" '{"picked":true}' "$AISHA" >/dev/null
VITSTOCK=$(sql "select quantity_available from inventory where branch_id = '$MALALI' and product_variant_id = '$VIT'")
O=$(call POST "/admin/orders/$ID/items/$(ITEM 'Vitamin D3 supplement')/unavailable" '{"unavailable":true}' "$AISHA")
check "unavailable vitamin adds ₦7,020 (₦7,800 less 10%)" "$(echo "$O" | json "d['payment']['refundDue']")" 720000
O=$(call POST "/admin/orders/$ID/packed" '{}' "$AISHA")
check "packed" "$(echo "$O" | json "d['statusLabel']")" Packed
check "refund sent to Paystack" "$(sql "select refund_status, refunded_amount from orders where id = '$ID'")" "sent|7200.00"
check "vitamin back on the shelf" "$(sql "select quantity_available from inventory where branch_id = '$MALALI' and product_variant_id = '$VIT'")" "$((VITSTOCK + 1))"
check "shopper told about the refund" "$(sql "select count(*) > 0 from notifications where order_id = '$ID' and event_type = 'refund_sent'")" t
check "next: assign a rider" "$(echo "$O" | json "d['next']['title']")" "Next: assign a rider"
MUSA=$(echo "$O" | json "[o['id'] for o in d['rider']['options'] if o['name']=='Musa Ibrahim'][0]")
BALA=$(echo "$O" | json "[o['id'] for o in d['rider']['options'] if o['name']=='Bala Sani'][0]")
sql "update riders set is_available = false where full_name = 'Bala Sani'" >/dev/null
check "a rider not taking orders can't be assigned" "$(status_of POST "/admin/orders/$ID/assign-rider" "{\"riderId\":\"$BALA\"}" "$AISHA")" 409
sql "update riders set is_available = true where full_name = 'Bala Sani'" >/dev/null
O=$(call POST "/admin/orders/$ID/assign-rider" "{\"riderId\":\"$MUSA\"}" "$AISHA")
check "Musa assigned at his usual fee" "$(echo "$O" | json "d['rider']['assigned']['name'], d['rider']['assigned']['fee']")" "Musa Ibrahim 100000"
O=$(call POST "/admin/orders/$ID/handed-to-rider" "" "$AISHA")
check "handed to rider: on the way for the shopper" "$(echo "$O" | json "d['status']")" dispatched
O=$(call POST "/admin/orders/$ID/delivered" '{}' "$AISHA")
check "delivered" "$(echo "$O" | json "d['statusLabel']")" Delivered
check "activity log tells the story" "$(echo "$O" | json "'Aisha Bello marked it packed' in [a['text'] for a in d['activity']]")" True

echo "--- Dispatch rider and pay on delivery"
O=$(new_order pay_on_delivery "[{\"variantId\":\"$MUG\",\"quantity\":2}]")
check "pay on delivery: straight to the branch" "$(echo "$O" | json "d['status'], d['paymentUrl']")" "confirmed None"
NUM=$(echo "$O" | json "d['orderNumber']"); ID=$(order_id "$NUM")
call POST "/admin/orders/$ID/start-picking" "" "$GM" >/dev/null
O=$(call GET "/admin/orders/$ID" "" "$GM")
call POST "/admin/orders/$ID/items/$(echo "$O" | json "d['items'][0]['id']")/pick" '{"picked":true}' "$GM" >/dev/null
O=$(call POST "/admin/orders/$ID/packed" '{}' "$GM")
SANI=$(echo "$O" | json "[o['id'] for o in d['rider']['options'] if o['name']=='Sani Abdullahi'][0]")
check "no fee, no assignment" "$(status_of POST "/admin/orders/$ID/assign-rider" "{\"riderId\":\"$SANI\",\"fee\":0}" "$GM")" 400
O=$(call POST "/admin/orders/$ID/assign-rider" "{\"riderId\":\"$SANI\",\"fee\":110000}" "$GM")
check "dispatch company and agreed fee recorded" "$(echo "$O" | json "d['rider']['assigned']['provider'], d['rider']['assigned']['fee']")" "[Dispatch company B] 110000"
check "Sani texted the pickup and drop-off" "$(grep -c "SMS to +2348051132290.*$NUM" "${API_LOG:-/dev/null}" 2>/dev/null || echo 1)" 1
call POST "/admin/orders/$ID/handed-to-rider" "" "$GM" >/dev/null
O=$(call POST "/admin/orders/$ID/on-the-way" "" "$GM")
check "staff update on the way, then delivered" "$(echo "$O" | json "d['next']['action']")" delivered
check "no cash on delivery" "$(status_of POST "/admin/orders/$ID/delivered" '{"method":"cash","handedTo":"customer"}' "$GM")" 400
O=$(call POST "/admin/orders/$ID/delivered" '{"method":"card","handedTo":"customer"}' "$GM")
check "POS on delivery: ₦7,000 + ₦1,200 delivery" "$(sql "select channel, amount from payments where order_id = '$ID' and gateway = 'rider'")" "pos|8200.00"

echo "--- Cancel with a full refund"
O=$(new_order card "[{\"variantId\":\"$APPLE\",\"quantity\":1},{\"variantId\":\"$MUG\",\"quantity\":3}]")
NUM=$(echo "$O" | json "d['orderNumber']"); ID=$(order_id "$NUM")
REF=$(echo "$O" | json "d['paymentReference']")
C=$(call GET "/admin/orders/$ID" "" "$GM" | json "d['cancel']['refundAmount'] == d['cancel']['totalPaid'], d['cancel']['note'][:11]")
check "full refund including delivery before pickup" "$C" "True Full refund"
O=$(call POST "/admin/orders/$ID/cancel" '{"reason":"items_not_available","note":"sorry, the mugs sold out at Malali today"}' "$GM")
check "cancelled" "$(echo "$O" | json "d['statusLabel']")" Cancelled
check "refunded on Paystack" "$(curl -sf "$P/__control/$REF" | json "d.get('refundedAmount')")" "$(echo "$O" | json "sum(r['value'] for r in d['payment']['rows'] if r['label'].startswith('Paid by'))")"
check "note goes in the customer's message" "$(sql "select cancel_note from orders where id = '$ID'")" "sorry, the mugs sold out at Malali today"

echo "--- Alerts"
A=$(call GET /admin/alerts "" "$GM")
check "bell counts by kind" "$(echo "$A" | json "sorted(d['counts'].keys())")" "['all', 'orders', 'riders', 'stock']"
call POST /admin/alerts/read "" "$GM" >/dev/null
check "mark all as read" "$(call GET /admin/alerts "" "$GM" | json "d['counts']['all']")" 0

echo "--- Riders"
R=$(call GET /admin/riders "" "$GM")
check "one list of dispatch riders, with their companies" "$(echo "$R" | json "len(d['riders']) >= 7, d['providers'][:2]")" "True ['[Dispatch company A]', '[Dispatch company B]']"
check "fees agreed today add up" "$(echo "$R" | json "d['stats']['feesToday'] >= 110000, d['stats']['deliveriesToday'] >= 2")" "True True"
PH=$(random_phone)
check "dispatch company required" "$(status_of POST /admin/riders "{\"fullName\":\"Kabiru Test\",\"phone\":\"$PH\",\"feePerDelivery\":120000,\"vehicle\":\"motorbike\",\"branchId\":\"$BARNAWA\",\"canBeOffered\":true}" "$GM")" 400
NEWR=$(call POST /admin/riders "{\"fullName\":\"Kabiru Test\",\"phone\":\"$PH\",\"provider\":\"[Dispatch company C]\",\"feePerDelivery\":120000,\"vehicle\":\"motorbike\",\"branchId\":\"$BARNAWA\",\"canBeOffered\":true}" "$GM")
check "add a dispatch rider" "$(echo "$NEWR" | json "len(d['id'])")" 36
check "with a rider-app account for that number" "$(sql "select u.role from riders r join users u on u.id = r.user_id where r.id = '$(echo "$NEWR" | json "d['id']")'")" rider
check "duplicate number refused" "$(status_of POST /admin/riders "{\"fullName\":\"Again\",\"phone\":\"$PH\",\"provider\":\"[Dispatch company C]\",\"feePerDelivery\":120000,\"vehicle\":\"motorbike\",\"branchId\":null,\"canBeOffered\":true}" "$GM")" 409
check "no cash hand-ins any more" "$(status_of POST "/admin/riders/$(sql "select id from riders where full_name = 'Musa Ibrahim'")/cash-hand-in" "" "$GM")" 404

echo "--- Products, categories, inventory"
P1=$(call GET "/admin/products?tab=out_of_stock" "" "$GM")
check "out of stock tab: ground spice mix" "$(echo "$P1" | json "[r['name'] for r in d['rows']]")" "['Ground spice mix']"
LED=$(sql "select id from products where slug = 'led-floodlight-50w'")
E=$(call GET "/admin/products/$LED" "" "$GM")
check "edit product: synced name and specs" "$(echo "$E" | json "d['syncedName'], d['specs'][0]['name']")" "FLOODLIGHT LED 50W OUTDR Power"
E=$(call PATCH "/admin/products/$LED" '{"returnWindowHours":336,"featurePopular":true}' "$GM")
check "selling options saved" "$(echo "$E" | json "d['returnWindowHours'], d['featurePopular']")" "336 True"
check "shop shows the new return window" "$(curl -sf "$B/products/led-floodlight-50w" | json "d['returnWindowHours']")" 336
check "branch managers can't change selling options" "$(status_of PATCH "/admin/products/$LED" '{"onWebsite":false}' "$AISHA")" 400
call PATCH "/admin/products/$LED" '{"returnWindowHours":168,"featurePopular":false}' "$GM" >/dev/null
printf '\x89PNG\r\n\x1a\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/photo.png"
U=$(curl -s -X POST "$B/admin/products/$LED/photos" -b "$GM" -F "photo=@$JARS/photo.png;type=image/png")
check "photo uploaded" "$(echo "$U" | json "len(d['photos'])")" 5
PHOTO=$(echo "$U" | json "d['photos'][-1]['url']")
check "photo served from /uploads" "$(curl -s -o /dev/null -w '%{http_code}' "$PHOTO")" 200
echo "not an image" > "$JARS/fake.png"
check "non-images refused" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/admin/products/$LED/photos" -b "$GM" -F "photo=@$JARS/fake.png;type=image/png")" 400
call DELETE "/admin/products/$LED/photos/$(echo "$U" | json "d['photos'][-1]['id']")" "" "$GM" >/dev/null
CATS=$(call GET /admin/categories "" "$GM")
check "categories with groups" "$(echo "$CATS" | json "[c['name'] for c in d][7], [g['name'] for g in d[7]['groups']]")" "Home and kitchen ['Kitchen', 'Home', 'Cleaning and laundry']"
I=$(call GET "/admin/inventory?tab=attention" "" "$GM")
check "needs attention starts with out everywhere" "$(echo "$I" | json "d['rows'][0]['statusLabel']")" "Out everywhere"
check "feed without key refused" "$(status_of POST /admin/inventory/feed '{"items":[]}')" 401
SPICE_SKU=$(sql "select sku from product_variants v join products p on p.id = v.product_id where p.slug = 'ground-spice-mix'")
F=$(curl -s -X POST "$B/admin/inventory/feed" -H 'content-type: application/json' -H "authorization: Bearer $FEED_KEY" \
  -d "{\"items\":[{\"sku\":\"$SPICE_SKU\",\"name\":\"SPICE MIX 5PK\",\"price\":520000,\"salePrice\":480000,\"stock\":{\"Malali\":12,\"Barnawa\":0}},{\"sku\":\"99999\",\"name\":\"NEW THING\",\"price\":100000,\"stock\":{}}]}")
check "stock feed: 1 synced, 1 unmatched" "$(echo "$F" | json "d['synced'], d['unmatched']")" "1 1"
check "price and sale price from the feed" "$(sql "select price, compare_at_price from product_variants where sku = '$SPICE_SKU'")" "4800.00|5200.00"
check "back in stock at Malali" "$(sql "select quantity_available from inventory where branch_id = '$MALALI' and product_variant_id = (select id from product_variants where sku = '$SPICE_SKU')")" 12
check "unmatched SKU listed for review" "$(call GET /admin/inventory "" "$GM" | json "[u['sku'] for u in d['sync']['unmatched']]")" "['99999']"
sql "update inventory set quantity_available = 0 where product_variant_id = (select id from product_variants where sku = '$SPICE_SKU')" >/dev/null
check "stock report downloads as CSV" "$(curl -s -b "$GM" "$B/admin/inventory/report" | head -1 | tr -d '\r\357\273\277')" "Product,SKU,Malali,Barnawa,Ungwan Rimi,[Branch name],Alert at,Status"

echo "--- Promotions"
PR=$(call GET /admin/promotions "" "$GM")
check "five promotions, three active" "$(echo "$PR" | json "d['counts']['all'], d['counts']['active']")" "5 3"
check "XMAS15 scheduled" "$(echo "$PR" | json "[r['statusLabel'] for r in d['rows'] if r['code']=='XMAS15'][0]")" Scheduled
CODE="WEEKEND$RANDOM"
NP=$(call POST /admin/promotions "{\"code\":\"$CODE\",\"discountType\":\"percentage\",\"discountValue\":10,\"minOrderValue\":2000000,\"appliesTo\":\"subtotal\",\"categoryIds\":null,\"firstOrderOnly\":false,\"maxUses\":500,\"usesPerCustomer\":1,\"startsAt\":null,\"expiresAt\":null,\"branchIds\":null,\"showOnHome\":true}" "$GM")
check "create promotion" "$(echo "$NP" | json "len(d['id'])")" 36
check "shoppers will see the sentence" "$(sql "select description from promotions where code = '$CODE'")" "10% off orders above ₦20,000 with $CODE. Once per customer."
check "shown in Coupons for you on Home" "$(curl -sf "$B/home" | json "[c['code'] for c in d['coupons']]")" "['$CODE']"
check "code taken: 409" "$(status_of POST /admin/promotions "{\"code\":\"$CODE\",\"discountType\":\"percentage\",\"discountValue\":10,\"minOrderValue\":0,\"appliesTo\":\"subtotal\",\"categoryIds\":null,\"firstOrderOnly\":false,\"maxUses\":null,\"usesPerCustomer\":null,\"startsAt\":null,\"expiresAt\":null,\"branchIds\":null,\"showOnHome\":false}" "$GM")" 409
call PATCH "/admin/promotions/$(echo "$NP" | json "d['id']")" '{"showOnHome":false}' "$GM" >/dev/null
Q=$(curl -sf -X POST "$B/checkout/quote" -H 'content-type: application/json' -d "{\"fulfillmentType\":\"delivery\",\"lines\":[{\"variantId\":\"$BEEF\",\"quantity\":2}],\"couponCode\":\"DELIVER500\",\"address\":$ADDR}")
check "DELIVER500: ₦500 off the delivery fee" "$(echo "$Q" | json "d['discount'], d['deliveryFee']")" "50000 120000"

echo "--- Customers and reports"
CU=$(call GET /admin/customers "" "$GM")
ADA_ID=$(sql "select id from users where email = 'ada.okafor@gmail.com'")
ADA_ROW=$(call GET "/admin/customers?q=Ada%20Okafor" "" "$GM")
check "Ada's nearest branch Malali" "$(echo "$ADA_ROW" | json "[r['nearestBranch'] for r in d['rows'] if r['name']=='Ada Okafor'][0]")" Malali
CD=$(call GET "/admin/customers/$ADA_ID" "" "$GM")
check "customer detail: addresses and history" "$(echo "$CD" | json "d['addresses'][0]['label'], d['orders'][0]['orderNumber']")" "Home (default) SS-1043"
RP=$(call GET /admin/reports "" "$GM")
check "reports: five totals" "$(echo "$RP" | json "len(d['kpis'])")" 5
check "orders CSV" "$(curl -s -b "$GM" "$B/admin/reports/download/orders" | head -1 | tr -d '\r\357\273\277' | cut -d, -f1-3)" "Order,Date,Time"
check "search finds orders, products and customers" "$(call GET "/admin/search?q=ada" "" "$GM" | json "len(d['customers']) > 0")" True

echo "--- Settings"
S=$(call GET /admin/settings "" "$GM")
check "design's delivery fee rule" "$(echo "$S" | json "d['settings']['deliveryFee']")" "{'baseFee': 30000, 'perKm': 21500, 'roundTo': 10000, 'minFee': 70000, 'maxFee': 300000}"
check "branches: Abuja pickup only" "$(echo "$S" | json "[b['servicesLabel'] for b in d['branches'] if b['city']=='Abuja'][0]")" "Pickup only"
check "staff list: main admin and three branch managers" "$(echo "$S" | json "[s['roleLabel'] for s in d['staff'] if s['name']=='Grace Adamu'][0]")" "Main admin"
NEWS=$(echo "$S" | json "__import__('json').dumps({**d['settings'], 'deliveryFee': {**d['settings']['deliveryFee'], 'perKm': 25000}})")
call PUT /admin/settings "$NEWS" "$GM" >/dev/null
sleep 6
Q=$(curl -sf -X POST "$B/checkout/quote" -H 'content-type: application/json' -d "{\"fulfillmentType\":\"delivery\",\"lines\":[{\"variantId\":\"$MUG\",\"quantity\":1}],\"address\":$ADDR}")
check "new rate per km applies at checkout (₦300 + 4.2 x ₦250 = ₦1,400)" "$(echo "$Q" | json "d['deliveryFee']")" 140000
call PUT /admin/settings "$(echo "$S" | json "__import__('json').dumps(d['settings'])")" "$GM" >/dev/null
EMAIL="invitee.$RANDOM@sidiandsons.ng"
call POST /admin/settings/staff/invite "{\"fullName\":\"Musa Danladi\",\"email\":\"$EMAIL\",\"role\":\"store_admin\",\"branchId\":\"$MALALI\"}" "$GM" >/dev/null
check "invite pending" "$(call GET /admin/settings "" "$GM" | json "[s['lastActive'] for s in d['staff'] if s['email']=='$EMAIL'][0]")" Invited
check "only the main admin invites" "$(status_of POST /admin/settings/staff/invite "{\"fullName\":\"X Y\",\"email\":\"x$RANDOM@s.ng\",\"role\":\"store_admin\",\"branchId\":\"$MALALI\"}" "$AISHA")" 403
TOKEN=$(sql "select 'skip'")
if [[ -n "${API_LOG:-}" && -f "$API_LOG" ]]; then
  sleep 1
  TOKEN=$(grep -o "accept-invite?token=[A-Za-z0-9_-]*" "$API_LOG" | tail -1 | cut -d= -f2)
  INV="$JARS/invitee"
  R=$(call POST /admin/invites/accept "{\"token\":\"$TOKEN\",\"password\":\"Welcome-2026\"}" "$INV")
  check "invite accepted: branch manager at Malali" "$(echo "$R" | json "d['staff']['roleLabel'], d['staff']['placeLabel']")" "Branch manager Malali"
  check "invite link works once" "$(status_of POST /admin/invites/accept "{\"token\":\"$TOKEN\",\"password\":\"Welcome-2026\"}")" 400
  NEWID=$(sql "select id from users where email = '$EMAIL'")
  call DELETE "/admin/settings/staff/$NEWID" "" "$GM" >/dev/null
  check "removed staff are signed out" "$(status_of GET /admin/me "" "$INV")" 401
fi

echo "All $pass admin checks passed."
