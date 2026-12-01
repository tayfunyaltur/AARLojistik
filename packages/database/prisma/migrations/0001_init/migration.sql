CREATE TYPE "user_role" AS ENUM ('SUPER_ADMIN', 'ADMIN', 'USER');

CREATE TYPE "trip_status" AS ENUM ('WAITING', 'ON_ROAD', 'COMPLETED', 'CANCELLED');

CREATE TYPE "payment_status_label" AS ENUM ('UNPAID', 'PARTIAL', 'PAID');

CREATE TYPE "expense_type" AS ENUM ('EXPENSE', 'INCOME');

CREATE TYPE "expense_category" AS ENUM (
  'YAKIT',
  'BAKIM_ONARIM',
  'LASTIK',
  'SIGORTA',
  'VERGI_MTV',
  'OGS_HGS',
  'MUAYENE',
  'TRAFIK_CEZASI',
  'SOFOR_GIDERI',
  'OFIS_GIDERI',
  'KIRA_LEASING',
  'DIGER_GIDER',
  'DIGER_GELIR'
);

CREATE TYPE "expense_doc_type" AS ENUM ('INVOICED', 'UNINVOICED', 'UNSPECIFIED');

CREATE TYPE "driver_ledger_type" AS ENUM (
  'SALARY_ACCRUAL',
  'TRIP_BONUS',
  'PER_DIEM',
  'ADVANCE',
  'SALARY_PAYMENT',
  'DEDUCTION'
);

CREATE TABLE "users" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "username" VARCHAR(50) NOT NULL,
  "full_name" VARCHAR(120) NOT NULL,
  "password_hash" VARCHAR(255) NOT NULL,
  "role" "user_role" NOT NULL DEFAULT 'USER',
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "last_login_at" TIMESTAMPTZ(6),
  "created_by_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_super_admin_integrity" CHECK (
    "username" <> 'super_admin' OR ("is_active" = true AND "role" = 'SUPER_ADMIN')
  )
);

CREATE TABLE "trip_sequences" (
  "year" INTEGER NOT NULL,
  "last_seq" INTEGER NOT NULL DEFAULT 0,

  CONSTRAINT "trip_sequences_pkey" PRIMARY KEY ("year")
);

CREATE TABLE "customers" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "name" VARCHAR(160) NOT NULL,
  "normalized_name" VARCHAR(160) NOT NULL,
  "phone" VARCHAR(30),
  "tax_info" VARCHAR(160),
  "note" TEXT,
  "created_by_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "routes" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "customer_id" UUID NOT NULL,
  "from_location" VARCHAR(120) NOT NULL,
  "to_location" VARCHAR(120) NOT NULL,
  "rate_per_kg" NUMERIC(12, 4) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "routes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "drivers" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "name" VARCHAR(120) NOT NULL,
  "normalized_name" VARCHAR(120) NOT NULL,
  "phone" VARCHAR(30),
  "license_class" VARCHAR(20),
  "start_date" DATE NOT NULL,
  "current_salary" NUMERIC(14, 2) NOT NULL,
  "pay_day" SMALLINT NOT NULL,
  "first_auto_period" CHAR(7),
  "end_date" DATE,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "drivers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_drivers_pay_day" CHECK ("pay_day" BETWEEN 1 AND 31),
  CONSTRAINT "chk_drivers_date_range" CHECK ("end_date" IS NULL OR "end_date" >= "start_date"),
  CONSTRAINT "chk_drivers_current_salary" CHECK ("current_salary" >= 0)
);

CREATE TABLE "driver_salary_history" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "driver_id" UUID NOT NULL,
  "effective_from" DATE NOT NULL,
  "salary" NUMERIC(14, 2) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "driver_salary_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_driver_salary_history_salary" CHECK ("salary" >= 0)
);

CREATE TABLE "vehicles" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "plate" VARCHAR(20) NOT NULL,
  "plate_key" VARCHAR(20) NOT NULL,
  "current_driver_id" UUID,
  "description" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "vehicle_assignment_history" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "vehicle_id" UUID NOT NULL,
  "driver_id" UUID,
  "effective_from" DATE NOT NULL,
  "note" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "vehicle_assignment_history_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "trips" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "trip_no" VARCHAR(20) NOT NULL,
  "trip_date" TIMESTAMPTZ(6) NOT NULL,
  "from_location" VARCHAR(120) NOT NULL,
  "to_location" VARCHAR(120) NOT NULL,
  "customer_id" UUID NOT NULL,
  "route_id" UUID,
  "vehicle_id" UUID,
  "plate_snapshot" VARCHAR(20),
  "driver_id" UUID,
  "driver_name_snapshot" VARCHAR(120),
  "load_desc" VARCHAR(255),
  "weight_kg" NUMERIC(12, 3),
  "rate_per_kg" NUMERIC(12, 4),
  "freight_amount" NUMERIC(14, 2) NOT NULL,
  "vat_rate" SMALLINT NOT NULL DEFAULT 20,
  "withhold_mode" VARCHAR(10) NOT NULL DEFAULT 'NONE',
  "status" "trip_status" NOT NULL DEFAULT 'WAITING',
  "created_by_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "trips_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "invoices" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "invoice_date" DATE NOT NULL,
  "invoice_no" VARCHAR(60) NOT NULL,
  "normalized_no" VARCHAR(60) NOT NULL,
  "customer_id" UUID NOT NULL,
  "trip_id" UUID,
  "base_amount" NUMERIC(14, 2) NOT NULL,
  "vat_rate" SMALLINT NOT NULL DEFAULT 20,
  "withhold_mode" VARCHAR(10) NOT NULL DEFAULT 'NONE',
  "payment_status_label" "payment_status_label" NOT NULL DEFAULT 'UNPAID',
  "created_by_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "customer_payments" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "customer_id" UUID NOT NULL,
  "payment_date" DATE NOT NULL,
  "amount" NUMERIC(14, 2) NOT NULL,
  "note" TEXT,
  "created_by_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "customer_payments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_customer_payments_amount" CHECK ("amount" > 0)
);

CREATE TABLE "expenses" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "expense_date" DATE NOT NULL,
  "type" "expense_type" NOT NULL,
  "category" "expense_category" NOT NULL,
  "vehicle_id" UUID,
  "plate_ref" VARCHAR(20),
  "trip_id" UUID,
  "doc_type" "expense_doc_type" NOT NULL DEFAULT 'UNSPECIFIED',
  "firm_name" VARCHAR(160),
  "invoice_no" VARCHAR(60),
  "vat_amount" NUMERIC(14, 2) NOT NULL DEFAULT 0,
  "amount" NUMERIC(14, 2) NOT NULL,
  "description" TEXT,
  "created_by_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "expenses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_expenses_amount" CHECK ("amount" > 0),
  CONSTRAINT "chk_expenses_vat_amount" CHECK ("vat_amount" >= 0 AND "vat_amount" <= "amount")
);

CREATE TABLE "driver_ledger" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "driver_id" UUID NOT NULL,
  "entry_date" DATE NOT NULL,
  "type" "driver_ledger_type" NOT NULL,
  "vehicle_id" UUID,
  "plate_ref" VARCHAR(20),
  "amount" NUMERIC(14, 2) NOT NULL,
  "period" CHAR(7),
  "is_auto_generated" BOOLEAN NOT NULL DEFAULT false,
  "note" TEXT,
  "created_by_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "driver_ledger_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_driver_ledger_amount" CHECK ("amount" > 0)
);

CREATE UNIQUE INDEX "users_username_key" ON "users" ("username");
CREATE INDEX "users_role_idx" ON "users" ("role");
CREATE INDEX "users_is_active_idx" ON "users" ("is_active");
CREATE INDEX "users_created_by_id_idx" ON "users" ("created_by_id");

CREATE UNIQUE INDEX "customers_normalized_name_key" ON "customers" ("normalized_name");
CREATE INDEX "customers_created_by_id_idx" ON "customers" ("created_by_id");

CREATE INDEX "routes_customer_id_idx" ON "routes" ("customer_id");
CREATE INDEX "routes_customer_id_from_location_to_location_idx" ON "routes" ("customer_id", "from_location", "to_location");

CREATE UNIQUE INDEX "drivers_normalized_name_key" ON "drivers" ("normalized_name");
CREATE INDEX "drivers_end_date_idx" ON "drivers" ("end_date");

CREATE UNIQUE INDEX "driver_salary_history_driver_id_effective_from_key" ON "driver_salary_history" ("driver_id", "effective_from");
CREATE INDEX "driver_salary_history_driver_id_idx" ON "driver_salary_history" ("driver_id");

CREATE UNIQUE INDEX "vehicles_plate_key_key" ON "vehicles" ("plate_key");
CREATE UNIQUE INDEX "vehicles_current_driver_id_key" ON "vehicles" ("current_driver_id");

CREATE INDEX "vehicle_assignment_history_vehicle_id_effective_from_idx" ON "vehicle_assignment_history" ("vehicle_id", "effective_from");
CREATE INDEX "vehicle_assignment_history_driver_id_idx" ON "vehicle_assignment_history" ("driver_id");

CREATE UNIQUE INDEX "trips_trip_no_key" ON "trips" ("trip_no");
CREATE INDEX "trips_trip_date_idx" ON "trips" ("trip_date");
CREATE INDEX "trips_customer_id_idx" ON "trips" ("customer_id");
CREATE INDEX "trips_route_id_idx" ON "trips" ("route_id");
CREATE INDEX "trips_vehicle_id_idx" ON "trips" ("vehicle_id");
CREATE INDEX "trips_driver_id_idx" ON "trips" ("driver_id");
CREATE INDEX "trips_status_idx" ON "trips" ("status");
CREATE INDEX "trips_created_by_id_idx" ON "trips" ("created_by_id");

CREATE UNIQUE INDEX "invoices_normalized_no_key" ON "invoices" ("normalized_no");
CREATE UNIQUE INDEX "invoices_trip_id_key" ON "invoices" ("trip_id");
CREATE INDEX "invoices_invoice_date_idx" ON "invoices" ("invoice_date");
CREATE INDEX "invoices_customer_id_idx" ON "invoices" ("customer_id");
CREATE INDEX "invoices_payment_status_label_idx" ON "invoices" ("payment_status_label");
CREATE INDEX "invoices_created_by_id_idx" ON "invoices" ("created_by_id");

CREATE INDEX "customer_payments_customer_id_payment_date_idx" ON "customer_payments" ("customer_id", "payment_date");
CREATE INDEX "customer_payments_created_by_id_idx" ON "customer_payments" ("created_by_id");

CREATE INDEX "expenses_expense_date_idx" ON "expenses" ("expense_date");
CREATE INDEX "expenses_type_category_idx" ON "expenses" ("type", "category");
CREATE INDEX "expenses_vehicle_id_idx" ON "expenses" ("vehicle_id");
CREATE INDEX "expenses_trip_id_idx" ON "expenses" ("trip_id");
CREATE INDEX "expenses_created_by_id_idx" ON "expenses" ("created_by_id");

CREATE INDEX "driver_ledger_driver_id_entry_date_idx" ON "driver_ledger" ("driver_id", "entry_date");
CREATE INDEX "driver_ledger_driver_id_type_idx" ON "driver_ledger" ("driver_id", "type");
CREATE INDEX "driver_ledger_vehicle_id_idx" ON "driver_ledger" ("vehicle_id");
CREATE INDEX "driver_ledger_created_by_id_idx" ON "driver_ledger" ("created_by_id");
CREATE UNIQUE INDEX "uniq_driver_salary_period" ON "driver_ledger" ("driver_id", "period") WHERE "type" = 'SALARY_ACCRUAL';

ALTER TABLE "users"
  ADD CONSTRAINT "users_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "customers"
  ADD CONSTRAINT "customers_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "routes"
  ADD CONSTRAINT "routes_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "driver_salary_history"
  ADD CONSTRAINT "driver_salary_history_driver_id_fkey"
  FOREIGN KEY ("driver_id") REFERENCES "drivers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "vehicles"
  ADD CONSTRAINT "vehicles_current_driver_id_fkey"
  FOREIGN KEY ("current_driver_id") REFERENCES "drivers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "vehicle_assignment_history"
  ADD CONSTRAINT "vehicle_assignment_history_vehicle_id_fkey"
  FOREIGN KEY ("vehicle_id") REFERENCES "vehicles" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "vehicle_assignment_history"
  ADD CONSTRAINT "vehicle_assignment_history_driver_id_fkey"
  FOREIGN KEY ("driver_id") REFERENCES "drivers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "trips"
  ADD CONSTRAINT "trips_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "trips"
  ADD CONSTRAINT "trips_route_id_fkey"
  FOREIGN KEY ("route_id") REFERENCES "routes" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "trips"
  ADD CONSTRAINT "trips_vehicle_id_fkey"
  FOREIGN KEY ("vehicle_id") REFERENCES "vehicles" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "trips"
  ADD CONSTRAINT "trips_driver_id_fkey"
  FOREIGN KEY ("driver_id") REFERENCES "drivers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "trips"
  ADD CONSTRAINT "trips_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_trip_id_fkey"
  FOREIGN KEY ("trip_id") REFERENCES "trips" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "customer_payments"
  ADD CONSTRAINT "customer_payments_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "customer_payments"
  ADD CONSTRAINT "customer_payments_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "expenses"
  ADD CONSTRAINT "expenses_vehicle_id_fkey"
  FOREIGN KEY ("vehicle_id") REFERENCES "vehicles" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "expenses"
  ADD CONSTRAINT "expenses_trip_id_fkey"
  FOREIGN KEY ("trip_id") REFERENCES "trips" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "expenses"
  ADD CONSTRAINT "expenses_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "driver_ledger"
  ADD CONSTRAINT "driver_ledger_driver_id_fkey"
  FOREIGN KEY ("driver_id") REFERENCES "drivers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "driver_ledger"
  ADD CONSTRAINT "driver_ledger_vehicle_id_fkey"
  FOREIGN KEY ("vehicle_id") REFERENCES "vehicles" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "driver_ledger"
  ADD CONSTRAINT "driver_ledger_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION protect_super_admin()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.username = 'super_admin' THEN
      RAISE EXCEPTION 'super_admin account cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.username = 'super_admin' THEN
    IF NEW.username <> 'super_admin' THEN
      RAISE EXCEPTION 'super_admin username cannot be changed';
    END IF;
    IF NEW.is_active = false THEN
      RAISE EXCEPTION 'super_admin account cannot be deactivated';
    END IF;
    IF NEW.role <> 'SUPER_ADMIN' THEN
      RAISE EXCEPTION 'super_admin role cannot be demoted';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_protect_super_admin
  BEFORE UPDATE OR DELETE ON "users"
  FOR EACH ROW
  EXECUTE FUNCTION protect_super_admin();
