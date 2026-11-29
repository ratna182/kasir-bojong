'use client'

import { useEffect, useRef, useState } from 'react'
import { Printer, X } from 'lucide-react'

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
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const wasOpenRef = useRef(false)

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true
      closeButtonRef.current?.focus()
    } else if (wasOpenRef.current) {
      triggerRef.current?.focus()
    }
  }, [open])

  useEffect(() => {
    if (!open) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (!reprintingId) setOpen(false)
        return
      }

      if (event.key !== 'Tab') return
      if (event.ctrlKey || event.altKey || event.metaKey) return

      const dialog = dialogRef.current
      if (!dialog) return

      const focusableElements = dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      if (focusableElements.length === 0) return

      const firstFocusableElement = focusableElements[0]
      const lastFocusableElement = focusableElements[focusableElements.length - 1]

      if (!dialog.contains(document.activeElement)) {
        event.preventDefault()
        const focusTarget = event.shiftKey ? lastFocusableElement : firstFocusableElement
        focusTarget.focus()
      } else if (event.shiftKey && document.activeElement === firstFocusableElement) {
        event.preventDefault()
        lastFocusableElement.focus()
      } else if (!event.shiftKey && document.activeElement === lastFocusableElement) {
        event.preventDefault()
        firstFocusableElement.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, reprintingId])

  return (
    <>
      <div className="card no-print" style={{ padding: '1rem', marginBottom: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
            <Printer size={16} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>CETAK ULANG STRUK</div>
              <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>Transaksi selesai pada shift berjalan</div>
            </div>
          </div>
          <button
            type="button"
            ref={triggerRef}
            onClick={() => setOpen(true)}
            className="btn btn-ghost btn-sm"
            style={{ minHeight: '40px', fontSize: '0.75rem', flexShrink: 0 }}
          >
            Lihat Daftar ({transactions.length})
          </button>
        </div>
      </div>

      {open && (
        <div
          className="modal-overlay no-print"
          role="presentation"
          onClick={() => { if (!reprintingId) setOpen(false) }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Daftar struk shift berjalan"
            onClick={(event) => event.stopPropagation()}
            className="modal"
            style={{ maxHeight: '80vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.75rem', padding: '1rem 1.25rem', borderBottom: '1px solid var(--color-border)' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '1rem' }}>CETAK ULANG STRUK</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>Transaksi selesai pada shift berjalan</div>
              </div>
              <button
                type="button"
                ref={closeButtonRef}
                aria-label="Tutup"
                onClick={() => { if (!reprintingId) setOpen(false) }}
                className="btn btn-ghost btn-sm"
                style={{ minWidth: '40px', minHeight: '40px', padding: '8px' }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ padding: '1rem 1.25rem', overflowY: 'auto' }}>
              {transactions.length === 0 ? (
                <p className="text-secondary" style={{ margin: 0, fontSize: '0.875rem' }}>Belum ada transaksi selesai pada shift ini.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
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
                        onClick={() => { onReprint(transaction); setOpen(false) }}
                        disabled={Boolean(reprintingId)}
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
          </div>
        </div>
      )}
    </>
  )
}
