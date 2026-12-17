CREATE TYPE "customer_type" AS ENUM ('MUSTERI', 'TEDARIKCI', 'MUSTERI_TEDARIKCI');

CREATE TYPE "customer_payment_direction" AS ENUM ('INCOMING', 'OUTGOING');

CREATE TYPE "customer_payment_method" AS ENUM ('NAKIT', 'KREDI_KARTI', 'HAVALE_EFT', 'CARI_MAHSUP');

CREATE TYPE "expense_payment_status" AS ENUM ('ODENDI', 'ODENMEDI');

ALTER TABLE "customers"
  ADD COLUMN "cari_type" "customer_type" NOT NULL DEFAULT 'MUSTERI';

ALTER TABLE "trips"
  ADD COLUMN "driver_bonus" DECIMAL(14,2),
  ADD COLUMN "fuel_amount" DECIMAL(14,2),
  ADD COLUMN "fuel_cari_id" UUID,
  ADD COLUMN "fuel_receipt_no" VARCHAR(60),
  ADD COLUMN "fuel_is_invoiced" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "notes" TEXT;

ALTER TABLE "customer_payments"
  ADD COLUMN "direction" "customer_payment_direction" NOT NULL DEFAULT 'INCOMING',
  ADD COLUMN "payment_method" "customer_payment_method",
  ADD COLUMN "reference_no" VARCHAR(60),
  ADD COLUMN "source_expense_id" UUID,
  ADD COLUMN "source_trip_id" UUID;

ALTER TABLE "expenses"
  ADD COLUMN "payment_status" "expense_payment_status" NOT NULL DEFAULT 'ODENDI',
  ADD COLUMN "payment_method" "customer_payment_method",
  ADD COLUMN "cari_id" UUID,
  ADD COLUMN "paid_at" DATE,
  ADD COLUMN "auto_source" VARCHAR(30);

CREATE UNIQUE INDEX "customer_payments_source_expense_id_key" ON "customer_payments"("source_expense_id");

CREATE UNIQUE INDEX "customer_payments_source_trip_id_key" ON "customer_payments"("source_trip_id");

CREATE INDEX "customers_cari_type_idx" ON "customers"("cari_type");

CREATE INDEX "trips_fuel_cari_id_idx" ON "trips"("fuel_cari_id");

CREATE INDEX "customer_payments_direction_idx" ON "customer_payments"("direction");

CREATE INDEX "expenses_cari_id_idx" ON "expenses"("cari_id");

CREATE INDEX "expenses_payment_status_idx" ON "expenses"("payment_status");

CREATE INDEX "expenses_trip_id_auto_source_idx" ON "expenses"("trip_id", "auto_source");

ALTER TABLE "trips"
  ADD CONSTRAINT "trips_fuel_cari_id_fkey"
  FOREIGN KEY ("fuel_cari_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "customer_payments"
  ADD CONSTRAINT "customer_payments_source_expense_id_fkey"
  FOREIGN KEY ("source_expense_id") REFERENCES "expenses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "customer_payments"
  ADD CONSTRAINT "customer_payments_source_trip_id_fkey"
  FOREIGN KEY ("source_trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "expenses"
  ADD CONSTRAINT "expenses_cari_id_fkey"
  FOREIGN KEY ("cari_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
