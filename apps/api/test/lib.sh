# Shared helpers for the API test scripts. Source it: `source "$(dirname "$0")/lib.sh"`.
# Needs a running, seeded API with AUTH_EXPOSE_CODES=true (sign-in codes come back in responses).
set -euo pipefail
B="${API_URL:-http://localhost:4000/api/v1}"
pass=0
JARS="$(mktemp -d)"
trap 'rm -rf "$JARS"' EXIT

check() { # name, actual, expected
  if [[ "$2" == "$3" ]]; then pass=$((pass + 1)); echo "ok   $1"; else echo "FAIL $1: got '$2', expected '$3'"; exit 1; fi
}
json() { python3 -c "import json,sys; d=json.load(sys.stdin); print($1)"; }
sql() { local db="${DATABASE_URL:?set DATABASE_URL}"; psql "${db%%\?*}" -tAc "$1"; }
random_phone() { echo "0809$(printf '%07d' $(((RANDOM * 32768 + RANDOM) % 10000000)))"; }

# get/post/put/patch/del PATH [BODY] [JAR]: curl with the shopper's cookie jar; prints the body.
call() {
  local method=$1 path=$2 body=${3:-} jar=${4:-}
  local args=(-s -X "$method" "$B$path" -H 'content-type: application/json')
  [[ -n "$body" ]] && args+=(-d "$body")
  [[ -n "$jar" ]] && args+=(-b "$jar" -c "$jar")
  curl "${args[@]}"
}
status_of() { # METHOD PATH [BODY] [JAR] -> HTTP status
  local method=$1 path=$2 body=${3:-} jar=${4:-}
  local args=(-s -o /dev/null -w '%{http_code}' -X "$method" "$B$path" -H 'content-type: application/json')
  [[ -n "$body" ]] && args+=(-d "$body")
  [[ -n "$jar" ]] && args+=(-b "$jar" -c "$jar")
  curl "${args[@]}"
}

# Signs in as the design's demo shopper (email + password); prints the cookie jar path.
signin_ada() {
  local jar="$JARS/ada"
  call POST /auth/password '{"email":"ada.okafor@gmail.com","password":"SidiDemo2026!"}' "$jar" >/dev/null
  echo "$jar"
}

# Signs in by SMS code (creating the account if needed); prints the cookie jar path.
signin_phone() { # PHONE [FULL NAME]
  local phone=$1 name=${2:-Test Shopper} jar="$JARS/$1"
  local start next normalised code
  start=$(call POST /auth/start "{\"identifier\":\"$phone\"}" "" "")
  next=$(echo "$start" | json "d['next']")
  normalised=$(echo "$start" | json "d.get('phone')")
  if [[ "$next" == "create_account" ]]; then
    start=$(call POST /auth/sign-up "{\"phone\":\"$normalised\",\"fullName\":\"$name\"}")
  fi
  code=$(echo "$start" | json "d['devCode']")
  call POST /auth/verify "{\"phone\":\"$normalised\",\"code\":\"$code\"}" "$jar" >/dev/null
  echo "$jar"
}

# The seed has the design's low stock (6 green apples at Malali). Tests order the same items
# again and again, so top every branch up first; the out-of-stock spice mix stays at 0.
restock() {
  sql "update inventory set quantity_available = 500 where product_variant_id in (select v.id from product_variants v join products p on p.id = v.product_id where p.slug <> 'ground-spice-mix')" >/dev/null
}

