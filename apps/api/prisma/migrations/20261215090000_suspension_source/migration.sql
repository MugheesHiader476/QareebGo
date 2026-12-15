-- Why a shop or rider is suspended (D-113, audit finding API-001). Restoring an owner's account brings
-- back only what the account suspension stopped (source ACCOUNT); a shop or rider stopped by staff
-- (STAFF) or by strikes (STRIKES) stays stopped until staff restore it.

-- CreateEnum
CREATE TYPE "SuspensionSource" AS ENUM ('ACCOUNT', 'STAFF', 'STRIKES');

-- AlterTable
ALTER TABLE "shops" ADD COLUMN "suspension_source" "SuspensionSource",
ADD COLUMN "suspended_at" TIMESTAMPTZ(6),
ADD COLUMN "suspension_reason" VARCHAR(500);

-- AlterTable
ALTER TABLE "rider_profiles" ADD COLUMN "suspension_source" "SuspensionSource";

-- Rows suspended before this change were stopped by staff, strikes or account deletion: treat them as
-- STAFF so nothing comes back on its own.
UPDATE "shops" SET "suspension_source" = 'STAFF', "suspended_at" = "updated_at" WHERE "status" = 'SUSPENDED';
UPDATE "rider_profiles" SET "suspension_source" = 'STAFF' WHERE "status" IN ('SUSPENDED', 'BANNED');

-- A suspended row always says why; an active row never carries an old reason.
ALTER TABLE "shops" ADD CONSTRAINT "shops_suspension_source_check"
  CHECK (("status" = 'SUSPENDED') = ("suspension_source" IS NOT NULL));
ALTER TABLE "rider_profiles" ADD CONSTRAINT "rider_profiles_suspension_source_check"
  CHECK (("status" IN ('SUSPENDED', 'BANNED')) = ("suspension_source" IS NOT NULL));
