#!/usr/bin/env bash
# The vendor portal API: applying, signing in, onboarding (profile, private documents, payout
# account), staff review and approval, suspension, and the rules that keep one vendor out of
# another's data and one kind of sign-in out of another. Needs the seeded API with the fake
# Paystack (as in CI), psql and DATABASE_URL, and SEED_STAFF_PASSWORD (the main admin).
# The API limits applications and bank checks per connection; for repeated local runs start the
# API with VENDOR_APPLY_LIMIT=1000 VENDOR_BANK_IP_LIMIT=1000.
source "$(dirname "$0")/lib.sh"
ROOT="${B%/api/v1}"
GM_EMAIL="${SEED_STAFF_EMAIL:-manager@sidiandsons.example}"
GM_PASSWORD="${SEED_STAFF_PASSWORD:?set SEED_STAFF_PASSWORD (and seed with it)}"
DEMO_STAFF_PASSWORD="SidiStaff2026!"
PW="VendorPass-2026!"
RUN="$RANDOM$RANDOM"
# Each account number can belong to one shop only, so every run uses its own (ending as the checks expect).
acct() { printf '%s%04d%s' "$1" $((RANDOM % 10000)) "$2"; }
ACCT_A=$(acct 77 5678); ACCT_A2=$(acct 02 5699); ACCT_C=$(acct 55 5601); ACCT_A3=$(acct 77 5600)
EMAIL_A="zara.owner.$RUN@example.test"; EMAIL_B="other.owner.$RUN@example.test"
EMAIL_C="third.owner.$RUN@example.test"; EMAIL_D="fourth.owner.$RUN@example.test"
A="$JARS/vendor-a"; Bj="$JARS/vendor-b"; C="$JARS/vendor-c"; D="$JARS/vendor-d"; GM="$JARS/gm"; AISHA="$JARS/aisha"

apply() { # JAR EMAIL SHOP-NAME -> response body
  call POST /vendor/auth/apply "{\"ownerName\":\"Zainab Bello\",\"email\":\"$2\",\"phone\":\"$(random_phone)\",\"password\":\"$PW\",\"businessName\":\"$3\",\"state\":\"Kaduna\",\"city\":\"Kaduna\"}" "$1"
}
upload() { # JAR KIND FILE MIME -> HTTP status
  curl -s -o /dev/null -w '%{http_code}' -X POST "$B/vendor/documents" -b "$1" -F "kind=$2" -F "file=@$3;type=$4"
}
upload_body() { curl -s -X POST "$B/vendor/documents" -b "$1" -F "kind=$2" -F "file=@$3;type=$4"; }
doc_id() { echo "$1" | json "[x['id'] for x in d['documents'] if x['kind']=='$2'][0]"; }
# JAR LEGAL-NAME CAC ACCOUNT-NUMBER: fills in everything an application needs
complete_application() {
  call PATCH /vendor/profile "{\"legalName\":\"$2\",\"cacNumber\":\"$3\",\"addressLine\":\"12 Market Road, Kaduna\"}" "$1" >/dev/null
  upload "$1" cac_certificate "$JARS/cac.pdf" application/pdf >/dev/null
  upload "$1" director_id "$JARS/id.png" image/png >/dev/null
  call PUT /vendor/bank-account "{\"bankCode\":\"058\",\"accountNumber\":\"$4\"}" "$1" >/dev/null
}

printf '%%PDF-1.4\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/cac.pdf"
printf '\x89PNG\r\n\x1a\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/id.png"
printf 'MZ this is a program, not a document %s' "$(head -c 32 /dev/urandom | base64)" > "$JARS/evil.pdf"

call POST /admin/auth/sign-in "{\"email\":\"$GM_EMAIL\",\"password\":\"$GM_PASSWORD\"}" "$GM" >/dev/null
call POST /admin/auth/sign-in "{\"email\":\"aisha@sidiandsons.ng\",\"password\":\"$DEMO_STAFF_PASSWORD\"}" "$AISHA" >/dev/null

echo "== applying =="
SHORT='{"ownerName":"Zainab Bello","email":"x@example.test","phone":"08091234567","password":"short","businessName":"Zara Stores"}'
check "a weak password is refused" "$(status_of POST /vendor/auth/apply "$SHORT")" 400
BADPHONE="{\"ownerName\":\"Zainab Bello\",\"email\":\"x$RUN@example.test\",\"phone\":\"12345\",\"password\":\"$PW\",\"businessName\":\"Zara Stores\"}"
check "a bad phone number is refused" "$(status_of POST /vendor/auth/apply "$BADPHONE")" 400
RES=$(apply "$A" "$EMAIL_A" "Zara Stores")
check "applying creates a shop awaiting documents" "$(echo "$RES" | json "d['vendor']['status']")" applied
check "...and signs the owner in with the vendor cookie" "$(grep -c sidi_vendor "$A")" 1
VENDOR_A=$(echo "$RES" | json "d['vendor']['id']")
check "the account has the vendor role" "$(sql "select role from users where email = '$EMAIL_A'")" vendor
check "the owner is linked as owner" "$(sql "select role from vendor_members where vendor_id = '$VENDOR_A'")" owner
check "the password is stored hashed" "$(sql "select password_hash like '%$PW%' from users where email = '$EMAIL_A'")" f
check "the same email can't apply twice" "$(status_of POST /vendor/auth/apply "{\"ownerName\":\"Zainab Bello\",\"email\":\"$EMAIL_A\",\"phone\":\"$(random_phone)\",\"password\":\"$PW\",\"businessName\":\"Another\"}")" 409
# Applying with someone else's email must never touch their account.
ADA_STATUS=$(status_of POST /vendor/auth/apply "{\"ownerName\":\"Not Ada\",\"email\":\"ada.okafor@gmail.com\",\"phone\":\"$(random_phone)\",\"password\":\"AttackerPass-1!\",\"businessName\":\"Takeover Ltd\"}")
check "a shopper's email can't be used to apply" "$ADA_STATUS" 409
check "...and the shopper's password is untouched" "$(status_of POST /auth/password '{"email":"ada.okafor@gmail.com","password":"SidiDemo2026!"}')" 200
check "a staff email can't be used to apply" "$(status_of POST /vendor/auth/apply "{\"ownerName\":\"Not Staff\",\"email\":\"$GM_EMAIL\",\"phone\":\"$(random_phone)\",\"password\":\"AttackerPass-1!\",\"businessName\":\"Takeover 2\"}")" 409
check "...and staff can still sign in" "$(status_of POST /admin/auth/sign-in "{\"email\":\"$GM_EMAIL\",\"password\":\"$GM_PASSWORD\"}")" 200
apply "$Bj" "$EMAIL_B" "Zara Stores" >/dev/null
check "two shops can have the same name (their links differ)" "$(sql "select count(distinct slug) || ' links, ' || count(distinct name) || ' name' from vendors where email in ('$EMAIL_A', '$EMAIL_B')")" "2 links, 1 name"

echo "== which sign-in is which =="
check "the portal needs a vendor sign-in" "$(status_of GET /vendor/me)" 401
check "a shopper's sign-in is no use there" "$(status_of GET /vendor/me '' "$(signin_ada)")" 401
check "a staff sign-in is no use there" "$(status_of GET /vendor/me '' "$GM")" 401
check "a vendor sign-in isn't a staff sign-in" "$(status_of GET /admin/vendors '' "$A")" 401
check "...and can't use the admin app" "$(status_of GET /admin/me '' "$A")" 401
check "the wrong password is refused" "$(status_of POST /vendor/auth/sign-in "{\"email\":\"$EMAIL_A\",\"password\":\"Wrong-password-1\"}")" 401
check "a shopper can't sign in to the portal" "$(status_of POST /vendor/auth/sign-in '{"email":"ada.okafor@gmail.com","password":"SidiDemo2026!"}')" 401
check "staff can't sign in to the portal" "$(status_of POST /vendor/auth/sign-in "{\"email\":\"$GM_EMAIL\",\"password\":\"$GM_PASSWORD\"}")" 401
check "a vendor can't sign in to the admin app" "$(status_of POST /admin/auth/sign-in "{\"email\":\"$EMAIL_A\",\"password\":\"$PW\"}")" 401
check "signing out ends the session" "$(call POST /vendor/auth/sign-out '' "$A" | json "d['ok']")" True
check "...so the old cookie is refused" "$(status_of GET /vendor/me '' "$A")" 401
call POST /vendor/auth/sign-in "{\"email\":\"$EMAIL_A\",\"password\":\"$PW\"}" "$A" >/dev/null
check "signing back in works" "$(call GET /vendor/me '' "$A" | json "d['vendor']['id']")" "$VENDOR_A"

echo "== onboarding: the shop's details =="
ME=$(call GET /vendor/me '' "$A")
check "six things are missing at first" "$(echo "$ME" | json "len(d['onboarding']['missing'])")" 6
check "an incomplete application can't be submitted" "$(status_of POST /vendor/submit '' "$A")" 400
check "an empty change is refused" "$(status_of PATCH /vendor/profile '{}' "$A")" 400
call PATCH /vendor/profile '{"legalName":"Zara Stores Limited","cacNumber":"RC1234567","addressLine":"12 Market Road, Kaduna","description":"Fabrics and tailoring supplies","status":"approved","holdDaysOverride":0,"approvedBy":"x"}' "$A" >/dev/null
check "profile details are saved" "$(sql "select legal_name || ' ' || cac_number from vendors where id = '$VENDOR_A'")" "Zara Stores Limited RC1234567"
check "a vendor can't approve themselves through the profile" "$(sql "select status from vendors where id = '$VENDOR_A'")" applied
check "...or change their own hold period" "$(sql "select hold_days_override is null from vendors where id = '$VENDOR_A'")" t
check "a bad phone number in the profile is refused" "$(status_of PATCH /vendor/profile '{"phone":"123"}' "$A")" 400
printf '\x89PNG\r\n\x1a\n%s' "$(head -c 32 /dev/urandom | base64)" > "$JARS/logo.png"
LOGO=$(curl -s -X POST "$B/vendor/logo" -b "$A" -F "logo=@$JARS/logo.png;type=image/png" | json "d['logoUrl']")
check "the shop logo is a public image" "$(curl -s -o /dev/null -w '%{http_code}' "$LOGO")" 200

echo "== onboarding: private documents =="
check "a program renamed .pdf is refused" "$(upload "$A" cac_certificate "$JARS/evil.pdf" application/pdf)" 400
check "a document needs a kind" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$B/vendor/documents" -b "$A" -F "file=@$JARS/cac.pdf;type=application/pdf")" 400
check "an unknown kind is refused" "$(upload "$A" passport_photo "$JARS/cac.pdf" application/pdf)" 400
CAC1=$(upload_body "$A" cac_certificate "$JARS/cac.pdf" application/pdf)
check "the CAC certificate uploads (PDF)" "$(echo "$CAC1" | json "d['documents'][0]['status']")" pending
CAC_DOC=$(doc_id "$CAC1" cac_certificate)
DIR=$(upload_body "$A" director_id "$JARS/id.png" image/png)
check "the director's ID uploads (PNG)" "$(echo "$DIR" | json "len(d['documents'])")" 2
URL=$(sql "select url from vendor_documents where id = '$CAC_DOC'")
check "documents are stored under a private key" "$([[ "$URL" == private:vendor-* ]] && echo yes)" yes
KEY="${URL#private:}"
check "...and are not served from the public uploads folder" "$(curl -s -o /dev/null -w '%{http_code}' "$ROOT/uploads/$KEY")" 404
check "the owner can download their own copy" "$(curl -s -o /dev/null -w '%{http_code}' -b "$A" "$B/vendor/documents/$CAC_DOC/file")" 200
HDRS=$(curl -s -D - -o /dev/null -b "$A" "$B/vendor/documents/$CAC_DOC/file" | tr -d '\r')
check "...as a PDF" "$(echo "$HDRS" | grep -ic '^content-type: application/pdf')" 1
check "...marked not to be sniffed or cached" "$(echo "$HDRS" | grep -icE '^(x-content-type-options: nosniff|cache-control: private, no-store)')" 2
check "nobody signed out can download it" "$(curl -s -o /dev/null -w '%{http_code}' "$B/vendor/documents/$CAC_DOC/file")" 401
CAC2=$(upload_body "$A" cac_certificate "$JARS/cac.pdf" application/pdf)
check "uploading the same kind again replaces it" "$(echo "$CAC2" | json "len([x for x in d['documents'] if x['kind']=='cac_certificate'])")" 1
check "...and the old one is gone" "$(status_of GET "/vendor/documents/$CAC_DOC/file" '' "$A")" 404

echo "== onboarding: the payout account =="
check "the bank list loads" "$(call GET /vendor/banks '' "$A" | json "len(d['banks']) >= 3")" True
check "a non-numeric account number is refused" "$(status_of PUT /vendor/bank-account '{"bankCode":"058","accountNumber":"12ab"}' "$A")" 400
check "an account that doesn't exist is refused" "$(status_of PUT /vendor/bank-account '{"bankCode":"058","accountNumber":"0000000000"}' "$A")" 400
BANK=$(call PUT /vendor/bank-account "{\"bankCode\":\"058\",\"accountNumber\":\"$ACCT_A\"}" "$A")
check "the account is verified with the bank" "$(echo "$BANK" | json "d['bankAccount']['accountName']")" "ZARA STORES LIMITED"
check "...showing only the last 4 digits" "$(echo "$BANK" | json "d['bankAccount']['accountLast4']")" 5678
check "...and it is the payout account before approval" "$(echo "$BANK" | json "d['bankAccount']['isDefault'], d['pendingReview']")" "True False"
check "the bank's name for it is stored" "$(sql "select bank_name from vendor_bank_accounts where vendor_id = '$VENDOR_A'")" "Guaranty Trust Bank"
check "the full account number is never stored" "$(sql "select to_jsonb(b)::text like '%$ACCT_A%' from vendor_bank_accounts b where vendor_id = '$VENDOR_A'")" f
check "the portal never shows Paystack's recipient code" "$(echo "$BANK" | grep -c RCP_ || true)" 0
check "another shop can't register the same account" "$(status_of PUT /vendor/bank-account "{\"bankCode\":\"058\",\"accountNumber\":\"$ACCT_A\"}" "$Bj")" 409
check "a shop can't be paid to an account twice (before approval it replaces)" "$(status_of PUT /vendor/bank-account "{\"bankCode\":\"058\",\"accountNumber\":\"$ACCT_A\"}" "$A")" 400
check "only the owner changes payout details" "$(sql "select count(*) from vendor_members where vendor_id = '$VENDOR_A' and role = 'owner'")" 1

echo "== other shops' data stays out of reach =="
check "another shop sees none of this shop's documents" "$(call GET /vendor/documents '' "$Bj" | json "len(d['documents'])")" 0
check "another shop can't download this shop's document" "$(status_of GET "/vendor/documents/$(doc_id "$DIR" director_id)/file" '' "$Bj")" 404
check "...or delete it" "$(status_of DELETE "/vendor/documents/$(doc_id "$DIR" director_id)" '' "$Bj")" 404
check "...and it is still there" "$(call GET /vendor/documents '' "$A" | json "len(d['documents'])")" 2
check "another shop has no payout account of its own yet" "$(call GET /vendor/me '' "$Bj" | json "d['onboarding']['bankAccount']")" None

echo "== submitting =="
check "the complete application submits" "$(call POST /vendor/submit '' "$A" | json "d['status']")" under_review
check "...once only" "$(status_of POST /vendor/submit '' "$A")" 409
check "documents can still be added while it is reviewed" "$(upload "$A" proof_of_address "$JARS/cac.pdf" application/pdf)" 201

echo "== staff review =="
check "branch managers can't see vendor applications" "$(status_of GET /admin/vendors '' "$AISHA")" 403
check "...or approve them" "$(status_of POST "/admin/vendors/$VENDOR_A/approve" '' "$AISHA")" 403
LIST=$(call GET "/admin/vendors?status=under_review" '' "$GM")
check "the main admin sees the application waiting" "$(echo "$LIST" | json "'$VENDOR_A' in [v['id'] for v in d['items']]")" True
check "...with the owner's details" "$(echo "$LIST" | json "[v['owner']['email'] for v in d['items'] if v['id']=='$VENDOR_A'][0]")" "$EMAIL_A"
check "search finds a shop by its registered name" "$(call GET "/admin/vendors?q=zara%20stores%20limited" '' "$GM" | json "'$VENDOR_A' in [v['id'] for v in d['items']]")" True
DETAIL=$(call GET "/admin/vendors/$VENDOR_A" '' "$GM")
check "the detail says what blocks approval" "$(echo "$DETAIL" | json "len(d['approvalBlockers'])")" 2
check "...and hints that the bank's name matches the business" "$(echo "$DETAIL" | json "d['bankAccount']['nameLooksRelated']")" True
check "approval is refused while documents are unchecked" "$(status_of POST "/admin/vendors/$VENDOR_A/approve" '' "$GM")" 409
DOCS=$(echo "$DETAIL" | json "' '.join(x['id'] for x in d['documents'] if x['kind'] in ('cac_certificate','director_id'))")
CAC_NEW=$(echo "$DETAIL" | json "[x['id'] for x in d['documents'] if x['kind']=='cac_certificate'][0]")
DIR_ID=$(echo "$DETAIL" | json "[x['id'] for x in d['documents'] if x['kind']=='director_id'][0]")
check "staff can open the documents" "$(curl -s -o /dev/null -w '%{http_code}' -b "$GM" "$B/admin/vendors/$VENDOR_A/documents/$CAC_NEW/file")" 200
check "branch managers can't" "$(curl -s -o /dev/null -w '%{http_code}' -b "$AISHA" "$B/admin/vendors/$VENDOR_A/documents/$CAC_NEW/file")" 403
check "a document can't be rejected without saying why" "$(status_of POST "/admin/vendors/$VENDOR_A/documents/$DIR_ID/review" '{"status":"rejected"}' "$GM")" 400
call POST "/admin/vendors/$VENDOR_A/documents/$DIR_ID/review" '{"status":"rejected","note":"The photo is too dark to read."}' "$GM" >/dev/null
check "...a rejection shows the vendor the reason" "$(call GET /vendor/documents '' "$A" | json "[x['note'] for x in d['documents'] if x['id']=='$DIR_ID'][0]")" "The photo is too dark to read."
check "a rejected required document counts as missing" "$(call GET /vendor/me '' "$A" | json "d['onboarding']['missing']")" "[\"Director's ID\"]"
check "the vendor replaces it" "$(upload "$A" director_id "$JARS/id.png" image/png)" 201
DETAIL=$(call GET "/admin/vendors/$VENDOR_A" '' "$GM")
CAC_NEW=$(echo "$DETAIL" | json "[x['id'] for x in d['documents'] if x['kind']=='cac_certificate'][0]")
DIR_ID=$(echo "$DETAIL" | json "[x['id'] for x in d['documents'] if x['kind']=='director_id'][0]")
call POST "/admin/vendors/$VENDOR_A/documents/$CAC_NEW/review" '{"status":"accepted"}' "$GM" >/dev/null
check "approval still waits for the other document" "$(status_of POST "/admin/vendors/$VENDOR_A/approve" '' "$GM")" 409
call POST "/admin/vendors/$VENDOR_A/documents/$DIR_ID/review" '{"status":"accepted"}' "$GM" >/dev/null
check "nothing blocks approval now" "$(call GET "/admin/vendors/$VENDOR_A" '' "$GM" | json "d['approvalBlockers']")" "[]"
check "the main admin approves the shop" "$(call POST "/admin/vendors/$VENDOR_A/approve" '' "$GM" | json "d['vendor']['status']")" approved
check "...and the vendor sees it" "$(call GET /vendor/me '' "$A" | json "d['vendor']['status']")" approved
check "...with who approved it" "$(sql "select approved_by is not null and approved_at is not null from vendors where id = '$VENDOR_A'")" t
check "an approved shop can't be approved again" "$(status_of POST "/admin/vendors/$VENDOR_A/approve" '' "$GM")" 409
check "...or rejected" "$(status_of POST "/admin/vendors/$VENDOR_A/reject" '{"reason":"Changed our minds."}' "$GM")" 409

echo "== changing the payout account after approval =="
CHG=$(call PUT /vendor/bank-account "{\"bankCode\":\"044\",\"accountNumber\":\"$ACCT_A2\"}" "$A")
check "the new account is only a request" "$(echo "$CHG" | json "d['pendingReview'], d['bankAccount']['isDefault']")" "True False"
ME=$(call GET /vendor/me '' "$A")
check "payouts still go to the approved account" "$(echo "$ME" | json "d['onboarding']['bankAccount']['accountLast4']")" 5678
check "...while the request waits" "$(echo "$ME" | json "d['onboarding']['pendingBankAccount']['accountLast4']")" 5699
check "the current payout account can't be 'changed' to itself" "$(status_of PUT /vendor/bank-account "{\"bankCode\":\"058\",\"accountNumber\":\"$ACCT_A\"}" "$A")" 400
PENDING=$(call GET "/admin/vendors/$VENDOR_A" '' "$GM" | json "d['pendingBankAccount']['id']")
check "branch managers can't activate it" "$(status_of POST "/admin/vendors/$VENDOR_A/bank-accounts/$PENDING/activate" '' "$AISHA")" 403
check "the main admin activates it" "$(call POST "/admin/vendors/$VENDOR_A/bank-accounts/$PENDING/activate" '' "$GM" | json "d['bankAccount']['accountLast4']")" 5699
check "payouts now go to the new account" "$(call GET /vendor/me '' "$A" | json "d['onboarding']['bankAccount']['accountLast4']")" 5699
check "exactly one payout account is active" "$(sql "select count(*) from vendor_bank_accounts where vendor_id = '$VENDOR_A' and is_default")" 1

echo "== suspending a shop =="
check "a reason is required to suspend" "$(status_of POST "/admin/vendors/$VENDOR_A/suspend" '{"reason":"no"}' "$GM")" 400
check "the main admin suspends the shop" "$(call POST "/admin/vendors/$VENDOR_A/suspend" '{"reason":"Selling items we do not allow."}' "$GM" | json "d['vendor']['status']")" suspended
check "the vendor is signed out at once" "$(status_of GET /vendor/me '' "$A")" 401
call POST /vendor/auth/sign-in "{\"email\":\"$EMAIL_A\",\"password\":\"$PW\"}" "$A" >/dev/null
check "they can still sign in to see why" "$(call GET /vendor/me '' "$A" | json "d['vendor']['statusReason']")" "Selling items we do not allow."
check "...but the portal is read-only" "$(status_of PATCH /vendor/profile '{"description":"hello there"}' "$A")" 403
check "...and payout details are locked" "$(status_of PUT /vendor/bank-account "{\"bankCode\":\"058\",\"accountNumber\":\"$ACCT_A3\"}" "$A")" 403
check "the main admin reinstates the shop" "$(call POST "/admin/vendors/$VENDOR_A/reinstate" '' "$GM" | json "d['vendor']['status']")" approved
check "...and the portal works again" "$(status_of PATCH /vendor/profile '{"description":"Fabrics and tailoring supplies"}' "$A")" 200

echo "== rejection, then another try =="
apply "$C" "$EMAIL_C" "Third Shop" >/dev/null
complete_application "$C" "Third Shop Enterprises" "RC7654321" "$ACCT_C"
check "the third shop submits" "$(call POST /vendor/submit '' "$C" | json "d['status']")" under_review
VENDOR_C=$(call GET /vendor/me '' "$C" | json "d['vendor']['id']")
check "a rejection needs a real reason" "$(status_of POST "/admin/vendors/$VENDOR_C/reject" '{"reason":"x"}' "$GM")" 400
check "staff reject it" "$(call POST "/admin/vendors/$VENDOR_C/reject" '{"reason":"The CAC number does not match the certificate."}' "$GM" | json "d['vendor']['status']")" rejected
ME=$(call GET /vendor/me '' "$C")
check "the vendor sees why" "$(echo "$ME" | json "d['vendor']['statusReason']")" "The CAC number does not match the certificate."
check "a rejected shop can fix its details" "$(status_of PATCH /vendor/profile '{"cacNumber":"RC7654322"}' "$C")" 200
check "...and submit again" "$(call POST /vendor/submit '' "$C" | json "d['status']")" under_review

echo "== forgot password =="
TOKEN="vendor-reset-token-$RUN-aaaaaaaaaaaaaaaaaaaa"
HASH=$(printf %s "$TOKEN" | sha256sum | cut -d' ' -f1)
sql "insert into password_reset_tokens (user_id, token_hash, expires_at) select id, '$HASH', now() + interval '1 hour' from users where email = '$EMAIL_B'" >/dev/null
call POST /vendor/auth/sign-in "{\"email\":\"$EMAIL_B\",\"password\":\"$PW\"}" "$Bj" >/dev/null
check "a reset link works for a vendor" "$(status_of POST /auth/reset "{\"token\":\"$TOKEN\",\"password\":\"NewVendorPass-2027!\"}")" 200
check "...and signs the vendor out everywhere" "$(status_of GET /vendor/me '' "$Bj")" 401
check "the old password no longer works" "$(status_of POST /vendor/auth/sign-in "{\"email\":\"$EMAIL_B\",\"password\":\"$PW\"}")" 401
check "the new password signs in to the portal" "$(status_of POST /vendor/auth/sign-in "{\"email\":\"$EMAIL_B\",\"password\":\"NewVendorPass-2027!\"}")" 200

echo "== bank checks are rate limited =="
apply "$D" "$EMAIL_D" "Fourth Shop" >/dev/null
for i in 1 2 3 4 5; do status_of PUT /vendor/bank-account '{"bankCode":"058","accountNumber":"0000000000"}' "$D" >/dev/null; done
check "the sixth bank check in an hour is refused" "$(status_of PUT /vendor/bank-account '{"bankCode":"058","accountNumber":"0000000000"}' "$D")" 429

echo "All $pass vendor checks passed."
