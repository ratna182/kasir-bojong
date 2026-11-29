'use client'

import { Printer } from 'lucide-react'

export interface CompletedShiftTransaction {
  id: string
  nomorMeja: string
  total: number
  metodePembayaran: string | null
  createdAt: string
  pembayaran?: Array<{ metode: string; jumlah: number }>
}

interface ReprintShiftStrukProps {
  transactions: CompletedShiftTransaction[]
  reprintingId: string | null
  onReprint: (transaction: CompletedShiftTransaction) => void
}

function methodLabel(transaction: CompletedShiftTransaction) {
  const methods = [...new Set((transaction.pembayaran ?? []).map((payment) => payment.metode))]
  if (methods.length > 1) return 'SPLIT'
  return methods[0] ?? transaction.metodePembayaran ?? 'CASH'
}

export default function ReprintShiftStruk({ transactions, reprintingId, onReprint }: ReprintShiftStrukProps) {
  return (
    <div className="card no-print" style={{ padding: '1rem', marginBottom: '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: transactions.length ? '0.75rem' : 0 }}>
        <Printer size={16} />
        <div>
          <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>CETAK ULANG STRUK</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>Transaksi selesai pada shift berjalan</div>
        </div>
      </div>

      {transactions.length === 0 ? (
        <p className="text-secondary" style={{ margin: 0, fontSize: '0.875rem' }}>Belum ada transaksi selesai pada shift ini.</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: '220px', overflowY: 'auto' }}>
          {transactions.map((transaction) => (
            <div
              key={transaction.id}
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', borderTop: '1px dashed var(--color-border)', paddingTop: '0.4rem', fontSize: '0.8rem' }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>
                  {transaction.nomorMeja} · {new Date(transaction.createdAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                </div>
                <div style={{ color: 'var(--color-text-secondary)' }}>
                  {methodLabel(transaction)} · Rp {transaction.total.toLocaleString('id-ID')}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onReprint(transaction)}
                disabled={reprintingId === transaction.id}
                className="btn btn-ghost btn-sm"
                style={{ minHeight: '40px', fontSize: '0.75rem', flexShrink: 0 }}
              >
                {reprintingId === transaction.id ? '...' : 'Cetak Ulang'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
