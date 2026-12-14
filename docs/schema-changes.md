# Schema changes from the agreed draft

The database follows the Backend Schema draft v1 (Sept 2026) and the later Roles and Permissions spec. These are the differences, all needed by the Figma design or the build.

## Added

| Table              | Column / object                                  | Why                                                                 |
| ------------------ | ------------------------------------------------ | ------------------------------------------------------------------- |
| `product_variants` | `compare_at_price`                               | Struck-through "was" price and the -10% badge on offer cards        |
| `product_variants` | `is_default`                                     | Which variant a card's quick "+" adds                               |
| `products`         | `sold_by_weight`                                 | "Approx. 1kg, priced by weight" and the refund-the-difference notes |
| `products`         | `popularity`                                     | Ordering for "Popular this week"                                    |
| `categories`       | `image_url`, `sort_order`                        | Round sidebar thumbnails and their order                            |
| `addresses`        | `name`, `full_name`, `phone`, `area`, `landmark` | Fields on the "Add a new address" form                              |
| `orders`           | `payment_method`, `note`, `delivery_distance_km` | Review and pay step, delivery note, "Delivery (4.2km)"              |
| `promotions`       | `first_order_only`                               | SIDI10 is "10% off your first order"                                |
| `saved_items`      | new table                                        | "Saved items" in the sidebar                                        |
| `order_number_seq` | sequence                                         | Race-free order numbers: SS-1001, SS-1002, …                        |

### Added for the full set of screens (migrations 0001 to 0003)

| Table / column                                                                        | Change     | Why (screen)                                                                                         |
| ------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------- |
| `sessions`                                                                            | new table  | Sign-in sessions (hashed token in an HttpOnly cookie, 30 days, revocable)                            |
| `verification_codes` + `code_purpose` enum                                            | new        | 6-digit SMS codes: "Enter your code", create account, change number on Account                       |
| `password_reset_tokens`                                                               | new table  | "Forgot password" email link, one hour, single use                                                   |
| `users.google_subject`                                                                | column     | "Continue with Google"                                                                               |
| `users.phone_verified_at`                                                             | column     | "Verified" under the phone number on Account                                                         |
| `users.notify_sms`, `notify_whatsapp`, `notify_email`, `marketing_opt_in`             | columns    | Account → Notifications switches; "Send me deals" on Create account                                  |
| `saved_cards`                                                                         | new table  | Account → Saved cards (Paystack authorisation, brand, last 4, expiry; never the card number)         |
| `payments.channel`, `card_brand`, `card_last4`, `refunded_at`                         | columns    | "Paid ₦19,452 by Visa ending 4417", refunds on cancel                                                |
| `order_status` + `ready_for_pickup`                                                   | enum value | Pickup tracker step "Ready for pickup"                                                               |
| `order_status_events`                                                                 | new table  | Times on each tracker step ("10:10am")                                                               |
| `order_items.position`                                                                | column     | Items listed in the order they were added                                                            |
| `addresses.archived_at`                                                               | column     | Deleting an address keeps past orders' addresses intact                                              |
| `branches.area`, `opens_at`, `closes_at`, `offers_pickup`, `offers_delivery`          | columns    | "Choose a branch": "Open until 8pm", pickup branches                                                 |
| `categories.short_name`, `show_on_home`                                               | columns    | "Shop by category" tiles on the signed-out Home                                                      |
| `categories.menu_promo_*`                                                             | columns    | The promo strip in the category fly-out ("Mugs and tableware from ₦3,500")                           |
| `products.option_label`, `product_variants.option_value`, `product_variants.position` | columns    | Product page chips: "Light colour: Warm white / Cool white", "Pack size (approx.): 500g / 1kg / 2kg" |
| `products.key_features`, `box_label`, `box_contents`, `is_perishable`                 | columns    | Product page Specifications and the Returns line                                                     |
| `product_images`                                                                      | new table  | Product page gallery and thumbnails                                                                  |
| `products.deal_rank`                                                                  | column     | Order of "Deals this week" on Home                                                                   |
| `popular_searches`                                                                    | new table  | "Popular searches" on Search: no results                                                             |
| `search_logs`                                                                         | new table  | What shoppers search for (and find nothing for), for stocking decisions                              |
| `notifications.attempts`, `last_error`                                                | columns    | Retrying SMS/WhatsApp/email sends                                                                    |

### Added for the admin and rider screens (migration 0004)

| Table / column                                                                                                         | Change      | Why (screen)                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------- |
| `sessions.kind` + `session_kind` enum                                                                                  | column      | Separate sign-ins for shoppers, staff (admin) and riders (rider app)                                        |
| `staff_invites`                                                                                                        | new table   | Settings → "Invite staff": emailed link, role and branch                                                    |
| `users.last_active_at`, `notifications_read_at`                                                                        | columns     | Settings → Staff "Last active"; "Mark all as read" on the admin bell                                        |
| `staff_alerts`                                                                                                         | new table   | Admin notifications panel and "New order" pop-up (new orders, low stock, rider waiting, delivery problems)  |
| `settings`                                                                                                             | new table   | Admin Settings: delivery fee rule and hours, payment methods, notification switches (one JSON row per area) |
| `code_purpose` + `rider_sign_in`                                                                                       | enum value  | Rider app: "Enter your code"                                                                                |
| `order_status` + `confirmed`                                                                                           | enum value  | Pay on delivery orders go straight to the branch, before payment                                            |
| `payment_method` + `pay_on_delivery`                                                                                   | enum value  | "Pay on delivery" at checkout and "Collect ₦12,300" in the rider app                                        |
| `discount_type` + `free_delivery`                                                                                      | enum value  | Promotions: "Free delivery" coupons                                                                         |
| `delivery_status` + `accepted`, `at_branch`                                                                            | enum values | Rider app: "Got it, heading to Malali", "I'm at Malali branch"                                              |
| `orders.picking_started_at`, `picking_started_by`                                                                      | columns     | Admin order detail: "Start picking" and "Packing, 5 min" for the rider                                      |
| `orders.placed_after_hours`                                                                                            | column      | Checkout after closing time ("We are closed for today"): the order waits for opening                        |
| `orders.refund_due`, `refunded_amount`, `refund_status`                                                                | columns     | Order detail: weight differences and unavailable items refunded ("Refund ₦180")                             |
| `orders.cancel_reason`, `cancel_note`                                                                                  | columns     | Admin "Cancel order" dialog                                                                                 |
| `orders.wait_alerted_at`                                                                                               | column      | Alert once: "SS-1035 has waited 32 minutes"                                                                 |
| `order_items.picked_at`, `actual_weight_kg`, `unavailable`, `final_line_total`                                         | columns     | "Items to pick": tick, weigh ("0.92 kg"), mark unavailable                                                  |
| `deliveries.assigned_at`, `assigned_by`, `accepted_at`, `arrived_at_branch_at`                                         | columns     | Rider assignment and the rider's progress on the order timeline                                             |
| `deliveries.bags`                                                                                                      | column      | Rider app: "Bag 1 of 2"                                                                                     |
| `deliveries.collected_method`, `collected_amount`, `handed_to`, `cash_hand_in_id`                                      | columns     | Rider "Confirm delivered" (transfer, card, cash; handed to) and cash held                                   |
| `deliveries.failure_reason`, `failure_note`, `failed_at`                                                               | columns     | Rider "Can't deliver?"                                                                                      |
| `deliveries.third_party_fee`                                                                                           | column      | Order detail with a third-party rider: fee per delivery                                                     |
| `cash_hand_ins`                                                                                                        | new table   | Riders: "Cash hand-ins", confirmed by the branch manager                                                    |
| `riders.kind` + `rider_kind` enum, `full_name`, `vehicle`, `fee_per_delivery`, `id_number`, `area_branch_ids`          | columns     | Admin "Add rider" (in-house or third party, NIN or licence, usual area)                                     |
| `riders.on_duty`, `on_duty_since`, `is_active`, `created_at`                                                           | columns     | Rider app duty switch and "On duty 4h 20m"; Riders list                                                     |
| `branches.public_name`, `phone`, `is_online`, `sort_order`                                                             | columns     | Settings → Branches: name shoppers see, phone, "Taking orders online"                                       |
| `products.allow_pay_on_delivery`, `return_window_hours`                                                                | columns     | Edit product: selling options; product page "Returns: 7 days"                                               |
| `products.popular_rank`, `shelf_location`, `synced_name`, `last_edited_by`, `archived_at`                              | columns     | Edit product: "Feature on Home: Popular this week", shelf location, the name from the stock system, archive |
| `promotions.applies_to`, `category_ids`, `branch_ids`, `uses_per_customer`, `show_on_home`, `created_by`, `created_at` | columns     | Create promotion drawer and the Home coupon row                                                             |
| `stock_sync_runs`                                                                                                      | new table   | Inventory: "Last synced 12 min ago" and sync errors                                                         |

### Riders from dispatch companies (migration 0005)

The client has no in-house riders: every rider comes from a dispatch company.

| Table / column                    | Change     | Why                                                                                                                                      |
| --------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `riders.provider`                 | new column | The dispatch company a rider comes from ("Dispatch company" on Add rider, shown on Riders and the order's Rider card)                    |
| `riders.kind` + `rider_kind` enum | dropped    | No "In-house / Third-party" split any more; every rider is paid per delivery (`deliveries.third_party_fee`, the fee agreed on the order) |

`cash_hand_ins` and `deliveries.cash_hand_in_id` stay for old records, but nothing writes to them: pay on delivery is transfer or POS only.

## Changed

- `users.email` and `users.password_hash` are optional: shoppers sign up with a phone number and an SMS code (the design's phone field: "We text your login code and delivery updates here").
- `users.role` is a Postgres enum with the seven operational roles plus `customer`; staff branches live in `user_branch_assignments`, permissions in `role_permissions` (as agreed in the roles spec).
- Status columns (order, payment, delivery, fulfilment, discount type) are Postgres enums rather than free `VARCHAR`, so invalid states can't be stored.

## ORM

The TRD suggested Prisma or TypeORM. We use **Drizzle ORM**: TypeScript schema, plain SQL migrations, and no engine binaries to download (Prisma's engine download is blocked in some build environments, and Drizzle keeps Docker images and CI simpler).
