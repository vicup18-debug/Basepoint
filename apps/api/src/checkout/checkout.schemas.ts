import { z } from "zod";

const line = z.object({
  variantId: z.string().uuid(),
  quantity: z.number().int().min(1).max(99),
});

const coordinates = {
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
};

export const quoteSchema = z.object({
  branchId: z.string().uuid().optional(),
  fulfillmentType: z.enum(["delivery", "pickup"]),
  lines: z.array(line).min(1).max(100),
  couponCode: z.string().trim().toUpperCase().max(50).optional(),
  address: z
    .object({
      area: z.string().max(100).optional(),
      city: z.string().max(100).optional(),
      ...coordinates,
    })
    .optional(),
});

const nigerianPhone = z
  .string()
  .trim()
  .regex(/^(\+?234|0)?[789][01]\d{8}$/, "Enter a valid Nigerian phone number, e.g. 0803 123 4567");

export const addressSchema = z.object({
  label: z.enum(["Home", "Work", "Other"]),
  name: z.string().trim().max(80).optional(),
  fullName: z.string().trim().min(2).max(150),
  phone: z
    .string()
    .transform((value) => value.replace(/\s/g, ""))
    .pipe(nigerianPhone),
  line1: z.string().trim().min(3).max(255),
  area: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100),
  landmark: z.string().trim().max(255).optional(),
  isDefault: z.boolean().optional(),
  ...coordinates,
});

export const createOrderSchema = quoteSchema.extend({
  addressId: z.string().uuid().optional(),
  address: addressSchema.optional(),
  note: z.string().trim().max(500).optional(),
  paymentMethod: z.enum(["card", "bank_transfer", "mobile_money", "pay_on_delivery"]),
  customer: z.object({
    fullName: z.string().trim().min(2).max(150),
    phone: z
      .string()
      .transform((value) => value.replace(/\s/g, ""))
      .pipe(nigerianPhone),
    email: z.string().trim().email().optional(),
  }),
});

export type QuoteInput = z.infer<typeof quoteSchema>;
export type AddressInputParsed = z.infer<typeof addressSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
