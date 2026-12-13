-- Staff switch-off for auto-accept is sticky (D-095): the owner may switch it on again 30 days later.
ALTER TABLE "shops" ADD COLUMN "auto_accept_staff_off_at" TIMESTAMPTZ(6);
