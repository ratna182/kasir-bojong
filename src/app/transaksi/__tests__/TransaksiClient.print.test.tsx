import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import TransaksiClient from '../TransaksiClient'

const printerMock = vi.hoisted(() => ({
  printReceipt: vi.fn(
    async (): Promise<{ ok: boolean; status: 'printed' | 'error'; error: string | null; attempts: number }> => ({
      ok: true,
      status: 'printed',
      error: null,
      attempts: 1,
    }),
  ),
  print: vi.fn(async () => true),
  autoReconnect: vi.fn(async () => true),
  forceReconnect: vi.fn(async () => true),
  onStatusChange: vi.fn(() => () => {}),
}))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@/lib/printer', () => ({ printer: printerMock }))
vi.mock('@/lib/printer/storage', () => ({ loadPrinterConfig: () => null }))
vi.mock('@/lib/printer/receipt-encoder', () => ({
  encodeReceipt: vi.fn(async () => new Uint8Array([0x1b, 0x40])),
}))
vi.mock('@/components/PaymentFields', () => ({
  default: () => <div data-testid="payment-fields" />,
  usePaymentForm: () => ({
    mode: 'TRANSFER',
    setMode: vi.fn(),
    cash: '',
    setCash: vi.fn(),
    transfer: '',
    setTransfer: vi.fn(),
    cashReceived: '',
    setCashReceived: vi.fn(),
    payments: [{ metode: 'TRANSFER', jumlah: 25000 }],
    error: null,
    cashMeta: null,
    reset: vi.fn(),
  }),
}))
vi.mock('@/components/Receipt', () => ({ default: () => <div data-testid="receipt" /> }))
vi.mock('@/components/NotaPreview', () => ({ default: () => <div /> }))
vi.mock('@/components/RupiahInput', () => ({ default: () => <input /> }))
vi.mock('@/components/PrinterSetup', () => ({ default: () => <div /> }))
vi.mock('@/components/PrinterStatus', () => ({ default: () => <div /> }))
vi.mock('@/components/ReprintShiftStruk', () => ({ default: () => <div /> }))

const activeOrder = {
  id: 'order-1',
  nomorMeja: 'Meja 1',
  total: 25000,
  tanggal: '2026-11-29',
  createdAt: '2026-11-29T10:00:00.000Z',
  updatedAt: '2026-11-29T10:00:00.000Z',
  minutesOpen: 2,
  items: [{
    id: 'item-1',
    namaMenu: 'Nasi Goreng',
    hargaSatuan: 25000,
    qty: 1,
    subtotal: 25000,
  }],
}

function jsonResponse(data: unknown): Response {
  return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

beforeEach(() => {
  printerMock.printReceipt.mockClear()
  printerMock.printReceipt.mockResolvedValue({ ok: true, status: 'printed', error: null, attempts: 1 })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('TransaksiClient saved-order payment', () => {
  it('prints the receipt when the button says Konfirmasi & Cetak', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/transaksi/open')) return jsonResponse({ success: true, data: [] })
      if (url.endsWith('/bayar')) {
        return jsonResponse({
          success: true,
          data: {
            ...activeOrder,
            metodePembayaran: 'TRANSFER',
            pembayaran: [{ metode: 'TRANSFER', jumlah: 25000 }],
          },
        })
      }
      throw new Error(`Unexpected fetch: ${url}`)
    }))

    render(
      <TransaksiClient
        session={{ warungNama: 'Seafood Vian Jaya 08', warungKode: 'PINANG-1', warungAlamat: 'Jl. Raya', namaLengkap: 'Kasir', username: 'kasirpinang', role: 'KASIR' }}
        menus={[]}
        initialActiveOrders={[activeOrder]}
        initialCompletedTransactions={[]}
        isKasirClosed={false}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /Meja 1 · 1 item/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Konfirmasi & Cetak' }))

    await waitFor(() => expect(printerMock.printReceipt).toHaveBeenCalledTimes(1))
    expect(screen.getByText(/Pembayaran berhasil dan struk terkirim ke printer/)).toBeInTheDocument()
  })

  it('keeps the printer error detail when auto-print fails after payment', async () => {
    printerMock.printReceipt.mockResolvedValue({
      ok: false,
      status: 'error',
      error: 'spp-write-failed',
      attempts: 3,
    })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/api/transaksi/open')) return jsonResponse({ success: true, data: [] })
      if (url.endsWith('/bayar')) {
        return jsonResponse({
          success: true,
          data: {
            ...activeOrder,
            metodePembayaran: 'TRANSFER',
            pembayaran: [{ metode: 'TRANSFER', jumlah: 25000 }],
          },
        })
      }
      throw new Error(`Unexpected fetch: ${url}`)
    }))

    render(
      <TransaksiClient
        session={{ warungNama: 'Seafood Vian Jaya 08', warungKode: 'PINANG-1', warungAlamat: 'Jl. Raya', namaLengkap: 'Kasir', username: 'kasirpinang', role: 'KASIR' }}
        menus={[]}
        initialActiveOrders={[activeOrder]}
        initialCompletedTransactions={[]}
        isKasirClosed={false}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /Meja 1 · 1 item/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Konfirmasi & Cetak' }))

    await waitFor(() => expect(screen.getAllByText(/spp-write-failed/).length).toBeGreaterThan(0))
  })
})
