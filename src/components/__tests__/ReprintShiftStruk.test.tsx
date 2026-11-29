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
  it('menampilkan kartu ringkas tanpa daftar transaksi', () => {
    render(<ReprintShiftStruk transactions={[]} reprintingId={null} onReprint={vi.fn()} />)

    expect(screen.getByText('CETAK ULANG STRUK')).toBeTruthy()
    expect(screen.getByText('Transaksi selesai pada shift berjalan')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Lihat Daftar/ })).toBeTruthy()
    expect(screen.queryByText('Belum ada transaksi selesai pada shift ini.')).toBeNull()
  })

  it('membuka jendela mengambang, memulihkan fokus, dan bisa dibuka lagi', () => {
    render(<ReprintShiftStruk transactions={[]} reprintingId={null} onReprint={vi.fn()} />)

    const trigger = screen.getByRole('button', { name: /Lihat Daftar/ })
    fireEvent.click(trigger)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText('Belum ada transaksi selesai pada shift ini.')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Tutup' }))

    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)

    fireEvent.click(trigger)
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('menutup jendela setelah memanggil onReprint', () => {
    const onReprint = vi.fn()
    render(<ReprintShiftStruk transactions={[TX]} reprintingId={null} onReprint={onReprint} />)

    fireEvent.click(screen.getByRole('button', { name: /Lihat Daftar/ }))
    expect(screen.getByText(/SPLIT/)).toBeTruthy()
    expect(screen.getByText(/Rp 100\.000/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Cetak Ulang' }))
    expect(onReprint).toHaveBeenCalledWith(TX)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('menutup jendela dengan Escape saat tidak ada cetak ulang yang berjalan', () => {
    render(<ReprintShiftStruk transactions={[TX]} reprintingId={null} onReprint={vi.fn()} />)

    const trigger = screen.getByRole('button', { name: /Lihat Daftar/ })
    fireEvent.click(trigger)
    fireEvent.keyDown(document, { key: 'Escape' })

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('menutup jendela saat backdrop diklik', () => {
    render(<ReprintShiftStruk transactions={[]} reprintingId={null} onReprint={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: /Lihat Daftar/ }))
    fireEvent.click(screen.getByRole('presentation'))

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('menonaktifkan tombol dan menjaga jendela saat transaksi sedang dicetak ulang', () => {
    const onReprint = vi.fn()
    render(<ReprintShiftStruk transactions={[TX]} reprintingId={TX.id} onReprint={onReprint} />)

    fireEvent.click(screen.getByRole('button', { name: /Lihat Daftar/ }))
    const reprintButton = screen.getByRole('button', { name: '...' }) as HTMLButtonElement
    expect(reprintButton.disabled).toBe(true)

    fireEvent.click(reprintButton)
    expect(onReprint).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }))
    expect(screen.getByRole('dialog')).toBeTruthy()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeTruthy()

    fireEvent.click(screen.getByRole('presentation'))
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('menonaktifkan semua tombol cetak ulang saat salah satu transaksi sedang dicetak ulang', () => {
    const secondTransaction = { ...TX, id: 'tx-2', nomorMeja: 'A1' }
    render(<ReprintShiftStruk transactions={[TX, secondTransaction]} reprintingId={TX.id} onReprint={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: /Lihat Daftar/ }))

    const reprintButtons = screen.getAllByRole('button', { name: /Cetak Ulang|\.\.\./ }) as HTMLButtonElement[]
    expect(reprintButtons).toHaveLength(2)
    expect(reprintButtons.every((button) => button.disabled)).toBe(true)
    expect(screen.getByRole('button', { name: '...' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cetak Ulang' })).toBeTruthy()
  })

  it('menampilkan label metode dari pembayaran yang tersimpan', () => {
    const transferOnly = { ...TX, metodePembayaran: 'TRANSFER', pembayaran: [{ metode: 'TRANSFER', jumlah: 100000 }] }
    render(<ReprintShiftStruk transactions={[transferOnly]} reprintingId={null} onReprint={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: /Lihat Daftar/ }))
    expect(screen.getByText(/TRANSFER/)).toBeTruthy()
  })
})
