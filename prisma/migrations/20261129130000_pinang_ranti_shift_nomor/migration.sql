ALTER TABLE "pinang_ranti"."kasir_shifts"
  ADD COLUMN IF NOT EXISTS "nomor" INTEGER NOT NULL DEFAULT 1;

WITH numbered AS (
  SELECT
    "id",
    ((ROW_NUMBER() OVER (
      PARTITION BY "warung_id"
      ORDER BY COALESCE("dibuka_pada", "created_at"), "created_at"
    ) - 1) % 3) + 1 AS "nomor"
  FROM "pinang_ranti"."kasir_shifts"
)
UPDATE "pinang_ranti"."kasir_shifts" AS s
SET "nomor" = n."nomor"
FROM numbered AS n
WHERE s."id" = n."id";

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'kasir_shifts_nomor_check'
      AND connamespace = 'pinang_ranti'::regnamespace
  ) THEN
    ALTER TABLE "pinang_ranti"."kasir_shifts"
      ADD CONSTRAINT "kasir_shifts_nomor_check" CHECK ("nomor" BETWEEN 1 AND 3);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "kasir_shifts_warung_id_nomor_idx"
  ON "pinang_ranti"."kasir_shifts"("warung_id", "nomor");
