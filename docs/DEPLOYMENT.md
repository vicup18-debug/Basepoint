# Deploying Basepoint (basepoint.name.ng)

The four web apps go on **Vercel**. The API and its database go on **Render**. Follow the steps in order: later steps depend on earlier ones.

## What goes where

| Address                     | What it is                          | Runs on | Source folder |
| --------------------------- | ----------------------------------- | ------- | ------------- |
| `basepoint.name.ng` (+ www) | The shop shoppers use               | Vercel  | `apps/web`    |
| `admin.basepoint.name.ng`   | Staff admin                         | Vercel  | `apps/admin`  |
| `sell.basepoint.name.ng`    | Vendor portal ("Sell on Basepoint") | Vercel  | `apps/vendor` |
| `rider.basepoint.name.ng`   | Rider app                           | Vercel  | `apps/rider`  |
| `api.basepoint.name.ng`     | The API (everything talks to it)    | Render  | `apps/api`    |
| (no address, private)       | PostgreSQL database                 | Render  |               |

Why this split: the API runs background jobs (expiring unpaid orders, settling payouts) and keeps uploaded files, so it needs a server that is always on. Vercel is built for the web apps, which are only pages.

All five addresses share `basepoint.name.ng`, so one sign-in cookie (`COOKIE_DOMAIN=basepoint.name.ng`) works across them and browsers treat them as the same site.

## 1. Accounts to open first

- **Render** and **Vercel**: connect both to the GitHub repository.
- **Paystack**: you need your live keys and Transfers switched on (step 5).
- **Resend** (email) and **Termii** (SMS): both take time to approve a sender, so start them today (step 6).
- Check each provider's current prices before you commit. The Render web service needs a paid plan (it has a disk and a pre-deploy step), and the database needs a paid plan too, because free databases expire.

## 2. The database (Render)

1. Render dashboard → New → **PostgreSQL**. Name it `basepoint-db`, choose the **Frankfurt** region (the closest to Nigeria) and a paid plan.
2. When it's ready, copy its **Internal Database URL**. You'll paste it into the API in step 3.
3. Turn on backups in the database's settings, and make sure you know how to restore one. Do this before real money flows.

## 3. The API (Render)

1. New → **Blueprint**, pick this repository. Render reads `render.yaml` and proposes one web service, `basepoint-api`.
2. Fill in the secrets Render asks for (`sync: false` in the file):
   - `DATABASE_URL`: the Internal Database URL from step 2.
   - `PAYSTACK_SECRET_KEY`: your key. **Start with the TEST key** (`sk_test_...`) and only switch to live in step 9.
   - `RESEND_API_KEY`, `TERMII_API_KEY`, `TERMII_SENDER_ID`, `HEAD_OFFICE_PHONE`.
   - `SEED_STAFF_EMAIL`, `SEED_STAFF_NAME`, `SEED_STAFF_PASSWORD`: your own main-admin login. Use a long, unique password.
   - `SEED_BRANCH_NAME`, `SEED_BRANCH_ADDRESS` (and optionally `SEED_BRANCH_CITY`, `SEED_BRANCH_PHONE`): your first store branch. Without a branch the shop has nothing to sell from and shows "getting the shelves ready". It is only added when no store branch exists, so it is safe on every deploy.
3. Apply. On the first deploy, `pre-deploy` runs the database migrations and `db:bootstrap`, which creates only what a new marketplace needs: the staff permissions, your main admin, and a starter category list. It never loads demo data and is safe to run on every deploy.
4. When the deploy is live, open `https://<your-service>.onrender.com/api/v1/health`. It should say `{"status":"ok"}`.
5. Service → Settings → **Custom Domains** → add `api.basepoint.name.ng` and note the record Render shows you (step 4).
6. Afterwards, delete `SEED_STAFF_PASSWORD` from the service's environment.

The API deploys only when you press **Manual Deploy** (`autoDeploy: false`). That is deliberate: this app moves money.

## 4. DNS (where you bought the domain)

Add these records at your registrar. The **exact values are shown in the Vercel and Render dashboards** when you add each domain, so copy them from there.

| Name    | Type         | Points to                                   |
| ------- | ------------ | ------------------------------------------- |
| `@`     | A (or ALIAS) | the value Vercel shows for `apps/web`       |
| `www`   | CNAME        | the value Vercel shows for `apps/web`       |
| `admin` | CNAME        | the value Vercel shows for `apps/admin`     |
| `sell`  | CNAME        | the value Vercel shows for `apps/vendor`    |
| `rider` | CNAME        | the value Vercel shows for `apps/rider`     |
| `api`   | CNAME        | `<your-service>.onrender.com` (from Render) |

Plus the email records Resend gives you (step 6).

If your registrar's DNS screen doesn't let you add all of these, point the domain's nameservers to a DNS host that does (Cloudflare is free) and add the records there. DNS changes can take from minutes to a day.

## 5. Paystack

1. **Webhook**: Paystack dashboard → Settings → API Keys & Webhooks → set the webhook URL to
   `https://api.basepoint.name.ng/api/v1/payments/paystack/webhook`
   Payments and payouts are only confirmed through this, so check it's reaching the API (Paystack shows delivery attempts).
2. **Transfers** (needed to pay vendors): make sure Transfers is enabled on your account, and **turn off the requirement to approve each transfer** (OTP/confirmation). With it on, every payout fails, though the vendor's money is safe.
3. **Balance**: payouts are sent from your Paystack balance. It must cover what vendors withdraw plus Paystack's transfer fees. The admin's **Vendor payouts** page shows what you currently owe.
4. If you restrict your Paystack keys by IP address, allow Render's outbound addresses for your region (shown in the service's Connect menu).

## 6. Email, SMS, Google

- **Resend**: add `basepoint.name.ng` as a sending domain and add the DNS records it lists, then wait for it to say verified. `EMAIL_FROM` is `Basepoint <orders@basepoint.name.ng>`.
- **Termii**: register your sender ID. Nigerian sender IDs need approval, which can take days. Until it's approved, sign-in codes by SMS may not arrive.
- **Google sign-in** (optional): add `https://basepoint.name.ng` as an authorised origin and the API's callback URL in your Google credentials, and set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on the API.

## 7. The web apps (Vercel)

Create **four projects** from the same repository. For each:

| Setting                                   | Value                                                                       |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| Root Directory                            | `apps/web`, `apps/admin`, `apps/vendor` or `apps/rider`                     |
| Include source files outside the Root Dir | **On** (the apps share code in `packages/`)                                 |
| Framework                                 | Next.js (the `vercel.json` in each app sets the install and build commands) |
| Environment variable (all four)           | `NEXT_PUBLIC_API_URL` = `https://api.basepoint.name.ng/api/v1`              |
| Environment variable (admin only)         | `NEXT_PUBLIC_STORE_URL` = `https://basepoint.name.ng`                       |

Then add the project's domain under Settings → Domains (`basepoint.name.ng` and `www` for the shop, `admin`, `sell`, `rider`). Environment variables that start with `NEXT_PUBLIC_` are baked in at build time, so **redeploy after changing one**.

## 8. First-time setup in the admin

Sign in at `https://admin.basepoint.name.ng` with the account from step 3.

1. **Settings → Delivery**: set the delivery city. Marketplace orders are only delivered inside it, and shops must be in that city.
2. **Settings → Payments**: switch on the payment methods you want (card, bank transfer). Cash on delivery is never offered for marketplace orders.
3. **Categories**: review the starter list in the catalogue. Vendors pick from these.
4. **Vendors page → Marketplace**: leave the marketplace **closed** until the checks below pass. In **Marketplace rules** on the same page, review the commission (10%), the delivery fee per shop (₦1,500), the return window (7 days) and the smallest payout (₦1,000).

## 9. Before real money: the full rehearsal (with Paystack TEST keys)

Do all of this once, start to finish, using test keys and a test card:

1. Apply as a vendor at `sell.basepoint.name.ng`, upload documents, add a payout account, submit.
2. In the admin: accept the documents, approve the vendor, then add a product as the vendor and approve it.
3. Open the marketplace. Buy the product as a shopper with a Paystack test card.
4. As the vendor: accept the order and mark it ready. In the admin: mark it collected, then delivered.
5. In **Marketplace rules**, temporarily set the return window to 0 days so the money is released straight away, then withdraw from the vendor's **Earnings** page. In test mode Paystack reports the transfer as successful.
6. Cancel an order after paying and check the customer is refunded. Check the vendor's stock went back.
7. Only then: set `PAYSTACK_SECRET_KEY` to your **live** key, set the return window back to 7 days, and redeploy the API.

## Environment variables

Set in `render.yaml` or the Render dashboard. Values for `basepoint.name.ng` are already in the file.

| Variable                                       | Purpose                                                               |
| ---------------------------------------------- | --------------------------------------------------------------------- |
| `NODE_ENV=production`                          | Secure cookies, strict secrets, no demo data                          |
| `TRUST_PROXY=1`                                | Uses the real visitor address (rate limits) behind Render's proxy     |
| `DATABASE_URL`                                 | The database                                                          |
| `AUTH_SECRET`                                  | Signs sign-in codes (generated by Render)                             |
| `COOKIE_DOMAIN`                                | `basepoint.name.ng`                                                   |
| `CORS_ORIGINS`                                 | The five web addresses allowed to call the API                        |
| `API_PUBLIC_URL`, `ASSET_BASE_URL`             | The API's own address (photos are served from it)                     |
| `WEB_URL`, `ADMIN_URL`, `RIDER_APP_URL`        | Used in links inside emails and texts                                 |
| `UPLOAD_DIR`, `PRIVATE_UPLOAD_DIR`             | On the disk (`/var/data/...`): photos, and vendors' private documents |
| `PAYSTACK_SECRET_KEY`, `PAYSTACK_EMAIL_DOMAIN` | Payments and payouts                                                  |
| `RESEND_API_KEY`, `EMAIL_FROM`                 | Email                                                                 |
| `TERMII_API_KEY`, `TERMII_SENDER_ID`           | SMS                                                                   |

Never set `AUTH_EXPOSE_CODES`, `VENDOR_APPLY_LIMIT`, `VENDOR_BANK_IP_LIMIT` or `UNPAID_SWEEP_SECONDS` in production: they exist only for the automated tests.

## What this setup does not do yet

Be aware of these before launch:

- **One API instance only.** Uploaded files are on the service's disk and the rate limiter is in memory, so the API can't be scaled out, and each deploy restarts it briefly. Move photos and documents to private object storage and the rate limiter to Redis before you grow.
- **Back up the disk as well as the database.** The vendors' KYC documents live only on the disk. Render can snapshot disks: check it's on.
- **Internal names still say "Sidi".** Everything shoppers, staff, vendors and riders see now says Base Point (black and gold, new logo). What still says Sidi is internal: the `@sidi/*` package names, cookie names (`sidi_session` and friends), database name and dev logins, and the seeded demo data. The Figma frames in `docs/design/` still show the original Sidi look.
- **Marketplace orders in the shop.** The cart, checkout summary and product page now split items by seller (each shop with its own delivery fee), and a cart that mixes store groceries and marketplace items is checked out in two goes. The order page lists one parcel per shop, each with its own status and delivery fee. The tracker at the top and the order list still show the order as a whole, and rider details are not shown per parcel yet.
- **Delivery is recorded by hand** in the admin (collected, delivered). The rider app isn't connected to marketplace parcels.
- **Not built yet:** customer returns, a password reset page and team invites for vendors, and email verification.
- **Security items still open from the earlier review:** security headers and CSRF protection, two-step sign-in for staff, and error monitoring (for example Sentry). Add these before launch.

## Deploying later changes

1. Merge your changes. Wait for the automated tests (CI) to pass.
2. Vercel apps deploy by themselves on push (or promote a deployment by hand).
3. For the API: take a database backup if the change includes a migration, then press **Manual Deploy**. Migrations only go forward; if something is wrong, fix forward with a new migration.
