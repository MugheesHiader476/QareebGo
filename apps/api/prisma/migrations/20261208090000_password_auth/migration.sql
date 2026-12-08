-- Phone + password sign-in without SMS OTP (D-089). Additive only: no user, id, role or history changes.
ALTER TABLE "users"
    ADD COLUMN "phone_verification_method" TEXT,
    ADD COLUMN "password_hash" TEXT,
    ADD COLUMN "password_set_at" TIMESTAMPTZ(6),
    ADD COLUMN "recovery_code_hash" BYTEA,
    ADD COLUMN "recovery_code_created_at" TIMESTAMPTZ(6),
    ADD COLUMN "reset_code_hash" BYTEA,
    ADD COLUMN "reset_code_expires_at" TIMESTAMPTZ(6);

-- Accounts created through SMS OTP really proved ownership: keep that evidence and name it.
UPDATE "users" SET "phone_verification_method" = 'SMS_OTP' WHERE "phone_verified_at" IS NOT NULL;

-- Hand edit (Prisma cannot model it): a verification method only together with a verification time,
-- so nothing can be marked "verified" without real evidence.
ALTER TABLE "users" ADD CONSTRAINT "users_phone_verification_consistent"
    CHECK ("phone_verification_method" IS NULL OR "phone_verified_at" IS NOT NULL);
