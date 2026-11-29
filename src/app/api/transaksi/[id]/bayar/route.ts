import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthContext, getKasirWarungId, requireKasirAccess } from '@/lib/auth'
import { apiRateLimiter } from '@/lib/rate-limiter'
import { getOpenShift } from '@/lib/kasir-shift'
import { DEFAULT_BRANCH_KODE } from '@/lib/branch-config'
import {
  buildLegacyPembayaran,
  DAILY_TRANSACTION_LIMIT,
  parseMetodePembayaran,
  parsePembayaranInput,
  validatePembayaran,
  type PembayaranInput,
} from '@/lib/transaksi-checkout'

const TRANSAKSI_INCLUDE = {
  items: { orderBy: { createdAt: 'asc' as const } },
  pembayaran: true,
} as const

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = getAuthContext(request)
    const authError = await requireKasirAccess(context)
    if (authError) return authError

    const warungId = await getKasirWarungId(context)
    if (!warungId) {
      return NextResponse.json({ success: false, message: 'Kasir tidak terdaftar di warung.' }, { status: 403 })
    }
    const warung = await prisma.warung.findUnique({ where: { id: warungId }, select: { kode: true } })
    const splitAllowed = warung?.kode === DEFAULT_BRANCH_KODE

    const { id } = await params

    const rateLimitKey = `bayar:${warungId}:${id}`
    const { allowed } = apiRateLimiter.check(rateLimitKey)
    if (!allowed) {
      return NextResponse.json(
        { success: false, message: 'Terlalu banyak request. Coba lagi sebentar.' },
        { status: 429 }
      )
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Data pembayaran tidak valid.' }, { status: 400 })
    }

    const payload = body as Record<string, unknown>
    const hasPembayaran = payload.pembayaran !== undefined
    let payments: PembayaranInput[] | null = null
    let metodePembayaran: ReturnType<typeof parseMetodePembayaran> = null

    if (hasPembayaran) {
      const parsed = parsePembayaranInput(payload.pembayaran)
      if (!parsed.ok) {
        return NextResponse.json({ success: false, message: parsed.message }, { status: 422 })
      }
      if (parsed.payments.length > 1 && !splitAllowed) {
        return NextResponse.json({ success: false, message: 'Split pembayaran hanya tersedia di Pinang Ranti.' }, { status: 403 })
      }
      payments = parsed.payments
    } else {
      metodePembayaran = parseMetodePembayaran(payload.metodePembayaran)
      if (!metodePembayaran) {
        return NextResponse.json({ success: false, message: 'Metode bayar wajib dipilih.' }, { status: 422 })
      }
    }

    const result = await prisma.$transaction(async (tx) => {
      const shift = await getOpenShift(tx, warungId)
      if (!shift) return { type: 'CLOSED' as const }

      const openOrder = await tx.transaksi.findFirst({
        where: { id, warungId, shiftId: shift.id, status: 'OPEN' },
        include: { items: { orderBy: { createdAt: 'asc' } } },
      })

      if (!openOrder) return { type: 'NOT_FOUND' as const }
      if (openOrder.items.length === 0 || openOrder.total < 1) return { type: 'EMPTY' as const }

      const paymentResult = payments
        ? validatePembayaran(payments, openOrder.total)
        : buildLegacyPembayaran(metodePembayaran!, payload.uangDiterima, openOrder.total)
      if (!paymentResult.ok) {
        return { type: 'PAYMENT_ERROR' as const, message: paymentResult.message }
      }

      const completedInShift = await tx.transaksi.count({
        where: {
          warungId,
          shiftId: shift.id,
          status: 'SELESAI',
        },
      })
      if (completedInShift >= DAILY_TRANSACTION_LIMIT) return { type: 'LIMIT' as const }

      const claimed = await tx.transaksi.updateMany({
        where: { id, warungId, shiftId: shift.id, status: 'OPEN' },
        data: {
          status: 'SELESAI',
          metodePembayaran: paymentResult.metodePembayaran,
          printedAt: new Date(),
        },
      })
      if (claimed.count !== 1) return { type: 'CONFLICT' as const }

      await tx.transaksiPembayaran.createMany({
        data: paymentResult.payments.map((payment) => ({
          transaksiId: id,
          metode: payment.metode,
          jumlah: payment.jumlah,
          uangDiterima: payment.uangDiterima,
          kembalian: payment.kembalian,
        })),
      })

      const transaksi = await tx.transaksi.findUnique({
        where: { id },
        include: TRANSAKSI_INCLUDE,
      })

      return { type: 'OK' as const, transaksi, cash: paymentResult.cash }
    })

    if (result.type === 'CLOSED') {
      return NextResponse.json({ success: false, message: 'Buka kasir terlebih dahulu.' }, { status: 409 })
    }
    if (result.type === 'NOT_FOUND') {
      return NextResponse.json({ success: false, message: 'Order aktif tidak ditemukan.' }, { status: 404 })
    }
    if (result.type === 'EMPTY') {
      return NextResponse.json({ success: false, message: 'Order belum punya item pesanan.' }, { status: 422 })
    }
    if (result.type === 'PAYMENT_ERROR') {
      return NextResponse.json({ success: false, message: result.message }, { status: 422 })
    }
    if (result.type === 'LIMIT') {
      return NextResponse.json({ success: false, message: `Batas ${DAILY_TRANSACTION_LIMIT} transaksi per shift sudah tercapai.` }, { status: 409 })
    }
    if (result.type === 'CONFLICT') {
      return NextResponse.json({ success: false, message: 'Order ini baru saja dibayar oleh proses lain. Muat ulang halaman.' }, { status: 409 })
    }

    return NextResponse.json({
      success: true,
      data: result.transaksi,
      meta: { cash: result.cash },
    })
  } catch (error) {
    console.error('[POST /api/transaksi/[id]/bayar]', error)
    return NextResponse.json({ success: false, message: 'Gagal memproses pembayaran.' }, { status: 500 })
  }
}
