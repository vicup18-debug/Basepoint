# Next steps

What this first build covers and what's left, in a sensible order.

## Done

- Shop cart split by seller: products carry their `seller`; the cart, cart drawer and checkout summary group items by shop with each shop's delivery fee; a mixed cart is checked out as store items first, then marketplace items (the API does not take both in one order). Marketplace checkout is delivery-only and takes no coupons.
- Rebrand to Base Point: black and gold tokens, code-drawn logo, favicons and app icons, all visible names, emails, SMS texts and the BASE10 coupon. Left on purpose: internal `sidi` names (see `docs/DEPLOYMENT.md`).
- Design system from the Figma file: tokens, buttons, badges, chips, fields (text, phone +234, select, checkbox), option cards, quantity stepper, product card (regular, on offer, sold by weight, out of stock), skeletons.
- Storefront: Home (greeting, order-on-the-way banner, promo tiles, Buy again, Deals, Popular), aisle pages (Deals, categories, Popular, search) with chips, price and stock filters, sort and infinite scroll, cart panel with promo codes, saved items, all-categories, order tracking.
- Checkout: delivery or pickup, saved addresses, add-address form (with "Use my current location"), distance-based delivery fee, delivery note, review and pay with card/transfer/mobile money, order confirmation.
- API: catalogue, home feed, quotes, coupons (min order, first order, limits, dates), order creation with server-side re-pricing and stock checks, active order and tracking.
- Payments with Paystack: checkout page per payment method, return page (paid, waiting for bank, try again), signed webhook, server-side verify, stock and coupon use taken once on payment, "Pay now" on unpaid orders. Tested against a fake Paystack (`apps/api/test/`).
- All 30 shopper screens from the design (list in `docs/design/README.md`): signed-out Home, category fly-out, search suggestions, search results with category counts and a Brand filter, no results, product pages (options, gallery, specifications, delivery and returns), added-to-cart pop-up, cart page, pickup branch chooser, edit/delete address, order confirmed, orders tabs, order tracking (step times, rider, reorder, help, cancel with refund), account (details, change number with a code, password, addresses, saved cards, notification switches), the five sign-in dialogs and every empty state.
- Sign-in: phone + SMS code, email + password, Google, password reset, 30-day sessions; guest orders join the account once the shopper signs in with that number. Saved items move into the account on sign-in.
- Messages: order updates queued and sent by SMS, WhatsApp and email (Termii, Resend), respecting each shopper's switches; written to the API log until keys are set.
- Unpaid orders cancel themselves after 2 hours. Staff can move orders along through the API (role permissions enforced).
- Help, delivery and pickup, returns, stores and (placeholder) Terms, Privacy and Refund policy pages for the footer links.
- Shopper additions from the restored Figma page: checkout after closing time, address outside the delivery area, pay on delivery (when every item allows it), free-delivery coupons and the "Coupons for you" row on Home, per-product return windows.
- Admin (`apps/admin`), all 24 frames: staff sign-in and invites (roles and branches enforced on every endpoint), dashboard, new-order pop-up and notifications, orders with picking, weighing, unavailable items, refunds, rider assignment (in-house or third party) and cancel, riders with cash hand-ins, products, categories, inventory with the stock-system feed, promotions, customers, reports with CSV downloads, and settings (delivery fee and hours, branches and staff, payment methods, notifications).
- Rider app (`apps/rider`), all 11 frames: SMS sign-in, duty switch, new delivery (rings while the app is open), collect at the branch, delivery with slide to confirm, can't deliver, confirm delivered with pay on delivery, history and account. Installable from the phone browser.
- Riders from dispatch companies (client decision: no in-house riders): staff book a rider by phone or WhatsApp, record the company and the fee agreed, and assign them on the order. The rider gets an SMS and can use the rider app; staff update riders who don't. Pay on delivery is transfer or POS only.
- Seeded with the design's catalogue, branches, demo shopper, staff and riders. Pricing unit tests and API checks for sign-in, account, orders, payments (against a fake Paystack), admin and the rider app; CI.

## Next, in order

1. **Before launch:** Base Point's own Paystack account (live keys only on the server) and webhook URL; Pay with Transfer enabled by Paystack; Termii sender ID approved and keys set; Resend domain verified; Google OAuth client; `AUTH_SECRET` and `COOKIE_DOMAIN`; Google's official "G" mark on the sign-in button.
2. **Rider alerts when the app is closed:** web push (or an SMS) for a new assignment, so riders don't have to keep the app open.
3. **Real data from the client:** catalogue and photos (to S3-compatible storage), branch names, addresses, phone numbers, coordinates and hours, head office phone (`HEAD_OFFICE_PHONE`), footer contacts, return window, Terms/Privacy/Refund policy text, delivery-fee rule, official logo artwork.
4. **Mobile designs:** shopper and admin frames are desktop (1440px). The build is responsive, but phone layouts haven't been designed. The rider app is phone-first, as designed.
5. **Geocoding** for typed addresses (area centres are an approximation) and a live map in the rider app (the designed map is a drawing; "Maps" opens Google Maps directions), delivery time slots, Meilisearch for search once the catalogue is large.
6. **Deploy:** Dockerfiles for web and API, staging environment, Sentry.

## Open questions for the client

- Payment gateway: building on Paystack (Toyin's account for testing). Is Base Point's own Paystack account ready, and can shoppers be asked for an email (Paystack sends receipts to it)?
- "Mobile money" on the design: Paystack only offers it in Ghana and Kenya. For Nigeria, replace it with USSD or "Pay with bank"? Until then that option shows every channel the account has.
- Delivery fee rule: staff now set it in Admin → Settings (seeded with the design's ₦300 + ₦215/km, rounded to ₦100, between ₦700 and ₦3,000). Is that the real rule? Maximum distance is still a placeholder (25km).
- Should BASE10 really be first-order only, as the cart copy says?
- Dispatch companies: which ones (the seed uses "[Dispatch company A]" and "[Dispatch company B]"), their usual fee per delivery, and whether any offer a booking API worth connecting later.
- Card (POS) on delivery: whose POS terminals do the riders carry, and how does the money reach Base Point?
- The sign-in design includes email + password and Google as well as phone codes. All three are built; does the client want all three?
