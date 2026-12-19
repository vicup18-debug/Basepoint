#!/usr/bin/env bash
# Checking out vendors' products: the quote (one delivery fee per shop), the order that splits into
# one sub-order per shop, the shops' stock being held from checkout, and given back when the order is
# cancelled or never paid. Needs the seeded API with the fake Paystack (as in CI), psql, DATABASE_URL
# and SEED_STAFF_PASSWORD, and the API started with UNPAID_SWEEP_SECONDS=2. For repeated local runs
# also VENDOR_APPLY_LIMIT=1000 VENDOR_BANK_IP_LIMIT=1000.
source "$(dirname "$0")/lib.sh"
GM_EMAIL="${SEED_STAFF_EMAIL:-manager@sidiandsons.example}"
GM_PASSWORD="${SEED_STAFF_PASSWORD:?set SEED_STAFF_PASSWORD (and seed with it)}"
P="${FAKE_PAYSTACK_URL:-http://localhost:4010}"
PW="VendorPass-2026!"
RUN="$RANDOM$RANDOM"
X="$JARS/shop-x"; Y="$JARS/shop-y"; Z="$JARS/shop-z"; GM="$JARS/gm"; AISHA="$JARS/aisha"
acct() { printf '%s%04d%s' "$1" $((RANDOM % 10000)) "$2"; }

apply() { # JAR EMAIL SHOP-NAME CITY
  call POST /vendor/auth/apply "{\"ownerName\":\"Zainab Bello\",\"email\":\"$2\",\"phone\":\"$(random_phone)\",\"password\":\"$PW\",\"businessName\":\"$3\",\"state\":\"Kaduna\",\"city\":\"$4\"}" "$1"
}
upload() { curl -s -o /dev/null -w '%{http_code}' -X POST "$B/vendor/documents" -b "$1" -F "kind=$2" -F "file=@$3;type=$4"; }
approved_vendor() { # JAR EMAIL SHOP-NAME ACCOUNT CITY -> the shop's id, once staff have approved it
  local jar="$1" vid doc
  apply "$jar" "$2" "$3" "$5" >/dev/null
  call PATCH /vendor/profile "{\"legalName\":\"$3 Limited\",\"cacNumber\":\"RC$RANDOM$RANDOM\",\"addressLine\":\"12 Market Road, Kaduna\"}" "$jar" >/dev/null
  upload "$jar" cac_certificate "$JARS/cac.pdf" application/pdf >/dev/null
  upload "$jar" director_id "$JARS/id.png" image/png >/dev/null
  call PUT /vendor/bank-account "{\"bankCode\":\"058\",\"accountNumber\":\"$4\"}" "$jar" >/dev/null
  call POST /vendor/submit '' "$jar" >/dev/null
  vid=$(call GET /vendor/me '' "$jar" | json "d['vendor']['id']")
  for doc in $(call GET "/admin/vendors/$vid" '' "$GM" | json "' '.join(x['id'] for x in d['documents'])"); do
    call POST "/admin/vendors/$vid/documents/$doc/review" '{"status":"accepted"}' "$GM" >/dev/null
  done
  call POST "/admin/vendors/$vid/approve" '' "$GM" >/dev/null
  echo "$vid"
}
new_product() { # JAR NAME PRICE-KOBO STOCK -> "<product id> <variant id>", approved by staff
  local jar="$1" made id
  made=$(call POST /vendor/products "{\"name\":\"$2\",\"categoryId\":\"$CAT\",\"description\":\"A product with a long enough description to be reviewed.\",\"variants\":[{\"variantName\":\"Each\",\"price\":$3,\"stock\":$4}]}" "$jar")
  id=$(echo "$made" | json "d['id']")
  curl -s -o /dev/null -X POST "$B/vendor/products/$id/photos" -b "$jar" -F "photo=@$JARS/photo1.png;type=image/png"
  call POST "/vendor/products/$id/submit" '' "$jar" >/dev/null
  call POST "/admin/vendor-products/$id/approve" '' "$GM" >/dev/null
  echo "$id $(echo "$made" | json "d['variants'][0]['id']")"
}
lines() { # VARIANT:QTY ... -> the JSON array the API takes
  local out="" item
  for item in "$@"; do out="${out:+$out,}{\"variantId\":\"${item%%:*}\",\"quantity\":${item##*:}}"; done
  echo "[$out]"
}
quote() { # LINES-JSON [extra JSON fields] [city]
  curl -s -X POST "$B/checkout/quote" -H 'content-type: application/json' \
    -d "{\"fulfillmentType\":\"delivery\",\"lines\":$1,\"address\":{\"city\":\"${3:-Kaduna}\",\"area\":\"Barnawa\"}${2:+,$2}}"
}
place() { # LINES-JSON PAYMENT [city] -> the order JSON, then the HTTP status on the last line
  local ph; ph=$(random_phone)
  curl -s -w '\n%{http_code}' -X POST "$B/orders" -H 'content-type: application/json' \
    -d "{\"fulfillmentType\":\"delivery\",\"lines\":$1,\"paymentMethod\":\"$2\",\"address\":{\"label\":\"Home\",\"fullName\":\"Buyer Test\",\"phone\":\"$ph\",\"line1\":\"12 Test Road\",\"area\":\"Barnawa\",\"city\":\"${3:-Kaduna}\",\"state\":\"Kaduna\"},\"customer\":{\"fullName\":\"Buyer Test\",\"phone\":\"$ph\"}}"
}
body_of() { echo "$1" | sed '$d'; }
code_of() { echo "$1" | tail -1; }
stock() { sql "select quantity_available from variant_stock where product_variant_id = '$1'"; }
order_status() { sql "select status from orders where order_number = '$1'"; }
wait_for() { # SQL EXPECTED SECONDS: waits for a query to return the expected value
  local i; for i in $(seq 1 "$3"); do [ "$(sql "$1")" = "$2" ] && return 0; sleep 1; done; return 1
}

printf '%%PDF-1.4\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/cac.pdf"
printf '\x89PNG\r\n\x1a\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/id.png"
printf '\x89PNG\r\n\x1a\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/photo1.png"
call POST /admin/auth/sign-in "{\"email\":\"$GM_EMAIL\",\"password\":\"$GM_PASSWORD\"}" "$GM" >/dev/null
call POST /admin/auth/sign-in "{\"email\":\"aisha@sidiandsons.ng\",\"password\":\"SidiStaff2026!\"}" "$AISHA" >/dev/null

echo "== the marketplace's rules =="
CFG=$(call GET /admin/marketplace '' "$GM")
check "commission starts at 10%" "$(echo "$CFG" | json "d['defaultCommissionBps']")" 1000
check "the delivery fee is per shop, ₦1,500" "$(echo "$CFG" | json "d['deliveryFeeKobo']")" 150000
check "returns are open for 7 days" "$(echo "$CFG" | json "d['returnWindowDays']")" 7
check "branch managers can't change the rules" "$(status_of PUT /admin/marketplace '{"defaultCommissionBps":500}' "$AISHA")" 403
check "a commission over 50% is refused" "$(status_of PUT /admin/marketplace '{"defaultCommissionBps":6000}' "$GM")" 400
check "an empty change is refused" "$(status_of PUT /admin/marketplace '{}' "$GM")" 400
check "the rules are saved" "$(call PUT /admin/marketplace '{"live":true,"defaultCommissionBps":1000,"deliveryFeeKobo":150000,"unpaidExpiryMinutes":30}' "$GM" | json "d['live'], d['deliveryFeeKobo']")" "True 150000"

echo "== shops and products =="
VX=$(approved_vendor "$X" "mc.x.$RUN@example.test" "Ankara House $RUN" "$(acct 77 1111)" Kaduna)
VY=$(approved_vendor "$Y" "mc.y.$RUN@example.test" "Beads and Bags $RUN" "$(acct 55 2222)" Kaduna)
VZ=$(approved_vendor "$Z" "mc.z.$RUN@example.test" "Lagos Stores $RUN" "$(acct 66 3333)" Lagos)
CAT=$(call GET /vendor/categories '' "$X" | json "d['categories'][0]['id']")
read -r PX VARX < <(new_product "$X" "Ankara fabric $RUN" 1000000 5)
read -r PY VARY < <(new_product "$Y" "Bead necklace $RUN" 400000 10)
read -r PZ VARZ < <(new_product "$Z" "Lagos lamp $RUN" 700000 4)
SLUGX=$(call GET "/vendor/products/$PX" '' "$X" | json "d['slug']")
STORE_VARIANT=$(curl -sf "$B/products?limit=1" | json "d['items'][0]['variantId']")
HUB=$(sql "select id from branches where is_marketplace")
check "there is a marketplace branch" "$([ -n "$HUB" ] && echo yes)" yes
check "shoppers see the product in stock (counted by shop)" "$(call GET "/products/$SLUGX" | json "d['variants'][0]['inStock']")" True

echo "== the quote =="
Q=$(quote "$(lines "$VARX:1")")
check "one shop: its parcel has a delivery fee" "$(echo "$Q" | json "len(d['shops']), d['deliveryFee']")" "1 150000"
check "...the total is the item plus delivery" "$(echo "$Q" | json "d['subtotal'], d['total']")" "1000000 1150000"
check "...it is the marketplace's order" "$(echo "$Q" | json "d['branchName']")" "Base Point Marketplace"
check "...and the item can be bought" "$(echo "$Q" | json "d['lines'][0]['available']")" True
check "cash on delivery isn't offered" "$(echo "$Q" | json "d['payOnDeliveryAvailable'], d['paymentMethods']['payOnDelivery']")" "False False"
Q2=$(quote "$(lines "$VARX:1" "$VARY:2")")
check "two shops: each parcel has its own fee" "$(echo "$Q2" | json "[(s['name'].split()[0], s['subtotal'], s['deliveryFee']) for s in d['shops']]")" "[('Ankara', 1000000, 150000), ('Beads', 800000, 150000)]"
check "...and the total adds them up" "$(echo "$Q2" | json "d['subtotal'], d['deliveryFee'], d['total']")" "1800000 300000 2100000"
check "a coupon is explained, not applied" "$(quote "$(lines "$VARX:1")" '"couponCode":"BASE10"' | json "d['couponError'], d['discount']")" "not_on_marketplace 0"
check "pickup isn't offered" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/checkout/quote" -H 'content-type: application/json' -d "{\"fulfillmentType\":\"pickup\",\"lines\":$(lines "$VARX:1")}")" 422
check "groceries and marketplace items can't share a cart" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/checkout/quote" -H 'content-type: application/json' -d "{\"fulfillmentType\":\"delivery\",\"lines\":$(lines "$VARX:1" "$STORE_VARIANT:1")}")" 422
check "...and it says why" "$(curl -s -X POST "$B/checkout/quote" -H 'content-type: application/json' -d "{\"fulfillmentType\":\"delivery\",\"lines\":$(lines "$VARX:1" "$STORE_VARIANT:1")}" | json "d['code']")" mixed_cart
check "delivery outside the city is refused" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/checkout/quote" -H 'content-type: application/json' -d "{\"fulfillmentType\":\"delivery\",\"lines\":$(lines "$VARX:1"),\"address\":{\"city\":\"Lagos\"}}")" 422
check "asking for more than the shop has is flagged" "$(quote "$(lines "$VARX:6")" | json "d['lines'][0]['available']")" False
check "...across lines too (3 + 3 of 5)" "$(quote "$(lines "$VARX:3" "$VARX:3")" | json "[l['available'] for l in d['lines']]")" "[False, False]"
check "a shop in another city can't be delivered to" "$(quote "$(lines "$VARZ:1")" | json "d['lines'][0]['available']")" False
check "...but its items can be asked about before an address is known" "$(curl -s -X POST "$B/checkout/quote" -H 'content-type: application/json' -d "{\"fulfillmentType\":\"delivery\",\"lines\":$(lines "$VARZ:1")}" | json "d['lines'][0]['available']")" True
call PUT /admin/marketplace '{"live":false}' "$GM" >/dev/null
check "with the marketplace closed nothing can be bought" "$(quote "$(lines "$VARX:1")" | json "d['lines'][0]['available']")" False
call PUT /admin/marketplace '{"live":true}' "$GM" >/dev/null

echo "== placing an order =="
R=$(place "$(lines "$VARX:1" "$VARY:2")" card)
check "a two-shop order is created" "$(code_of "$R")" 201
O=$(body_of "$R"); NUM=$(echo "$O" | json "d['orderNumber']"); OID=$(echo "$O" | json "d['id']"); REF=$(echo "$O" | json "d['paymentReference']")
check "...for the full total, once" "$(echo "$O" | json "d['total']")" 2100000
check "...with one payment to make" "$(echo "$O" | json "d['paymentUrl'] is not None")" True
check "it is a marketplace order awaiting payment" "$(sql "select is_marketplace || ' ' || status from orders where order_number = '$NUM'")" "true pending_payment"
check "...belonging to the marketplace branch" "$(sql "select branch_id = '$HUB' from orders where order_number = '$NUM'")" t
check "...with the delivery fees added up" "$(sql "select delivery_fee || ' ' || total_amount from orders where order_number = '$NUM'")" "3000.00 21000.00"
check "it splits into one sub-order per shop" "$(sql "select count(*) from sub_orders where order_id = '$OID'")" 2
check "...numbered after the order" "$(sql "select string_agg(sub_order_number, ',' order by sub_order_number) from sub_orders where order_id = '$OID'")" "$NUM-1,$NUM-2"
check "...each waiting for payment, delivered by the dispatch companies" "$(sql "select string_agg(distinct status || ' ' || delivery_mode, ',') from sub_orders where order_id = '$OID'")" "pending_payment platform_logistics"
check "...with the first shop's commission at 10%" "$(sql "select subtotal || ' ' || commission_amount || ' ' || vendor_net || ' ' || commission_rate_bps || ' ' || delivery_fee from sub_orders where sub_order_number = '$NUM-1'")" "10000.00 1000.00 9000.00 1000 1500.00"
check "...and the second's" "$(sql "select subtotal || ' ' || commission_amount || ' ' || vendor_net from sub_orders where sub_order_number = '$NUM-2'")" "8000.00 800.00 7200.00"
check "each item belongs to its shop's sub-order" "$(sql "select count(*) from order_items i join sub_orders s on s.id = i.sub_order_id where i.order_id = '$OID'")" 2
check "the shops' stock is held already" "$(stock "$VARX") $(stock "$VARY")" "4 8"
check "...and marked as held" "$(sql "select bool_and(stock_reserved) from sub_orders where order_id = '$OID'")" t
D=$(call GET "/payments/$REF/order")
check "the order page lists one parcel per shop" "$(echo "$D" | json "[(p['number'].rsplit('-',1)[1], len(p['items']), p['subtotal']) for p in d['parcels']]")" "[('1', 1, 1000000), ('2', 1, 800000)]"
check "...each waiting for payment" "$(echo "$D" | json "sorted(set(p['statusLabel'] for p in d['parcels']))")" "['Awaiting payment']"
check "a second shopper sees the lower stock" "$(call GET "/products/$SLUGX" | json "d['variants'][0]['inStock']")" True
check "no commission or money is booked yet" "$(sql "select count(*) from ledger_entries where sub_order_id in (select id from sub_orders where order_id = '$OID')")" 0

echo "== the last one =="
sql "update variant_stock set quantity_available = 1 where product_variant_id = '$VARZ'" >/dev/null
sql "update vendors set city = 'Kaduna' where id = '$VZ'" >/dev/null
R1=$(place "$(lines "$VARZ:1")" card)
check "the first shopper gets the last one" "$(code_of "$R1")" 201
check "...so it's gone from the shelf" "$(stock "$VARZ")" 0
R2=$(place "$(lines "$VARZ:1")" card)
check "the second shopper is told it's gone (409)" "$(code_of "$R2")" 409
check "...with the item named" "$(body_of "$R2" | json "d['variantIds']")" "['$VARZ']"
check "the storefront shows it sold out" "$(call GET "/products/$(call GET "/vendor/products/$PZ" '' "$Z" | json "d['slug']")" | json "d['variants'][0]['inStock']")" False

echo "== a bad order changes nothing =="
BEFORE="$(stock "$VARX") $(stock "$VARY")"
R3=$(place "$(lines "$VARY:2" "$VARX:99")" card)
check "one short item fails the whole order" "$(code_of "$R3")" 409
check "...and the other shop's stock wasn't touched" "$(stock "$VARX") $(stock "$VARY")" "$BEFORE"
check "cash on delivery is refused" "$(code_of "$(place "$(lines "$VARY:1")" pay_on_delivery)")" 422
check "...and held nothing" "$(stock "$VARY")" 8
check "a mixed cart is refused when ordering too" "$(code_of "$(place "$(lines "$VARY:1" "$STORE_VARIANT:1")" card)")" 422
check "an address outside the city is refused" "$(code_of "$(place "$(lines "$VARY:1")" card Lagos)")" 422
check "...and held nothing" "$(stock "$VARY")" 8

echo "== paying =="
check "paying is confirmed by Paystack" "$(curl -sf -X POST "$P/__control/$REF/succeed" | json "d['webhookStatus']")" 200
check "the order is paid" "$(order_status "$NUM")" paid
check "each shop is now asked to accept its part" "$(sql "select string_agg(distinct status::text, ',') from sub_orders where order_id = '$OID'")" awaiting_vendor
check "...with a deadline of about a day" "$(sql "select bool_and(vendor_accept_deadline > now() + interval '23 hours' and vendor_accept_deadline < now() + interval '25 hours') from sub_orders where order_id = '$OID'")" t
check "the stock isn't taken a second time" "$(stock "$VARX") $(stock "$VARY")" "4 8"
check "still no money booked (it comes with delivery)" "$(sql "select count(*) from ledger_entries where sub_order_id in (select id from sub_orders where order_id = '$OID')")" 0
check "the store's own audit shows no oversell" "$(sql "select count(*) from audit_logs where action = 'order_oversold' and entity_id = '$OID'")" 0

echo "== the branch screens stay out of it =="
check "staff can't start picking a marketplace order" "$(status_of POST "/admin/orders/$OID/start-picking" '' "$GM")" 409
check "...or mark it packed" "$(status_of POST "/admin/orders/$OID/packed" '{}' "$GM")" 409
check "...but can cancel it (refunding the shopper)" "$(status_of POST "/admin/orders/$OID/cancel" '{"reason":"customer_asked"}' "$GM")" 200
check "the order is cancelled" "$(order_status "$NUM")" cancelled
check "both shops' parts are cancelled" "$(sql "select string_agg(distinct status::text, ',') from sub_orders where order_id = '$OID'")" cancelled
check "the stock is back on the shelves" "$(stock "$VARX") $(stock "$VARY")" "5 10"
check "...exactly once" "$(sql "select bool_or(stock_reserved) from sub_orders where order_id = '$OID'")" f
check "the shopper is refunded" "$(sql "select string_agg(status::text, ',') from payments where order_id = '$OID'")" refunded
check "cancelling again changes nothing" "$(status_of POST "/admin/orders/$OID/cancel" '{"reason":"customer_asked"}' "$GM")" 409
check "...and the stock is still right" "$(stock "$VARX") $(stock "$VARY")" "5 10"

echo "== never paid =="
R4=$(place "$(lines "$VARX:2" "$VARY:3")" card)
NUM4=$(body_of "$R4" | json "d['orderNumber']"); OID4=$(body_of "$R4" | json "d['id']")
check "an unpaid order holds the stock" "$(stock "$VARX") $(stock "$VARY")" "3 7"
sql "update orders set created_at = now() - interval '25 minutes' where id = '$OID4'" >/dev/null
sleep 5
check "after 25 minutes it is still waiting" "$(order_status "$NUM4")" pending_payment
sql "update orders set created_at = now() - interval '31 minutes' where id = '$OID4'" >/dev/null
check "after 30 minutes it expires" "$(wait_for "select status from orders where id = '$OID4'" cancelled 15 && echo cancelled)" cancelled
check "...the shops' parts are cancelled" "$(sql "select string_agg(distinct status::text, ',') from sub_orders where order_id = '$OID4'")" cancelled
check "...and the stock is released" "$(stock "$VARX") $(stock "$VARY")" "5 10"
check "...with the reason on the order" "$(sql "select note from order_status_events where order_id = '$OID4' and status = 'cancelled'")" "Not paid within 30 minutes"

echo "== the marketplace branch is not a store =="
check "it isn't offered as a place to pick up" "$(curl -s "$B/branches" | json "'Marketplace' in [b['name'] for b in d]")" False
check "...or listed on the storefront" "$(curl -s "$B/store" | json "'Marketplace' in [b['name'] for b in d['branches']]")" False
check "staff can't edit it into a store" "$(status_of PATCH "/admin/settings/branches/$HUB" '{"online":true,"offersPickup":true}' "$GM")" 400
check "the main admin sees it among the branches" "$(call GET /admin/me '' "$GM" | json "'Marketplace' in [b['name'] for b in d['branches']]")" True

echo "All $pass marketplace checkout checks passed."
