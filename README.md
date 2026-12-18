# Base Point

Base Point: an online store and marketplace platform. A shopper storefront, an admin for staff, a rider app, a backend API and a vendor portal, a shared design system, built from the Figma file (Soma concept > Sidi & Sons). Built by Soma Concepts Global Digital Solutions Limited.

| Package           | What it is                                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------- |
| `apps/web`        | Shopper storefront, Next.js 15 (App Router): all 32 shopper screens in `docs/design/README.md`.                      |
| `apps/admin`      | Admin for staff (port 3001): orders, riders, products, stock, promotions, customers, reports, settings.              |
| `apps/rider`      | Rider app (port 3002) for riders from the dispatch companies: a phone web app they add to their home screen.         |
| `apps/api`        | REST API, NestJS 11 + Drizzle ORM + PostgreSQL: sign-in, catalogue, checkout, payments, orders, account (`/api/v1`). |
| `packages/ui`     | Design system: tokens and React components from the Figma file (buttons, fields, product card, …).                   |
| `packages/shared` | Types and money/pricing/delivery logic used by both the storefront and the API, with unit tests.                     |

## Run it locally

Needs Node 20+, pnpm 10 and PostgreSQL 16 (or Docker).

```bash
pnpm install
pnpm db:up                                   # Postgres in Docker (skip if you run Postgres yourself)
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
cp apps/admin/.env.example apps/admin/.env.local
cp apps/rider/.env.example apps/rider/.env.local
pnpm --filter @sidi/shared build
pnpm db:migrate && pnpm db:seed              # schema + the catalogue from the design
pnpm dev                                     # web :3000, admin :3001, rider app :3002, API :4000
```

Open http://localhost:3000. The seed creates the design's demo shopper, Ada Okafor, with two saved addresses, seven saved items, a saved Visa card, order SS-1043 being prepared, SS-1042 on its way with rider Musa, and delivered orders.

## Signing in

Shoppers sign in with their phone number and a 6-digit SMS code, or with email and password, or with Google.

- **Demo shopper:** sign in with `ada.okafor@gmail.com` and password `SidiDemo2026!` (development seed only), or with 0803 123 4567 and a code.
- **Codes without SMS:** with `AUTH_EXPOSE_CODES="true"` in `apps/api/.env` (development only; ignored in production) the code shows under the code boxes. Without Termii and Resend keys, every SMS, WhatsApp message and email (including password-reset links) is printed in the API's terminal.
- **Real messages:** `TERMII_API_KEY` and `TERMII_SENDER_ID` (SMS and WhatsApp, [Termii](https://termii.com)); `RESEND_API_KEY` and `EMAIL_FROM` ([Resend](https://resend.com)).
- **Google:** create an OAuth web client in Google Cloud Console (authorised JavaScript origin: the storefront address) and set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Until then the button says Google sign-in isn't set up.
- **Production:** set `AUTH_SECRET` to a long random string, and `COOKIE_DOMAIN` (for example `basepoint.name.ng`) so the storefront and API share the sign-in cookie.
- **Admin** (http://localhost:3001): staff sign in with their work email and password. Development seed: `grace@sidiandsons.ng` (General Manager) and the branch managers `aisha@`, `yakubu@` and `ngozi@sidiandsons.ng`, all with password `SidiStaff2026!`. Branch managers only see their own branch. For production, set `SEED_STAFF_EMAIL` and `SEED_STAFF_PASSWORD` before `pnpm db:seed` to create the first General Manager, who invites everyone else from Settings → Branches and staff (the invite email links to `ADMIN_URL/accept-invite`). Every order status change follows the same rules (tracker history, rider, refund and restock on cancel, shopper messages), and only Paystack can mark an online order paid.
- **Riders:** Base Point has no riders of its own. Riders come from dispatch companies: staff book one by phone or WhatsApp, add them once in Admin → Riders (name, phone, dispatch company, usual fee), then assign them on the order with the fee agreed. The rider gets an SMS with the pickup and drop-off (plus `RIDER_APP_URL` when set). Pay on delivery is by transfer or POS only, never cash; at a pickup counter cash is fine.
- **Rider app** (http://localhost:3002): any rider staff registered signs in with that phone number and a 6-digit SMS code, then accepts the delivery, collects it, slides to confirm delivery and records how the customer paid. Staff update riders who don't use the app from the order page. Development seed: Musa Ibrahim, `0803 552 1180` (the code shows on screen with `AUTH_EXPOSE_CODES`). On a phone, open the address in Chrome or Safari and choose "Add to home screen". Set `HEAD_OFFICE_PHONE` in `apps/api/.env` for "Call head office".

## Payments (Paystack)

Orders are paid through Paystack. Put a **test** secret key in `apps/api/.env`:

```bash
PAYSTACK_SECRET_KEY="sk_test_…"
WEB_URL="http://localhost:3000"
```

Without a key, orders are saved as awaiting payment and checkout skips the payment page. Pay with Paystack's [test cards](https://paystack.com/docs/payments/test-payments/).

- Flow: `POST /orders` saves the order, opens a Paystack checkout and returns `paymentUrl`. Paystack sends the shopper back to `/checkout/callback`, which asks the API to verify the payment.
- Webhook: on a deployed API, set `https://<api>/api/v1/payments/paystack/webhook` on the Paystack dashboard (Settings > API Keys & Webhooks). It can't reach `localhost`; the callback check covers local testing.
- On confirmation (webhook or verify, whichever comes first, exactly once): payment `successful`, order `paid`, stock taken from the branch, coupon use counted, `payment_confirmed` notification queued. Wrong amounts and payments for orders that are no longer awaiting payment go to `audit_logs` for staff.
- No internet or no keys? `pnpm --filter @sidi/api paystack:fake` runs a fake Paystack on :4010; start the API with `PAYSTACK_SECRET_KEY=sk_test_fake PAYSTACK_BASE_URL=http://localhost:4010`.

## Checks

```bash
pnpm build && pnpm typecheck     # everything compiles
pnpm test                        # shared pricing tests (figures from the Figma checkout)
pnpm test:e2e                    # API, payment, screen, admin and rider tests; needs the seeded API running against the fake Paystack (see CI)
pnpm format:check
```

CI (`.github/workflows/ci.yml`) runs all of these on every push and pull request.

## Where things are

- Design tokens: `packages/ui/src/tokens.css`. Names match the Figma variables (`bg/brand` → `--color-bg-brand`).
- Pricing rules (totals, coupons, delivery fee): `packages/shared/src/pricing.ts` and `delivery.ts`.
- Database schema: `apps/api/src/db/schema.ts`; migrations in `apps/api/drizzle/`. Changes from the agreed schema: `docs/schema-changes.md`.
- What's not done yet: `docs/next-steps.md`.
