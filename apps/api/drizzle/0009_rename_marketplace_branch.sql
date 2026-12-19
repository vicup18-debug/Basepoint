-- The marketplace branch was seeded as "Sidi Marketplace" by 0007. Rename it for Base Point.
UPDATE "branches" SET "public_name" = 'Base Point Marketplace' WHERE "is_marketplace" AND "public_name" = 'Sidi Marketplace';
