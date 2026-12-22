-- Monthly store bills that book themselves, and what each background job did on its last run.
ALTER TABLE "Expense" ADD COLUMN "repeats" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "JobRun" ADD COLUMN "result" JSONB;
