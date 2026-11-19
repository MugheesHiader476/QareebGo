-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "dedupe_key" TEXT;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "cancel_note" TEXT,
ADD COLUMN     "delivery_code_enc" BYTEA,
ADD COLUMN     "delivery_code_tries" SMALLINT NOT NULL DEFAULT 0,
ADD COLUMN     "distance_m" INTEGER,
ADD COLUMN     "prep_minutes" SMALLINT,
ADD COLUMN     "vehicle_class" "VehicleClass";

-- CreateIndex
CREATE UNIQUE INDEX "notifications_dedupe_key_key" ON "notifications"("dedupe_key");

