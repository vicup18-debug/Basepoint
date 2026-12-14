import type { Role } from "../src/db/schema";

/** What each staff role may do. Used by the seed (development, CI) and the production bootstrap. */
export const PERMISSIONS: Record<Exclude<Role, "customer">, string[]> = {
  super_admin: [
    "catalog.view",
    "catalog.edit",
    "catalog.edit_price",
    "inventory.update",
    "orders.view",
    "orders.update_status",
    "orders.cancel",
    "orders.refund",
    "promotions.manage",
    "deliveries.assign",
    "customers.view",
    "branches.manage",
    "staff.manage",
    "reports.view",
  ],
  catalog_admin: [
    "catalog.view",
    "catalog.edit",
    "catalog.edit_price",
    "inventory.update",
    "promotions.manage",
    "reports.view",
  ],
  support_admin: ["orders.view", "orders.cancel", "orders.refund", "customers.view"],
  store_admin: [
    "catalog.view",
    "inventory.update",
    "orders.view",
    "orders.update_status",
    "deliveries.assign",
    "reports.view",
  ],
  fulfillment_staff: ["orders.view", "orders.update_status"],
  dispatch_admin: ["orders.view", "deliveries.assign"],
  rider: ["deliveries.update_own"],
};
