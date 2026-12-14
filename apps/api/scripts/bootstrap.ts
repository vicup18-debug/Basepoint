import { eq, sql } from "drizzle-orm";
import { createDatabase } from "../src/db/client";
import { categories, rolePermissions } from "../src/db/schema";
import { loadEnv } from "./env";
import { PERMISSIONS } from "./permissions";
import { seedStaff } from "./seed-demo";

loadEnv();

/**
 * Sets up a NEW production database with only what the marketplace needs to start: what each staff role
 * may do, the first main admin, and a starter set of product categories. Safe to run on every deploy:
 * it never overwrites anything that exists, and never loads demo data (the seed does that, for development).
 *
 *   SEED_STAFF_EMAIL / SEED_STAFF_PASSWORD / SEED_STAFF_NAME  the first main admin (needed on the first run only)
 *
 * The categories are only added when there are none, so edit them freely afterwards.
 */
const CATEGORY_TREE: { name: string; children: string[] }[] = [
  { name: "Phones and Tablets", children: ["Smartphones", "Tablets", "Phone accessories"] },
  { name: "Electronics", children: ["Televisions", "Audio and speakers", "Computers and laptops", "Cameras"] },
  {
    name: "Fashion",
    children: [
      "Women's clothing",
      "Men's clothing",
      "Children's clothing",
      "Shoes",
      "Bags and accessories",
      "Fabrics and tailoring",
    ],
  },
  { name: "Home and Kitchen", children: ["Furniture", "Kitchenware", "Bedding and linen", "Home decor", "Appliances"] },
  { name: "Beauty and Personal Care", children: ["Skincare", "Hair care", "Fragrances", "Makeup"] },
  { name: "Groceries", children: ["Food cupboard", "Drinks", "Snacks"] },
  { name: "Baby and Kids", children: ["Baby care", "Toys and games"] },
  { name: "Health and Wellness", children: ["Vitamins and supplements", "Fitness equipment"] },
  { name: "Books and Stationery", children: ["Books", "Office supplies"] },
  { name: "Automotive", children: ["Car accessories", "Spare parts"] },
];

const slugify = (value: string) =>
  value
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

async function main() {
  const { db, pool } = createDatabase();
  try {
    const permissionRows = Object.entries(PERMISSIONS).flatMap(([role, permissions]) =>
      permissions.map((permission) => ({ role: role as keyof typeof PERMISSIONS, permission })),
    );
    await db.insert(rolePermissions).values(permissionRows).onConflictDoNothing();
    console.log(`Staff permissions ready (${permissionRows.length}).`);

    if (process.env.SEED_STAFF_PASSWORD?.trim()) {
      await seedStaff(db, new Map());
    } else {
      console.log("No SEED_STAFF_PASSWORD set: skipped creating the main admin.");
    }

    const [existing] = await db.select({ n: sql<number>`count(*)::int` }).from(categories);
    if ((existing?.n ?? 0) > 0) {
      console.log("Categories already exist: left as they are.");
    } else {
      for (const [index, parent] of CATEGORY_TREE.entries()) {
        const [saved] = await db
          .insert(categories)
          .values({ name: parent.name, slug: slugify(parent.name), sortOrder: index, parentId: null })
          .onConflictDoNothing()
          .returning({ id: categories.id });
        const parentId =
          saved?.id ??
          (
            await db
              .select({ id: categories.id })
              .from(categories)
              .where(eq(categories.slug, slugify(parent.name)))
          )[0]?.id;
        for (const [childIndex, child] of parent.children.entries()) {
          await db
            .insert(categories)
            .values({
              name: child,
              slug: `${slugify(parent.name)}-${slugify(child)}`,
              sortOrder: childIndex,
              parentId: parentId ?? null,
            })
            .onConflictDoNothing();
        }
      }
      console.log(`Added ${CATEGORY_TREE.length} categories with subcategories.`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
