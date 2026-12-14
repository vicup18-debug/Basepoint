#!/usr/bin/env bash
# Vendors' products: creating and editing them, options and stock, photos, sending them for
# review, staff approval, the marketplace switch, suspension, and exactly what shoppers can see
# and buy at each step. Needs the seeded API with the fake Paystack (as in CI), psql, DATABASE_URL
# and SEED_STAFF_PASSWORD. For repeated local runs start the API with
# VENDOR_APPLY_LIMIT=1000 VENDOR_BANK_IP_LIMIT=1000.
source "$(dirname "$0")/lib.sh"
GM_EMAIL="${SEED_STAFF_EMAIL:-manager@sidiandsons.example}"
GM_PASSWORD="${SEED_STAFF_PASSWORD:?set SEED_STAFF_PASSWORD (and seed with it)}"
DEMO_STAFF_PASSWORD="SidiStaff2026!"
PW="VendorPass-2026!"
RUN="$RANDOM$RANDOM"
X="$JARS/shop-x"; Y="$JARS/shop-y"; Z="$JARS/shop-z"; GM="$JARS/gm"; AISHA="$JARS/aisha"
acct() { printf '%s%04d%s' "$1" $((RANDOM % 10000)) "$2"; }

apply() { # JAR EMAIL SHOP-NAME
  call POST /vendor/auth/apply "{\"ownerName\":\"Zainab Bello\",\"email\":\"$2\",\"phone\":\"$(random_phone)\",\"password\":\"$PW\",\"businessName\":\"$3\",\"state\":\"Kaduna\",\"city\":\"Kaduna\"}" "$1"
}
upload() { curl -s -o /dev/null -w '%{http_code}' -X POST "$B/vendor/documents" -b "$1" -F "kind=$2" -F "file=@$3;type=$4"; }
# JAR EMAIL SHOP-NAME ACCOUNT -> the shop's id, once staff have approved it
approved_vendor() {
  local jar="$1" email="$2" name="$3" account="$4" vid doc
  apply "$jar" "$email" "$name" >/dev/null
  call PATCH /vendor/profile "{\"legalName\":\"$name Limited\",\"cacNumber\":\"RC$RANDOM$RANDOM\",\"addressLine\":\"12 Market Road, Kaduna\"}" "$jar" >/dev/null
  upload "$jar" cac_certificate "$JARS/cac.pdf" application/pdf >/dev/null
  upload "$jar" director_id "$JARS/id.png" image/png >/dev/null
  call PUT /vendor/bank-account "{\"bankCode\":\"058\",\"accountNumber\":\"$account\"}" "$jar" >/dev/null
  call POST /vendor/submit '' "$jar" >/dev/null
  vid=$(call GET /vendor/me '' "$jar" | json "d['vendor']['id']")
  for doc in $(call GET "/admin/vendors/$vid" '' "$GM" | json "' '.join(x['id'] for x in d['documents'])"); do
    call POST "/admin/vendors/$vid/documents/$doc/review" '{"status":"accepted"}' "$GM" >/dev/null
  done
  call POST "/admin/vendors/$vid/approve" '' "$GM" >/dev/null
  echo "$vid"
}
photo() { curl -s -w '\n%{http_code}' -X POST "$B/vendor/products/$2/photos" -b "$1" -F "photo=@$3;type=image/png"; }
visible() { status_of GET "/products/$1"; }          # SLUG -> what a shopper gets
listed() { call GET "/products?q=$1&limit=60" | json "'$2' in [p['slug'] for p in d['items']]"; } # QUERY SLUG
quote_available() { # VARIANT-ID -> whether checkout says the line can be bought
  call POST /checkout/quote "{\"fulfillmentType\":\"delivery\",\"lines\":[{\"variantId\":\"$1\",\"quantity\":1}],\"address\":{\"latitude\":10.574052,\"longitude\":7.43}}" | json "d['lines'][0]['available']"
}

printf '%%PDF-1.4\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/cac.pdf"
printf '\x89PNG\r\n\x1a\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/id.png"
printf '\x89PNG\r\n\x1a\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/photo1.png"
printf '\x89PNG\r\n\x1a\n%s' "$(head -c 64 /dev/urandom | base64)" > "$JARS/photo2.png"
printf 'MZ this is a program, not a picture %s' "$(head -c 32 /dev/urandom | base64)" > "$JARS/evil.png"

call POST /admin/auth/sign-in "{\"email\":\"$GM_EMAIL\",\"password\":\"$GM_PASSWORD\"}" "$GM" >/dev/null
call POST /admin/auth/sign-in "{\"email\":\"aisha@sidiandsons.ng\",\"password\":\"$DEMO_STAFF_PASSWORD\"}" "$AISHA" >/dev/null
call PUT /admin/marketplace '{"live":false}' "$GM" >/dev/null
HOUSE=$(call GET "/products?limit=1" | json "d['items'][0]['slug']")
check "the store's own products are on sale" "$(visible "$HOUSE")" 200

echo "== the store's own products are not a vendor's =="
HOUSE_VENDOR=$(sql "select id from vendors where slug = 'legacy-catalogue'")
if [ -n "$HOUSE_VENDOR" ]; then
  HOUSE_PRODUCT=$(sql "select id from products where vendor_id = '$HOUSE_VENDOR' limit 1")
  check "the built-in store vendor isn't listed as a shop" "$(call GET "/admin/vendors" '' "$GM" | json "'$HOUSE_VENDOR' in [v['id'] for v in d['items']]")" False
  check "...can't be opened" "$(status_of GET "/admin/vendors/$HOUSE_VENDOR" '' "$GM")" 404
  check "...can't be suspended (that would take the whole store off sale)" "$(status_of POST "/admin/vendors/$HOUSE_VENDOR/suspend" '{"reason":"just testing this"}' "$GM")" 404
  check "...or sent back" "$(status_of POST "/admin/vendors/$HOUSE_VENDOR/reject" '{"reason":"just testing this"}' "$GM")" 404
  check "the store's own products aren't in the review queue" "$(call GET "/admin/vendor-products?status=approved" '' "$GM" | json "'$HOUSE_PRODUCT' in [p['id'] for p in d['items']]")" False
  check "...can't be opened there" "$(status_of GET "/admin/vendor-products/$HOUSE_PRODUCT" '' "$GM")" 404
  check "...or taken down" "$(status_of POST "/admin/vendor-products/$HOUSE_PRODUCT/reject" '{"reason":"just testing this"}' "$GM")" 404
  check "...and are still on sale" "$(visible "$HOUSE")" 200
fi

echo "== shops and who may sell =="
VX=$(approved_vendor "$X" "shop.x.$RUN@example.test" "Ankara House $RUN" "$(acct 77 1111)")
VY=$(approved_vendor "$Y" "shop.y.$RUN@example.test" "Beads and Bags $RUN" "$(acct 55 2222)")
apply "$Z" "shop.z.$RUN@example.test" "Waiting Shop $RUN" >/dev/null
CAT=$(call GET /vendor/categories '' "$X" | json "d['categories'][0]['id']")
check "the category picker lists categories" "$(call GET /vendor/categories '' "$X" | json "len(d['categories']) > 3")" True
NEW="{\"name\":\"Ankara fabric $RUN\",\"categoryId\":\"$CAT\",\"description\":\"Soft cotton Ankara fabric, six yards, bright colours that last.\",\"variants\":[{\"variantName\":\"6 yards\",\"sku\":\"ANK-6\",\"price\":1500000,\"stock\":10},{\"variantName\":\"12 yards\",\"price\":2800000,\"compareAtPrice\":3200000,\"stock\":4}]}"
check "a shop that isn't approved can't add products" "$(status_of POST /vendor/products "$NEW" "$Z")" 403
check "...but can look at its (empty) list" "$(call GET /vendor/products '' "$Z" | json "len(d['items'])")" 0
check "products need a vendor sign-in" "$(status_of GET /vendor/products)" 401
check "...a staff sign-in doesn't count" "$(status_of GET /vendor/products '' "$GM")" 401

echo "== creating a product =="
check "a product needs at least one option" "$(status_of POST /vendor/products "{\"name\":\"Thing\",\"categoryId\":\"$CAT\",\"variants\":[]}" "$X")" 400
check "a price of zero is refused" "$(status_of POST /vendor/products "{\"name\":\"Thing\",\"categoryId\":\"$CAT\",\"variants\":[{\"price\":0}]}" "$X")" 400
check "a 'was' price below the price is refused" "$(status_of POST /vendor/products "{\"name\":\"Thing\",\"categoryId\":\"$CAT\",\"variants\":[{\"price\":5000,\"compareAtPrice\":4000}]}" "$X")" 400
check "an unknown category is refused" "$(status_of POST /vendor/products "{\"name\":\"Thing\",\"categoryId\":\"00000000-0000-4000-8000-000000000000\",\"variants\":[{\"price\":5000}]}" "$X")" 400
check "a SKU with spaces is refused" "$(status_of POST /vendor/products "{\"name\":\"Thing\",\"categoryId\":\"$CAT\",\"variants\":[{\"price\":5000,\"sku\":\"a b\"}]}" "$X")" 400
check "a one-letter name is refused" "$(status_of POST /vendor/products "{\"name\":\"T\",\"categoryId\":\"$CAT\",\"variants\":[{\"price\":5000}]}" "$X")" 400
P=$(call POST /vendor/products "$NEW" "$X")
PID=$(echo "$P" | json "d['id']"); SLUG=$(echo "$P" | json "d['slug']")
V1=$(echo "$P" | json "d['variants'][0]['id']"); V2=$(echo "$P" | json "d['variants'][1]['id']")
check "a new product starts as a draft" "$(echo "$P" | json "d['status']")" draft
check "...hidden from shoppers" "$(echo "$P" | json "d['isVisible'], d['isLive']")" "False False"
check "...with both options and their stock" "$(echo "$P" | json "[v['stock'] for v in d['variants']]")" "[10, 4]"
check "...prices in kobo, with the 'was' price kept" "$(echo "$P" | json "[d['variants'][1]['price'], d['variants'][1]['compareAtPrice']]")" "[2800000, 3200000]"
check "...the first option is the default" "$(echo "$P" | json "[v['isDefault'] for v in d['variants']]")" "[True, False]"
check "...SKUs carry the shop's code" "$(echo "$P" | json "d['variants'][0]['sku'].startswith('V') and d['variants'][0]['sku'].endswith('-ANK-6')")" True
check "...and belong to this shop" "$(sql "select vendor_id = '$VX' from products where id = '$PID'")" t
check "...with the 'from' price following the default option" "$(sql "select base_price from products where id = '$PID'")" 15000.00
check "a shop can't reuse its own SKU" "$(status_of POST /vendor/products "$NEW" "$X")" 409
PY=$(call POST /vendor/products "$NEW" "$Y")
check "another shop can use the same SKU (they are told apart)" "$(echo "$PY" | json "d['variants'][0]['sku']")" "$(echo "$P" | json "d['variants'][0]['sku']" | sed "s/^V[0-9A-F]*-/V$(echo "$VY" | tr -d - | cut -c1-6 | tr a-f A-F)-/")"
PYID=$(echo "$PY" | json "d['id']")

echo "== one shop can't touch another's products =="
check "the list only shows the shop's own" "$(call GET /vendor/products '' "$Y" | json "[p['id'] for p in d['items']] == ['$PYID']")" True
check "another shop can't open it" "$(status_of GET "/vendor/products/$PID" '' "$Y")" 404
check "...edit it" "$(status_of PATCH "/vendor/products/$PID" '{"name":"Hijacked product"}' "$Y")" 404
check "...delete it" "$(status_of DELETE "/vendor/products/$PID" '' "$Y")" 404
check "...submit it" "$(status_of POST "/vendor/products/$PID/submit" '' "$Y")" 404
check "...change its price" "$(status_of PATCH "/vendor/products/$PID/variants/$V1" '{"price":1}' "$Y")" 404
check "...change its stock" "$(status_of PUT "/vendor/products/$PID/variants/$V1/stock" '{"quantity":0}' "$Y")" 404
check "...add a photo" "$(photo "$Y" "$PID" "$JARS/photo1.png" | tail -1)" 404
check "...or use its option under their own product" "$(status_of PATCH "/vendor/products/$PYID/variants/$V1" '{"price":1}' "$Y")" 404
check "the product is untouched" "$(sql "select name || ' ' || (select price from product_variants where id = '$V1') from products where id = '$PID'")" "Ankara fabric $RUN 15000.00"
check "staff can't use the vendor endpoints to edit it either" "$(status_of PATCH "/vendor/products/$PID" '{"name":"x2"}' "$GM")" 401

echo "== editing =="
check "an empty change is refused" "$(status_of PATCH "/vendor/products/$PID" '{}' "$X")" 400
check "a vendor can't approve a product through an edit" "$(status_of PATCH "/vendor/products/$PID" '{"moderationStatus":"approved","isActive":true,"vendorId":"'"$VY"'"}' "$X")" 400
call PATCH "/vendor/products/$PID" "{\"name\":\"Ankara fabric royal blue $RUN\",\"moderationStatus\":\"approved\",\"vendorId\":\"$VY\"}" "$X" >/dev/null
check "...the extra fields are ignored" "$(sql "select moderation_status || ' ' || (vendor_id = '$VX') || ' ' || is_active from products where id = '$PID'")" "draft true false"
check "...and the real change is saved" "$(call GET "/vendor/products/$PID" '' "$X" | json "d['name']")" "Ankara fabric royal blue $RUN"
check "the product's link keeps working after a rename" "$(call GET "/vendor/products/$PID" '' "$X" | json "d['slug']")" "$SLUG"
check "a bad return window is refused" "$(status_of PATCH "/vendor/products/$PID" '{"returnWindowHours":99999}' "$X")" 400
check "key features are saved" "$(call PATCH "/vendor/products/$PID" '{"keyFeatures":["100% cotton","6 yards"]}' "$X" | json "d['keyFeatures']")" "['100% cotton', '6 yards']"

echo "== options and stock =="
check "stock can't be negative" "$(status_of PUT "/vendor/products/$PID/variants/$V1/stock" '{"quantity":-1}' "$X")" 400
check "stock is set to the counted number" "$(call PUT "/vendor/products/$PID/variants/$V1/stock" '{"quantity":25}' "$X" | json "d['variants'][0]['stock']")" 25
check "the other option's stock is untouched" "$(call GET "/vendor/products/$PID" '' "$X" | json "d['variants'][1]['stock']")" 4
check "a third option can be added" "$(call POST "/vendor/products/$PID/variants" '{"variantName":"3 yards","sku":"ANK-3","price":800000,"stock":7}' "$X" | json "len(d['variants'])")" 3
check "...but not with a SKU already in use" "$(status_of POST "/vendor/products/$PID/variants" '{"variantName":"dup","sku":"ANK-3","price":900000}' "$X")" 409
check "a 'was' price must be higher than the price" "$(status_of PATCH "/vendor/products/$PID/variants/$V1" '{"compareAtPrice":1000000}' "$X")" 400
check "an option can be switched off" "$(call PATCH "/vendor/products/$PID/variants/$V2" '{"isActive":false}' "$X" | json "d['variants'][1]['isActive']")" False
check "...and back on" "$(call PATCH "/vendor/products/$PID/variants/$V2" '{"isActive":true}' "$X" | json "d['variants'][1]['isActive']")" True
check "the default option can change" "$(call PATCH "/vendor/products/$PID/variants/$V2" '{"isDefault":true}' "$X" | json "[v['isDefault'] for v in d['variants']]")" "[False, True, False]"
check "...and the 'from' price follows it" "$(sql "select base_price from products where id = '$PID'")" 28000.00
call PATCH "/vendor/products/$PID/variants/$V1" '{"isDefault":true}' "$X" >/dev/null

echo "== photos and sending for review =="
check "an unfinished product can't be submitted" "$(status_of POST "/vendor/products/$PID/submit" '' "$X")" 400
check "...and it says what's missing" "$(call POST "/vendor/products/$PID/submit" '' "$X" | json "d['missing']")" "['At least one photo']"
check "a program renamed .png is refused" "$(photo "$X" "$PID" "$JARS/evil.png" | tail -1)" 400
check "a photo uploads" "$(photo "$X" "$PID" "$JARS/photo1.png" | tail -1)" 201
check "...and becomes the card photo" "$(sql "select image_url is not null from products where id = '$PID'")" t
PHOTO2=$(photo "$X" "$PID" "$JARS/photo2.png" | head -1 | json "d['photos'][1]['id']")
check "a second photo uploads" "$(call GET "/vendor/products/$PID" '' "$X" | json "len(d['photos'])")" 2
check "a photo can be removed" "$(call DELETE "/vendor/products/$PID/photos/$PHOTO2" '' "$X" | json "len(d['photos'])")" 1
check "a short description blocks submitting" "$(call PATCH "/vendor/products/$PID" '{"description":"Too short"}' "$X" | json "d['missing']")" "['A description (at least 20 characters)']"
call PATCH "/vendor/products/$PID" '{"description":"Soft cotton Ankara fabric, six yards, bright colours that last."}' "$X" >/dev/null
check "the finished product is submitted for review" "$(call POST "/vendor/products/$PID/submit" '' "$X" | json "d['status']")" pending_review
check "...once only" "$(status_of POST "/vendor/products/$PID/submit" '' "$X")" 409
check "a product waiting for review can't be shown by the vendor" "$(status_of PATCH "/vendor/products/$PID/visibility" '{"visible":true}' "$X")" 409
check "shoppers can't see it" "$(visible "$SLUG")" 404
check "...or find it in search" "$(listed Ankara "$SLUG")" False

echo "== staff review =="
check "branch managers can't see the review queue" "$(status_of GET "/admin/vendor-products?status=pending_review" '' "$AISHA")" 403
check "...or approve" "$(status_of POST "/admin/vendor-products/$PID/approve" '' "$AISHA")" 403
check "shoppers' accounts can't either" "$(status_of GET /admin/vendor-products '' "$(signin_ada)")" 401
QUEUE=$(call GET "/admin/vendor-products?status=pending_review" '' "$GM")
check "the main admin sees it in the queue" "$(echo "$QUEUE" | json "'$PID' in [p['id'] for p in d['items']]")" True
check "...with the shop's name" "$(echo "$QUEUE" | json "[p['vendor']['name'] for p in d['items'] if p['id']=='$PID'][0]")" "Ankara House $RUN"
check "...but the other shop's draft isn't in the queue" "$(echo "$QUEUE" | json "'$PYID' in [p['id'] for p in d['items']]")" False
check "the count of waiting products is shown" "$(echo "$QUEUE" | json "d['counts']['pending_review'] >= 1")" True
check "a rejection needs a real reason" "$(status_of POST "/admin/vendor-products/$PID/reject" '{"reason":"no"}' "$GM")" 400
check "staff send it back with a reason" "$(call POST "/admin/vendor-products/$PID/reject" '{"reason":"Photo is too dark to see the fabric."}' "$GM" | json "d['status']")" rejected
check "the vendor sees why" "$(call GET "/vendor/products/$PID" '' "$X" | json "d['rejectionReason']")" "Photo is too dark to see the fabric."
check "a rejected product can't be approved without a new submission" "$(status_of POST "/admin/vendor-products/$PID/approve" '' "$GM")" 409
check "the vendor fixes it (swaps the photo)" "$(photo "$X" "$PID" "$JARS/photo2.png" | tail -1)" 201
check "...and sends it again" "$(call POST "/vendor/products/$PID/submit" '' "$X" | json "d['status']")" pending_review
PENDING2=$(call POST /vendor/products "{\"name\":\"Second thing $RUN\",\"categoryId\":\"$CAT\",\"description\":\"Another fabric with enough words in the description.\",\"variants\":[{\"price\":500000,\"stock\":3}]}" "$X" | json "d['id']")
photo "$X" "$PENDING2" "$JARS/photo1.png" >/dev/null; call POST "/vendor/products/$PENDING2/submit" '' "$X" >/dev/null
check "the admin 'on website' switch refuses a product that isn't approved" "$(status_of PATCH "/admin/products/$PENDING2" '{"onWebsite":true}' "$GM")" 409
check "staff approve it" "$(call POST "/admin/vendor-products/$PID/approve" '' "$GM" | json "d['status']")" approved
check "...and it is switched on" "$(call GET "/vendor/products/$PID" '' "$X" | json "d['isVisible']")" True
check "...but shoppers still can't see it while the marketplace is closed" "$(visible "$SLUG")" 404
check "an approved product can't be approved twice" "$(status_of POST "/admin/vendor-products/$PID/approve" '' "$GM")" 409
check "the vendor sees it isn't live yet" "$(call GET "/vendor/products/$PID" '' "$X" | json "d['isLive']")" False

echo "== opening the marketplace =="
check "the marketplace starts closed" "$(call GET /admin/marketplace '' "$GM" | json "d['live']")" False
check "branch managers can't open it" "$(status_of PUT /admin/marketplace '{"live":true}' "$AISHA")" 403
sql "insert into inventory (branch_id, product_variant_id, quantity_available) select id, '$V1', 50 from branches where is_active" >/dev/null
check "checkout won't sell it while the marketplace is closed" "$(quote_available "$V1")" False
check "the main admin opens it" "$(call PUT /admin/marketplace '{"live":true}' "$GM" | json "d['live']")" True
check "shoppers can now see the approved product" "$(visible "$SLUG")" 200
check "...find it in search" "$(listed Ankara "$SLUG")" True
check "...and checkout can sell it" "$(quote_available "$V1")" True
check "the vendor sees it is live" "$(call GET "/vendor/products/$PID" '' "$X" | json "d['isLive']")" True
check "an unapproved product is still hidden" "$(call GET "/vendor/products/$PENDING2" '' "$X" | json "d['isLive']")" False
check "a draft from the other shop is hidden too" "$(visible "$(call GET "/vendor/products/$PYID" '' "$Y" | json "d['slug']")")" 404
check "the store's own products never stopped" "$(visible "$HOUSE")" 200

echo "== hiding and showing =="
check "the vendor hides an approved product" "$(call PATCH "/vendor/products/$PID/visibility" '{"visible":false}' "$X" | json "d['isLive']")" False
check "...shoppers can't see it" "$(visible "$SLUG")" 404
check "...and checkout won't sell it" "$(quote_available "$V1")" False
check "the vendor shows it again" "$(call PATCH "/vendor/products/$PID/visibility" '{"visible":true}' "$X" | json "d['isLive']")" True
check "...shoppers see it again" "$(visible "$SLUG")" 200

echo "== changes after approval =="
check "a price change doesn't need a new review" "$(call PATCH "/vendor/products/$PID/variants/$V1" '{"price":1400000}' "$X" | json "d['status'], d['isLive']")" "approved True"
check "...and takes effect straight away" "$(sql "select price from product_variants where id = '$V1'")" 14000.00
check "a stock change doesn't either" "$(call PUT "/vendor/products/$PID/variants/$V1/stock" '{"quantity":30}' "$X" | json "d['status']")" approved
check "changing what shoppers read sends it back to review" "$(call PATCH "/vendor/products/$PID" '{"description":"Soft cotton Ankara fabric, now with a gold border and wider width."}' "$X" | json "d['status'], d['isLive']")" "pending_review False"
check "...and takes it off sale meanwhile" "$(visible "$SLUG")" 404
call POST "/admin/vendor-products/$PID/approve" '' "$GM" >/dev/null
check "renaming an option does too" "$(call PATCH "/vendor/products/$PID/variants/$V1" '{"variantName":"6 yards (wide)"}' "$X" | json "d['status']")" pending_review
call POST "/admin/vendor-products/$PID/approve" '' "$GM" >/dev/null
check "removing the only photo does too" "$(call GET "/vendor/products/$PID" '' "$X" | json "len(d['photos'])")" 2
for photo_id in $(call GET "/vendor/products/$PID" '' "$X" | json "' '.join(p['id'] for p in d['photos'])"); do
  last=$(call DELETE "/vendor/products/$PID/photos/$photo_id" '' "$X")
done
check "...with no photos left it needs review again" "$(echo "$last" | json "d['status'], len(d['photos'])")" "pending_review 0"
photo "$X" "$PID" "$JARS/photo1.png" >/dev/null
call POST "/admin/vendor-products/$PID/approve" '' "$GM" >/dev/null
check "approved again with a new photo" "$(visible "$SLUG")" 200
check "staff can take down an approved product" "$(call POST "/admin/vendor-products/$PID/reject" '{"reason":"This listing breaks our rules on counterfeit goods."}' "$GM" | json "d['status'], d['isLive']")" "rejected False"
check "...it's gone from the shop at once" "$(visible "$SLUG")" 404
call POST "/vendor/products/$PID/submit" '' "$X" >/dev/null
call POST "/admin/vendor-products/$PID/approve" '' "$GM" >/dev/null
check "...and back after another review" "$(visible "$SLUG")" 200

echo "== suspending a shop =="
check "suspending a shop hides all its products at once" "$(call POST "/admin/vendors/$VX/suspend" '{"reason":"Selling items we do not allow."}' "$GM" >/dev/null; visible "$SLUG")" 404
check "...and checkout won't sell them" "$(quote_available "$V1")" False
check "...the other shop's products aren't affected" "$(sql "select count(*) from vendors where id = '$VY' and status = 'approved'")" 1
check "reinstating the shop brings them back" "$(call POST "/admin/vendors/$VX/reinstate" '' "$GM" >/dev/null; visible "$SLUG")" 200
check "...with nothing to republish" "$(quote_available "$V1")" True
check "suspension signed the shop's owner out" "$(status_of GET /vendor/products '' "$X")" 401
call POST /vendor/auth/sign-in "{\"email\":\"shop.x.$RUN@example.test\",\"password\":\"$PW\"}" "$X" >/dev/null
check "...and they sign back in to find their products as they were" "$(call GET /vendor/products '' "$X" | json "len(d['items']) >= 2")" True

echo "== closing the marketplace =="
check "closing it hides every vendor product" "$(call PUT /admin/marketplace '{"live":false}' "$GM" >/dev/null; visible "$SLUG")" 404
check "...but not the store's own" "$(visible "$HOUSE")" 200
call PUT /admin/marketplace '{"live":true}' "$GM" >/dev/null
check "opening it again restores them" "$(visible "$SLUG")" 200

echo "== deleting a product =="
check "the vendor deletes a product" "$(call DELETE "/vendor/products/$PID" '' "$X" | json "d['ok']")" True
check "...it's gone from their list" "$(call GET /vendor/products '' "$X" | json "'$PID' in [p['id'] for p in d['items']]")" False
check "...and can't be opened" "$(status_of GET "/vendor/products/$PID" '' "$X")" 404
check "...or seen by shoppers" "$(visible "$SLUG")" 404
check "...but the record is kept for past orders" "$(sql "select archived_at is not null from products where id = '$PID'")" t

call PUT /admin/marketplace '{"live":false}' "$GM" >/dev/null
check "the store's own products are on sale at the end" "$(visible "$HOUSE")" 200
echo "All $pass vendor catalogue checks passed."
