-- Permanent delivery history (D-112 / DEC-M02-04, D-116; audit API-002). Every delivery status change
-- writes a row here in the same transaction as the change. Append-only (trigger below, the same
-- function as order_events) and never purged: the 7-day outbox cleanup does not touch it.
-- Hand edits: the append-only trigger, the backfill from outbox rows that still exist, and BEGIN/COMMIT
-- so a failure leaves nothing half-applied.

BEGIN;

-- CreateTable
CREATE TABLE "delivery_events" (
    "id" UUID NOT NULL,
    "delivery_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "from_status" "DeliveryStatus",
    "to_status" "DeliveryStatus" NOT NULL,
    "actor_type" "Actor" NOT NULL,
    "actor_id" UUID,
    "rider_id" UUID,
    "previous_rider_id" UUID,
    "reason" TEXT,
    "meta" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "delivery_events_delivery_id_created_at_idx" ON "delivery_events"("delivery_id", "created_at");

-- CreateIndex
CREATE INDEX "delivery_events_order_id_created_at_idx" ON "delivery_events"("order_id", "created_at");

-- CreateIndex
CREATE INDEX "delivery_events_rider_id_created_at_idx" ON "delivery_events"("rider_id", "created_at");

-- AddForeignKey
ALTER TABLE "delivery_events" ADD CONSTRAINT "delivery_events_delivery_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "deliveries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_events" ADD CONSTRAINT "delivery_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Append-only, like order_events and the ledger.
CREATE TRIGGER delivery_events_append_only BEFORE UPDATE OR DELETE ON "delivery_events"
  FOR EACH ROW EXECUTE FUNCTION qg_forbid_update_delete();

-- Backfill what the outbox still holds (it keeps 7 days): one row per delivery status event. Older
-- history before this migration is gone; rows here are marked so staff can tell them apart.
INSERT INTO "delivery_events" ("id", "delivery_id", "order_id", "from_status", "to_status", "actor_type",
  "rider_id", "previous_rider_id", "reason", "meta", "created_at")
SELECT gen_random_uuid(), d."id", d."order_id",
  (o."payload"->>'from')::"DeliveryStatus",
  (o."payload"->>'status')::"DeliveryStatus",
  (o."payload"->>'actor')::"Actor",
  (o."payload"->>'riderId')::uuid,
  (o."payload"->>'previousRiderId')::uuid,
  o."payload"->>'reason',
  '{"backfilledFrom": "outbox"}'::jsonb,
  o."created_at"
FROM "outbox" o
JOIN "deliveries" d ON d."id"::text = o."aggregate_id"
WHERE o."aggregate_type" = 'delivery'
  AND o."payload"->>'status' IN ('SEARCHING', 'NO_RIDER_FOUND', 'ASSIGNED', 'AT_PICKUP', 'PICKED_UP', 'AT_DROP',
    'DELIVERED', 'FAILED', 'RETURNING', 'RETURNED', 'CANCELLED')
  AND o."event_type" = 'delivery.' || lower(o."payload"->>'status')
  AND o."payload"->>'actor' IN ('BUYER', 'SHOP', 'RIDER', 'ADMIN', 'SYSTEM')
  AND (o."payload"->>'from' IS NULL OR o."payload"->>'from' IN ('SEARCHING', 'NO_RIDER_FOUND', 'ASSIGNED',
    'AT_PICKUP', 'PICKED_UP', 'AT_DROP', 'DELIVERED', 'FAILED', 'RETURNING', 'RETURNED', 'CANCELLED'))
  AND (o."payload"->>'riderId' IS NULL OR o."payload"->>'riderId' ~* '^[0-9a-f-]{36}$')
  AND (o."payload"->>'previousRiderId' IS NULL OR o."payload"->>'previousRiderId' ~* '^[0-9a-f-]{36}$')
ORDER BY o."created_at", o."id";

COMMIT;
