import { redirect } from 'next/navigation'
import { getSession } from '@/lib/session'
import { prisma } from '@/lib/prisma'
import { getKasirSessionState } from '@/lib/kasir-session'
import Navbar from '@/components/Navbar'
import AutoRefresh from '@/components/AutoRefresh'
import TransaksiClient from './TransaksiClient'
import { DEFAULT_BRANCH_KODE, DEFAULT_BRANCH_NAME } from '@/lib/branch-config'

export const metadata = {
  title: `Buat Transaksi — ${DEFAULT_BRANCH_NAME}`,
  description: 'Catat pesanan tamu, hitung total, dan cetak struk thermal 80mm.',
}

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default async function TransaksiPage() {
  const session = await getSession()
  if (!session) redirect('/login')
  
  const ownerWarung = session.role === 'OWNER'
    ? await prisma.warung.findUnique({ where: { kode: DEFAULT_BRANCH_KODE }, select: { id: true, nama: true, kode: true, alamat: true } })
    : null
  const warung = ownerWarung ?? (session.warungId
    ? await prisma.warung.findUnique({ where: { id: session.warungId }, select: { id: true, nama: true, kode: true, alamat: true } })
    : null)

  if (!warung) redirect('/login')

  const activeSession = {
    ...session,
    warungId: warung.id,
    warungNama: warung.nama,
    warungKode: warung.kode,
    warungAlamat: warung.alamat,
  }

  const kasirState = await getKasirSessionState(prisma, warung.id, activeSession.id)

  const [menus, warungMenus, activeOrders, completedTransactions] = await Promise.all([
    prisma.menu.findMany({
      where: { warungId: activeSession.warungId, isAktif: true },
      include: { category: { select: { id: true, nama: true } } },
      orderBy: [{ category: { nama: 'asc' } }, { nama: 'asc' }],
    }),
    prisma.warungMenu.findMany({
      where: { warungId: activeSession.warungId },
      select: { menuId: true, harga: true },
    }),
    prisma.transaksi.findMany({
      where: {
        warungId: activeSession.warungId,
        shiftId: kasirState.shift?.id ?? '__no_open_shift__',
        status: 'OPEN',
      },
      select: {
        id: true,
        nomorMeja: true,
        total: true,
        metodePembayaran: true,
        tanggal: true,
        createdAt: true,
        updatedAt: true,
        items: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, namaMenu: true, hargaSatuan: true, diskonSatuan: true, catatan: true, qty: true, subtotal: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.transaksi.findMany({
      where: {
        warungId: activeSession.warungId,
        shiftId: kasirState.shift?.id ?? '__no_open_shift__',
        status: 'SELESAI',
      },
      select: {
        id: true,
        nomorMeja: true,
        total: true,
        metodePembayaran: true,
        createdAt: true,
        pembayaran: { select: { metode: true, jumlah: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
  ])

  const warungHargaMap = new Map(warungMenus.map((wm) => [wm.menuId, wm.harga]))

  const serializedMenus = menus.map((m) => ({
    id: m.id,
    nama: m.nama,
    harga: warungHargaMap.get(m.id) ?? m.harga,
    isAktif: m.isAktif,
    categoryId: m.categoryId,
    category: m.category,
  }))

  const serializedActiveOrders = (kasirState.shift ? activeOrders : []).map((order) => ({
    id: order.id,
    nomorMeja: order.nomorMeja,
    total: order.total,
    metodePembayaran: order.metodePembayaran,
    tanggal: order.tanggal.toISOString(),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    minutesOpen: 0,
    items: order.items.map((item) => ({
      id: item.id,
      namaMenu: item.namaMenu,
      hargaSatuan: item.hargaSatuan,
      diskonSatuan: item.diskonSatuan,
      catatan: item.catatan,
      qty: item.qty,
      subtotal: item.subtotal,
    })),
  }))

  const serializedCompletedTransactions = (kasirState.shift ? completedTransactions : []).map((transaction) => ({
    id: transaction.id,
    nomorMeja: transaction.nomorMeja,
    total: transaction.total,
    metodePembayaran: transaction.metodePembayaran,
    createdAt: transaction.createdAt.toISOString(),
    pembayaran: transaction.pembayaran.map((payment) => ({ metode: payment.metode, jumlah: payment.jumlah })),
  }))

  return (
    <div className="app-container">
      <Navbar session={activeSession} activePage="transaksi" />
      <div className="content-area">
        <AutoRefresh intervalMs={15000} />
        <TransaksiClient
          session={activeSession}
          menus={serializedMenus}
          initialActiveOrders={serializedActiveOrders}
          initialCompletedTransactions={serializedCompletedTransactions}
          isKasirClosed={!kasirState.shift}
          isShiftOvertime={kasirState.overtime}
        />
      </div>
    </div>
  )
}
