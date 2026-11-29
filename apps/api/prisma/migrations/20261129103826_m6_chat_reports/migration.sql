-- M6 chat reports + staff chat lock (D-085). Hand edits at the end; keep the hand-added
-- order_messages foreign keys from m6_order_chat (prisma migrate diff wants to drop them).
-- CreateEnum
CREATE TYPE "ChatReportReason" AS ENUM ('ABUSE', 'SPAM', 'SCAM', 'OTHER');

-- CreateEnum
CREATE TYPE "ChatReportStatus" AS ENUM ('OPEN', 'DISMISSED', 'CHAT_LOCKED');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "chat_locked_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "order_message_reports" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "reporter_side" "ChatSide" NOT NULL,
    "reporter_user_id" UUID NOT NULL,
    "reason" "ChatReportReason" NOT NULL,
    "note" TEXT,
    "status" "ChatReportStatus" NOT NULL DEFAULT 'OPEN',
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_message_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "order_message_reports_status_created_at_idx" ON "order_message_reports"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "order_message_reports_message_id_reporter_user_id_key" ON "order_message_reports"("message_id", "reporter_user_id");

-- AddForeignKey
ALTER TABLE "order_message_reports" ADD CONSTRAINT "order_message_reports_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "order_messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Hand edits ------------------------------------------------------------------------------------
ALTER TABLE "order_message_reports" ADD CONSTRAINT "order_message_reports_note_len" CHECK ("note" IS NULL OR char_length("note") <= 300);
ALTER TABLE "order_message_reports" ADD CONSTRAINT "order_message_reports_order_id_fkey"
    FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "order_message_reports" ADD CONSTRAINT "order_message_reports_reporter_user_id_fkey"
    FOREIGN KEY ("reporter_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
