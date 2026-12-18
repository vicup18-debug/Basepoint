# Working in this repo

Guide for developers and coding agents (Claude, Antigravity) on the Base Point platform. Read `README.md` for setup.

## Ground rules

- **The Figma file is the spec.** File key `na4xdaC5ViljcWuYU3Ac1k`, page "Sidi & Sons" (node `743:2946`). The page went missing in early October 2026 and came back with new node ids; `docs/design/README.md` lists every frame with its node, route and a PNG copy in `docs/design/` (in case it moves again). Match spacing, type and colour exactly; component descriptions in Figma are usage rules (e.g. one solid primary button per screen, red only for offers, never red buttons for destructive actions).
- **Every frame is built:** 32 shopper screens (`apps/web`, port 3000), 24 admin screens (`apps/admin`, port 3001) and 11 rider screens (`apps/rider`, port 3002, a phone web app). Before changing a screen, compare it against its frame. Shopper and admin frames are desktop only; rider frames are phone only.
- **No in-house riders (client decision, October 2026).** Every rider comes from a dispatch company, booked by phone or WhatsApp and paid per delivery (`riders.provider`, `deliveries.third_party_fee`). The design's "In-house / Third-party" choices are dropped on Riders, Add rider and the order's Rider card, and any registered rider can use the rider app. Pay on delivery is transfer or POS only (no cash); cash is allowed only at a pickup counter.
- **Branding is Base Point, black and gold** (Onyx `#0B0B0C`, Gold `#C9A24B`, Bronze `#7A5C14` for gold text on light, Ivory `#FAF7F0`; Manrope throughout). The Figma frames and PNGs in `docs/design/` come from the original Sidi and Sons build: use them for layout and behaviour only, not for colour, logo or wording. Gold is a spark: one gold primary button per screen, never a large fill.
- **Use tokens, never raw values.** Colours, spacing, radius, shadow and type come from `packages/ui/src/tokens.css`. If the design needs a value that has no token, add the token first.
- **Build UI from `@sidi/ui` components.** Add new reusable pieces there (with a CSS Module), not inside an app.
- **Money is integer kobo** everywhere outside the database (`₦1 = 100`). Format with `formatNaira`. Never do float maths on naira.
- **Payments are confirmed only by the server**, from a signed Paystack webhook or a server-side verify call (`PaymentsService.confirm`, idempotent). Never mark an order paid from the browser's redirect alone.
- **The server prices every order.** Totals come from `computeTotals` in `@sidi/shared`; the API re-prices on `POST /orders` and never trusts browser figures.
- **Schema changes** go in `apps/api/src/db/schema.ts`, then `pnpm db:generate` to write a migration. Never edit an applied migration. Mark design-driven columns with a `DESIGN:` comment and log them in `docs/schema-changes.md`.
- **Three sign-ins, three cookies:** shoppers `sidi_session`, staff `sidi_staff` (email and password, role and branch checked on every admin endpoint), riders `sidi_rider` (SMS code). Every order status change goes through `OrdersService.applyStatus`; never write `orders.status` directly.
- Styling is CSS Modules + tokens. Don't add Tailwind or another UI library.
- Keep links to dynamic pages `prefetch={false}` in long lists (sidebar, footer). Prefetching them costs server renders and shoppers' data.

## Temporary shortcuts (remove before launch)

- `AUTH_EXPOSE_CODES=true` (development only, ignored in production): SMS sign-in codes come back in the API response and show under the code boxes. Without Termii/Resend keys, SMS, WhatsApp and email are written to the API log.
- "Continue with Google" says it isn't set up until `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` are set; its "G" is the design's placeholder circle until Google's official mark is added.
- Paystack runs on test keys. Without `PAYSTACK_SECRET_KEY` orders are saved as `pending_payment` with no payment step. Guests get a placeholder email (`PAYSTACK_EMAIL_DOMAIN`) because Paystack requires one.
- The rider app only rings for a new delivery while it's open on the phone (it polls every 15 seconds). There are no push notifications yet.
- Branches have no phone numbers yet: "Call the branch" in the rider app uses the branch manager's phone until `branches.phone` is set.
- Placeholders marked in code and shown in brackets: branch names and addresses, footer contacts, `[Return window]`, the Terms/Privacy/Refund policy text, and the delivery-fee rule.

## Commands

`pnpm dev`, `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm test:e2e`, `pnpm format`, `pnpm db:generate | db:migrate | db:seed`.
