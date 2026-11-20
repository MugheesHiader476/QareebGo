-- M4 delivery (rider onboarding, dispatch, proofs). Hand edits: CHECK constraints at the end.
-- AlterTable
ALTER TABLE "deliveries" ADD COLUMN     "arrived_drop_at" TIMESTAMPTZ(6),
ADD COLUMN     "arrived_pickup_at" TIMESTAMPTZ(6),
ADD COLUMN     "cash_collected_paisa" BIGINT,
ADD COLUMN     "cash_to_collect_paisa" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "pickup_code_enc" BYTEA,
ADD COLUMN     "pickup_code_tries" SMALLINT NOT NULL DEFAULT 0,
ADD COLUMN     "return_code_enc" BYTEA,
ADD COLUMN     "return_code_tries" SMALLINT NOT NULL DEFAULT 0,
ADD COLUMN     "returned_at" TIMESTAMPTZ(6),
ADD COLUMN     "wave_started_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "rider_profiles" ADD COLUMN     "emergency_contact_name" TEXT,
ADD COLUMN     "last_job_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "rider_strikes" (
    "id" UUID NOT NULL,
    "rider_id" UUID NOT NULL,
    "delivery_id" UUID,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rider_strikes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rider_strikes_rider_id_created_at_idx" ON "rider_strikes"("rider_id", "created_at");

-- AddForeignKey
ALTER TABLE "rider_strikes" ADD CONSTRAINT "rider_strikes_rider_id_fkey" FOREIGN KEY ("rider_id") REFERENCES "rider_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand edit: money is never negative.
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_cash_to_collect_check" CHECK ("cash_to_collect_paisa" >= 0);
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_cash_collected_check" CHECK ("cash_collected_paisa" IS NULL OR "cash_collected_paisa" >= 0);
