import type { Prisma } from '@prisma/client'
import { hitungKembalian } from './payment/cash'
import { isRupiahAmount } from './rupiah'

export const DAILY_TRANSACTION_LIMIT = 150
export const MAX_CHECKOUT_ITEMS = 100
export const MAX_ITEM_QTY = 999
export const MAX_UNIT_PRICE = 10_000_000
export const MAX_CHECKOUT_TOTAL = 1_000_000_000

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,128}$/

export type MetodePembayaranInput = 'CASH' | 'TRANSFER'
export type RingkasanMetodePembayaran = MetodePembayaranInput | 'SPLIT'

export interface PembayaranInput {
  metode: MetodePembayaranInput
  jumlah: number
  uangDiterima?: number
}

export interface PembayaranResolved {
  metode: MetodePembayaranInput
  jumlah: number
  uangDiterima?: number
  kembalian?: number
}

export interface PembayaranResult {
  ok: true
  payments: PembayaranResolved[]
  metodePembayaran: RingkasanMetodePembayaran
  cash: CashPaymentMeta | null
}

type PembayaranParseResult =
  | { ok: true; payments: PembayaranInput[] }
  | { ok: false; message: string }

export interface CheckoutItemInput {
  menuId: string
  qty: number
  hargaSatuan?: number
  diskonSatuan?: number
  catatan?: string
}

export interface ResolvedCheckoutItem {
  menuId: string
  namaMenu: string
  hargaSatuan: number
  diskonSatuan: number
  catatan: string | null
  qty: number
  subtotal: number
}

export interface CashPaymentMeta {
  uangDiterima: number
  kembalian: number
  message: string
}

type ResolveResult =
  | { ok: true; items: ResolvedCheckoutItem[]; total: number }
  | { ok: false; message: string }

type CashResult =
  | { ok: true; meta: CashPaymentMeta }
  | { ok: false; message: string }

export const MAX_PAYMENT_METHODS = 2

export function parseMetodePembayaran(value: unknown): MetodePembayaranInput | null {
  return value === 'CASH' || value === 'TRANSFER' ? value : null
}

export function parsePembayaranInput(value: unknown): PembayaranParseResult {
  if (!Array.isArray(value) || value.length === 0) {
    return { ok: false, message: 'Pembayaran wajib diisi.' }
  }
  if (value.length > MAX_PAYMENT_METHODS) {
    return { ok: false, message: `Maksimal ${MAX_PAYMENT_METHODS} metode pembayaran per transaksi.` }
  }

  const seen = new Set<MetodePembayaranInput>()
  const payments: PembayaranInput[] = []

  for (const raw of value) {
    if (!raw || typeof raw !== 'object') {
      return { ok: false, message: 'Data pembayaran tidak valid.' }
    }
    const item = raw as Record<string, unknown>
    const metode = parseMetodePembayaran(item.metode)
    if (!metode) {
      return { ok: false, message: 'Metode pembayaran tidak valid.' }
    }
    if (seen.has(metode)) {
      return { ok: false, message: 'Metode pembayaran tidak boleh dobel.' }
    }
    seen.add(metode)

    if (!isRupiahAmount(item.jumlah) || item.jumlah < 1) {
      return { ok: false, message: 'Nominal pembayaran tidak valid.' }
    }

    let uangDiterima: number | undefined
    if (metode === 'CASH') {
      if (!isRupiahAmount(item.uangDiterima)) {
        return { ok: false, message: 'Uang diterima wajib diisi dengan angka bulat.' }
      }
      uangDiterima = item.uangDiterima
    }

    payments.push({ metode, jumlah: item.jumlah, uangDiterima })
  }

  return { ok: true, payments }
}

export function validatePembayaran(payments: PembayaranInput[], total: number): PembayaranResult | { ok: false; message: string } {
  if (!Number.isInteger(total) || total < 1) {
    return { ok: false, message: 'Total pembayaran tidak valid.' }
  }
  if (payments.length === 0) {
    return { ok: false, message: 'Pembayaran wajib diisi.' }
  }
  if (payments.length > MAX_PAYMENT_METHODS) {
    return { ok: false, message: `Maksimal ${MAX_PAYMENT_METHODS} metode pembayaran per transaksi.` }
  }

  const seen = new Set<MetodePembayaranInput>()
  let jumlahTotal = 0
  let cash: CashPaymentMeta | null = null
  const resolved: PembayaranResolved[] = []

  for (const payment of payments) {
    if (seen.has(payment.metode)) {
      return { ok: false, message: 'Metode pembayaran tidak boleh dobel.' }
    }
    seen.add(payment.metode)

    if (!Number.isInteger(payment.jumlah) || payment.jumlah < 1) {
      return { ok: false, message: 'Nominal pembayaran tidak valid.' }
    }
    jumlahTotal += payment.jumlah
    if (jumlahTotal > total) {
      return { ok: false, message: 'Total pembayaran melebihi total transaksi.' }
    }

    if (payment.metode === 'CASH') {
      const result = validateCashPayment(payment.uangDiterima, payment.jumlah)
      if (!result.ok) return result
      cash = result.meta
      resolved.push({
        metode: payment.metode,
        jumlah: payment.jumlah,
        uangDiterima: result.meta.uangDiterima,
        kembalian: result.meta.kembalian,
      })
      continue
    }

    resolved.push({ metode: payment.metode, jumlah: payment.jumlah })
  }

  if (jumlahTotal !== total) {
    const selisih = total - jumlahTotal
    return {
      ok: false,
      message: selisih > 0
        ? `Pembayaran kurang Rp ${selisih.toLocaleString('id-ID')}.`
        : `Pembayaran lebih Rp ${Math.abs(selisih).toLocaleString('id-ID')}.`,
    }
  }

  return {
    ok: true,
    payments: resolved,
    metodePembayaran: resolved.length === 1 ? resolved[0].metode : 'SPLIT',
    cash,
  }
}

export function buildLegacyPembayaran(
  metode: MetodePembayaranInput,
  uangDiterima: unknown,
  total: number,
): PembayaranResult | { ok: false; message: string } {
  if (metode === 'CASH' && !isRupiahAmount(uangDiterima)) {
    return { ok: false, message: 'Uang diterima wajib diisi dengan angka bulat.' }
  }

  return validatePembayaran([
    {
      metode,
      jumlah: total,
      uangDiterima: metode === 'CASH' ? (uangDiterima as number) : undefined,
    },
  ], total)
}

export function buildSplitPembayaran(
  total: number,
  cashJumlah: number,
  uangDiterima: unknown,
): PembayaranResult | { ok: false; message: string } {
  if (!isRupiahAmount(uangDiterima)) {
    return { ok: false, message: 'Uang diterima wajib diisi dengan angka bulat.' }
  }

  return validatePembayaran([
    { metode: 'CASH', jumlah: cashJumlah, uangDiterima },
    { metode: 'TRANSFER', jumlah: total - cashJumlah },
  ], total)
}

export function isValidIdempotencyKey(value: unknown): value is string {
  return typeof value === 'string' && IDEMPOTENCY_KEY_PATTERN.test(value)
}

export function parseCheckoutItems(
  value: unknown,
  allowEmpty = false,
): { ok: true; items: CheckoutItemInput[] } | { ok: false; message: string } {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) {
    return { ok: false, message: 'Keranjang pesanan masih kosong.' }
  }
  if (value.length > MAX_CHECKOUT_ITEMS) {
    return { ok: false, message: `Maksimal ${MAX_CHECKOUT_ITEMS} jenis item per transaksi.` }
  }

  const items: CheckoutItemInput[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') {
      return { ok: false, message: 'Item pesanan tidak valid.' }
    }
    const item = raw as Record<string, unknown>
    const menuId = typeof item.menuId === 'string' ? item.menuId.trim() : ''
    const qty = Number(item.qty)
    let hargaSatuan: number | undefined
    if (item.hargaSatuan !== undefined) {
      if (!isRupiahAmount(item.hargaSatuan) || item.hargaSatuan > MAX_UNIT_PRICE) {
        return { ok: false, message: 'Harga item tidak valid.' }
      }
      hargaSatuan = item.hargaSatuan
    }
    let diskonSatuan: number | undefined
    if (item.diskonSatuan !== undefined) {
      if (!isRupiahAmount(item.diskonSatuan) || item.diskonSatuan > MAX_UNIT_PRICE) {
        return { ok: false, message: 'Diskon item tidak valid.' }
      }
      diskonSatuan = item.diskonSatuan
    }
    const catatan = item.catatan === undefined ? undefined : String(item.catatan)

    if (!menuId) {
      return { ok: false, message: 'Menu pada keranjang tidak valid.' }
    }
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_ITEM_QTY) {
      return { ok: false, message: `Qty harus antara 1 dan ${MAX_ITEM_QTY}.` }
    }
    if (catatan !== undefined && catatan.length > 160) {
      return { ok: false, message: 'Catatan item maksimal 160 karakter.' }
    }

    items.push({ menuId, qty, hargaSatuan, diskonSatuan, catatan })
  }

  return { ok: true, items }
}

export async function resolveCheckoutItems(
  db: Pick<Prisma.TransactionClient, 'menu'>,
  warungId: string,
  items: CheckoutItemInput[],
): Promise<ResolveResult> {
  if (items.length === 0) {
    return { ok: true, items: [], total: 0 }
  }

  const menuIds = [...new Set(items.map((item) => item.menuId))]
  const menus = await db.menu.findMany({
    where: { id: { in: menuIds }, warungId, isAktif: true },
    include: { warungMenus: { where: { warungId }, select: { harga: true } } },
  })

  if (menus.length !== menuIds.length) {
    return { ok: false, message: 'Beberapa menu tidak valid atau sudah tidak aktif.' }
  }

  const menusById = new Map(menus.map((menu) => [menu.id, menu]))
  const resolved: ResolvedCheckoutItem[] = []
  let total = 0

  for (const item of items) {
    const menu = menusById.get(item.menuId)
    if (!menu) {
      return { ok: false, message: 'Menu pada keranjang tidak valid.' }
    }

    const effectiveHarga = menu.warungMenus[0]?.harga ?? menu.harga
    const hargaSatuan = item.hargaSatuan === undefined ? effectiveHarga : item.hargaSatuan
    const diskonSatuan = item.diskonSatuan ?? 0
    if (diskonSatuan > hargaSatuan) {
      return { ok: false, message: 'Diskon tidak boleh melebihi harga satuan.' }
    }

    const subtotal = (hargaSatuan - diskonSatuan) * item.qty
    total += subtotal
    if (total > MAX_CHECKOUT_TOTAL) {
      return { ok: false, message: 'Total transaksi melebihi batas yang diizinkan.' }
    }

    resolved.push({
      menuId: menu.id,
      namaMenu: menu.nama,
      hargaSatuan,
      diskonSatuan,
      catatan: item.catatan?.trim() || null,
      qty: item.qty,
      subtotal,
    })
  }

  if (total < 1) {
    return { ok: false, message: 'Total pembayaran tidak valid.' }
  }

  return { ok: true, items: resolved, total }
}

export function validateCashPayment(value: unknown, total: number): CashResult {
  if (!isRupiahAmount(value)) {
    return { ok: false, message: 'Uang diterima wajib diisi dengan angka bulat.' }
  }

  const result = hitungKembalian(value, total)
  if (!result.isValid) {
    return { ok: false, message: result.message }
  }

  return {
    ok: true,
    meta: {
      uangDiterima: value,
      kembalian: result.kembalian,
      message: result.message,
    },
  }
}
