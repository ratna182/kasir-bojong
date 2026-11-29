'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Banknote, CreditCard } from 'lucide-react'
import RupiahInput from '@/components/RupiahInput'
import { generateQuickAmounts, hitungKembalian } from '@/lib/payment/cash'
import { isRupiahAmount } from '@/lib/rupiah'
import type { PembayaranInput } from '@/lib/transaksi-checkout'

export type PaymentMode = 'CASH' | 'TRANSFER' | 'SPLIT'

export interface PaymentForm {
  mode: PaymentMode
  setMode: (mode: PaymentMode) => void
  cash: number | ''
  setCash: (value: number | '') => void
  transfer: number | ''
  setTransfer: (value: number | '') => void
  cashReceived: number | ''
  setCashReceived: (value: number | '') => void
  payments: PembayaranInput[] | null
  error: string | null
  cashMeta: { uangDiterima: number; kembalian: number } | null
  reset: () => void
}

interface PaymentComputation {
  payments: PembayaranInput[] | null
  error: string | null
  cashMeta: { uangDiterima: number; kembalian: number } | null
}

function computePayments(
  mode: PaymentMode,
  total: number,
  cash: number | '',
  transfer: number | '',
  cashReceived: number | '',
): PaymentComputation {
  if (total < 1) return { payments: null, error: null, cashMeta: null }

  if (mode === 'TRANSFER') {
    return { payments: [{ metode: 'TRANSFER', jumlah: total }], error: null, cashMeta: null }
  }

  if (mode === 'CASH') {
    if (cashReceived === '') return { payments: null, error: null, cashMeta: null }
    const change = hitungKembalian(cashReceived, total)
    if (!change.isValid) return { payments: null, error: change.message, cashMeta: null }
    return {
      payments: [{ metode: 'CASH', jumlah: total, uangDiterima: cashReceived }],
      error: null,
      cashMeta: { uangDiterima: cashReceived, kembalian: change.kembalian },
    }
  }

  if (cash === '' || transfer === '') {
    return { payments: null, error: null, cashMeta: null }
  }
  if (!isRupiahAmount(cash) || !isRupiahAmount(transfer) || cash < 1 || transfer < 1) {
    return { payments: null, error: 'Porsi cash dan transfer harus lebih dari nol.', cashMeta: null }
  }

  const selisih = total - cash - transfer
  if (selisih !== 0) {
    return {
      payments: null,
      error: selisih > 0
        ? `Porsi pembayaran kurang Rp ${selisih.toLocaleString('id-ID')}.`
        : `Porsi pembayaran lebih Rp ${Math.abs(selisih).toLocaleString('id-ID')}.`,
      cashMeta: null,
    }
  }

  if (cashReceived === '') return { payments: null, error: null, cashMeta: null }
  const change = hitungKembalian(cashReceived, cash)
  if (!change.isValid) return { payments: null, error: change.message, cashMeta: null }

  return {
    payments: [
      { metode: 'CASH', jumlah: cash, uangDiterima: cashReceived },
      { metode: 'TRANSFER', jumlah: transfer },
    ],
    error: null,
    cashMeta: { uangDiterima: cashReceived, kembalian: change.kembalian },
  }
}

export function usePaymentForm(total: number): PaymentForm {
  const [mode, setModeState] = useState<PaymentMode>('CASH')
  const [cash, setCashState] = useState<number | ''>('')
  const [transfer, setTransferState] = useState<number | ''>('')
  const [cashReceived, setCashReceivedState] = useState<number | ''>('')

  const reset = useCallback(() => {
    setModeState('CASH')
    setCashState('')
    setTransferState('')
    setCashReceivedState('')
  }, [])

  useEffect(() => {
    reset()
  }, [total, reset])

  const setMode = useCallback((next: PaymentMode) => {
    setModeState(next)
    if (next === 'SPLIT') {
      const cashPortion = Math.ceil(total / 2)
      setCashState(cashPortion)
      setTransferState(Math.max(0, total - cashPortion))
      setCashReceivedState(cashPortion)
      return
    }
    setCashReceivedState('')
  }, [total])

  const setCash = useCallback((value: number | '') => {
    setCashState(value)
    setCashReceivedState((previous) => (previous === cash ? value : previous))
  }, [cash])

  const computation = useMemo(
    () => computePayments(mode, total, cash, transfer, cashReceived),
    [mode, total, cash, transfer, cashReceived],
  )

  return {
    mode,
    setMode,
    cash,
    setCash,
    transfer,
    setTransfer: setTransferState,
    cashReceived,
    setCashReceived: setCashReceivedState,
    payments: computation.payments,
    error: computation.error,
    cashMeta: computation.cashMeta,
    reset,
  }
}

interface PaymentFieldsProps {
  form: PaymentForm
  total: number
  disabled?: boolean
  idPrefix: string
  allowSplit?: boolean
}

export default function PaymentFields({ form, total, disabled, idPrefix, allowSplit = true }: PaymentFieldsProps) {
  const cashPortion = form.mode === 'CASH' ? total : typeof form.cash === 'number' ? form.cash : 0
  const quickAmounts = useMemo(() => generateQuickAmounts(cashPortion), [cashPortion])
  const modes: PaymentMode[] = allowSplit ? ['CASH', 'TRANSFER', 'SPLIT'] : ['CASH', 'TRANSFER']

  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${modes.length}, minmax(0, 1fr))`, gap: '0.5rem', marginBottom: '1rem' }}>
        {modes.map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => form.setMode(mode)}
            disabled={disabled}
            className={`btn ${form.mode === mode ? 'btn-primary' : 'btn-ghost'}`}
            style={{ minHeight: '48px', justifyContent: 'center', padding: '0.5rem' }}
          >
            {mode === 'CASH' && <Banknote size={16} />}
            {mode === 'TRANSFER' && <CreditCard size={16} />}
            {mode}
          </button>
        ))}
      </div>

      {form.mode === 'SPLIT' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.5rem', marginBottom: '1rem' }}>
          <div>
            <label htmlFor={`${idPrefix}-cash`} style={{ display: 'block', fontSize: '0.8rem', color: 'var(--color-text-secondary)', marginBottom: '0.5rem' }}>
              Porsi Cash
            </label>
            <RupiahInput
              id={`${idPrefix}-cash`}
              value={form.cash}
              onValueChange={form.setCash}
              className="form-input"
              ariaLabel="Porsi cash"
              disabled={disabled}
              style={{ fontSize: '1.1rem', padding: '0.65rem', width: '100%', fontWeight: 700, minHeight: '48px' }}
            />
          </div>
          <div>
            <label htmlFor={`${idPrefix}-transfer`} style={{ display: 'block', fontSize: '0.8rem', color: 'var(--color-text-secondary)', marginBottom: '0.5rem' }}>
              Porsi Transfer
            </label>
            <RupiahInput
              id={`${idPrefix}-transfer`}
              value={form.transfer}
              onValueChange={form.setTransfer}
              className="form-input"
              ariaLabel="Porsi transfer"
              disabled={disabled}
              style={{ fontSize: '1.1rem', padding: '0.65rem', width: '100%', fontWeight: 700, minHeight: '48px' }}
            />
          </div>
          <p className="text-secondary" style={{ gridColumn: '1 / -1', margin: 0, fontSize: '0.75rem' }}>
            Sisa: Rp {Math.max(0, total - Number(form.cash || 0) - Number(form.transfer || 0)).toLocaleString('id-ID')}
          </p>
        </div>
      )}

      {(form.mode === 'CASH' || (form.mode === 'SPLIT' && cashPortion > 0)) && (
        <div style={{ marginBottom: '1rem' }}>
          <label htmlFor={`${idPrefix}-uang`} style={{ display: 'block', fontSize: '0.8rem', color: 'var(--color-text-secondary)', marginBottom: '0.5rem' }}>
            Uang Diterima
          </label>
          <RupiahInput
            id={`${idPrefix}-uang`}
            placeholder="Masukkan jumlah uang"
            value={form.cashReceived}
            onValueChange={form.setCashReceived}
            className="form-input"
            ariaLabel="Uang diterima"
            disabled={disabled}
            style={{ fontSize: '1.25rem', padding: '0.75rem', width: '100%', fontWeight: 700, minHeight: '48px' }}
          />
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem', flexWrap: 'wrap' }}>
            {quickAmounts.map((amount) => (
              <button
                key={amount}
                type="button"
                onClick={() => form.setCashReceived(amount)}
                disabled={disabled}
                className={`btn btn-sm ${form.cashReceived === amount ? 'btn-primary' : 'btn-ghost'}`}
                style={{ minHeight: '40px', fontSize: '0.8rem', padding: '0.4rem 0.75rem' }}
              >
                {amount === cashPortion ? 'Uang Pas' : `Rp ${amount.toLocaleString('id-ID')}`}
              </button>
            ))}
          </div>
          {form.cashMeta && (
            <div style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--color-success)', marginTop: '0.75rem', textAlign: 'center' }}>
              {form.cashMeta.kembalian > 0
                ? `Kembalian Rp ${form.cashMeta.kembalian.toLocaleString('id-ID')}`
                : 'Uang Pas'}
            </div>
          )}
        </div>
      )}

      {form.error && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem', fontSize: '0.85rem' }}>
          {form.error}
        </div>
      )}
    </div>
  )
}
