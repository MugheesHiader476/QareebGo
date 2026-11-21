-- M5 money (shop bills, reconciliation, rider cash handover). Hand edits: CHECK constraints at the end.
-- CreateEnum
CREATE TYPE "ShopBillStatus" AS ENUM ('ISSUED', 'PAYMENT_SUBMITTED', 'PAID', 'WAIVED');

-- AlterEnum
ALTER TYPE "LedgerTransactionKind" ADD VALUE 'SHOP_PAYMENT';

-- AlterTable
ALTER TABLE "deliveries" ADD COLUMN     "cash_confirmed_by" UUID,
ADD COLUMN     "cash_handed_over_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "shop_bills" (
    "id" UUID NOT NULL,
    "shop_id" UUID NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "orders_count" INTEGER NOT NULL DEFAULT 0,
    "commission_paisa" BIGINT NOT NULL DEFAULT 0,
    "delivery_cut_paisa" BIGINT NOT NULL DEFAULT 0,
    "credits_paisa" BIGINT NOT NULL DEFAULT 0,
    "amount_paisa" BIGINT NOT NULL,
    "status" "ShopBillStatus" NOT NULL DEFAULT 'ISSUED',
    "due_date" DATE NOT NULL,
    "pay_method" TEXT,
    "pay_reference" TEXT,
    "pay_proof_file_id" UUID,
    "pay_submitted_at" TIMESTAMPTZ(6),
    "paid_amount_paisa" BIGINT,
    "paid_at" TIMESTAMPTZ(6),
    "confirmed_by" UUID,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "shop_bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reconciliation_runs" (
    "id" UUID NOT NULL,
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "checks" JSONB NOT NULL DEFAULT '[]',
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),

    CONSTRAINT "reconciliation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shop_bills_status_due_date_idx" ON "shop_bills"("status", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "shop_bills_shop_id_period_start_key" ON "shop_bills"("shop_id", "period_start");

-- CreateIndex
CREATE INDEX "reconciliation_runs_started_at_idx" ON "reconciliation_runs"("started_at");

-- AddForeignKey
ALTER TABLE "shop_bills" ADD CONSTRAINT "shop_bills_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand edit: bill amounts are never negative.
ALTER TABLE "shop_bills" ADD CONSTRAINT "shop_bills_amounts_check" CHECK (
  "amount_paisa" >= 0 AND "commission_paisa" >= 0 AND "delivery_cut_paisa" >= 0 AND "credits_paisa" >= 0
  AND ("paid_amount_paisa" IS NULL OR "paid_amount_paisa" > 0)
);
