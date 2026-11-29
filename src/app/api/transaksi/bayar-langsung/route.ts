import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getAuthContext, getKasirWarungId, requireKasirAccess } from '@/lib/auth'
import { apiRateLimiter } from '@/lib/rate-limiter'
import { getOpenShift } from '@/lib/kasir-shift'
import { getStoreDayRange } from '@/lib/time'
import { VALID_TABLE_NAMES } from '@/lib/table-layout'
import { DEFAULT_BRANCH_KODE } from '@/lib/branch-config'
import {
  buildLegacyPembayaran,
  DAILY_TRANSACTION_LIMIT,
  isValidIdempotencyKey,
  parseCheckoutItems,
  parseMetodePembayaran,
  parsePembayaranInput,
  resolveCheckoutItems,
  validatePembayaran,
  type CashPaymentMeta,
  type CheckoutItemInput,
  type MetodePembayaranInput,
  type PembayaranInput,
} from '@/lib/transaksi-checkout'
import { isRupiahAmount } from '@/lib/rupiah'

const TRANSAKSI_INCLUDE = {
  items: { orderBy: { createdAt: 'asc' as const } },
  pembayaran: true,
} as const

type CheckoutOrder = Prisma.TransaksiGetPayload<{ include: typeof TRANSAKSI_INCLUDE }>

type PaymentRequest =
  | { type: 'payments'; payments: PembayaranInput[] }
  | { type: 'legacy'; metode: MetodePembayaranInput; uangDiterima: unknown }

class CheckoutError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'CheckoutError'
  }
}

function isPrismaError(error: unknown, code: string) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code
}

async function findByIdempotencyKey(warungId: string, idempotencyKey: string) {
  return prisma.transaksi.findFirst({
    where: { warungId, idempotencyKey },
    include: TRANSAKSI_INCLUDE,
  })
}

function cashFromPayments(payments: CheckoutOrder['pembayaran']): CashPaymentMeta | null {
  const cash = payments.find((payment) => payment.metode === 'CASH')
  if (!cash || cash.uangDiterima === null || cash.kembalian === null) return null

  return {
    uangDiterima: cash.uangDiterima,
    kembalian: cash.kembalian,
    message: cash.kembalian > 0
      ? `Kembalian Rp ${cash.kembalian.toLocaleString('id-ID')}`
      : 'Uang Pas',
  }
}

function resolvePaymentRequest(request: PaymentRequest, total: number) {
  if (request.type === 'payments') {
    return validatePembayaran(request.payments, total)
  }
  return buildLegacyPembayaran(request.metode, request.uangDiterima, total)
}

async function executeCheckout(
  warungId: string,
  kasirId: string,
  nomorMeja: string,
  orderId: string | null,
  items: CheckoutItemInput[],
  paymentRequest: PaymentRequest,
  idempotencyKey: string,
) {
  return prisma.$transaction(async (tx) => {
    const existingByKey = await tx.transaksi.findFirst({
      where: { warungId, idempotencyKey },
      include: TRANSAKSI_INCLUDE,
    })

    if (existingByKey) {
      if (existingByKey.status !== 'SELESAI') {
        throw new CheckoutError(409, 'Pembayaran dengan key ini masih diproses. Coba lagi.')
      }
      return {
        transaksi: existingByKey,
        cash: cashFromPayments(existingByKey.pembayaran),
        idempotent: true,
      }
    }

    const shift = await getOpenShift(tx, warungId)
    if (!shift) {
      throw new CheckoutError(409, 'Buka kasir terlebih dahulu.')
    }

    const completedInShift = await tx.transaksi.count({
      where: { warungId, shiftId: shift.id, status: 'SELESAI' },
    })
    if (completedInShift >= DAILY_TRANSACTION_LIMIT) {
      throw new CheckoutError(409, `Batas ${DAILY_TRANSACTION_LIMIT} transaksi per shift sudah tercapai.`)
    }

    const resolved = await resolveCheckoutItems(tx, warungId, items)
    if (!resolved.ok) {
      throw new CheckoutError(422, resolved.message)
    }

    let existingOrder: CheckoutOrder | null = null
    if (orderId) {
      existingOrder = await tx.transaksi.findFirst({
        where: { id: orderId, warungId, shiftId: shift.id, status: 'OPEN' },
        include: TRANSAKSI_INCLUDE,
      })
      if (!existingOrder) {
        throw new CheckoutError(409, 'Order tersimpan tidak ditemukan atau sudah dibayar. Muat ulang halaman.')
      }
      if (existingOrder.nomorMeja !== nomorMeja) {
        throw new CheckoutError(422, 'Nomor meja tidak sesuai dengan order tersimpan.')
      }
    } else {
      const tableOrder = await tx.transaksi.findFirst({
        where: { warungId, shiftId: shift.id, nomorMeja, status: 'OPEN' },
        select: { id: true },
      })
      if (tableOrder) {
        throw new CheckoutError(409, 'Meja ini sudah punya order tersimpan. Pilih order tersebut untuk dibayar.')
      }
    }

    const existingTotal = existingOrder?.items.reduce((sum, item) => sum + item.subtotal, 0) ?? 0
    if (existingOrder && (existingOrder.items.length === 0 || existingTotal < 1)) {
      throw new CheckoutError(422, 'Order belum punya item pesanan.')
    }

    const total = existingTotal + resolved.total
    if (total < 1) {
      throw new CheckoutError(422, 'Total pembayaran tidak valid.')
    }

    const paymentResult = resolvePaymentRequest(paymentRequest, total)
    if (!paymentResult.ok) {
      throw new CheckoutError(422, paymentResult.message)
    }

    const paymentRows = paymentResult.payments.map((payment) => ({
      metode: payment.metode,
      jumlah: payment.jumlah,
      uangDiterima: payment.uangDiterima ?? null,
      kembalian: payment.kembalian ?? null,
    }))
    const printedAt = new Date()

    if (!existingOrder) {
      const transaksi = await tx.transaksi.create({
        data: {
          warungId,
          kasirId,
          shiftId: shift.id,
          nomorMeja,
          status: 'SELESAI',
          metodePembayaran: paymentResult.metodePembayaran,
          total,
          tanggal: getStoreDayRange(shift.dibukaPada ?? new Date()).today,
          printedAt,
          idempotencyKey,
          items: { create: resolved.items },
          pembayaran: { create: paymentRows },
        },
        include: TRANSAKSI_INCLUDE,
      })

      return { transaksi, cash: paymentResult.cash, idempotent: false }
    }

    if (resolved.items.length > 0) {
      await tx.transaksiItem.createMany({
        data: resolved.items.map((item) => ({ ...item, transaksiId: existingOrder.id })),
      })
    }

    const claimed = await tx.transaksi.updateMany({
      where: { id: existingOrder.id, warungId, shiftId: shift.id, status: 'OPEN' },
      data: {
        status: 'SELESAI',
        metodePembayaran: paymentResult.metodePembayaran,
        total,
        printedAt,
        idempotencyKey,
      },
    })

    if (claimed.count !== 1) {
      throw new CheckoutError(409, 'Order ini baru saja dibayar oleh proses lain. Muat ulang halaman.')
    }

    await tx.transaksiPembayaran.createMany({
      data: paymentRows.map((payment) => ({ ...payment, transaksiId: existingOrder.id })),
    })

    const transaksi = await tx.transaksi.findUnique({
      where: { id: existingOrder.id },
      include: TRANSAKSI_INCLUDE,
    })
    if (!transaksi) {
      throw new CheckoutError(500, 'Gagal memuat transaksi setelah pembayaran.')
    }

    return { transaksi, cash: paymentResult.cash, idempotent: false }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
}

async function checkoutWithRetry(
  ...args: Parameters<typeof executeCheckout>
): Promise<Awaited<ReturnType<typeof executeCheckout>>> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await executeCheckout(...args)
    } catch (error) {
      if (attempt < 2 && isPrismaError(error, 'P2034')) continue
      throw error
    }
  }
}

export async function POST(request: NextRequest) {
  let warungId: string | null = null
  let idempotencyKey: string | null = null
  let paymentRequest: PaymentRequest | null = null

  try {
    const context = getAuthContext(request)
    const authError = await requireKasirAccess(context)
    if (authError) return authError

    warungId = await getKasirWarungId(context)
    if (!warungId) {
      return NextResponse.json({ success: false, message: 'Kasir tidak terdaftar di warung.' }, { status: 403 })
    }
    const warung = await prisma.warung.findUnique({ where: { id: warungId }, select: { kode: true } })
    const splitAllowed = warung?.kode === DEFAULT_BRANCH_KODE

    const rateLimitKey = `bayar-langsung:${warungId}:${context!.user.id}`
    const { allowed } = apiRateLimiter.check(rateLimitKey)
    if (!allowed) {
      return NextResponse.json({ success: false, message: 'Terlalu banyak request. Coba lagi sebentar.' }, { status: 429 })
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Data pembayaran tidak valid.' }, { status: 400 })
    }

    const payload = body as Record<string, unknown>
    const nomorMeja = typeof payload.nomorMeja === 'string' ? payload.nomorMeja.trim() : ''
    idempotencyKey = typeof payload.idempotencyKey === 'string' ? payload.idempotencyKey : null
    const orderId = typeof payload.orderId === 'string' && payload.orderId.trim() ? payload.orderId.trim() : null
    const items = parseCheckoutItems(payload.items, Boolean(orderId))

    if (payload.pembayaran !== undefined) {
      const parsed = parsePembayaranInput(payload.pembayaran)
      if (!parsed.ok) {
        return NextResponse.json({ success: false, message: parsed.message }, { status: 422 })
      }
      if (parsed.payments.length > 1 && !splitAllowed) {
        return NextResponse.json({ success: false, message: 'Split pembayaran hanya tersedia di Pinang Ranti.' }, { status: 403 })
      }
      paymentRequest = { type: 'payments', payments: parsed.payments }
    } else {
      const metode = parseMetodePembayaran(payload.metodePembayaran)
      if (!metode) {
        return NextResponse.json({ success: false, message: 'Metode pembayaran tidak valid.' }, { status: 422 })
      }
      if (metode === 'CASH' && !isRupiahAmount(payload.uangDiterima)) {
        return NextResponse.json({ success: false, message: 'Uang diterima wajib diisi dengan angka bulat.' }, { status: 422 })
      }
      paymentRequest = { type: 'legacy', metode, uangDiterima: payload.uangDiterima }
    }

    if (!nomorMeja) {
      return NextResponse.json({ success: false, message: 'Nomor meja wajib diisi.' }, { status: 422 })
    }
    if (!VALID_TABLE_NAMES.has(nomorMeja)) {
      return NextResponse.json({ success: false, message: 'Nomor meja tidak valid.' }, { status: 422 })
    }
    if (!isValidIdempotencyKey(idempotencyKey)) {
      return NextResponse.json({ success: false, message: 'Idempotency key tidak valid.' }, { status: 422 })
    }
    if (!items.ok) {
      return NextResponse.json({ success: false, message: items.message }, { status: 422 })
    }
    if (payload.orderId !== undefined && payload.orderId !== null && !orderId) {
      return NextResponse.json({ success: false, message: 'Order tersimpan tidak valid.' }, { status: 422 })
    }

    const activePaymentRequest = paymentRequest
    const result = await checkoutWithRetry(
      warungId,
      context!.user.id,
      nomorMeja,
      orderId,
      items.items,
      activePaymentRequest,
      idempotencyKey,
    )

    return NextResponse.json({
      success: true,
      data: result.transaksi,
      meta: {
        idempotent: result.idempotent,
        cash: result.cash,
      },
    }, { status: result.idempotent ? 200 : 201 })
  } catch (error) {
    if (error instanceof CheckoutError) {
      return NextResponse.json({ success: false, message: error.message }, { status: error.status })
    }

    if (isPrismaError(error, 'P2002')) {
      if (warungId && idempotencyKey) {
        const existing = await findByIdempotencyKey(warungId, idempotencyKey)
        if (existing) {
          return NextResponse.json({
            success: true,
            data: existing,
            meta: { idempotent: true, cash: cashFromPayments(existing.pembayaran) },
          })
        }
      }
      return NextResponse.json({ success: false, message: 'Pembayaran ini sudah diproses. Muat ulang halaman.' }, { status: 409 })
    }

    if (isPrismaError(error, 'P2034')) {
      return NextResponse.json({ success: false, message: 'Pembayaran sedang diproses oleh transaksi lain. Coba lagi.' }, { status: 409 })
    }

    console.error('[POST /api/transaksi/bayar-langsung]', error)
    return NextResponse.json({ success: false, message: 'Gagal memproses pembayaran.' }, { status: 500 })
  }
}
