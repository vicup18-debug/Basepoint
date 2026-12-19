import { relations } from "drizzle-orm";
import {
  addresses,
  branches,
  cashHandIns,
  categories,
  deliveries,
  inventory,
  orderItems,
  orderStatusEvents,
  orders,
  payments,
  productImages,
  productVariants,
  products,
  promotions,
  riders,
  savedCards,
  savedItems,
  sessions,
  staffAlerts,
  subOrders,
  userBranchAssignments,
  users,
  variantStock,
  vendors,
} from "./schema";

export const usersRelations = relations(users, ({ many }) => ({
  addresses: many(addresses),
  orders: many(orders),
  sessions: many(sessions),
  savedItems: many(savedItems),
  savedCards: many(savedCards),
  branchAssignments: many(userBranchAssignments),
}));

export const userBranchAssignmentsRelations = relations(userBranchAssignments, ({ one }) => ({
  user: one(users, { fields: [userBranchAssignments.userId], references: [users.id] }),
  branch: one(branches, { fields: [userBranchAssignments.branchId], references: [branches.id] }),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}));

export const savedItemsRelations = relations(savedItems, ({ one }) => ({
  user: one(users, { fields: [savedItems.userId], references: [users.id] }),
  product: one(products, { fields: [savedItems.productId], references: [products.id] }),
}));

export const savedCardsRelations = relations(savedCards, ({ one }) => ({
  user: one(users, { fields: [savedCards.userId], references: [users.id] }),
}));

export const addressesRelations = relations(addresses, ({ one }) => ({
  user: one(users, { fields: [addresses.userId], references: [users.id] }),
}));

export const categoriesRelations = relations(categories, ({ one, many }) => ({
  parent: one(categories, { fields: [categories.parentId], references: [categories.id], relationName: "tree" }),
  children: many(categories, { relationName: "tree" }),
  products: many(products),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  category: one(categories, { fields: [products.categoryId], references: [categories.id] }),
  variants: many(productVariants),
  images: many(productImages),
  vendor: one(vendors, { fields: [products.vendorId], references: [vendors.id] }),
}));

export const productImagesRelations = relations(productImages, ({ one }) => ({
  product: one(products, { fields: [productImages.productId], references: [products.id] }),
}));

export const productVariantsRelations = relations(productVariants, ({ one, many }) => ({
  product: one(products, { fields: [productVariants.productId], references: [products.id] }),
  inventory: many(inventory),
  // MARKETPLACE: a vendor product's stock (the store's own products use per-branch inventory).
  vendorStock: one(variantStock, { fields: [productVariants.id], references: [variantStock.productVariantId] }),
}));

export const inventoryRelations = relations(inventory, ({ one }) => ({
  variant: one(productVariants, { fields: [inventory.productVariantId], references: [productVariants.id] }),
  branch: one(branches, { fields: [inventory.branchId], references: [branches.id] }),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, { fields: [orders.userId], references: [users.id] }),
  branch: one(branches, { fields: [orders.branchId], references: [branches.id] }),
  address: one(addresses, { fields: [orders.addressId], references: [addresses.id] }),
  items: many(orderItems),
  subOrders: many(subOrders),
  delivery: one(deliveries, { fields: [orders.id], references: [deliveries.orderId] }),
  payments: many(payments),
  events: many(orderStatusEvents),
  promotion: one(promotions, { fields: [orders.promotionId], references: [promotions.id] }),
}));

export const orderStatusEventsRelations = relations(orderStatusEvents, ({ one }) => ({
  order: one(orders, { fields: [orderStatusEvents.orderId], references: [orders.id] }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  order: one(orders, { fields: [payments.orderId], references: [orders.id] }),
}));

export const subOrdersRelations = relations(subOrders, ({ one }) => ({
  order: one(orders, { fields: [subOrders.orderId], references: [orders.id] }),
  vendor: one(vendors, { fields: [subOrders.vendorId], references: [vendors.id] }),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  variant: one(productVariants, { fields: [orderItems.productVariantId], references: [productVariants.id] }),
}));

export const deliveriesRelations = relations(deliveries, ({ one }) => ({
  order: one(orders, { fields: [deliveries.orderId], references: [orders.id] }),
  rider: one(riders, { fields: [deliveries.riderId], references: [riders.id] }),
}));

export const ridersRelations = relations(riders, ({ one, many }) => ({
  user: one(users, { fields: [riders.userId], references: [users.id] }),
  branch: one(branches, { fields: [riders.branchId], references: [branches.id] }),
  deliveries: many(deliveries),
  cashHandIns: many(cashHandIns),
}));

export const cashHandInsRelations = relations(cashHandIns, ({ one }) => ({
  rider: one(riders, { fields: [cashHandIns.riderId], references: [riders.id] }),
}));

export const staffAlertsRelations = relations(staffAlerts, ({ one }) => ({
  order: one(orders, { fields: [staffAlerts.orderId], references: [orders.id] }),
  branch: one(branches, { fields: [staffAlerts.branchId], references: [branches.id] }),
}));
