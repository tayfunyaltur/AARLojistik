CREATE TYPE "customer_type" AS ENUM ('MUSTERI', 'TEDARIKCI', 'MUSTERI_TEDARIKCI');

CREATE TYPE "customer_payment_direction" AS ENUM ('INCOMING', 'OUTGOING');

CREATE TYPE "expense_payment_status" AS ENUM ('ODENDI', 'ODENMEDI');

CREATE TYPE "expense_payment_method" AS ENUM ('NAKIT', 'KREDI_KARTI', 'HAVALE_EFT', 'CARI_MAHSUP');

ALTER TYPE "customer_payment_method" ADD VALUE IF NOT EXISTS 'NAKIT';
ALTER TYPE "customer_payment_method" ADD VALUE IF NOT EXISTS 'KREDI_KARTI';
ALTER TYPE "customer_payment_method" ADD VALUE IF NOT EXISTS 'HAVALE_EFT';
ALTER TYPE "customer_payment_method" ADD VALUE IF NOT EXISTS 'CARI_MAHSUP';

ALTER TABLE "customers"
  ADD COLUMN "cari_type" "customer_type" NOT NULL DEFAULT 'MUSTERI';

CREATE INDEX "customers_cari_type_idx" ON "customers"("cari_type");

ALTER TABLE "customer_payments"
  ADD COLUMN "direction" "customer_payment_direction" NOT NULL DEFAULT 'INCOMING';

CREATE INDEX "customer_payments_customer_id_direction_idx" ON "customer_payments"("customer_id", "direction");

ALTER TABLE "expenses"
  ADD COLUMN "payment_status" "expense_payment_status" NOT NULL DEFAULT 'ODENDI',
  ADD COLUMN "payment_method" "expense_payment_method",
  ADD COLUMN "paid_at" DATE,
  ADD COLUMN "cari_id" UUID;

CREATE INDEX "expenses_cari_id_idx" ON "expenses"("cari_id");

CREATE INDEX "expenses_payment_status_idx" ON "expenses"("payment_status");

ALTER TABLE "expenses"
  ADD CONSTRAINT "expenses_cari_id_fkey"
  FOREIGN KEY ("cari_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
