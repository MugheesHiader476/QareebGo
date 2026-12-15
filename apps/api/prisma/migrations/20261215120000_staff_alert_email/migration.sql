-- Staff alerts by email and in the panel bell (D-117, audit API-003; replaces D-109).
-- New kinds; alerts that are not about one order (the nightly money check); one alert per kind and
-- subject (dedupe_key) and the email bookkeeping for "one email per order per kind" and the hourly cap.
-- Hand edits: BEGIN/COMMIT, the dedupe_key backfill before NOT NULL, the subject CHECK, and
-- ON DELETE RESTRICT kept from 20261215100000_staff_alerts. The new enum values are not used in this
-- transaction (PostgreSQL forbids that).

BEGIN;

-- AlterEnum
ALTER TYPE "StaffAlertKind" ADD VALUE 'SHOP_NOT_ACKNOWLEDGED';
ALTER TYPE "StaffAlertKind" ADD VALUE 'ORDER_STUCK';
ALTER TYPE "StaffAlertKind" ADD VALUE 'NO_RIDER_FOUND_AGAIN';
ALTER TYPE "StaffAlertKind" ADD VALUE 'DELIVERY_FAILED';
ALTER TYPE "StaffAlertKind" ADD VALUE 'RECONCILIATION_FAILED';

-- DropForeignKey
ALTER TABLE "staff_alerts" DROP CONSTRAINT "staff_alerts_order_id_fkey";

-- DropIndex
DROP INDEX "staff_alerts_kind_order_id_key";

-- AlterTable
ALTER TABLE "staff_alerts" ADD COLUMN     "dedupe_key" TEXT,
ADD COLUMN     "email_suppressed_at" TIMESTAMPTZ(6),
ADD COLUMN     "emailed_at" TIMESTAMPTZ(6),
ADD COLUMN     "reconciliation_run_id" UUID,
ALTER COLUMN "order_id" DROP NOT NULL,
ALTER COLUMN "district_id" DROP NOT NULL;

-- Existing alerts are all about one order.
UPDATE "staff_alerts" SET "dedupe_key" = 'order:' || "order_id";
ALTER TABLE "staff_alerts" ALTER COLUMN "dedupe_key" SET NOT NULL;

-- Exactly one subject: an order (with its district) or a money-check run (no district).
ALTER TABLE "staff_alerts" ADD CONSTRAINT "staff_alerts_subject_check" CHECK (
  ("order_id" IS NOT NULL AND "district_id" IS NOT NULL AND "reconciliation_run_id" IS NULL
    AND "dedupe_key" = 'order:' || "order_id")
  OR ("order_id" IS NULL AND "district_id" IS NULL AND "reconciliation_run_id" IS NOT NULL
    AND "dedupe_key" = 'reconciliation:' || "reconciliation_run_id"));

-- CreateIndex
CREATE INDEX "staff_alerts_emailed_at_idx" ON "staff_alerts"("emailed_at");

-- CreateIndex
CREATE UNIQUE INDEX "staff_alerts_kind_dedupe_key_key" ON "staff_alerts"("kind", "dedupe_key");

-- AddForeignKey
ALTER TABLE "staff_alerts" ADD CONSTRAINT "staff_alerts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_alerts" ADD CONSTRAINT "staff_alerts_reconciliation_run_id_fkey" FOREIGN KEY ("reconciliation_run_id") REFERENCES "reconciliation_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
