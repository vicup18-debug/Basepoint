/**
 * Seed data mirroring the Figma design (Sidi & Sons), so a fresh setup renders
 * the same screens the client signed off. Branches, brands, subcategories,
 * product details and the demo shopper are PLACEHOLDERS until the client
 * supplies real data. Safe to re-run: rows are upserted by natural keys.
 * Run with `pnpm db:seed`.
 */
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { hashPassword } from "../src/auth/crypto";
import { createDatabase, type Database } from "../src/db/client";
import {
  addresses,
  branches,
  categories,
  deliveries,
  inventory,
  notifications,
  orderItems,
  orderStatusEvents,
  orders,
  payments,
  popularSearches,
  productImages,
  products,
  productVariants,
  promotions,
  riders,
  rolePermissions,
  savedCards,
  savedItems,
  users,
  type Role,
} from "../src/db/schema";
import { loadEnv } from "./env";
import { PERMISSIONS } from "./permissions";
import { seedDemo, seedPromotions, seedRiders, seedStaff } from "./seed-demo";

loadEnv();

// ---------- Categories ----------

interface SeedCategory {
  slug: string;
  name: string;
  image: string;
  shortName?: string;
  showOnHome?: boolean;
  promo: { title: string; subtitle: string; image: string; href: string };
  /** Menu groups (the grey headings) and their subcategories. */
  groups: Record<string, string[]>;
}

const CATEGORIES: SeedCategory[] = [
  {
    slug: "fresh-food",
    name: "Fresh food",
    image: "/catalog/mixed-vegetables.png",
    showOnHome: true,
    promo: {
      title: "Vegetable tray from ₦4,050",
      subtitle: "Ready to cook, 10% off",
      image: "/catalog/vegetable-tray.png",
      href: "/p/vegetable-tray",
    },
    groups: {
      "Fruit and vegetables": ["Fruit", "Vegetables", "Herbs"],
      Bakery: ["Bread", "Cakes and pastries"],
      "Dairy and eggs": ["Milk", "Eggs", "Cheese and yoghurt"],
    },
  },
  {
    slug: "meat-and-fish",
    name: "Meat and fish",
    image: "/catalog/beef-cuts.png",
    showOnHome: true,
    promo: {
      title: "Fresh beef cuts from ₦8,550",
      subtitle: "Packed on the day of your order",
      image: "/catalog/beef-cuts.png",
      href: "/p/fresh-beef-cuts",
    },
    groups: {
      Meat: ["Beef", "Chicken", "Goat meat", "Turkey"],
      "Fish and seafood": ["Fresh fish", "Frozen fish", "Prawns"],
    },
  },
  {
    slug: "drinks",
    name: "Drinks",
    image: "/catalog/orange-juice.png",
    showOnHome: true,
    promo: {
      title: "Fresh orange juice from ₦3,200",
      subtitle: "1 litre bottle",
      image: "/catalog/orange-juice.png",
      href: "/p/fresh-orange-juice",
    },
    groups: {
      "Cold drinks": ["Juice", "Soft drinks", "Water"],
      "Hot drinks": ["Tea", "Coffee", "Chocolate drinks"],
    },
  },
  {
    slug: "snacks-and-pantry",
    name: "Snacks and pantry",
    shortName: "Snacks",
    image: "/catalog/trail-mix.png",
    showOnHome: true,
    promo: {
      title: "Trail mix from ₦4,320",
      subtitle: "10% off this week",
      image: "/catalog/trail-mix.png",
      href: "/p/trail-mix",
    },
    groups: {
      Snacks: ["Nuts and trail mix", "Biscuits", "Crisps"],
      Pantry: ["Rice and grains", "Cooking oil", "Spices and seasoning", "Pasta and noodles", "Canned food"],
    },
  },
  {
    slug: "household",
    name: "Household",
    image: "/catalog/household-bleach.png",
    showOnHome: true,
    promo: {
      title: "Household bleach from ₦3,570",
      subtitle: "15% off this week",
      image: "/catalog/household-bleach.png",
      href: "/p/household-bleach",
    },
    groups: {
      Cleaning: ["Bleach and disinfectants", "Laundry", "Dishwashing"],
      "Paper and disposables": ["Tissue", "Foil and wraps", "Bin liners"],
    },
  },
  {
    slug: "health-and-beauty",
    name: "Health and beauty",
    shortName: "Health",
    image: "/catalog/vitamin-d3.png",
    showOnHome: true,
    promo: {
      title: "Vitamins from ₦7,800",
      subtitle: "Vitamin D3, 60 capsules",
      image: "/catalog/vitamin-d3.png",
      href: "/p/vitamin-d3-supplement",
    },
    groups: {
      Health: ["Vitamins and supplements", "First aid", "Pain relief"],
      Beauty: ["Skin care", "Hair care", "Bath and body"],
    },
  },
  {
    slug: "baby-and-kids",
    name: "Baby and kids",
    image: "/catalog/baby-bath-cup.png",
    promo: {
      title: "Baby bath cup from ₦2,250",
      subtitle: "10% off this week",
      image: "/catalog/baby-bath-cup.png",
      href: "/p/baby-bath-cup",
    },
    groups: {
      Baby: ["Bath time", "Feeding", "Nappies and wipes"],
      Kids: ["Toys", "Kids clothing"],
    },
  },
  {
    slug: "home-and-kitchen",
    name: "Home and kitchen",
    shortName: "Home",
    image: "/catalog/ceramic-mug.png",
    showOnHome: true,
    // From the "Home: category menu open" frame.
    promo: {
      title: "Mugs and tableware from ₦3,500",
      subtitle: "New in this week",
      image: "/catalog/ceramic-mug.png",
      href: "/c/home-and-kitchen-mugs-and-tableware",
    },
    groups: {
      Kitchen: ["Cookware and pots", "Cutlery and utensils", "Mugs and tableware", "Food storage", "Small appliances"],
      Home: ["Bedding and towels", "Lighting", "Home decor", "Storage and organisation", "Furniture"],
      "Cleaning and laundry": ["Detergents", "Cleaning tools", "Air fresheners", "Bin bags"],
    },
  },
  {
    slug: "electronics",
    name: "Electronics",
    image: "/catalog/usb-card-reader.png",
    promo: {
      title: "LED floodlight from ₦9,200",
      subtitle: "20% off this week",
      image: "/catalog/led-floodlight.png",
      href: "/p/led-floodlight-50w",
    },
    groups: {
      Accessories: ["Phone accessories", "Computer accessories", "Memory cards and readers"],
      "Home electronics": ["Lighting", "Fans", "Power and batteries"],
    },
  },
  {
    slug: "office-and-school",
    name: "Office and school",
    shortName: "School",
    image: "/catalog/school-backpack.png",
    showOnHome: true,
    promo: {
      title: "School backpack from ₦15,300",
      subtitle: "15% off this week",
      image: "/catalog/school-backpack.png",
      href: "/p/school-backpack",
    },
    groups: {
      School: ["School bags", "Stationery", "Exercise books"],
      Office: ["Printer paper", "Desk supplies"],
    },
  },
  {
    slug: "sports-and-outdoors",
    name: "Sports and outdoors",
    image: "/catalog/badminton-racket.png",
    promo: {
      title: "Badminton racket from ₦11,900",
      subtitle: "15% off this week",
      image: "/catalog/badminton-racket.png",
      href: "/p/badminton-racket",
    },
    groups: {
      Sports: ["Racket sports", "Football", "Fitness"],
      Outdoors: ["Camping", "Garden"],
    },
  },
];

const slugify = (value: string) =>
  value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
/** Subcategory slugs carry their category, so "Lighting" can live under two categories. */
const leafSlug = (category: string, leaf: string) => `${category}-${slugify(leaf)}`;

// ---------- Products ----------

interface SeedVariant {
  option?: string;
  unit: string;
  price: number;
  was?: number;
  isDefault?: boolean;
  sku: string;
}

interface SeedProduct {
  slug: string;
  name: string;
  category: string;
  subcategory: string;
  brand: string;
  image: string;
  gallery?: string[];
  unit: string;
  price: number;
  was?: number;
  soldByWeight?: boolean;
  perishable?: boolean;
  outOfStock?: boolean;
  popularity: number;
  /** Position in Home's "Deals this week" row. */
  dealRank?: number;
  description: string;
  features: string[];
  boxLabel: string;
  box: string[];
  optionLabel?: string;
  variants?: SeedVariant[];
}

// PLACEHOLDER brands and product copy, written for the demo until the client sends the catalogue.
const PRODUCTS: SeedProduct[] = [
  {
    slug: "green-apples",
    name: "Green apples",
    category: "fresh-food",
    subcategory: "Fruit",
    brand: "Sidi and Sons",
    image: "green-apples",
    unit: "Pack of 4",
    price: 3240,
    was: 3600,
    perishable: true,
    popularity: 70,
    description: "Crisp, tart green apples, picked for snacking, lunch boxes and baking.",
    features: ["Variety: Granny Smith", "Pack: 4 apples", "Storage: keep cool and dry"],
    boxLabel: "In the pack",
    box: ["4 x Green apples"],
  },
  {
    slug: "vitamin-d3-supplement",
    name: "Vitamin D3 supplement",
    category: "health-and-beauty",
    subcategory: "Vitamins and supplements",
    brand: "VitaDaily",
    image: "vitamin-d3",
    unit: "60 capsules",
    price: 7800,
    popularity: 40,
    description: "Daily vitamin D3 to support healthy bones and immunity. One capsule a day with food.",
    features: ["Strength: 1,000 IU per capsule", "Supply: 60 days", "Suitable for adults"],
    boxLabel: "What is in the box",
    box: ["1 x Bottle of 60 capsules"],
  },
  {
    slug: "ground-spice-mix",
    name: "Ground spice mix",
    category: "snacks-and-pantry",
    subcategory: "Spices and seasoning",
    brand: "Sidi and Sons",
    image: "ground-spice-mix",
    unit: "Pack of 5",
    price: 4800,
    outOfStock: true,
    popularity: 35,
    description: "Five everyday ground spices for soups, stews and jollof: pepper, ginger, curry, thyme and nutmeg.",
    features: ["Pack: 5 spices, 50g each", "Storage: keep sealed, away from heat"],
    boxLabel: "In the pack",
    box: ["5 x 50g spice pouches"],
  },
  {
    slug: "household-bleach",
    name: "Household bleach",
    category: "household",
    subcategory: "Bleach and disinfectants",
    brand: "CleanHome",
    image: "household-bleach",
    unit: "3.8 litre bottle",
    price: 3570,
    was: 4200,
    popularity: 45,
    description: "Regular bleach for whitening laundry and disinfecting kitchens, bathrooms and floors.",
    features: ["Size: 3.8 litres", "Use diluted, see label", "Keep out of reach of children"],
    boxLabel: "What is in the box",
    box: ["1 x 3.8 litre bottle"],
  },
  {
    slug: "mixed-vegetables",
    name: "Mixed vegetables",
    category: "fresh-food",
    subcategory: "Vegetables",
    brand: "Sidi and Sons",
    image: "mixed-vegetables",
    unit: "Approx. 1kg, priced by weight",
    price: 2500,
    soldByWeight: true,
    perishable: true,
    popularity: 65,
    description: "A mix of the week's fresh vegetables: carrots, peppers, cabbage, cauliflower and more.",
    features: ["Weight: approx. 1kg", "Storage: keep refrigerated", "Best used within 4 days"],
    boxLabel: "In the pack",
    box: ["1 x Bag of mixed vegetables, approx. 1kg"],
  },
  {
    slug: "led-floodlight-50w",
    name: "LED floodlight, 50W",
    category: "electronics",
    subcategory: "Lighting",
    brand: "BrightBeam",
    image: "led-floodlight",
    gallery: ["led-floodlight-1", "led-floodlight-2", "led-floodlight-3", "led-floodlight-4"],
    unit: "Waterproof, with bracket",
    price: 9200,
    was: 11500,
    popularity: 30,
    dealRank: 1,
    // From the "Product page (sidebar collapsed)" frame.
    description:
      "A bright outdoor floodlight for compounds, gates, car parks and shop fronts. The weatherproof housing handles rain and dust, and the adjustable bracket mounts on a wall or pole.",
    features: [
      "Power: 50W",
      "Weatherproof rating: IP65, for outdoor use",
      "Light colour: warm white or cool white",
      "Mounting: adjustable bracket, screws included",
    ],
    boxLabel: "What is in the box",
    box: ["1 x LED floodlight", "1 x Mounting bracket and screws"],
    optionLabel: "Light colour",
    variants: [
      {
        option: "Warm white",
        unit: "Waterproof, with bracket",
        price: 9200,
        was: 11500,
        sku: "40211-WW",
      },
      {
        option: "Cool white",
        unit: "Waterproof, with bracket",
        price: 9200,
        was: 11500,
        isDefault: true,
        sku: "40211",
      },
    ],
  },
  {
    slug: "school-backpack",
    name: "School backpack",
    category: "office-and-school",
    subcategory: "School bags",
    brand: "SchoolMate",
    image: "school-backpack",
    unit: "Blue, 20 litres",
    price: 15300,
    was: 18000,
    popularity: 28,
    dealRank: 2,
    description: "A roomy, padded backpack for books, a laptop and lunch, with a bottle pocket on each side.",
    features: ["Capacity: 20 litres", "Padded straps and back", "Water-resistant fabric"],
    boxLabel: "What is in the box",
    box: ["1 x Backpack"],
  },
  {
    slug: "trail-mix",
    name: "Trail mix",
    category: "snacks-and-pantry",
    subcategory: "Nuts and trail mix",
    brand: "Sidi and Sons",
    image: "trail-mix",
    unit: "500g pouch",
    price: 4320,
    was: 4800,
    popularity: 25,
    dealRank: 3,
    description: "Roasted groundnuts, cashews, raisins and seeds. A filling snack for work, school or travel.",
    features: ["Weight: 500g", "Resealable pouch", "Contains nuts"],
    boxLabel: "In the pack",
    box: ["1 x 500g pouch"],
  },
  {
    slug: "vegetable-tray",
    name: "Vegetable tray",
    category: "fresh-food",
    subcategory: "Vegetables",
    brand: "Sidi and Sons",
    image: "vegetable-tray",
    unit: "Ready-to-cook mix",
    price: 4050,
    was: 4500,
    perishable: true,
    popularity: 24,
    dealRank: 4,
    description: "Washed and cut carrots, leeks, peppers and greens, ready for soup or stir fry.",
    features: ["Washed and cut", "Storage: keep refrigerated", "Best used within 2 days"],
    boxLabel: "In the pack",
    box: ["1 x Tray of mixed vegetables"],
  },
  {
    slug: "baby-bath-cup",
    name: "Baby bath cup",
    category: "baby-and-kids",
    subcategory: "Bath time",
    brand: "LittleOnes",
    image: "baby-bath-cup",
    unit: "1 piece",
    price: 2250,
    was: 2500,
    popularity: 20,
    dealRank: 5,
    description: "A soft-edged rinse cup that keeps water out of baby's eyes at bath time.",
    features: ["BPA-free plastic", "Soft rubber edge", "Easy-grip handle"],
    boxLabel: "What is in the box",
    box: ["1 x Bath cup"],
  },
  {
    slug: "dining-chair",
    name: "Dining chair",
    category: "home-and-kitchen",
    subcategory: "Furniture",
    brand: "HomeCraft",
    image: "dining-chair",
    unit: "White, wooden legs",
    price: 28000,
    was: 35000,
    popularity: 12,
    description: "A moulded white chair with solid wooden legs, for the dining table, kitchen or study.",
    features: ["Seat height: 45cm", "Wipe-clean seat", "Assembly: legs screw on"],
    boxLabel: "What is in the box",
    box: ["1 x Chair seat", "4 x Wooden legs and fittings"],
  },
  {
    slug: "ceramic-mug",
    name: "Ceramic mug",
    category: "home-and-kitchen",
    subcategory: "Mugs and tableware",
    brand: "HomeCraft",
    image: "ceramic-mug",
    unit: "350ml, white and blue",
    price: 3500,
    popularity: 100,
    description: "A sturdy everyday mug, white outside and blue inside, for tea, coffee or pap.",
    features: ["Capacity: 350ml", "Dishwasher and microwave safe"],
    boxLabel: "What is in the box",
    box: ["1 x Mug"],
  },
  {
    slug: "fresh-beef-cuts",
    name: "Fresh beef cuts",
    category: "meat-and-fish",
    subcategory: "Beef",
    brand: "Sidi and Sons",
    image: "beef-cuts",
    gallery: ["beef-cuts-1", "beef-cuts-2", "beef-cuts-3", "beef-cuts-4"],
    unit: "Approx. 1kg, priced by weight",
    price: 8550,
    was: 9500,
    soldByWeight: true,
    perishable: true,
    popularity: 95,
    // From the "Product page: sold by weight" frame.
    description:
      "Fresh beef cut into stew-sized pieces, ready for pepper soup, stew or suya. Packed in a sealed tray on the day of your order.",
    features: [
      "Cut: assorted stew pieces",
      "Pack: sealed tray, approx. 1kg",
      "Storage: keep refrigerated",
      "Best used within 2 days",
    ],
    boxLabel: "In the pack",
    box: ["1 x Tray of beef cuts, approx. 1kg"],
    optionLabel: "Pack size (approx.)",
    // PLACEHOLDER prices for the 500g and 2kg packs.
    variants: [
      {
        option: "500g",
        unit: "Approx. 500g, priced by weight",
        price: 4300,
        was: 4750,
        sku: "10334-500",
      },
      {
        option: "1kg",
        unit: "Approx. 1kg, priced by weight",
        price: 8550,
        was: 9500,
        isDefault: true,
        sku: "10334",
      },
      { option: "2kg", unit: "Approx. 2kg, priced by weight", price: 16900, was: 19000, sku: "10334-2K" },
    ],
  },
  {
    slug: "badminton-racket",
    name: "Badminton racket",
    category: "sports-and-outdoors",
    subcategory: "Racket sports",
    brand: "ProServe",
    image: "badminton-racket",
    unit: "Lightweight, with cover",
    price: 11900,
    was: 14000,
    popularity: 90,
    description: "A light aluminium racket for beginners and weekend players, with a zip cover.",
    features: ["Weight: 95g", "Frame: aluminium", "Grip: cushioned"],
    boxLabel: "What is in the box",
    box: ["1 x Racket", "1 x Cover"],
  },
  {
    slug: "usb-card-reader",
    name: "USB card reader",
    category: "electronics",
    subcategory: "Memory cards and readers",
    brand: "DataLink",
    image: "usb-card-reader",
    unit: "SD and microSD",
    price: 3200,
    popularity: 85,
    description: "Read SD and microSD cards on any computer with a USB port. No drivers needed.",
    features: ["Slots: SD and microSD", "Connection: USB 3.0", "Works with Windows and Mac"],
    boxLabel: "What is in the box",
    box: ["1 x Card reader"],
  },
  {
    slug: "fresh-orange-juice",
    name: "Fresh orange juice",
    category: "drinks",
    subcategory: "Juice",
    brand: "Sidi and Sons",
    image: "orange-juice",
    unit: "1 litre bottle",
    price: 3200,
    perishable: true,
    popularity: 80,
    description: "Freshly squeezed orange juice with no added sugar. Shake well and keep cold.",
    features: ["Size: 1 litre", "No added sugar", "Storage: keep refrigerated, use within 3 days of opening"],
    boxLabel: "In the pack",
    box: ["1 x 1 litre bottle"],
  },
  // From the "Search results" frame.
  {
    slug: "leafy-greens-bundle",
    name: "Leafy greens bundle",
    category: "fresh-food",
    subcategory: "Vegetables",
    brand: "Sidi and Sons",
    image: "leafy-greens",
    unit: "Approx. 500g, priced by weight",
    price: 1200,
    soldByWeight: true,
    perishable: true,
    popularity: 22,
    description: "Broccoli, spinach and green beans, bundled fresh for stir fries, soups and sides.",
    features: ["Weight: approx. 500g", "Storage: keep refrigerated", "Best used within 3 days"],
    boxLabel: "In the pack",
    box: ["1 x Bundle of leafy greens, approx. 500g"],
  },
  {
    slug: "fruit-selection",
    name: "Fruit selection",
    category: "fresh-food",
    subcategory: "Fruit",
    brand: "Sidi and Sons",
    image: "fruit-selection",
    unit: "Oranges, kiwi, strawberries",
    price: 5500,
    perishable: true,
    popularity: 18,
    description: "A colourful mix of oranges, lemons, kiwi and strawberries for the week.",
    features: ["Mixed seasonal fruit", "Storage: keep cool", "Best used within 4 days"],
    boxLabel: "In the pack",
    box: ["1 x Selection of mixed fruit"],
  },
];

// ---------- Branches ----------

// From the admin Settings > Branches and staff frame: three Kaduna branches that deliver and
// pick up, and an Abuja branch for pickup only. Shoppers see "[Branch name], Malali, Kaduna"
// until the client confirms the store names. Coordinates are PLACEHOLDERS near each area.
const BRANCHES = [
  {
    key: "malali",
    name: "Malali",
    publicName: "[Branch name]",
    area: "Malali",
    address: "[Branch address], Malali",
    city: "Kaduna",
    latitude: "10.545000",
    longitude: "7.430000",
    offersPickup: true,
    offersDelivery: true,
    sortOrder: 1,
  },
  {
    key: "barnawa",
    name: "Barnawa",
    publicName: "[Branch name]",
    area: "Barnawa",
    address: "[Branch address], Barnawa",
    city: "Kaduna",
    latitude: "10.480000",
    longitude: "7.440000",
    offersPickup: true,
    offersDelivery: true,
    sortOrder: 2,
  },
  {
    key: "ungwan-rimi",
    name: "Ungwan Rimi",
    publicName: "[Branch name]",
    area: "Ungwan Rimi",
    address: "[Branch address], Ungwan Rimi",
    city: "Kaduna",
    latitude: "10.540000",
    longitude: "7.460000",
    offersPickup: true,
    offersDelivery: true,
    sortOrder: 3,
  },
  {
    key: "abuja",
    name: "[Branch name]",
    publicName: null,
    area: "Wuse 2",
    address: "[Branch address], Wuse 2",
    city: "Abuja",
    latitude: "9.079000",
    longitude: "7.490929",
    offersPickup: true,
    offersDelivery: false,
    sortOrder: 4,
  },
];

/** Branches from the earlier (Abuja) design, switched off so old orders still have their branch. */
const RETIRED_BRANCHES = [
  { name: "Sidi and Sons, Abuja", area: null },
  { name: "[Branch name]", area: "Garki" },
  { name: "[Branch name]", area: "Gwarinpa" },
  { name: "Sidi and Sons, Kaduna (head office)", area: null },
];

/**
 * Per-product data from the admin frames: the stock system's SKU, pay on delivery,
 * where it sits in the store, its name in the stock system, and stock per branch
 * (Malali, Barnawa, Ungwan Rimi) with the "Alert at" level. Others get 50 of everything.
 */
const PRODUCT_EXTRAS: Record<
  string,
  { sku: string; pod?: boolean; shelf: string; syncedName?: string; stock?: [number, number, number]; alertAt?: number }
> = {
  "green-apples": { sku: "10087", pod: true, shelf: "Aisle 2", stock: [6, 3, 0], alertAt: 10 },
  "vitamin-d3-supplement": { sku: "70455", pod: true, shelf: "Pharmacy shelf", stock: [30, 11, 0], alertAt: 5 },
  "ground-spice-mix": { sku: "20961", shelf: "Aisle 6", stock: [0, 0, 0], alertAt: 10 },
  "household-bleach": { sku: "61102", pod: true, shelf: "Aisle 11", stock: [30, 30, 28] },
  "mixed-vegetables": { sku: "10140", pod: true, shelf: "Aisle 1" },
  "led-floodlight-50w": {
    sku: "40211",
    pod: true,
    shelf: "Aisle 14",
    syncedName: "FLOODLIGHT LED 50W OUTDR",
    stock: [24, 8, 0],
    alertAt: 5,
  },
  "school-backpack": { sku: "83017", shelf: "Aisle 16", stock: [0, 0, 22] },
  "trail-mix": { sku: "20414", shelf: "Aisle 5", stock: [7, 19, 12], alertAt: 8 },
  "vegetable-tray": { sku: "10152", shelf: "Aisle 1" },
  "baby-bath-cup": { sku: "75021", shelf: "Aisle 13" },
  "dining-chair": { sku: "52230", shelf: "Furniture" },
  "ceramic-mug": { sku: "52018", pod: true, shelf: "Aisle 9", stock: [50, 50, 46] },
  "fresh-beef-cuts": { sku: "10334", shelf: "Butchery", stock: [8, 6, 4], alertAt: 2 },
  "badminton-racket": { sku: "91044", shelf: "Aisle 17" },
  "usb-card-reader": { sku: "42710", pod: true, shelf: "Aisle 14" },
  "fresh-orange-juice": { sku: "30120", shelf: "Chiller 2", stock: [14, 4, 22], alertAt: 10 },
  "leafy-greens-bundle": { sku: "10161", shelf: "Aisle 1" },
  "fruit-selection": { sku: "10093", shelf: "Aisle 2" },
};

/** SKUs used before the stock system's codes: renamed in place so re-seeding keeps the same variants. */
const OLD_SKUS: Record<string, string> = {
  "SS-LED-FLOODLIGHT-50W-WW": "40211-WW",
  "SS-LED-FLOODLIGHT-50W": "40211",
  "SS-FRESH-BEEF-CUTS-500G": "10334-500",
  "SS-FRESH-BEEF-CUTS": "10334",
  "SS-FRESH-BEEF-CUTS-2KG": "10334-2K",
};

// Starting permission matrix. Align with docs/Roles-and-Permissions-Spec when the admin panel is built.

const POPULAR_SEARCHES = ["Rice", "Cooking oil", "Detergent", "Bottled water", "Tomatoes"];

async function seed(db: Database) {
  for (const old of RETIRED_BRANCHES) {
    await db
      .update(branches)
      .set({ isActive: false, isOnline: false, offersDelivery: false, offersPickup: false })
      .where(and(eq(branches.name, old.name), old.area ? eq(branches.area, old.area) : isNull(branches.area)));
  }
  const branchIds = new Map<string, string>();
  for (const { key, ...branch } of BRANCHES) {
    const [existing] = await db
      .select()
      .from(branches)
      .where(and(eq(branches.name, branch.name), branch.area ? eq(branches.area, branch.area) : isNull(branches.area)));
    Object.assign(branch, { isActive: true, isOnline: true });
    const [saved] = existing
      ? await db.update(branches).set(branch).where(eq(branches.id, existing.id)).returning()
      : await db.insert(branches).values(branch).returning();
    branchIds.set(key, saved!.id);
  }

  const categoryIds = new Map<string, string>();
  for (const [index, category] of CATEGORIES.entries()) {
    const values = {
      slug: category.slug,
      name: category.name,
      imageUrl: category.image,
      sortOrder: index,
      shortName: category.shortName ?? null,
      showOnHome: Boolean(category.showOnHome),
      menuPromoTitle: category.promo.title,
      menuPromoSubtitle: category.promo.subtitle,
      menuPromoImageUrl: category.promo.image,
      menuPromoHref: category.promo.href,
      parentId: null,
    };
    const [saved] = await db
      .insert(categories)
      .values(values)
      .onConflictDoUpdate({ target: categories.slug, set: values })
      .returning();
    categoryIds.set(category.slug, saved!.id);

    // Groups are the menu headings; subcategories hang off them.
    for (const [groupIndex, [group, leaves]] of Object.entries(category.groups).entries()) {
      const groupValues = {
        slug: `${category.slug}--${slugify(group)}`,
        name: group,
        parentId: saved!.id,
        sortOrder: groupIndex,
      };
      const [savedGroup] = await db
        .insert(categories)
        .values(groupValues)
        .onConflictDoUpdate({ target: categories.slug, set: groupValues })
        .returning();
      for (const [leafIndex, leaf] of leaves.entries()) {
        const leafValues = {
          slug: leafSlug(category.slug, leaf),
          name: leaf,
          parentId: savedGroup!.id,
          sortOrder: leafIndex,
        };
        const [savedLeaf] = await db
          .insert(categories)
          .values(leafValues)
          .onConflictDoUpdate({ target: categories.slug, set: leafValues })
          .returning();
        categoryIds.set(leafValues.slug, savedLeaf!.id);
      }
    }
  }

  const variantIds = new Map<string, string>();
  for (const product of PRODUCTS) {
    const categoryId = categoryIds.get(leafSlug(product.category, product.subcategory));
    if (!categoryId) throw new Error(`Unknown subcategory ${product.category} / ${product.subcategory}`);
    const values = {
      slug: product.slug,
      name: product.name,
      categoryId,
      brand: product.brand,
      description: product.description,
      basePrice: product.price.toFixed(2),
      imageUrl: `/catalog/${product.image}.png`,
      soldByWeight: Boolean(product.soldByWeight),
      isPerishable: Boolean(product.perishable),
      popularity: product.popularity,
      dealRank: product.dealRank ?? null,
      optionLabel: product.optionLabel ?? null,
      allowPayOnDelivery: Boolean(PRODUCT_EXTRAS[product.slug]?.pod),
      // "Returns: 7 days" / fresh food "Returns: 24 hours"
      returnWindowHours: product.perishable ? 24 : 168,
      shelfLocation: PRODUCT_EXTRAS[product.slug]?.shelf ?? null,
      syncedName: PRODUCT_EXTRAS[product.slug]?.syncedName ?? product.name.toUpperCase(),
      keyFeatures: product.features,
      boxLabel: product.boxLabel,
      boxContents: product.box,
    };
    const [saved] = await db
      .insert(products)
      .values(values)
      .onConflictDoUpdate({ target: products.slug, set: values })
      .returning();

    await db.delete(productImages).where(eq(productImages.productId, saved!.id));
    const gallery = product.gallery ?? [product.image];
    await db
      .insert(productImages)
      .values(gallery.map((image, sortOrder) => ({ productId: saved!.id, url: `/catalog/${image}.png`, sortOrder })));

    const variants: SeedVariant[] = product.variants ?? [
      {
        unit: product.unit,
        price: product.price,
        was: product.was,
        isDefault: true,
        sku: PRODUCT_EXTRAS[product.slug]?.sku ?? `SS-${product.slug.toUpperCase()}`.slice(0, 60),
      },
    ];
    for (const [position, variant] of variants.entries()) {
      // Earlier seeds used made-up SKUs; rename them so the variant (and its orders) carries on.
      const previous =
        Object.entries(OLD_SKUS).find(([, next]) => next === variant.sku)?.[0] ??
        `SS-${product.slug.toUpperCase()}`.slice(0, 60);
      if (previous !== variant.sku) {
        const [clash] = await db
          .select({ id: productVariants.id })
          .from(productVariants)
          .where(eq(productVariants.sku, variant.sku));
        if (!clash) await db.update(productVariants).set({ sku: variant.sku }).where(eq(productVariants.sku, previous));
      }
      const row = {
        productId: saved!.id,
        position,
        sku: variant.sku,
        variantName: variant.unit,
        optionValue: variant.option ?? null,
        price: variant.price.toFixed(2),
        compareAtPrice: variant.was ? variant.was.toFixed(2) : null,
        isDefault: Boolean(variant.isDefault),
      };
      const [savedVariant] = await db
        .insert(productVariants)
        .values(row)
        .onConflictDoUpdate({ target: productVariants.sku, set: row })
        .returning();
      if (variant.isDefault) variantIds.set(product.slug, savedVariant!.id);
      variantIds.set(`${product.slug}:${variant.option ?? ""}`, savedVariant!.id);

      const extras = PRODUCT_EXTRAS[product.slug];
      for (const [key, branchId] of branchIds) {
        const index = ["malali", "barnawa", "ungwan-rimi"].indexOf(key);
        // Stock per branch as on the Inventory frame (the default variant; other options get the same).
        const quantityAvailable = product.outOfStock ? 0 : extras?.stock && index >= 0 ? extras.stock[index]! : 50;
        const lowStockThreshold = extras?.alertAt ?? 10;
        await db
          .insert(inventory)
          .values({ branchId, productVariantId: savedVariant!.id, quantityAvailable, lowStockThreshold })
          .onConflictDoUpdate({
            target: [inventory.branchId, inventory.productVariantId],
            set: { quantityAvailable, lowStockThreshold },
          });
      }
    }
  }

  await seedPromotions(db, categoryIds);

  const permissionRows = Object.entries(PERMISSIONS).flatMap(([role, permissions]) =>
    permissions.map((permission) => ({ role: role as Role, permission })),
  );
  await db.insert(rolePermissions).values(permissionRows).onConflictDoNothing();

  for (const [sortOrder, term] of POPULAR_SEARCHES.entries()) {
    await db
      .insert(popularSearches)
      .values({ term, sortOrder })
      .onConflictDoUpdate({ target: popularSearches.term, set: { sortOrder } });
  }

  await seedStaff(db, branchIds);
  await seedRiders(db, branchIds);
  if (process.env.NODE_ENV !== "production") {
    await seedDemo(db, branchIds, variantIds);
  }
  console.log(
    `Seeded ${BRANCHES.length} branches, ${CATEGORIES.length} categories with subcategories, ${PRODUCTS.length} products.`,
  );
}

async function main() {
  const { db, pool } = createDatabase();
  try {
    await seed(db);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
