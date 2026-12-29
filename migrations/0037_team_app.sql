-- The Team app (/team): a phone paired to a store is a PHONE device (never a till), staff choose which notifications
-- they get, and its push subscriptions are kept apart from the back office's.
ALTER TABLE "Device" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'TILL';
ALTER TABLE "User" ADD COLUMN "notify" JSONB;
ALTER TABLE "StaffPushSubscription" ADD COLUMN "app" TEXT NOT NULL DEFAULT 'OFFICE';
