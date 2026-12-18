#!/usr/bin/env bash
# Payment flow against the fake Paystack (test/fake-paystack.mjs) and a running, seeded API started with
# PAYSTACK_SECRET_KEY=sk_test_fake PAYSTACK_BASE_URL=http://localhost:4010. Needs psql and DATABASE_URL.
source "$(dirname "$0")/lib.sh"
restock
P="${FAKE_PAYSTACK_URL:-http://localhost:4010}"
phone() { random_phone; }

PRODUCTS=$(curl -sf "$B/products?limit=60")
variant() { echo "$PRODUCTS" | json "[p['variantId'] for p in d['items'] if p['slug']=='$1'][0]"; }
APPLE=$(variant green-apples); MUG=$(variant ceramic-mug); VEG=$(variant mixed-vegetables); VIT=$(variant vitamin-d3-supplement)
LINES="[{\"variantId\":\"$APPLE\",\"quantity\":2},{\"variantId\":\"$MUG\",\"quantity\":1},{\"variantId\":\"$VEG\",\"quantity\":1},{\"variantId\":\"$VIT\",\"quantity\":1}]"
order() { # payment method, lines, [coupon]
  local ph; ph=$(phone)
  curl -sf -X POST "$B/orders" -H 'content-type: application/json' \
    -d "{\"fulfillmentType\":\"pickup\",\"lines\":$2,${3:+\"couponCode\":\"$3\",}\"paymentMethod\":\"$1\",\"customer\":{\"fullName\":\"Pay Tester\",\"phone\":\"$ph\"}}"
}
stock() { sql "select quantity_available from inventory i join orders o on o.branch_id = i.branch_id where o.order_number = '$1' and i.product_variant_id = '$2'"; }

# 1. Card order opens a Paystack checkout for the server's total.
O=$(order card "[{\"variantId\":\"$APPLE\",\"quantity\":3}]")
REF=$(echo "$O" | json "d['paymentReference']"); NUM=$(echo "$O" | json "d['orderNumber']")
check "order returns the Paystack checkout URL" "$(echo "$O" | json "d['paymentUrl']")" "$P/pay/$REF"
check "reference starts with the order number" "$(echo "$REF" | cut -d- -f1-2)" "$NUM"
TX=$(curl -sf "$P/__control/$REF")
check "Paystack charged the order total in kobo" "$(echo "$TX" | json "d['amount']")" "$(echo "$O" | json "d['total']")"
check "card shows only the card channel" "$(echo "$TX" | json "d['channels']")" "['card']"
check "guest gets a placeholder email" "$(echo "$TX" | json "d['email'].endswith('@shoppers.basepoint.name.ng')")" True
check "callback goes to the storefront" "$(echo "$TX" | json "d['callback_url']")" "http://localhost:3000/checkout/callback"

S=$(curl -sf "$B/payments/$REF")
check "unpaid before the shopper pays" "$(echo "$S" | json "d['outcome']")" unpaid
check "order still awaiting payment" "$(sql "select status from orders where order_number = '$NUM'")" pending_payment

# 2. Webhooks must be signed with the secret key.
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/payments/paystack/webhook" -H 'content-type: application/json' \
  -H 'x-paystack-signature: deadbeef' -d "{\"event\":\"charge.success\",\"data\":{\"reference\":\"$REF\",\"status\":\"success\",\"amount\":1,\"currency\":\"NGN\"}}")
check "unsigned webhook rejected (401)" "$CODE" 401
check "forged webhook didn't mark it paid" "$(sql "select status from orders where order_number = '$NUM'")" pending_payment

# 3. Paystack confirms: order paid, stock taken once, shopper notified.
BEFORE=$(stock "$NUM" "$APPLE")
check "signed webhook accepted" "$(curl -sf -X POST "$P/__control/$REF/succeed" | json "d['webhookStatus']")" 200
check "order is paid" "$(sql "select status from orders where order_number = '$NUM'")" paid
check "payment marked successful" "$(sql "select status from payments where gateway_reference = '$REF'")" successful
check "3 apples taken from stock" "$(stock "$NUM" "$APPLE")" "$((BEFORE - 3))"
check "payment_confirmed notification queued" \
  "$(sql "select count(*) > 0 from notifications n join orders o on o.id = n.order_id where o.order_number = '$NUM' and n.event_type = 'payment_confirmed'")" t
curl -sf -X POST "$P/__control/$REF/webhook" >/dev/null
check "repeated webhook takes no more stock" "$(stock "$NUM" "$APPLE")" "$((BEFORE - 3))"
S=$(curl -sf "$B/payments/$REF")
check "shopper sees paid" "$(echo "$S" | json "d['outcome']") $(echo "$S" | json "d['canRetry']")" "paid False"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/payments/$REF/retry")
check "paid order can't be paid again (409)" "$CODE" 409

# 4. No webhook (e.g. local dev): the shopper's return verifies with Paystack. Coupon counted on payment.
USED=$(sql "select times_used from promotions where code = 'BASE10'")
O=$(order bank_transfer "$LINES" BASE10)
REF=$(echo "$O" | json "d['paymentReference']"); NUM=$(echo "$O" | json "d['orderNumber']")
check "bank transfer shows only transfer" "$(curl -sf "$P/__control/$REF" | json "d['channels']")" "['bank_transfer']"
check "coupon not counted before payment" "$(sql "select times_used from promotions where code = 'BASE10'")" "$USED"
curl -sf -X POST "$P/__control/$REF/succeed?webhook=0" >/dev/null
check "return page confirms the payment" "$(curl -sf "$B/payments/$REF" | json "d['outcome']")" paid
check "order is paid without a webhook" "$(sql "select status from orders where order_number = '$NUM'")" paid
check "coupon counted once paid" "$(sql "select times_used from promotions where code = 'BASE10'")" "$((USED + 1))"

# 5. Cancelled on Paystack: try again opens a new attempt for the same order.
O=$(order mobile_money "[{\"variantId\":\"$MUG\",\"quantity\":1}]")
REF=$(echo "$O" | json "d['paymentReference']"); NUM=$(echo "$O" | json "d['orderNumber']")
check "mobile money offers all channels" "$(curl -sf "$P/__control/$REF" | json "d.get('channels')")" None
S=$(curl -sf "$B/payments/$REF")
check "cancelled payment can be retried" "$(echo "$S" | json "d['outcome']") $(echo "$S" | json "d['canRetry']")" "unpaid True"
R=$(curl -sf -X POST "$B/payments/$REF/retry")
REF2=$(echo "$R" | json "d['paymentReference']")
check "retry has a new reference for the same order" "$(echo "$REF2" | cut -d- -f1-2) $([[ $REF2 != "$REF" ]] && echo new)" "$NUM new"
check "retry returns a checkout URL" "$(echo "$R" | json "d['paymentUrl']")" "$P/pay/$REF2"
TRACK=$(call GET "/me/orders/$NUM" "" "$(signin_phone "$(sql "select u.phone from users u join orders o on o.user_id = u.id where o.order_number = '$NUM'")")")
check "tracking page gets the latest attempt for Pay now" "$(echo "$TRACK" | json "d['paymentReference']")" "$REF2"
curl -sf -X POST "$P/__control/$REF2/succeed" >/dev/null
check "old attempt now reports the order paid" "$(curl -sf "$B/payments/$REF" | json "d['outcome']")" paid

# 6. Wrong amount: not accepted, flagged for staff.
O=$(order card "[{\"variantId\":\"$VEG\",\"quantity\":1}]")
REF=$(echo "$O" | json "d['paymentReference']"); NUM=$(echo "$O" | json "d['orderNumber']")
curl -sf -X POST "$P/__control/$REF/amount?kobo=100" >/dev/null
curl -sf -X POST "$P/__control/$REF/succeed" >/dev/null
check "underpaid order stays unpaid" "$(sql "select status from orders where order_number = '$NUM'")" pending_payment
check "underpayment logged for staff" "$(sql "select count(*) from audit_logs where action = 'payment_amount_mismatch' and details->>'reference' = '$REF'")" 1

# 7. Paystack unreachable: the order is kept and the shopper can retry.
curl -sf -X POST "$P/__control/down" >/dev/null
O=$(order card "[{\"variantId\":\"$VEG\",\"quantity\":1}]")
REF=$(echo "$O" | json "d['paymentReference']")
check "order saved even when Paystack is down" "$(echo "$O" | json "d['status']") $(echo "$O" | json "d['paymentUrl']")" "pending_payment None"
check "failed attempt can be retried" "$(curl -sf "$B/payments/$REF" | json "d['canRetry']")" True
curl -sf -X POST "$P/__control/up" >/dev/null
check "retry works once Paystack is back" "$(curl -sf -X POST "$B/payments/$REF/retry" | json "d['paymentUrl'].startswith('$P/pay/')")" True

echo "All $pass payment checks passed."
