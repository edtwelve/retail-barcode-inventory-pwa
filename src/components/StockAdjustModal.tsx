import { useEffect, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Loader2,
  Minus,
  Package,
  Plus,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import type { MovementType, VariantWithProduct } from '../types/database'

type AdjustableMovementType = Exclude<MovementType, 'venta'>
type AdjustDirection = 'add' | 'subtract'

interface MovementOption {
  value: AdjustableMovementType
  label: string
  description: string
  placeholder: string
}

const MOVEMENT_OPTIONS: readonly MovementOption[] = [
  {
    value: 'entrada',
    label: 'Entrada',
    description: 'Suma unidades por compra o reposición de inventario.',
    placeholder: 'Ej: Ingreso de mercancía proveedor',
  },
  {
    value: 'devolucion',
    label: 'Devolución',
    description: 'Suma unidades que regresan al inventario por cambio o devolución.',
    placeholder: 'Ej: Cambio de talla de cliente',
  },
  {
    value: 'reserva',
    label: 'Reserva',
    description: 'Resta unidades apartadas del stock disponible para venta.',
    placeholder: 'Ej: Apartado cliente Juan Pérez',
  },
  {
    value: 'ajuste',
    label: 'Ajuste',
    description: 'Permite sumar o restar unidades por conteo físico o corrección.',
    placeholder: 'Ej: Diferencia en conteo físico de bodega',
  },
]

function parsePositiveInt(raw: string): number | null {
  const digits = raw.replace(/[.\s,]/g, '').trim()
  if (!digits || !/^\d+$/.test(digits)) {
    return null
  }
  const parsed = Number.parseInt(digits, 10)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

function formatVariantSpecs(variant: VariantWithProduct): string {
  const parts: string[] = []
  if (variant.option1_value?.trim()) {
    parts.push(`Talla ${variant.option1_value.trim()}`)
  }
  if (variant.option2_value?.trim()) {
    parts.push(variant.option2_value.trim())
  }
  return parts.join(' · ')
}

export interface StockAdjustModalProps {
  variant: VariantWithProduct
  defaultMovementType?: AdjustableMovementType
  onClose: () => void
  onAdjusted: (newStock: number) => void
}

export function StockAdjustModal({
  variant,
  defaultMovementType = 'entrada',
  onClose,
  onAdjusted,
}: StockAdjustModalProps) {
  const [movementType, setMovementType] =
    useState<AdjustableMovementType>(defaultMovementType)
  const [adjustDirection, setAdjustDirection] =
    useState<AdjustDirection>('add')
  const [qtyInput, setQtyInput] = useState('1')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose, submitting])

  const selectedOption =
    MOVEMENT_OPTIONS.find((option) => option.value === movementType) ??
    MOVEMENT_OPTIONS[0]

  const parsedQty = parsePositiveInt(qtyInput)
  const isSubtraction =
    movementType === 'reserva' ||
    (movementType === 'ajuste' && adjustDirection === 'subtract')

  const signedDelta =
    parsedQty === null ? 0 : isSubtraction ? -parsedQty : parsedQty
  const projectedStock = variant.stock_qty + signedDelta
  const wouldBeNegative = parsedQty !== null && projectedStock < 0
  const trimmedNote = note.trim()

  const canSubmit =
    !submitting &&
    parsedQty !== null &&
    signedDelta !== 0 &&
    !wouldBeNegative &&
    trimmedNote.length > 0

  const specs = formatVariantSpecs(variant)

  const stepQty = (delta: number) => {
    const current = parsedQty ?? 0
    const next = Math.max(1, current + delta)
    setQtyInput(String(next))
    setErrorMessage(null)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)

    if (parsedQty === null) {
      setErrorMessage('Ingresa una cantidad entera mayor a 0.')
      return
    }

    if (projectedStock < 0) {
      setErrorMessage(
        'El ajuste no se puede aplicar porque el stock resultante sería menor a 0.'
      )
      return
    }

    if (!trimmedNote) {
      setErrorMessage('La nota breve es obligatoria para auditoría del Kardex.')
      return
    }

    setSubmitting(true)

    try {
      const { error } = await supabase.rpc('admin_adjust_stock', {
        p_variant_id: variant.id,
        p_movement_type: movementType,
        p_quantity_delta: signedDelta,
        p_note: trimmedNote,
      })

      if (error) {
        setErrorMessage(
          error.message || 'No se pudo registrar el movimiento de stock.'
        )
        return
      }

      onAdjusted(projectedStock)
      onClose()
    } catch {
      setErrorMessage(
        'Error de conexión al registrar el movimiento. Intenta nuevamente.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-adjust-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs md:items-center md:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl ring-1 ring-[#E4E4E7] md:max-h-[90vh] md:rounded-3xl dark:bg-[#161619] dark:ring-[#27272A]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E4E4E7] px-4 py-3.5 dark:border-[#27272A]">
          <div>
            <h2
              id="stock-adjust-title"
              className="text-base font-bold text-[#111113] dark:text-[#F4F4F5]"
            >
              Ajustar stock
            </h2>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Movimiento registrado en Kardex (Admin)
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-zinc-600 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <form
          onSubmit={(event) => void handleSubmit(event)}
          noValidate
          className="flex-1 space-y-4 overflow-y-auto px-4 py-4"
        >
          {/* Product summary */}
          <div className="flex gap-3 rounded-2xl bg-[#F5F5F6] p-3 ring-1 ring-[#E4E4E7] dark:bg-[#0B0B0D] dark:ring-[#27272A]">
            <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-white ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]">
              {variant.image_url ? (
                <img
                  src={variant.image_url}
                  alt={variant.product.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-zinc-400 dark:text-zinc-500">
                  <Package className="h-6 w-6" aria-hidden="true" />
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-0.5">
              {variant.product.vendor && (
                <p className="truncate text-[10px] font-semibold uppercase tracking-wide text-[#B91C1C] dark:text-red-400">
                  {variant.product.vendor}
                </p>
              )}
              <p className="line-clamp-1 text-sm font-bold text-[#111113] dark:text-[#F4F4F5]">
                {variant.product.title}
              </p>
              {specs && (
                <p className="truncate text-xs text-zinc-600 dark:text-zinc-400">
                  {specs}
                </p>
              )}
              <p className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                {variant.barcode}
              </p>
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl bg-rose-50 px-3.5 py-3 text-xs text-rose-800 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:ring-rose-900/70"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400"
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Movement type pills */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]">
              Tipo de movimiento
            </p>
            <div
              role="radiogroup"
              aria-label="Tipo de movimiento"
              className="grid grid-cols-2 gap-2"
            >
              {MOVEMENT_OPTIONS.map((option) => {
                const selected = movementType === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={submitting}
                    onClick={() => {
                      setMovementType(option.value)
                      setErrorMessage(null)
                    }}
                    className={`min-h-11 rounded-xl border px-3 py-2 text-xs font-semibold transition-all ${
                      selected
                        ? 'border-[#B91C1C] bg-[#B91C1C] text-white shadow-xs dark:border-[#DC2626] dark:bg-[#DC2626]'
                        : 'border-[#E4E4E7] bg-white text-zinc-700 hover:bg-zinc-50 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {selectedOption.description}
            </p>
          </div>

          {/* Direction toggle when movementType === 'ajuste' */}
          {movementType === 'ajuste' && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]">
                Dirección del ajuste
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setAdjustDirection('add')
                    setErrorMessage(null)
                  }}
                  className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                    adjustDirection === 'add'
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-[#E4E4E7] bg-white text-zinc-700 hover:bg-zinc-50 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sumar (+)</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setAdjustDirection('subtract')
                    setErrorMessage(null)
                  }}
                  className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                    adjustDirection === 'subtract'
                      ? 'border-amber-600 bg-amber-600 text-white'
                      : 'border-[#E4E4E7] bg-white text-zinc-700 hover:bg-zinc-50 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Restar (-)</span>
                </button>
              </div>
            </div>
          )}

          {/* Quantity control */}
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#E4E4E7] bg-white p-3 dark:border-[#27272A] dark:bg-[#0B0B0D]">
            <div>
              <label
                htmlFor="stock-adjust-qty"
                className="block text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]"
              >
                Unidades
              </label>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isSubtraction ? 'Se descontarán del stock' : 'Se sumarán al stock'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={submitting || (parsedQty ?? 1) <= 1}
                onClick={() => stepQty(-1)}
                aria-label="Disminuir cantidad"
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] text-[#111113] transition-colors hover:bg-zinc-200 disabled:opacity-40 dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <input
                id="stock-adjust-qty"
                type="text"
                inputMode="numeric"
                value={qtyInput}
                disabled={submitting}
                onChange={(event) => {
                  setQtyInput(event.target.value)
                  setErrorMessage(null)
                }}
                className="h-11 w-16 rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] text-center text-sm font-bold text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24]"
              />
              <button
                type="button"
                disabled={submitting}
                onClick={() => stepQty(1)}
                aria-label="Aumentar cantidad"
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] text-[#111113] transition-colors hover:bg-zinc-200 disabled:opacity-40 dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Live stock preview */}
          <div
            className={`rounded-2xl p-3.5 ring-1 transition-colors ${
              wouldBeNegative
                ? 'bg-rose-50 ring-rose-200 dark:bg-rose-950/40 dark:ring-rose-900/70'
                : 'bg-[#F5F5F6] ring-[#E4E4E7] dark:bg-[#0B0B0D] dark:ring-[#27272A]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Vista previa de stock
              </span>
              {parsedQty !== null && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    signedDelta > 0
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200'
                  }`}
                >
                  {signedDelta > 0 ? `+${signedDelta}` : signedDelta}
                </span>
              )}
            </div>

            <div className="mt-2.5 flex items-center justify-center gap-3">
              <div className="flex-1 rounded-xl bg-white px-3 py-2 text-center ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]">
                <p className="text-[10px] font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                  Stock actual
                </p>
                <p className="mt-0.5 text-lg font-extrabold text-[#111113] dark:text-[#F4F4F5]">
                  {variant.stock_qty}
                </p>
              </div>

              <ArrowRight
                className="h-5 w-5 shrink-0 text-zinc-400 dark:text-zinc-500"
                aria-hidden="true"
              />

              <div
                className={`flex-1 rounded-xl px-3 py-2 text-center ring-1 ${
                  wouldBeNegative
                    ? 'bg-rose-100 text-rose-800 ring-rose-300 dark:bg-rose-950/80 dark:text-rose-200 dark:ring-rose-800'
                    : signedDelta > 0
                      ? 'bg-emerald-50 text-emerald-900 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200 dark:ring-emerald-900/70'
                      : 'bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:ring-amber-900/70'
                }`}
              >
                <p className="text-[10px] font-medium uppercase tracking-wide opacity-80">
                  Nuevo stock
                </p>
                <p className="mt-0.5 text-lg font-extrabold">
                  {parsedQty === null ? '—' : projectedStock}
                </p>
              </div>
            </div>

            {wouldBeNegative && (
              <p className="mt-2.5 text-center text-xs font-semibold text-rose-700 dark:text-rose-300">
                El stock resultante no puede ser menor a 0. Reduce las unidades a
                descontar.
              </p>
            )}
          </div>

          {/* Audit note */}
          <div className="space-y-1.5">
            <label
              htmlFor="stock-adjust-note"
              className="flex items-center justify-between text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]"
            >
              <span>Nota de auditoría</span>
              <span className="text-[11px] font-medium text-[#B91C1C] dark:text-red-400">
                Obligatoria
              </span>
            </label>
            <textarea
              id="stock-adjust-note"
              rows={2}
              value={note}
              disabled={submitting}
              onChange={(event) => {
                setNote(event.target.value)
                setErrorMessage(null)
              }}
              placeholder={selectedOption.placeholder}
              className="w-full resize-none rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] px-3 py-2.5 text-sm text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24]"
            />
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="inline-flex h-12 flex-1 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white px-4 text-sm font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex h-12 flex-[1.5] items-center justify-center gap-2 rounded-xl bg-[#B91C1C] px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#991B1B] active:bg-[#7F1D1D] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Guardando...</span>
                </>
              ) : (
                <span>Confirmar ajuste</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
