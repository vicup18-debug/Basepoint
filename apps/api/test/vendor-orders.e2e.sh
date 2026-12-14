#!/usr/bin/env bash
# What happens to each shop's part of a marketplace order after it is paid: the shop accepts or
# declines and packs it, the dispatch company collects and delivers it (staff record those steps),
# a shop that doesn't answer loses the order, and a shopper is refunded only the part that fell
# through. Needs the seeded API with the fake Paystack (as in CI), psql, DATABASE_URL and
# SEED_STAFF_PASSWORD, and the API started with UNPAID_SWEEP_SECONDS=2.
source "$(dirname "$0")/lib.sh"
GM_EMAIL="${SEED_STAFF_EMAIL:-manager@sidiandsons.example}"
GM_PASSWORD="${SEED_STAFF_PASSWORD:?set SEED_STAFF_PASSWORD (and seed with it)}"
P="${FAKE_PAYSTACK_URL:-http://localhost:4010}"
PW="VendorPass-2026!"
RUN="$RANDOM$RANDOM"
X="$JARS/shop-x"; Y="$JARS/shop-y"; GM="$JARS/gm"; AISHA="$JARS/aisha"
acct() { printf '%s%04d%s' "$1" $((RANDOM % 10000)) "$2"; }

apply() { # JAR EMAIL SHOP-NAME
  call POST /vendor/auth/apply "{\"ownerName\":\"Zainab Bello\",\"email\":\"$2\",\"phone\":\"$(random_phone)\",\"password\":\"$PW\",\"businessName\":\"$3\",\"state\":\"Kaduna\",\"city\":\"Kaduna\"}" "$1"
}
upload() { curl -s -o /dev/null -w '%{http_code}' -X POST "$B/vendor/documents" -b "$1" -F "kind=$2" -F "file=@$3;type=$4"; }
approved_vendor() { # JAR EMAIL SHOP-NAME ACCOUNT -> the shop's id, once staff have approved it
  local jar="$1" vid doc
  apply "$jar" "$2" "$3" >/dev/null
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
lines() { local out="" item; for item in "$@"; do out="${out:+$out,}{\"variantId\":\"${item%%:*}\",\"quantity\":${item##*:}}"; done; echo "[$out]"; }
place() { # LINES-JSON -> the order JSON (paid by card, not yet paid)
  local ph; ph=$(random_phone)
  curl -s -X POST "$B/orders" -H 'content-type: application/json' \
    -d "{\"fulfillmentType\":\"delivery\",\"lines\":$1,\"paymentMethod\":\"card\",\"address\":{\"label\":\"Home\",\"fullName\":\"Buyer Test\",\"phone\":\"$ph\",\"line1\":\"12 Test Road\",\"area\":\"Barnawa\",\"city\":\"Kaduna\",\"state\":\"Kaduna\",\"landmark\":\"Near the mosque\"},\"customer\":{\"fullName\":\"Buyer Test\",\"phone\":\"$ph\"}}"
}
pay() { curl -sf -X POST "$P/__control/$1/succeed" >/dev/null; }
stock() { sql "select quantity_available from variant_stock where product_variant_id = '$1'"; }
order_status() { sql "select status from orders where order_number = '$1'"; }
sub() { sql "select $2 from sub_orders where sub_order_number = '$1'"; }
sub_id() { sql "select id from sub_orders where sub_order_number = '$1'"; }
wait_for() { local i; for i in $(seq 1 "$3"); do [ "$(sql "$1")" = "$2" ] && return 0; sleep 1; done; return 1; }

printf '%%PDF-1.4\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/cac.pdf"
printf '\x89PNG\r\n\x1a\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/id.png"
printf '\x89PNG\r\n\x1a\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/photo1.png"
call POST /admin/auth/sign-in "{\"email\":\"$GM_EMAIL\",\"password\":\"$GM_PASSWORD\"}" "$GM" >/dev/null
call POST /admin/auth/sign-in "{\"email\":\"aisha@sidiandsons.ng\",\"password\":\"SidiStaff2026!\"}" "$AISHA" >/dev/null
call PUT /admin/marketplace '{"live":true,"deliveryFeeKobo":150000,"returnWindowDays":7,"vendorAcceptHours":24}' "$GM" >/dev/null

echo "== setting up =="
VX=$(approved_vendor "$X" "vo.x.$RUN@example.test" "Ankara House $RUN" "$(acct 77 1111)")
VY=$(approved_vendor "$Y" "vo.y.$RUN@example.test" "Beads and Bags $RUN" "$(acct 55 2222)")
CAT=$(call GET /vendor/categories '' "$X" | json "d['categories'][0]['id']")
read -r PX VARX < <(new_product "$X" "Ankara fabric $RUN" 1000000 5)
read -r PY VARY < <(new_product "$Y" "Bead necklace $RUN" 400000 10)
O=$(place "$(lines "$VARX:1" "$VARY:2")"); NUM=$(echo "$O" | json "d['orderNumber']"); OID=$(echo "$O" | json "d['id']")
SX=$(sub_id "$NUM-1"); SY=$(sub_id "$NUM-2")
check "a shop can't see an order that hasn't been paid" "$(status_of GET "/vendor/orders/$SX" '' "$X")" 404
check "...it isn't in the list either" "$(call GET /vendor/orders '' "$X" | json "'$SX' in [o['id'] for o in d['items']]")" False
pay "$(echo "$O" | json "d['paymentReference']")"
check "paying opens each shop's part" "$(sub "$NUM-1" status) $(sub "$NUM-2" status)" "awaiting_vendor awaiting_vendor"
if [ -n "${API_LOG:-}" ]; then
  check "each shop is emailed about its new order" "$([ "$(grep -c "New order $NUM-" "$API_LOG")" -ge 2 ] && echo yes)" yes
fi

echo "== what a shop sees =="
LX=$(call GET /vendor/orders '' "$X")
check "a shop sees only its own part of the order" "$(echo "$LX" | json "[o['number'] for o in d['items'] if o['orderNumber']=='$NUM']")" "['$NUM-1']"
check "...waiting for it to accept" "$(echo "$LX" | json "d['counts']['awaiting_vendor'] >= 1")" True
check "...with the buyer's first name only" "$(echo "$LX" | json "[o['buyerFirstName'] for o in d['items'] if o['orderNumber']=='$NUM']")" "['Buyer']"
DX=$(call GET "/vendor/orders/$SX" '' "$X")
check "the shop sees what to pack" "$(echo "$DX" | json "[(i['quantity'], i['name'].startswith('Ankara')) for i in d['items']]")" "[(1, True)]"
check "...what it earns after commission" "$(echo "$DX" | json "d['money']['subtotal'], d['money']['commission'], d['money']['net'], d['money']['commissionRateBps']")" "1000000 100000 900000 1000"
check "...and that delivery is not its money" "$(echo "$DX" | json "d['money']['deliveryFee']")" 150000
check "...but not where the parcel is going" "$(echo "$DX" | json "d['delivery']")" None
check "...or the buyer's phone number" "$(echo "$DX" | grep -c "Test Road" || true)" 0
check "another shop can't open it" "$(status_of GET "/vendor/orders/$SX" '' "$Y")" 404
check "...or accept it" "$(status_of POST "/vendor/orders/$SX/accept" '' "$Y")" 404
check "staff aren't vendors" "$(status_of POST "/vendor/orders/$SX/accept" '' "$GM")" 401

echo "== accepting, declining, packing =="
check "a shop can't pack what it hasn't accepted" "$(status_of POST "/vendor/orders/$SX/packed" '' "$X")" 409
check "the shop accepts" "$(call POST "/vendor/orders/$SX/accept" '' "$X" | json "d['status']")" accepted
check "...once only" "$(status_of POST "/vendor/orders/$SX/accept" '' "$X")" 409
check "declining needs a reason" "$(status_of POST "/vendor/orders/$SY/decline" '{"reason":"no"}' "$Y")" 400
check "the other shop declines" "$(call POST "/vendor/orders/$SY/decline" '{"reason":"Out of beads, sorry."}' "$Y" | json "d['status']")" cancelled
check "...its stock goes back" "$(stock "$VARY")" 10
check "...and the shopper is refunded just that shop's part" "$(sql "select refunded_amount from orders where id = '$OID'")" 9500.00
check "...the other shop's part carries on" "$(sub "$NUM-1" status)" accepted
check "...and the whole order isn't cancelled" "$(order_status "$NUM")" paid
check "a declined part can't be declined again" "$(status_of POST "/vendor/orders/$SY/decline" '{"reason":"Out of beads again"}' "$Y")" 409
check "...or accepted" "$(status_of POST "/vendor/orders/$SY/accept" '' "$Y")" 409
check "the shop packs its part" "$(call POST "/vendor/orders/$SX/packed" '' "$X" | json "d['status']")" packed
check "...and the order shows as packed (the cancelled part doesn't hold it up)" "$(order_status "$NUM")" packed

echo "== the dispatch company =="
check "branch managers can't see marketplace orders" "$(status_of GET /admin/marketplace-orders '' "$AISHA")" 403
AL=$(call GET "/admin/marketplace-orders?status=packed" '' "$GM")
check "staff see the parcel waiting for pickup" "$(echo "$AL" | json "'$SX' in [o['id'] for o in d['items']]")" True
AD=$(call GET "/admin/marketplace-orders/$SX" '' "$GM")
check "...with where to collect it" "$(echo "$AD" | json "d['shop']['addressLine'], d['shop']['city']")" "12 Market Road, Kaduna Kaduna"
check "...and where to take it" "$(echo "$AD" | json "d['delivery']['line1'], d['delivery']['landmark']")" "12 Test Road Near the mosque"
check "a parcel can't be delivered before it is collected" "$(status_of POST "/admin/marketplace-orders/$SX/delivered" '' "$GM")" 409
check "a shop can't mark its own parcel collected" "$(status_of POST "/admin/marketplace-orders/$SX/picked-up" '' "$X")" 401
check "staff record the pickup" "$(call POST "/admin/marketplace-orders/$SX/picked-up" '' "$GM" | json "d['status']")" with_courier
check "...and the order is on its way" "$(order_status "$NUM")" dispatched
check "a collected parcel can't be collected twice" "$(status_of POST "/admin/marketplace-orders/$SX/picked-up" '' "$GM")" 409
check "a shop can't decline once the parcel has left" "$(status_of POST "/vendor/orders/$SX/decline" '{"reason":"changed my mind"}' "$X")" 409
check "staff record the delivery" "$(call POST "/admin/marketplace-orders/$SX/delivered" '' "$GM" | json "d['status']")" delivered
check "...and the order is delivered" "$(order_status "$NUM")" delivered
check "the shop's payment waits for the return window (7 days)" "$(sub "$NUM-1" "release_at > now() + interval '6 days 23 hours' and release_at < now() + interval '7 days 1 hour'")" t
check "the order's history says what happened" "$(sql "select count(*) >= 5 from order_status_events where order_id = '$OID'")" t

echo "== a shop on a longer hold =="
sql "update vendors set hold_days_override = 14 where id = '$VY'" >/dev/null
O2=$(place "$(lines "$VARY:1")"); NUM2=$(echo "$O2" | json "d['orderNumber']"); pay "$(echo "$O2" | json "d['paymentReference']")"
S2=$(sub_id "$NUM2-1")
call POST "/vendor/orders/$S2/accept" '' "$Y" >/dev/null; call POST "/vendor/orders/$S2/packed" '' "$Y" >/dev/null
call POST "/admin/marketplace-orders/$S2/picked-up" '' "$GM" >/dev/null; call POST "/admin/marketplace-orders/$S2/delivered" '' "$GM" >/dev/null
check "its payment is held for 14 days" "$(sub "$NUM2-1" "release_at > now() + interval '13 days 23 hours' and release_at < now() + interval '14 days 1 hour'")" t
check "a single-shop order follows its shop" "$(order_status "$NUM2")" delivered

echo "== a shop that doesn't answer =="
O3=$(place "$(lines "$VARX:1" "$VARY:1")"); NUM3=$(echo "$O3" | json "d['orderNumber']"); OID3=$(echo "$O3" | json "d['id']"); pay "$(echo "$O3" | json "d['paymentReference']")"
BEFORE_Y=$(stock "$VARY")
sql "update sub_orders set vendor_accept_deadline = now() - interval '1 minute' where sub_order_number = '$NUM3-2'" >/dev/null
check "the deadline passes and the part is cancelled" "$(wait_for "select status from sub_orders where sub_order_number = '$NUM3-2'" cancelled 15 && echo cancelled)" cancelled
check "...with the reason recorded" "$(sub "$NUM3-2" cancel_reason)" vendor_no_response
check "...the stock goes back" "$(stock "$VARY")" "$((BEFORE_Y + 1))"
check "...the shopper is refunded that part" "$(sql "select refunded_amount from orders where id = '$OID3'")" 5500.00
check "...and the other shop's part is untouched" "$(sub "$NUM3-1" status) $(order_status "$NUM3")" "awaiting_vendor paid"
sql "update sub_orders set vendor_accept_deadline = now() - interval '1 minute' where sub_order_number = '$NUM3-1'" >/dev/null
check "when the last shop doesn't answer either, the order is cancelled" "$(wait_for "select status from orders where id = '$OID3'" cancelled 15 && echo cancelled)" cancelled
check "...and the shopper has everything back" "$(sql "select refunded_amount from orders where id = '$OID3'") $(sql "select string_agg(status::text, ',') from payments where order_id = '$OID3'")" "17000.00 refunded"
check "...and all the stock is back" "$(stock "$VARX")" 4

echo "All $pass vendor order checks passed."
