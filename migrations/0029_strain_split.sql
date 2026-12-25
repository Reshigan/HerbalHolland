-- The indica share of a strain (0-100, sativa is the rest), shown on the product page next to its type and lineage.
ALTER TABLE "Product" ADD COLUMN "indicaPct" INTEGER;

-- Published strain facts for the named strains on the shelf. House strains wait for the grower's own figures.
UPDATE "Product" SET "strain" = 'SATIVA', "indicaPct" = 10, "lineage" = 'Chemdawg 91 × Super Skunk', "effects" = '["energised","uplifted","creative"]' WHERE "regClass" = 'THC' AND "name" IN ('Sour Diesel', 'Sour Diesel Pre-roll');
UPDATE "Product" SET "strain" = 'SATIVA', "indicaPct" = 0, "lineage" = 'South African landrace, from Durban', "effects" = '["energised","uplifted","focused"]' WHERE "regClass" = 'THC' AND "name" IN ('Durban Poison', 'Durban Poison Pre-roll');
UPDATE "Product" SET "strain" = 'SATIVA', "indicaPct" = 20, "lineage" = 'Lemon Skunk × Super Silver Haze', "effects" = '["energised","uplifted","happy"]' WHERE "regClass" = 'THC' AND "name" IN ('Super Lemon Haze', 'Super Lemon Haze Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "lineage" = 'Chemdawg × Lemon Thai × Hindu Kush', "effects" = '["happy","relaxed","euphoric"]' WHERE "regClass" = 'THC' AND "name" IN ('OG Kush', 'OG Kush Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 50, "lineage" = 'The Y × Snowman', "effects" = '["happy","balanced","relaxed"]' WHERE "regClass" = 'THC' AND "name" IN ('Gary Payton', 'Gary Payton Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 50, "lineage" = 'Alien Cookies × (Colombian × Starfighter)', "effects" = '["happy","creative","balanced"]' WHERE "regClass" = 'THC' AND "name" IN ('MAC', 'MAC Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 50, "lineage" = 'Zkittlez × Gelato', "effects" = '["happy","euphoric","relaxed"]' WHERE "regClass" = 'THC' AND "name" IN ('Red Runtz', 'Red Runtz Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 55, "lineage" = 'Sunset Sherbet × Thin Mint Cookies', "effects" = '["happy","relaxed","euphoric"]' WHERE "regClass" = 'THC' AND "name" IN ('Green Gelato', 'Green Gelato Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 60, "lineage" = 'Sunset Sherbet × Girl Scout Cookies', "effects" = '["happy","relaxed","euphoric"]' WHERE "regClass" = 'THC' AND "name" IN ('Lemon Cherry Gelato', 'Lemon Cherry Gelato Pre-roll');
UPDATE "Product" SET "strain" = 'INDICA', "indicaPct" = 70, "lineage" = 'OG Kush × Banana', "effects" = '["relaxed","happy","sleepy"]' WHERE "regClass" = 'THC' AND "name" IN ('Banana OG', 'Banana OG Pre-roll');
UPDATE "Product" SET "strain" = 'INDICA', "indicaPct" = 75, "lineage" = 'Wedding Cake × Gelato 33', "effects" = '["relaxed","calm","sleepy"]' WHERE "regClass" = 'THC' AND "name" IN ('Ice Cream Cake', 'Ice Cream Cake Pre-roll');
UPDATE "Product" SET "strain" = 'INDICA', "indicaPct" = 90, "lineage" = 'Chemdawg × Girl Scout Cookies', "effects" = '["relaxed","euphoric","sleepy"]' WHERE "regClass" = 'THC' AND "name" IN ('GMO', 'GMO Pre-roll');
UPDATE "Product" SET "strain" = 'INDICA', "indicaPct" = 100, "lineage" = 'Afghan landrace', "effects" = '["relaxed","calm","sleepy"]' WHERE "regClass" = 'THC' AND "name" IN ('Afghan', 'Afghan Pre-roll');
