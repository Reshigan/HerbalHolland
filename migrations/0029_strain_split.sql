-- The indica share of a strain (0-100, sativa is the rest), shown on the product page next to its type and lineage.
ALTER TABLE "Product" ADD COLUMN "indicaPct" INTEGER;

-- Published strain facts for the named strains on the shelf. House strains wait for the grower's own figures.
UPDATE "Product" SET "strain" = 'SATIVA', "indicaPct" = 10, "lineage" = 'Chemdawg 91 × Super Skunk', "effects" = '["energised","uplifted","creative"]' WHERE "regClass" = 'THC' AND "name" IN ('Sour Diesel', 'Sour Diesel Pre-roll');
UPDATE "Product" SET "strain" = 'SATIVA', "indicaPct" = 0, "lineage" = 'South African landrace, from Durban', "effects" = '["energised","uplifted","focused"]' WHERE "regClass" = 'THC' AND "name" IN ('Durban Poison', 'Durban Poison Pre-roll');
UPDATE "Product" SET "strain" = 'SATIVA', "indicaPct" = 20, "lineage" = 'Lemon Skunk × Super Silver Haze', "effects" = '["energised","uplifted","happy"]' WHERE "regClass" = 'THC' AND "name" IN ('Super Lemon Haze', 'Super Lemon Haze Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "lineage" = 'Chemdawg × Lemon Thai × Hindu Kush', "effects" = '["happy","relaxed","euphoric"]' WHERE "regClass" = 'THC' AND "name" IN ('OG Kush', 'OG Kush Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 50, "lineage" = 'The Y × Snowman', "effects" = '["happy","balanced","relaxed"]' WHERE "regClass" = 'THC' AND "name" IN ('Gary Payton', 'Gary Payton Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 50, "lineage" = 'Alien Cookies × (Colombian × Starfighter)', "effects" = '["happy","creative","balanced"]' WHERE "regClass" = 'THC' AND "name" IN ('MAC', 'MAC Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 50, "lineage" = 'Red Pop × Runtz', "effects" = '["happy","euphoric","relaxed"]' WHERE "regClass" = 'THC' AND "name" IN ('Red Runtz', 'Red Runtz Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 55, "lineage" = 'Sunset Sherbet × Thin Mint Cookies', "effects" = '["happy","relaxed","euphoric"]' WHERE "regClass" = 'THC' AND "name" IN ('Green Gelato', 'Green Gelato Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 60, "lineage" = 'Sunset Sherbet × Girl Scout Cookies', "effects" = '["happy","relaxed","euphoric"]' WHERE "regClass" = 'THC' AND "name" IN ('Lemon Cherry Gelato', 'Lemon Cherry Gelato Pre-roll');
UPDATE "Product" SET "strain" = 'INDICA', "indicaPct" = 70, "lineage" = 'OG Kush × Banana', "effects" = '["relaxed","happy","sleepy"]' WHERE "regClass" = 'THC' AND "name" IN ('Banana OG', 'Banana OG Pre-roll');
UPDATE "Product" SET "strain" = 'INDICA', "indicaPct" = 75, "lineage" = 'Wedding Cake × Gelato 33', "effects" = '["relaxed","calm","sleepy"]' WHERE "regClass" = 'THC' AND "name" IN ('Ice Cream Cake', 'Ice Cream Cake Pre-roll');
UPDATE "Product" SET "strain" = 'INDICA', "indicaPct" = 90, "lineage" = 'Chemdawg × Girl Scout Cookies', "effects" = '["relaxed","euphoric","sleepy"]' WHERE "regClass" = 'THC' AND "name" IN ('GMO', 'GMO Pre-roll');
UPDATE "Product" SET "strain" = 'INDICA', "indicaPct" = 100, "lineage" = 'Afghan landrace', "effects" = '["relaxed","calm","sleepy"]' WHERE "regClass" = 'THC' AND "name" IN ('Afghan', 'Afghan Pre-roll');

-- Researched 2026-12-25 against AllBud, Leafly, SeedFinder and Weedmaps. Left out: names with no published record
-- and names where the sources disagree on type or parents.
UPDATE "Product" SET "strain" = 'INDICA', "indicaPct" = 70, "lineage" = '(Biscotti × Sherb Bx) × Jealousy', "effects" = '["calm","creative","happy"]' WHERE "regClass" = 'THC' AND "name" IN ('Permanent Marker', 'Permanent Marker Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 60, "lineage" = 'Zkittlez × Kush Mints', "effects" = '["relaxed"]' WHERE "regClass" = 'THC' AND "name" IN ('Blue Zushi', 'Blue Zushi Pre-roll');
UPDATE "Product" SET "strain" = 'INDICA', "indicaPct" = 80, "lineage" = 'Purple Punch × Black Cherry Pie', "effects" = '["calm","euphoric","happy"]' WHERE "regClass" = 'THC' AND "name" IN ('Black Cherry Punch', 'Black Cherry Punch Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 50, "lineage" = 'Cherry AK-47 × Purple Punch', "effects" = '["euphoric","happy","uplifted"]' WHERE "regClass" = 'THC' AND "name" IN ('Cherry Punch', 'Cherry Punch Pre-roll');
UPDATE "Product" SET "strain" = 'INDICA', "indicaPct" = 70, "lineage" = 'Bubblegum × Sunset Sherbet', "effects" = '["happy","relaxed","sleepy"]' WHERE "regClass" = 'THC' AND "name" IN ('Bubblegum Sherbert', 'Bubblegum Sherbert Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 40, "lineage" = 'Tropicana Cookies × Cherry Cookies', "effects" = '["uplifted","creative","euphoric"]' WHERE "regClass" = 'THC' AND "name" IN ('Tropical Cherry', 'Tropical Cherry Pre-roll');
UPDATE "Product" SET "strain" = 'SATIVA', "indicaPct" = 30, "lineage" = 'Very Cherry × Notorious THC', "effects" = '["creative","euphoric","focused"]' WHERE "regClass" = 'THC' AND "name" IN ('Jelly Rancher', 'Jelly Rancher Pre-roll');
UPDATE "Product" SET "strain" = 'INDICA', "indicaPct" = 70, "lineage" = 'Grape Pie × High Octane OG', "effects" = '["creative","euphoric","happy"]' WHERE "regClass" = 'THC' AND "name" IN ('Grape Octane', 'Grape Octane Pre-roll');
UPDATE "Product" SET "strain" = 'INDICA', "indicaPct" = 70, "lineage" = 'Papayamosa × Banana Frosting', "effects" = '["creative","happy","relaxed"]' WHERE "regClass" = 'THC' AND "name" IN ('Papaya Frosting', 'Papaya Frosting Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 50, "lineage" = 'Pineapple Fruz × Permanent Marker', "effects" = '["euphoric","focused","happy"]' WHERE "regClass" = 'THC' AND "name" IN ('Scented Marker', 'Scented Marker Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 50, "lineage" = 'Black Cherry Punch × Tropicana Cookies', "effects" = '["creative","euphoric","focused"]' WHERE "regClass" = 'THC' AND "name" IN ('Blockberry', 'Blockberry Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 50, "lineage" = 'Strawberry Cough × Lemon OG', "effects" = '["euphoric","relaxed","uplifted"]' WHERE "regClass" = 'THC' AND "name" IN ('Strawberry Lemonade', 'Strawberry Lemonade Pre-roll');
UPDATE "Product" SET "strain" = 'SATIVA', "indicaPct" = 30, "effects" = '["energised","uplifted","euphoric"]' WHERE "regClass" = 'THC' AND "name" IN ('X Inzane', 'X Inzane Pre-roll');
UPDATE "Product" SET "strain" = 'SATIVA', "lineage" = 'Super Silver Haze × Banana', "effects" = '["uplifted","relaxed"]' WHERE "regClass" = 'THC' AND "name" IN ('Banana Haze', 'Banana Haze Pre-roll');

-- Names the owner confirmed on 2026-12-25: Holland is Hollands Hope, BD is Blue Dream, Cherry Pop is Cherry Poppers.
UPDATE "Product" SET "strain" = 'INDICA', "indicaPct" = 90, "effects" = '["relaxed","euphoric","social"]' WHERE "regClass" = 'THC' AND "name" IN ('Holland', 'Holland Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "indicaPct" = 40, "lineage" = 'Blueberry × Haze', "effects" = '["creative","euphoric","happy"]' WHERE "regClass" = 'THC' AND "name" IN ('BD', 'BD Pre-roll');
UPDATE "Product" SET "strain" = 'HYBRID', "lineage" = 'Lemon Kush × Cherry Zkittlez' WHERE "regClass" = 'THC' AND "name" IN ('Cherry Pop', 'Cherry Pop Pre-roll');
