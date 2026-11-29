import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { forbidden, getAuthContext, isOwner, requireKasirAccess, requireRole } from '@/lib/auth'
import { apiRateLimiter } from '@/lib/rate-limiter'

// GET /api/transaksi/[id] — detail transaksi selesai untuk cetak ulang struk.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = getAuthContext(request)
    const authError = await requireKasirAccess(context)
    if (authError) return authError

    const { id } = await params
    const rateLimitKey = `reprint:${context!.user.id}:${id}`
    const { allowed } = apiRateLimiter.check(rateLimitKey)
    if (!allowed) {
      return NextResponse.json(
        { success: false, message: 'Terlalu banyak request. Coba lagi sebentar.' },
        { status: 429 }
      )
    }

    const transaksi = await prisma.transaksi.findUnique({
      where: { id },
      include: {
        items: { orderBy: { createdAt: 'asc' } },
        pembayaran: true,
        kasir: { select: { namaLengkap: true, username: true } },
        warung: { select: { nama: true, alamat: true } },
      },
    })

    if (!transaksi || transaksi.status !== 'SELESAI') {
      return NextResponse.json(
        { success: false, message: 'Transaksi selesai tidak ditemukan.' },
        { status: 404 }
      )
    }

    if (!isOwner(context) && transaksi.warungId !== context!.warungId) {
      return forbidden('Tidak punya akses ke transaksi ini')
    }

    return NextResponse.json({
      success: true,
      data: {
        id: transaksi.id,
        nomorMeja: transaksi.nomorMeja,
        total: transaksi.total,
        metodePembayaran: transaksi.metodePembayaran,
        createdAt: transaksi.createdAt.toISOString(),
        items: transaksi.items,
        pembayaran: transaksi.pembayaran,
        kasirNama: transaksi.kasir?.namaLengkap || transaksi.kasir?.username || '-',
        warungNama: transaksi.warung.nama,
        warungAlamat: transaksi.warung.alamat,
      },
    })
  } catch (error) {
    console.error('[GET /api/transaksi/[id]]', error)
    return NextResponse.json({ success: false, message: 'Gagal mengambil detail transaksi.' }, { status: 500 })
  }
}

// DELETE /api/transaksi/[id] — hapus pesanan OPEN (owner only)
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const context = getAuthContext(request)
    const authError = requireRole(context, 'OWNER')
    if (authError) return authError

    const { id } = await params

    const transaksi = await prisma.transaksi.findFirst({
      where: { id, status: 'OPEN' },
    })

    if (!transaksi) {
      return NextResponse.json({ success: false, message: 'Pesanan aktif tidak ditemukan atau sudah dibayar.' }, { status: 404 })
    }

    // Hapus items dulu, lalu transaksi
    await prisma.$transaction([
      prisma.transaksiItem.deleteMany({ where: { transaksiId: id } }),
      prisma.transaksi.delete({ where: { id } }),
    ])

    return NextResponse.json({ success: true, message: 'Pesanan berhasil dihapus.' })
  } catch (error) {
    console.error('[DELETE /api/transaksi/[id]]', error)
    return NextResponse.json({ success: false, message: 'Gagal menghapus pesanan.' }, { status: 500 })
  }
}
