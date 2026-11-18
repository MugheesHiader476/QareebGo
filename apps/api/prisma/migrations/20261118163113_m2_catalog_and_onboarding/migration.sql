-- CreateEnum
CREATE TYPE "KeywordCandidateStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "flag_reason" TEXT,
ADD COLUMN     "flagged_at" TIMESTAMPTZ(6),
ADD COLUMN     "moderation_note" TEXT;

-- AlterTable
ALTER TABLE "verification_requests" ADD COLUMN     "decision_code" TEXT,
ADD COLUMN     "decision_details" JSONB;

-- CreateTable
CREATE TABLE "keyword_candidates" (
    "id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "term" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "hits" INTEGER NOT NULL DEFAULT 1,
    "status" "KeywordCandidateStatus" NOT NULL DEFAULT 'PENDING',
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "keyword_candidates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "keyword_candidates_status_hits_idx" ON "keyword_candidates"("status", "hits");

-- CreateIndex
CREATE UNIQUE INDEX "keyword_candidates_category_id_term_key" ON "keyword_candidates"("category_id", "term");

-- CreateIndex
CREATE INDEX "products_flagged_at_idx" ON "products"("flagged_at");

-- AddForeignKey
ALTER TABLE "keyword_candidates" ADD CONSTRAINT "keyword_candidates_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
