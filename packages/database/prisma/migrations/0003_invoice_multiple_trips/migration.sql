ALTER TABLE "trips" ADD COLUMN "invoice_id" UUID;

CREATE INDEX "trips_invoice_id_idx" ON "trips"("invoice_id");

ALTER TABLE "trips"
  ADD CONSTRAINT "trips_invoice_id_fkey"
  FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

UPDATE "trips" t
SET "invoice_id" = i."id"
FROM "invoices" i
WHERE i."trip_id" = t."id";

ALTER TABLE "invoices" DROP CONSTRAINT "invoices_trip_id_fkey";

DROP INDEX "invoices_trip_id_key";

ALTER TABLE "invoices" DROP COLUMN "trip_id";
