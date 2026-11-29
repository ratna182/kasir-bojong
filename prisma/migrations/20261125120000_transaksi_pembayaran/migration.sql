-- Satu transaksi bisa dibayar dengan dua metode (cash + transfer) di Pinang Ranti.
ALTER TYPE "pinang_ranti"."MetodePembayaran" ADD VALUE IF NOT EXISTS 'SPLIT';

CREATE TABLE IF NOT EXISTS "pinang_ranti"."transaksi_pembayarans" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "transaksi_id" TEXT NOT NULL,
    "metode" "pinang_ranti"."MetodePembayaran" NOT NULL,
    "jumlah" INTEGER NOT NULL,
    "uang_diterima" INTEGER,
    "kembalian" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transaksi_pembayarans_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "transaksi_pembayarans_transaksi_id_metode_key"
    ON "pinang_ranti"."transaksi_pembayarans"("transaksi_id", "metode");
CREATE INDEX IF NOT EXISTS "transaksi_pembayarans_transaksi_id_idx"
    ON "pinang_ranti"."transaksi_pembayarans"("transaksi_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'transaksi_pembayarans_transaksi_id_fkey'
      AND connamespace = 'pinang_ranti'::regnamespace
  ) THEN
    ALTER TABLE "pinang_ranti"."transaksi_pembayarans"
      ADD CONSTRAINT "transaksi_pembayarans_transaksi_id_fkey"
      FOREIGN KEY ("transaksi_id") REFERENCES "pinang_ranti"."transaksis"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Backfill transaksi lama agar laporan tetap seragam.
INSERT INTO "pinang_ranti"."transaksi_pembayarans" ("id", "transaksi_id", "metode", "jumlah")
SELECT gen_random_uuid()::text, t."id",
       COALESCE(t."metode_pembayaran", 'CASH'::"pinang_ranti"."MetodePembayaran"), t."total"
FROM "pinang_ranti"."transaksis" t
WHERE t."status" = 'SELESAI' AND t."total" > 0
  AND NOT EXISTS (
    SELECT 1 FROM "pinang_ranti"."transaksi_pembayarans" p
    WHERE p."transaksi_id" = t."id"
  );
