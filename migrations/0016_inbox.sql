-- Rewards inbox: messages written for members (welcome, the Herbal Holland story, launches, store events), and per
-- member the last time they opened it, the kinds they turned off and their last inbox push (one a week at most).
ALTER TABLE "Customer" ADD COLUMN "inboxSeenAt" DATETIME;
ALTER TABLE "Customer" ADD COLUMN "inboxMuted" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "Customer" ADD COLUMN "lastNudgeAt" DATETIME;

-- CreateTable
CREATE TABLE "InboxMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "url" TEXT,
    "storeId" TEXT,
    "dayOffset" INTEGER,
    "publishAt" DATETIME,
    "pushedAt" DATETIME,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "InboxMessage_kind_publishAt_idx" ON "InboxMessage"("kind", "publishAt");

-- The welcome and the story, in four chapters a week apart.
INSERT INTO "InboxMessage" ("id", "kind", "title", "body", "url", "dayOffset") VALUES
('inbox_welcome', 'WELCOME', 'Welcome to Herbal Holland', 'Your card is on the Card tab: show the QR at any till to earn points. This inbox is quiet on purpose. We only write when there is something worth knowing: our story, something new in store, or something happening at your store.', '/club', 0),
('inbox_story_1', 'STORY', 'Our story, part 1: Dutch heritage', 'Herbal Holland starts with a Dutch idea of a neighbourhood shop: calm, well run, and on first-name terms with the people who walk in. We wanted that here.', NULL, 3),
('inbox_story_2', 'STORY', 'Our story, part 2: African soil', 'The other half of the name is home. KwaZulu-Natal has a long history with this plant, and we work with local growers and makers wherever we can.', NULL, 10),
('inbox_story_3', 'STORY', 'Our story, part 3: why a members club', 'Members only means we know who we serve: adults, by name. It also means your prices, points and tier follow you to every store.', NULL, 17),
('inbox_story_4', 'STORY', 'Our story, part 4: Holland meets the Hills', 'Hillcrest first, then Hilton. Every store is built to feel the same: warm, unhurried, and run by people who know their stuff. Tell us where we should open next.', '/club/support', 24);
