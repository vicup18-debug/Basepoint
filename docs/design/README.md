# Design screens

The spec is the Figma page "Sidi & Sons" (file `na4xdaC5ViljcWuYU3Ac1k`, node `743:2946`). It went missing in early October 2026 and was restored with new node ids, plus admin and rider frames. These PNGs are the frames as the build was checked against them, so the spec survives if the page moves again.

## Shoppers (apps/web, port 3000)

| Figma frame                      | Node      | Route in the storefront                               | PNG                                 |
| -------------------------------- | --------- | ----------------------------------------------------- | ----------------------------------- |
| Home                             | 764:8333  | `/` (signed in)                                       | home.png                            |
| Home (signed out)                | 764:9024  | `/` (signed out)                                      | home-signed-out.png                 |
| Home: category menu open         | 764:9760  | hover or focus a sidebar category                     | home-category-menu-open.png         |
| Aisle page (shown with Deals)    | 764:8401  | `/deals`, `/popular`, `/c/[slug]`                     | aisle-page-shown-with-deals.png     |
| Added to cart (confirmation)     | 764:10130 | any "+" or "Add to cart"                              | added-to-cart-confirmation.png      |
| Search: suggestions while typing | 764:9948  | type in the top bar search                            | search-suggestions-while-typing.png |
| Search results                   | 764:10063 | `/search?q=fresh`                                     | search-results.png                  |
| Search: no results               | 764:10102 | `/search?q=gas cylinder 50kg`                         | search-no-results.png               |
| Product page (sidebar collapsed) | 764:9482  | `/p/led-floodlight-50w`                               | product-page-sidebar-collapsed.png  |
| Product page: sold by weight     | 764:10286 | `/p/fresh-beef-cuts`                                  | product-page-sold-by-weight.png     |
| Cart                             | 764:9071  | `/cart`                                               | cart.png                            |
| Empty: cart                      | 764:10210 | `/cart` (empty)                                       | empty-cart.png                      |
| Saved items                      | 764:9630  | `/saved`                                              | saved-items.png                     |
| Empty: saved items               | 764:10236 | `/saved` (empty)                                      | empty-saved-items.png               |
| Checkout 1: Delivery             | 764:8481  | `/checkout`                                           | checkout-1-delivery.png             |
| Checkout 1: Pickup               | 764:9862  | `/checkout`, Pickup                                   | checkout-1-pickup.png               |
| Checkout: after closing time     | 764:10452 | `/checkout` outside opening hours                     | checkout-after-closing-time.png     |
| Address: Add new (over Checkout) | 764:8680  | `/checkout`, "Add a new address"                      | address-add-new-over-checkout.png   |
| Address: Edit (over Checkout)    | 764:8802  | `/checkout`, "Edit" on an address; also on `/account` | address-edit-over-checkout.png      |
| Address: outside delivery area   | 764:10547 | an address outside Kaduna                             | address-outside-delivery-area.png   |
| Checkout 2: Review and pay       | 764:8571  | `/checkout/review`                                    | checkout-2-review-and-pay.png       |
| Order confirmed                  | 764:8918  | `/order-confirmed?order=…` after payment              | order-confirmed.png                 |
| Order tracking                   | 764:8949  | `/orders/SS-1042`                                     | order-tracking.png                  |
| Orders: Active tab               | 764:9585  | `/orders`                                             | orders-active-tab.png               |
| Orders: Delivered tab            | 764:10389 | `/orders?tab=delivered`                               | orders-delivered-tab.png            |
| Empty: orders                    | 764:10259 | `/orders` (no orders)                                 | empty-orders.png                    |
| Account                          | 764:9647  | `/account`                                            | account.png                         |
| Sign in or create account        | 764:9172  | "Sign in" in the top bar                              | sign-in-or-create-account.png       |
| Sign in: verify code (phone)     | 764:9235  | sign in with a phone number                           | sign-in-verify-code-phone.png       |
| Sign in: password (email)        | 764:9306  | sign in with an email that has a password             | sign-in-password-email.png          |
| Create account (new number)      | 764:9365  | sign in with a new phone number                       | create-account-new-number.png       |
| Forgot password                  | 764:9425  | "Forgot password?"                                    | forgot-password.png                 |

Not designed, built to match the same components: "Set a new password" (from the reset email, `/reset-password`), "Payment not completed / Waiting for your bank" (`/checkout/callback`), cancel-order and remove-card confirmations, the change-number and change-password dialogs, and the Help, Delivery and pickup, Returns, Stores, Terms, Privacy and Refund policy pages.

## Admin (apps/admin, port 3001)

| Figma frame                      | Node      | Route in the admin                         | PNG                                      |
| -------------------------------- | --------- | ------------------------------------------ | ---------------------------------------- |
| Sign in                          | 766:11161 | `/sign-in`                                 | admin/sign-in.png                        |
| Dashboard                        | 766:10419 | `/`                                        | admin/dashboard.png                      |
| New order alert                  | 766:11173 | pops up on any page when an order comes in | admin/new-order-alert.png                |
| Notifications panel              | 766:11448 | the bell in the top bar                    | admin/notifications-panel.png            |
| Orders                           | 766:8531  | `/orders`                                  | admin/orders.png                         |
| Order detail                     | 766:8794  | `/orders/[id]`                             | admin/order-detail.png                   |
| Order detail (third-party rider) | 766:8988  | `/orders/[id]`, Rider: third party         | admin/order-detail-third-party-rider.png |
| Cancel order                     | 766:11767 | `/orders/[id]`, "Cancel order"             | admin/cancel-order.png                   |
| Riders                           | 766:10086 | `/riders`                                  | admin/riders.png                         |
| Add rider                        | 766:12076 | `/riders`, "Add rider"                     | admin/add-rider.png                      |
| Products                         | 766:9512  | `/products`                                | admin/products.png                       |
| Edit product                     | 766:9750  | `/products/[id]`                           | admin/edit-product.png                   |
| Categories                       | 766:10724 | `/products/categories`                     | admin/categories.png                     |
| Inventory                        | 766:9877  | `/inventory`                               | admin/inventory.png                      |
| Promotions                       | 766:9171  | `/promotions`                              | admin/promotions.png                     |
| Create promotion                 | 766:9321  | `/promotions`, "Create promotion"          | admin/create-promotion.png               |
| Customers                        | 766:10235 | `/customers`                               | admin/customers.png                      |
| Customer detail                  | 766:11980 | `/customers/[id]`                          | admin/customer-detail.png                |
| Reports                          | 766:10599 | `/reports`                                 | admin/reports.png                        |
| Settings, delivery and hours     | 766:10872 | `/settings`                                | admin/settings-delivery-and-hours.png    |
| Settings, branches and staff     | 766:10966 | `/settings?tab=branches`                   | admin/settings-branches-and-staff.png    |
| Invite staff                     | 766:12255 | `/settings?tab=branches`, "Invite staff"   | admin/invite-staff.png                   |
| Settings, payments               | 766:12468 | `/settings?tab=payments`                   | admin/settings-payments.png              |
| Settings, notifications          | 766:12544 | `/settings?tab=notifications`              | admin/settings-notifications.png         |

**Changed from the design (client decision, October 2026): there are no in-house riders.** Riders, Add rider and the order's Rider card drop the "In-house / Third-party" choice and use the design's third-party layout for every rider, with the rider's dispatch company added. The riders.png, add-rider.png and order-detail PNGs still show the original split.

Not designed, built to match: accept an invite (`/accept-invite`), add a product (`/products?add=1`), the packing slip (`/orders/[id]?print=1`), the rider drawer and cash hand-in on `/riders`, editing a branch, and changing a staff member's role.

## Riders (apps/rider, port 3002)

Phone frames (390 × 844). The status bar and home indicator in the frames are the phone's own.

| Figma frame           | Node      | Route in the rider app                                       | PNG                             |
| --------------------- | --------- | ------------------------------------------------------------ | ------------------------------- |
| Sign in               | 769:17872 | `/sign-in`                                                   | rider/sign-in.png               |
| Enter code            | 769:18186 | `/sign-in`, after "Send code"                                | rider/enter-code.png            |
| Waiting for orders    | 769:18221 | `/` (on duty, nothing assigned)                              | rider/waiting-for-orders.png    |
| New delivery assigned | 769:18269 | `/new/[id]` (opens and rings when a branch assigns an order) | rider/new-delivery-assigned.png |
| My deliveries         | 769:17897 | `/`                                                          | rider/my-deliveries.png         |
| Collect at branch     | 769:18308 | `/deliveries/[id]/collect`                                   | rider/collect-at-branch.png     |
| Delivery detail       | 769:17977 | `/deliveries/[id]`                                           | rider/delivery-detail.png       |
| Can't deliver         | 769:18341 | `/deliveries/[id]`, "Can't deliver?"                         | rider/cant-deliver.png          |
| Confirm delivered     | 769:18052 | `/deliveries/[id]/delivered` (pay on delivery)               | rider/confirm-delivered.png     |
| History               | 769:18109 | `/history`                                                   | rider/history.png               |
| Account               | 769:18437 | `/account`                                                   | rider/account.png               |

Riders sign in whatever dispatch company they come from. Pay on delivery is transfer or POS only, so "Confirm delivered" has two payment choices (the frame shows a third, Cash), "Cash held" on the header is "Collected", and History and Account have no cash hand-ins.

Not designed, built to match: off duty (`/` with the switch off), a delivery with a problem reported, and "Call your branch" on the sign-in screen.
