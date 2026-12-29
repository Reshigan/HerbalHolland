-- A sales agent signs in with a mobile number and a 6-digit PIN.
ALTER TABLE "User" ADD COLUMN "phone" TEXT;
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");
