#!/usr/bin/env bash
# Shops' money: what a delivered order earns (held while the return window is open), moving it to
# available, withdrawing it by Paystack transfer, and every way a transfer can go wrong (refused, needs
# approval, fails, comes back, or never answers) without money being lost or paid twice. Needs the seeded
# API with the fake Paystack (as in CI), psql, DATABASE_URL and SEED_STAFF_PASSWORD, and the API started
# with UNPAID_SWEEP_SECONDS=2.
source "$(dirname "$0")/lib.sh"
GM_EMAIL="${SEED_STAFF_EMAIL:-manager@sidiandsons.example}"
GM_PASSWORD="${SEED_STAFF_PASSWORD:?set SEED_STAFF_PASSWORD (and seed with it)}"
P="${FAKE_PAYSTACK_URL:-http://localhost:4010}"
PW="VendorPass-2026!"
RUN="$RANDOM$RANDOM"
X="$JARS/shop-x"; Y="$JARS/shop-y"; GM="$JARS/gm"; AISHA="$JARS/aisha"
acct() { printf '%s%04d%s' "$1" $((RANDOM % 10000)) "$2"; }

apply() { call POST /vendor/auth/apply "{\"ownerName\":\"Zainab Bello\",\"email\":\"$2\",\"phone\":\"$(random_phone)\",\"password\":\"$PW\",\"businessName\":\"$3\",\"state\":\"Kaduna\",\"city\":\"Kaduna\"}" "$1"; }
upload() { curl -s -o /dev/null -w '%{http_code}' -X POST "$B/vendor/documents" -b "$1" -F "kind=$2" -F "file=@$3;type=$4"; }
approved_vendor() { # JAR EMAIL SHOP-NAME ACCOUNT -> the shop's id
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
new_product() { # JAR NAME PRICE-KOBO STOCK -> "<product id> <variant id>"
  local jar="$1" made id
  made=$(call POST /vendor/products "{\"name\":\"$2\",\"categoryId\":\"$CAT\",\"description\":\"A product with a long enough description to be reviewed.\",\"variants\":[{\"variantName\":\"Each\",\"price\":$3,\"stock\":$4}]}" "$jar")
  id=$(echo "$made" | json "d['id']")
  curl -s -o /dev/null -X POST "$B/vendor/products/$id/photos" -b "$jar" -F "photo=@$JARS/photo1.png;type=image/png"
  call POST "/vendor/products/$id/submit" '' "$jar" >/dev/null
  call POST "/admin/vendor-products/$id/approve" '' "$GM" >/dev/null
  echo "$id $(echo "$made" | json "d['variants'][0]['id']")"
}
lines() { local out="" item; for item in "$@"; do out="${out:+$out,}{\"variantId\":\"${item%%:*}\",\"quantity\":${item##*:}}"; done; echo "[$out]"; }
place() {
  local ph; ph=$(random_phone)
  curl -s -X POST "$B/orders" -H 'content-type: application/json' \
    -d "{\"fulfillmentType\":\"delivery\",\"lines\":$1,\"paymentMethod\":\"card\",\"address\":{\"label\":\"Home\",\"fullName\":\"Buyer Test\",\"phone\":\"$ph\",\"line1\":\"12 Test Road\",\"area\":\"Barnawa\",\"city\":\"Kaduna\",\"state\":\"Kaduna\"},\"customer\":{\"fullName\":\"Buyer Test\",\"phone\":\"$ph\"}}"
}
pay() { curl -sf -X POST "$P/__control/$1/succeed" >/dev/null; }
sub_id() { sql "select id from sub_orders where sub_order_number = '$1'"; }
wait_for() { local i; for i in $(seq 1 "$3"); do [ "$(sql "$1")" = "$2" ] && return 0; sleep 1; done; return 1; }
mode() { curl -sf -X POST "$P/__control/transfers/mode?mode=$1" >/dev/null; }
bal() { call GET /vendor/earnings '' "$1" | json "d['balances']['$2']"; } # JAR pending|available|paidOut
last_ref() { sql "select reference from payouts where vendor_id = '$1' order by created_at desc limit 1"; }
last_payout() { sql "select status from payouts where vendor_id = '$1' order by created_at desc limit 1"; }
transfer_event() { curl -sf -X POST "$P/__control/transfer/$1/$2${3:+?webhook=0}" >/dev/null; } # REFERENCE success|failed|reversed [nowebhook]
# A delivered order that has finished its return window: JAR VARIANT -> the sub-order's id
earn() {
  local o num sid
  o=$(place "$(lines "$2:1")"); num=$(echo "$o" | json "d['orderNumber']"); pay "$(echo "$o" | json "d['paymentReference']")"
  sid=$(sub_id "$num-1")
  call POST "/vendor/orders/$sid/accept" '' "$1" >/dev/null
  call POST "/vendor/orders/$sid/packed" '' "$1" >/dev/null
  call POST "/admin/marketplace-orders/$sid/picked-up" '' "$GM" >/dev/null
  call POST "/admin/marketplace-orders/$sid/delivered" '' "$GM" >/dev/null
  sql "update sub_orders set release_at = now() - interval '1 minute' where id = '$sid'" >/dev/null
  wait_for "select status from sub_orders where id = '$sid'" completed 20 || true
  echo "$sid"
}

printf '%%PDF-1.4\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/cac.pdf"
printf '\x89PNG\r\n\x1a\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/id.png"
printf '\x89PNG\r\n\x1a\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/photo1.png"
call POST /admin/auth/sign-in "{\"email\":\"$GM_EMAIL\",\"password\":\"$GM_PASSWORD\"}" "$GM" >/dev/null
call POST /admin/auth/sign-in "{\"email\":\"aisha@sidiandsons.ng\",\"password\":\"SidiStaff2026!\"}" "$AISHA" >/dev/null
call PUT /admin/marketplace '{"live":true,"defaultCommissionBps":1000,"deliveryFeeKobo":150000,"returnWindowDays":7,"minPayoutKobo":100000}' "$GM" >/dev/null
mode pending

echo "== setting up =="
VX=$(approved_vendor "$X" "po.x.$RUN@example.test" "Ankara House $RUN" "$(acct 77 1111)")
VY=$(approved_vendor "$Y" "po.y.$RUN@example.test" "Beads and Bags $RUN" "$(acct 55 2222)")
CAT=$(call GET /vendor/categories '' "$X" | json "d['categories'][0]['id']")
read -r PX VARX < <(new_product "$X" "Ankara fabric $RUN" 1000000 40)
read -r PY VARY < <(new_product "$Y" "Bead keyring $RUN" 50000 10)
check "a new shop has earned nothing" "$(bal "$X" pending) $(bal "$X" available) $(bal "$X" paidOut)" "0 0 0"
check "...and can't withdraw yet" "$(call GET /vendor/earnings '' "$X" | json "d['canWithdraw'], d['blockedReason']")" "False There's nothing to pay out yet."

echo "== earning =="
O=$(place "$(lines "$VARX:1")"); NUM=$(echo "$O" | json "d['orderNumber']"); pay "$(echo "$O" | json "d['paymentReference']")"
S1=$(sub_id "$NUM-1")
check "a paid order earns nothing until it is delivered" "$(bal "$X" pending)" 0
call POST "/vendor/orders/$S1/accept" '' "$X" >/dev/null; call POST "/vendor/orders/$S1/packed" '' "$X" >/dev/null
call POST "/admin/marketplace-orders/$S1/picked-up" '' "$GM" >/dev/null
check "...or collected" "$(bal "$X" pending)" 0
call POST "/admin/marketplace-orders/$S1/delivered" '' "$GM" >/dev/null
check "delivery books the sale and the commission, held as pending" "$(bal "$X" pending) $(bal "$X" available)" "900000 0"
check "...as two entries" "$(sql "select string_agg(entry_type || ' ' || bucket || ' ' || amount, ', ' order by entry_type::text) from ledger_entries where sub_order_id = '$S1'")" "commission pending -1000.00, sale pending 10000.00"
check "...each with its own key (so a repeat can't double it)" "$(sql "select string_agg(idempotency_key, ',' order by idempotency_key) from ledger_entries where sub_order_id = '$S1'")" "commission:$S1,sale:$S1"
check "the ledger doesn't hold the delivery fee (that pays the dispatch company)" "$(sql "select count(*) from ledger_entries where entry_type = 'delivery_fee'")" 0
check "the shop can't withdraw pending money" "$(status_of POST /vendor/payouts '' "$X")" 409
check "another shop sees none of it" "$(bal "$Y" pending)" 0
check "...nor the entries" "$(call GET /vendor/earnings/entries '' "$Y" | json "d['total']")" 0
check "the shop reads its entries in plain words" "$(call GET /vendor/earnings/entries '' "$X" | json "sorted(e['label'] for e in d['items'])")" "['Sale', 'Base Point commission']"
check "staff aren't vendors" "$(status_of GET /vendor/earnings '' "$GM")" 401

echo "== the return window closes =="
sql "update sub_orders set release_at = now() - interval '1 minute' where id = '$S1'" >/dev/null
check "the part completes" "$(wait_for "select status from sub_orders where id = '$S1'" completed 20 && echo completed)" completed
check "the money moves from pending to available" "$(bal "$X" pending) $(bal "$X" available)" "0 900000"
check "...as two release entries that cancel out" "$(sql "select count(*) || ' ' || sum(amount) from ledger_entries where sub_order_id = '$S1' and entry_type = 'release'")" "2 0.00"
sleep 5
check "...and sweeping again doesn't release twice" "$(sql "select count(*) from ledger_entries where sub_order_id = '$S1' and entry_type = 'release'")" 2
check "the shop can now withdraw" "$(call GET /vendor/earnings '' "$X" | json "d['canWithdraw'], d['bankAccount']['accountLast4'] != ''")" "True True"

echo "== a payout that is too small =="
S_Y=$(earn "$Y" "$VARY")
check "a small shop earns a little (₦500 less 10%)" "$(bal "$Y" available)" 45000
check "...and can't withdraw less than the minimum" "$(call POST /vendor/payouts '' "$Y" | json "d['message']")" "The smallest payout is ₦1,000. You have ₦450 available."
check "...the shop is told why in advance" "$(call GET /vendor/earnings '' "$Y" | json "d['canWithdraw'], d['blockedReason']")" "False The smallest payout is ₦1,000."

echo "== withdrawing =="
mode pending
check "branch managers can't pay out" "$(status_of POST "/admin/payouts/vendors/$VX" '' "$AISHA")" 403
check "the shop withdraws" "$(call POST /vendor/payouts '' "$X" | json "d['status']")" processing
REF1=$(last_ref "$VX")
check "...the whole available balance leaves the books at once" "$(bal "$X" available) $(bal "$X" paidOut)" "0 900000"
check "...as one payout entry" "$(sql "select entry_type || ' ' || bucket || ' ' || amount from ledger_entries where payout_id = (select id from payouts where reference = '$REF1')")" "payout available -9000.00"
check "...sent to Paystack under our own reference" "$(sql "select paystack_transfer_code is not null and reference like 'po-%' from payouts where reference = '$REF1'")" t
check "a second payout can't start while one is on its way" "$(status_of POST /vendor/payouts '' "$X")" 409
check "...nor can staff start one" "$(status_of POST "/admin/payouts/vendors/$VX" '' "$GM")" 409
check "the shop sees it in its payouts" "$(call GET /vendor/payouts '' "$X" | json "d['items'][0]['status'], d['items'][0]['amount']")" "processing 900000"
check "another shop doesn't" "$(call GET /vendor/payouts '' "$Y" | json "len(d['items'])")" 0
transfer_event "$REF1" success
check "Paystack confirms: the payout is paid" "$(last_payout "$VX")" paid
check "...with the date it arrived" "$(sql "select paid_at is not null from payouts where reference = '$REF1'")" t
check "...and the books don't change" "$(bal "$X" available) $(bal "$X" paidOut)" "0 900000"
check "...a repeat of the confirmation changes nothing" "$(transfer_event "$REF1" success; sql "select count(*) from ledger_entries where payout_id = (select id from payouts where reference = '$REF1')")" 1

echo "== when a payout goes wrong =="
earn "$X" "$VARX" >/dev/null
check "the shop has money again" "$(bal "$X" available)" 900000
mode reject
check "Paystack refuses (not enough balance): the payout fails at once" "$(call POST /vendor/payouts '' "$X" | json "d['status']")" failed
check "...the money is back" "$(bal "$X" available)" 900000
check "...with one entry out and one back" "$(sql "select string_agg(entry_type::text, ',' order by entry_type::text) from ledger_entries where payout_id = '$(sql "select id from payouts where vendor_id = '$VX' order by created_at desc limit 1")'")" "payout,payout_reversal"
check "the shop isn't told about the platform's balance" "$(call GET /vendor/payouts '' "$X" | json "d['items'][0]['failureReason']")" None
check "staff are told why" "$(call GET "/admin/payouts/vendors/$VX" '' "$GM" | json "d['payouts'][0]['failureReason']")" "Your balance is not enough to fulfil this request"
mode otp
check "Paystack wanting someone to approve it counts as a failure" "$(call POST /vendor/payouts '' "$X" | json "d['status']")" failed
check "...the money is back again" "$(bal "$X" available)" 900000
check "...and staff are told how to fix it" "$(call GET "/admin/payouts/vendors/$VX" '' "$GM" | json "'transfer approval' in d['payouts'][0]['failureReason']")" True
mode pending
call POST /vendor/payouts '' "$X" >/dev/null; REF2=$(last_ref "$VX")
transfer_event "$REF2" failed
check "a transfer that fails later returns the money" "$(last_payout "$VX") $(bal "$X" available)" "failed 900000"
transfer_event "$REF2" failed
check "...once, however many times Paystack says so" "$(sql "select count(*) from ledger_entries where entry_type = 'payout_reversal' and payout_id = (select id from payouts where reference = '$REF2')")" 1
mode success
call POST /vendor/payouts '' "$X" >/dev/null; REF3=$(last_ref "$VX")
check "an instant success is paid" "$(last_payout "$VX")" paid
transfer_event "$REF3" reversed
check "a transfer the bank sends back is returned to the shop" "$(last_payout "$VX") $(bal "$X" available)" "reversed 900000"
mode hang
check "when Paystack doesn't answer, the payout waits" "$(call POST /vendor/payouts '' "$X" | json "d['status']")" processing
REF4=$(last_ref "$VX")
# (the first payout, 900000, was paid earlier; this one is on its way)
check "...with the money held, not lost" "$(bal "$X" available) $(bal "$X" paidOut)" "0 1800000"
mode pending
transfer_event "$REF4" success nowebhook
sql "update payouts set initiated_at = now() - interval '5 minutes' where reference = '$REF4'" >/dev/null
check "...and the sweep finds out it went through" "$(wait_for "select status from payouts where reference = '$REF4'" paid 20 && echo paid)" paid

echo "== who may be paid =="
earn "$X" "$VARX" >/dev/null
call POST "/admin/vendors/$VX/suspend" '{"reason":"Checking a complaint about this shop."}' "$GM" >/dev/null
call POST /vendor/auth/sign-in "{\"email\":\"po.x.$RUN@example.test\",\"password\":\"$PW\"}" "$X" >/dev/null
check "a suspended shop can't withdraw" "$(status_of POST /vendor/payouts '' "$X")" 403
check "...and staff can't pay it either" "$(status_of POST "/admin/payouts/vendors/$VX" '' "$GM")" 409
call POST "/admin/vendors/$VX/reinstate" '' "$GM" >/dev/null
call POST /vendor/auth/sign-in "{\"email\":\"po.x.$RUN@example.test\",\"password\":\"$PW\"}" "$X" >/dev/null
echo "== two withdrawals at once =="
(curl -s -o /dev/null -w '%{http_code}\n' -X POST "$B/vendor/payouts" -b "$X" > "$JARS/race1") &
(curl -s -o /dev/null -w '%{http_code}\n' -X POST "$B/vendor/payouts" -b "$X" > "$JARS/race2") &
wait
check "exactly one goes through" "$(cat "$JARS/race1" "$JARS/race2" | sort | tr '\n' ' ')" "201 409 "
check "...so only one payout was made" "$(sql "select count(*) from payouts where vendor_id = '$VX' and status = 'processing'")" 1
transfer_event "$(last_ref "$VX")" success

echo "== staff =="
earn "$X" "$VARX" >/dev/null
check "staff can pay a shop now" "$(call POST "/admin/payouts/vendors/$VX" '' "$GM" | json "d['status']")" processing
check "...recorded as asked for by a person" "$(sql "select requested_by is not null from payouts where reference = '$(last_ref "$VX")'")" t
transfer_event "$(last_ref "$VX")" success
check "a shop below the minimum can't be paid" "$(status_of POST "/admin/payouts/vendors/$VY" '' "$GM")" 409
ADMIN=$(call GET /admin/payouts '' "$GM")
check "staff see every payout, newest first" "$(echo "$ADMIN" | json "len(d['items']) >= 6")" True
check "...and what the platform owes its shops" "$(echo "$ADMIN" | json "d['liabilities']['owedAvailable'] >= 45000")" True
check "branch managers can't see payouts" "$(status_of GET /admin/payouts '' "$AISHA")" 403
check "...or one shop's books" "$(status_of GET "/admin/payouts/vendors/$VX" '' "$AISHA")" 403

echo "== the books balance =="
check "each shop's balances are the sum of its entries" "$(sql "select (sum(amount) = ($(bal "$X" pending) + $(bal "$X" available)) / 100.0) from ledger_entries where vendor_id = '$VX'")" t
check "...for every shop" "$(sql "select count(*) from (select vendor_id, sum(amount) filter (where bucket='pending') p from ledger_entries group by vendor_id) t where p < 0")" 0
check "payouts and their entries agree (paid or on its way, less any returned)" "$(sql "select coalesce(sum(p.amount),0) = coalesce(-(select sum(amount) from ledger_entries where vendor_id = '$VX' and entry_type in ('payout','payout_reversal')),0) from payouts p where p.vendor_id = '$VX' and p.status in ('processing','paid')")" t
mode pending

echo "All $pass vendor payout checks passed."
