-- Baked Pop is a popcorn edible, not flower (owner, 2026-12-26). Migration 0029 gave it the line that
-- describes flower "pops". Remove it so a fresh database matches production.
UPDATE "Product" SET "description" = REPLACE("description", ' Pops are the smaller buds from the lower branches of the plant.', '') WHERE "name" = 'Baked Pop';
