import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import ReprintShiftStruk, { type CompletedShiftTransaction } from '../ReprintShiftStruk'

const TX: CompletedShiftTransaction = {
  id: 'tx-1',
  nomorMeja: 'Bungkus',
  total: 100000,
  metodePembayaran: 'SPLIT',
  createdAt: '2026-11-29T08:15:00.000Z',
  pembayaran: [
    { metode: 'CASH', jumlah: 50000 },
    { metode: 'TRANSFER', jumlah: 50000 },
  ],
}

describe('ReprintShiftStruk', () => {
  it('menampilkan judul dan subjudul fitur', () => {
    render(<ReprintShiftStruk transactions={[]} reprintingId={null} onReprint={vi.fn()} />)

    expect(screen.getByText('CETAK ULANG STRUK')).toBeTruthy()
    expect(screen.getByText('Transaksi selesai pada shift berjalan')).toBeTruthy()
    expect(screen.getByText('Belum ada transaksi selesai pada shift ini.')).toBeTruthy()
  })

  it('menampilkan transaksi split dan memanggil onReprint', () => {
    const onReprint = vi.fn()
    render(<ReprintShiftStruk transactions={[TX]} reprintingId={null} onReprint={onReprint} />)

    expect(screen.getByText(/SPLIT/)).toBeTruthy()
    expect(screen.getByText(/Rp 100\.000/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Cetak Ulang' }))
    expect(onReprint).toHaveBeenCalledWith(TX)
  })

  it('menonaktifkan tombol saat transaksi sedang dicetak ulang', () => {
    render(<ReprintShiftStruk transactions={[TX]} reprintingId={TX.id} onReprint={vi.fn()} />)

    expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true)
  })

  it('menampilkan label metode dari pembayaran yang tersimpan', () => {
    const transferOnly = { ...TX, metodePembayaran: 'TRANSFER', pembayaran: [{ metode: 'TRANSFER', jumlah: 100000 }] }
    render(<ReprintShiftStruk transactions={[transferOnly]} reprintingId={null} onReprint={vi.fn()} />)

    expect(screen.getByText(/TRANSFER/)).toBeTruthy()
  })
})
