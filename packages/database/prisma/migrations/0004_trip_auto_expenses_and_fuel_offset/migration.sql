CREATE TYPE "expense_auto_source_type" AS ENUM ('TRIP_DRIVER_BONUS', 'TRIP_FUEL');

CREATE TYPE "customer_payment_method" AS ENUM ('STANDARD', 'FUEL_OFFSET');

ALTER TABLE "trips"
  ADD COLUMN "driver_bonus" DECIMAL(14, 2),
  ADD COLUMN "fuel_amount" DECIMAL(14, 2),
  ADD COLUMN "fuel_customer_id" UUID,
  ADD COLUMN "fuel_invoiced" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "fuel_doc_no" VARCHAR(60);

CREATE INDEX "trips_fuel_customer_id_idx" ON "trips"("fuel_customer_id");

ALTER TABLE "trips"
  ADD CONSTRAINT "trips_fuel_customer_id_fkey"
  FOREIGN KEY ("fuel_customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "expenses"
  ADD COLUMN "auto_source_type" "expense_auto_source_type";

CREATE UNIQUE INDEX "expenses_trip_id_auto_source_type_key" ON "expenses"("trip_id", "auto_source_type");

ALTER TABLE "customer_payments"
  ADD COLUMN "payment_method" "customer_payment_method" NOT NULL DEFAULT 'STANDARD',
  ADD COLUMN "trip_id" UUID,
  ADD COLUMN "linked_expense_id" UUID;

CREATE UNIQUE INDEX "customer_payments_trip_id_key" ON "customer_payments"("trip_id");

CREATE UNIQUE INDEX "customer_payments_linked_expense_id_key" ON "customer_payments"("linked_expense_id");

ALTER TABLE "customer_payments"
  ADD CONSTRAINT "customer_payments_trip_id_fkey"
  FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "customer_payments"
  ADD CONSTRAINT "customer_payments_linked_expense_id_fkey"
  FOREIGN KEY ("linked_expense_id") REFERENCES "expenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
