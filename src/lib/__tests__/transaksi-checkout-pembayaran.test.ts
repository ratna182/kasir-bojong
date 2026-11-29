import { describe, expect, it } from 'vitest'
import {
  buildSplitPembayaran,
  parsePembayaranInput,
  validatePembayaran,
} from '../transaksi-checkout'

describe('parsePembayaranInput', () => {
  it('menerima split 50rb cash dan 50rb transfer', () => {
    const result = parsePembayaranInput([
      { metode: 'CASH', jumlah: 50000, uangDiterima: 50000 },
      { metode: 'TRANSFER', jumlah: 50000 },
    ])

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.payments).toEqual([
      { metode: 'CASH', jumlah: 50000, uangDiterima: 50000 },
      { metode: 'TRANSFER', jumlah: 50000 },
    ])
  })

  it('menolak metode pembayaran yang dobel', () => {
    const result = parsePembayaranInput([
      { metode: 'CASH', jumlah: 50000, uangDiterima: 50000 },
      { metode: 'CASH', jumlah: 50000, uangDiterima: 50000 },
    ])

    expect(result).toEqual({ ok: false, message: 'Metode pembayaran tidak boleh dobel.' })
  })

  it('mengharuskan uang diterima untuk bagian cash', () => {
    const result = parsePembayaranInput([
      { metode: 'CASH', jumlah: 50000 },
      { metode: 'TRANSFER', jumlah: 50000 },
    ])

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.message).toContain('Uang diterima')
  })
})

describe('validatePembayaran', () => {
  it('menandai split sebagai SPLIT dan menyimpan kembalian cash', () => {
    const result = validatePembayaran([
      { metode: 'CASH', jumlah: 50000, uangDiterima: 60000 },
      { metode: 'TRANSFER', jumlah: 50000 },
    ], 100000)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.metodePembayaran).toBe('SPLIT')
    expect(result.cash).toEqual({
      uangDiterima: 60000,
      kembalian: 10000,
      message: 'Kembalian Rp 10.000',
    })
  })

  it('menolak pembayaran yang kurang dari total transaksi', () => {
    const result = validatePembayaran([
      { metode: 'CASH', jumlah: 40000, uangDiterima: 40000 },
      { metode: 'TRANSFER', jumlah: 50000 },
    ], 100000)

    expect(result).toEqual({ ok: false, message: 'Pembayaran kurang Rp 10.000.' })
  })
})

describe('buildSplitPembayaran', () => {
  it('membagi total 100rb menjadi 50rb cash dan 50rb transfer', () => {
    const result = buildSplitPembayaran(100000, 50000, 50000)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.metodePembayaran).toBe('SPLIT')
    expect(result.payments).toEqual([
      { metode: 'CASH', jumlah: 50000, uangDiterima: 50000, kembalian: 0 },
      { metode: 'TRANSFER', jumlah: 50000 },
    ])
  })

  it('menolak nominal cash yang melebihi total', () => {
    const result = buildSplitPembayaran(100000, 120000, 120000)

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.message).toBe('Total pembayaran melebihi total transaksi.')
  })
})
