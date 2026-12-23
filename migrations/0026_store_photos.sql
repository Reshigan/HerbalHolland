-- Real photos of a store, shown on its page in the app.
ALTER TABLE "Store" ADD COLUMN "photoUploadIds" JSONB NOT NULL DEFAULT '[]';
