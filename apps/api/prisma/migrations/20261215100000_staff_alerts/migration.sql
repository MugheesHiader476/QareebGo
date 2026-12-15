-- Orders staff must act on now (D-113, audit API-001 follow-up): a shop owner suspended or banned while
-- an order is out or coming back, or a rider stopped while holding a parcel. Shown on the orders board.
-- Group 3 (API-003) adds more kinds, the header bell and email.

-- CreateEnum
CREATE TYPE "StaffAlertKind" AS ENUM ('SHOP_OWNER_STOPPED', 'RIDER_STOPPED_WITH_PARCEL');

-- CreateTable
CREATE TABLE "staff_alerts" (
    "id" UUID NOT NULL,
    "kind" "StaffAlertKind" NOT NULL,
    "order_id" UUID NOT NULL,
    "district_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),
    "resolved_by" UUID,

    CONSTRAINT "staff_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "staff_alerts_district_id_resolved_at_idx" ON "staff_alerts"("district_id", "resolved_at");

-- CreateIndex
CREATE INDEX "staff_alerts_order_id_idx" ON "staff_alerts"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_alerts_kind_order_id_key" ON "staff_alerts"("kind", "order_id");

-- AddForeignKey
ALTER TABLE "staff_alerts" ADD CONSTRAINT "staff_alerts_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

