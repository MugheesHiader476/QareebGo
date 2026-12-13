-- Holiday mode (D-098): the shop is closed from holiday_from to holiday_to (Pakistan calendar
-- dates, inclusive) with an optional note for buyers. Hand edit: the CHECK keeps the dates
-- together and in order (Prisma cannot express it).

ALTER TABLE "shops"
  ADD COLUMN "holiday_from" DATE,
  ADD COLUMN "holiday_to" DATE,
  ADD COLUMN "holiday_note" VARCHAR(120);

ALTER TABLE "shops" ADD CONSTRAINT "shops_holiday_dates_check" CHECK (
  (holiday_from IS NULL AND holiday_to IS NULL AND holiday_note IS NULL)
  OR (holiday_from IS NOT NULL AND holiday_to IS NOT NULL AND holiday_to >= holiday_from)
);
