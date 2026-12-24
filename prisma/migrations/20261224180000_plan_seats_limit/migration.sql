-- Seat limit per plan for licensing. NULL means unlimited.
ALTER TABLE "app_plans" ADD COLUMN "seats" INTEGER;
