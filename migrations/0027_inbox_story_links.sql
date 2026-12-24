-- The story's middle chapters open the guide that tells the rest. Only where HQ hasn't set a link of its own.
UPDATE "InboxMessage" SET "url" = '/learn/heritage-landraces' WHERE "id" = 'inbox_story_2' AND "url" IS NULL;
UPDATE "InboxMessage" SET "url" = '/learn/points' WHERE "id" = 'inbox_story_3' AND "url" IS NULL;
