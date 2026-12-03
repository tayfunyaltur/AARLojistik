ALTER TABLE "routes" DROP CONSTRAINT "routes_customer_id_fkey";
ALTER TABLE "routes"
  ADD CONSTRAINT "routes_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "driver_salary_history" DROP CONSTRAINT "driver_salary_history_driver_id_fkey";
ALTER TABLE "driver_salary_history"
  ADD CONSTRAINT "driver_salary_history_driver_id_fkey"
  FOREIGN KEY ("driver_id") REFERENCES "drivers" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "vehicles" DROP CONSTRAINT "vehicles_current_driver_id_fkey";
ALTER TABLE "vehicles"
  ADD CONSTRAINT "vehicles_current_driver_id_fkey"
  FOREIGN KEY ("current_driver_id") REFERENCES "drivers" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "vehicle_assignment_history" DROP CONSTRAINT "vehicle_assignment_history_vehicle_id_fkey";
ALTER TABLE "vehicle_assignment_history"
  ADD CONSTRAINT "vehicle_assignment_history_vehicle_id_fkey"
  FOREIGN KEY ("vehicle_id") REFERENCES "vehicles" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "vehicle_assignment_history" DROP CONSTRAINT "vehicle_assignment_history_driver_id_fkey";
ALTER TABLE "vehicle_assignment_history"
  ADD CONSTRAINT "vehicle_assignment_history_driver_id_fkey"
  FOREIGN KEY ("driver_id") REFERENCES "drivers" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "trips" DROP CONSTRAINT "trips_customer_id_fkey";
ALTER TABLE "trips"
  ADD CONSTRAINT "trips_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "trips" DROP CONSTRAINT "trips_vehicle_id_fkey";
ALTER TABLE "trips"
  ADD CONSTRAINT "trips_vehicle_id_fkey"
  FOREIGN KEY ("vehicle_id") REFERENCES "vehicles" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "trips" DROP CONSTRAINT "trips_driver_id_fkey";
ALTER TABLE "trips"
  ADD CONSTRAINT "trips_driver_id_fkey"
  FOREIGN KEY ("driver_id") REFERENCES "drivers" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "invoices" DROP CONSTRAINT "invoices_customer_id_fkey";
ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "invoices" DROP CONSTRAINT "invoices_trip_id_fkey";
ALTER TABLE "invoices"
  ADD CONSTRAINT "invoices_trip_id_fkey"
  FOREIGN KEY ("trip_id") REFERENCES "trips" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "customer_payments" DROP CONSTRAINT "customer_payments_customer_id_fkey";
ALTER TABLE "customer_payments"
  ADD CONSTRAINT "customer_payments_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "customers" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "expenses" DROP CONSTRAINT "expenses_vehicle_id_fkey";
ALTER TABLE "expenses"
  ADD CONSTRAINT "expenses_vehicle_id_fkey"
  FOREIGN KEY ("vehicle_id") REFERENCES "vehicles" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "expenses" DROP CONSTRAINT "expenses_trip_id_fkey";
ALTER TABLE "expenses"
  ADD CONSTRAINT "expenses_trip_id_fkey"
  FOREIGN KEY ("trip_id") REFERENCES "trips" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "driver_ledger" DROP CONSTRAINT "driver_ledger_driver_id_fkey";
ALTER TABLE "driver_ledger"
  ADD CONSTRAINT "driver_ledger_driver_id_fkey"
  FOREIGN KEY ("driver_id") REFERENCES "drivers" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "driver_ledger" DROP CONSTRAINT "driver_ledger_vehicle_id_fkey";
ALTER TABLE "driver_ledger"
  ADD CONSTRAINT "driver_ledger_vehicle_id_fkey"
  FOREIGN KEY ("vehicle_id") REFERENCES "vehicles" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
