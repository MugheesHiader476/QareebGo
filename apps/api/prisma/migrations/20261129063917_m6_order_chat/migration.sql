-- M6 buyer <-> shop order chat (D-084). Hand edits: CHECK + author/photo foreign keys at the end.
-- CreateEnum
CREATE TYPE "ChatSide" AS ENUM ('BUYER', 'SHOP');

-- AlterEnum
ALTER TYPE "FilePurpose" ADD VALUE 'CHAT';

-- CreateTable
CREATE TABLE "order_messages" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "side" "ChatSide" NOT NULL,
    "author_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "photo_file_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_chat_reads" (
    "order_id" UUID NOT NULL,
    "side" "ChatSide" NOT NULL,
    "last_read_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "order_chat_reads_pkey" PRIMARY KEY ("order_id","side")
);

-- CreateIndex
CREATE INDEX "order_messages_order_id_created_at_idx" ON "order_messages"("order_id", "created_at");

-- AddForeignKey
ALTER TABLE "order_messages" ADD CONSTRAINT "order_messages_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_chat_reads" ADD CONSTRAINT "order_chat_reads_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand edits ------------------------------------------------------------------------------------
ALTER TABLE "order_messages" ADD CONSTRAINT "order_messages_body_len" CHECK (char_length("body") <= 1000);
ALTER TABLE "order_messages" ADD CONSTRAINT "order_messages_text_or_photo"
    CHECK (char_length("body") > 0 OR "photo_file_id" IS NOT NULL);
ALTER TABLE "order_messages" ADD CONSTRAINT "order_messages_author_id_fkey"
    FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "order_messages" ADD CONSTRAINT "order_messages_photo_file_id_fkey"
    FOREIGN KEY ("photo_file_id") REFERENCES "files"("id") ON DELETE SET NULL ON UPDATE CASCADE;
