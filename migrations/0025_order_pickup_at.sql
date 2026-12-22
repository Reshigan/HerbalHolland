-- Click & collect: the pick-up time the customer chose at checkout.
ALTER TABLE "Order" ADD COLUMN "pickupAt" DATETIME;
