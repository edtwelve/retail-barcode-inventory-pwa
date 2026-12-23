import { useEffect, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Loader2,
  Minus,
  Package,
  Plus,
  RotateCcw,
  ScanBarcode,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import type {
  PaymentMethod,
  PaymentStatus,
  RegisterSaleResult,
  VariantWithProduct,
} from '../types/database'

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
})

interface PaymentMethodOption {
  value: PaymentMethod
  label: string
}

const PAYMENT_METHODS: readonly PaymentMethodOption[] = [
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'nequi', label: 'Nequi' },
  { value: 'daviplata', label: 'Daviplata' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'tarjeta', label: 'Tarjeta' },
  { value: 'mixto', label: 'Mixto' },
]

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  efectivo: 'Efectivo',
  nequi: 'Nequi',
  daviplata: 'Daviplata',
  transferencia: 'Transferencia',
  tarjeta: 'Tarjeta',
  mixto: 'Mixto',
  wompi: 'Wompi',
}

const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  completo: 'Pago completo',
  parcial: 'Abono parcial',
  pendiente: 'Saldo pendiente',
}

function parseNonNegativeInt(raw: string): number | null {
  const digits = raw.replace(/[.\s,]/g, '').trim()
  if (!digits || !/^\d+$/.test(digits)) {
    return null
  }
  const value = Number.parseInt(digits, 10)
  return Number.isSafeInteger(value) && value >= 0 ? value : null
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

function readNumber(
  source: Record<string, unknown>,
  keys: readonly string[],
  fallback: number
): number {
  for (const key of keys) {
    const val = source[key]
    if (typeof val === 'number' && Number.isFinite(val)) {
      return val
    }
    if (typeof val === 'string' && val.trim() !== '') {
      const parsed = Number(val)
      if (Number.isFinite(parsed)) {
        return parsed
      }
    }
  }
  return fallback
}

function readPaymentMethod(
  source: Record<string, unknown>,
  fallback: PaymentMethod
): PaymentMethod {
  const value = source.payment_method
  if (
    value === 'efectivo' ||
    value === 'nequi' ||
    value === 'daviplata' ||
    value === 'transferencia' ||
    value === 'tarjeta' ||
    value === 'mixto'
  ) {
    return value
  }
  return fallback
}

function readPaymentStatus(
  source: Record<string, unknown>,
  fallback: PaymentStatus
): PaymentStatus {
  const value = source.payment_status
  if (value === 'completo' || value === 'parcial' || value === 'pendiente') {
    return value
  }
  return fallback
}

function normalizeSaleResult(
  raw: unknown,
  fallback: RegisterSaleResult
): RegisterSaleResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback
  }

  const record = raw as Record<string, unknown>

  const previousStock = readNumber(
    record,
    ['previous_stock', 'stock_before', 'old_stock'],
    fallback.previous_stock
  )
  const newStock = readNumber(
    record,
    ['new_stock', 'stock_after', 'current_stock'],
    fallback.new_stock
  )
  const quantity = readNumber(
    record,
    ['quantity', 'quantity_sold', 'qty'],
    fallback.quantity
  )
  const listPrice = readNumber(
    record,
    ['list_price_cop', 'unit_list_price_cop'],
    fallback.list_price_cop
  )
  const salePrice = readNumber(
    record,
    ['sale_price_cop', 'unit_sale_price_cop'],
    fallback.sale_price_cop
  )
  const totalCop = readNumber(
    record,
    ['total_cop', 'total_sale_cop', 'total_amount_cop'],
    fallback.total_cop
  )
  const discountCop = readNumber(
    record,
    ['discount_cop', 'total_discount_cop'],
    fallback.discount_cop
  )
  const amountPaidCop = readNumber(
    record,
    ['amount_paid_cop', 'paid_cop'],
    fallback.amount_paid_cop
  )
  const balanceDueCop = readNumber(
    record,
    ['balance_due_cop', 'pending_balance_cop', 'balance_cop'],
    Math.max(0, totalCop - amountPaidCop)
  )

  return {
    movement_id:
      typeof record.movement_id === 'string'
        ? record.movement_id
        : typeof record.id === 'string'
          ? record.id
          : fallback.movement_id,
    variant_id:
      typeof record.variant_id === 'string'
        ? record.variant_id
        : fallback.variant_id,
    barcode:
      typeof record.barcode === 'string' ? record.barcode : fallback.barcode,
    quantity,
    previous_stock: previousStock,
    new_stock: newStock,
    list_price_cop: listPrice,
    sale_price_cop: salePrice,
    discount_cop: discountCop,
    total_cop: totalCop,
    amount_paid_cop: amountPaidCop,
    balance_due_cop: balanceDueCop,
    payment_method: readPaymentMethod(record, fallback.payment_method),
    payment_status: readPaymentStatus(record, fallback.payment_status),
    note: typeof record.note === 'string' ? record.note : fallback.note,
    created_at:
      typeof record.created_at === 'string'
        ? record.created_at
        : fallback.created_at,
  }
}

export interface SaleConfirmModalProps {
  variant: VariantWithProduct
  activeHoldQty?: number
  desktopInline?: boolean
  onClose: () => void
  onSaleCompleted: (result: RegisterSaleResult) => void
  onScanNext: () => void
}

export function SaleConfirmModal({
  variant,
  activeHoldQty = 0,
  desktopInline = false,
  onClose,
  onSaleCompleted,
  onScanNext,
}: SaleConfirmModalProps) {
  const maxQty = Math.max(1, variant.stock_qty)

  const [qty, setQty] = useState(1)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('efectivo')
  const [unitPriceInput, setUnitPriceInput] = useState(
    String(variant.price_cop)
  )
  const [isFullPayment, setIsFullPayment] = useState(true)
  const [amountPaidInput, setAmountPaidInput] = useState('')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<RegisterSaleResult | null>(null)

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

  const parsedUnitPrice = parseNonNegativeInt(unitPriceInput)
  const effectiveUnitPrice = parsedUnitPrice ?? 0
  const totalCop = effectiveUnitPrice * qty

  const unitDiscountCop =
    parsedUnitPrice !== null
      ? Math.max(0, variant.price_cop - parsedUnitPrice)
      : 0
  const discountTotalCop = unitDiscountCop * qty
  const hasDiscount = discountTotalCop > 0

  const parsedAmountPaid = isFullPayment
    ? totalCop
    : amountPaidInput.trim() === ''
      ? null
      : parseNonNegativeInt(amountPaidInput)

  const effectiveAmountPaid = isFullPayment
    ? totalCop
    : parsedAmountPaid !== null
      ? Math.min(parsedAmountPaid, totalCop)
      : 0

  const balanceDueCop = isFullPayment
    ? 0
    : Math.max(0, totalCop - effectiveAmountPaid)

  const computedPaymentStatus: PaymentStatus = isFullPayment
    ? 'completo'
    : parsedAmountPaid === null
      ? 'pendiente'
      : effectiveAmountPaid === 0
        ? 'pendiente'
        : effectiveAmountPaid < totalCop
          ? 'parcial'
          : 'completo'

  const hasPendingBalance = !isFullPayment && balanceDueCop > 0
  const noteRequired = hasDiscount || hasPendingBalance
  const specs = formatVariantSpecs(variant)

  const handleQtyChange = (nextQty: number) => {
    const clamped = Math.max(1, Math.min(maxQty, nextQty))
    setQty(clamped)
    setErrorMessage(null)
  }

  const handleToggleFullPayment = () => {
    setErrorMessage(null)
    setIsFullPayment((prev) => {
      const next = !prev
      if (!next) {
        setAmountPaidInput('')
      }
      return next
    })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)

    if (qty < 1 || qty > variant.stock_qty) {
      setErrorMessage(
        `La cantidad debe estar entre 1 y ${variant.stock_qty} unidades disponibles.`
      )
      return
    }

    if (parsedUnitPrice === null || parsedUnitPrice <= 0) {
      setErrorMessage('Ingresa un precio unitario válido en COP mayor a 0.')
      return
    }

    let finalAmountPaid = totalCop
    if (!isFullPayment) {
      if (parsedAmountPaid === null) {
        setErrorMessage(
          'Ingresa el monto recibido ahora en COP (puede ser 0 si queda pendiente).'
        )
        return
      }
      if (parsedAmountPaid < 0 || parsedAmountPaid > totalCop) {
        setErrorMessage(
          `El monto recibido debe estar entre $0 y ${copFormatter.format(totalCop)}.`
        )
        return
      }
      finalAmountPaid = parsedAmountPaid
    }

    const finalBalanceDue = Math.max(0, totalCop - finalAmountPaid)
    const finalStatus: PaymentStatus =
      finalAmountPaid === 0
        ? 'pendiente'
        : finalAmountPaid < totalCop
          ? 'parcial'
          : 'completo'

    const trimmedNote = note.trim()
    if ((discountTotalCop > 0 || finalBalanceDue > 0) && !trimmedNote) {
      setErrorMessage(
        'La nota es obligatoria cuando aplicas un descuento o queda saldo pendiente.'
      )
      return
    }

    setSubmitting(true)

    try {
      const { data, error } = await supabase.rpc('register_sale', {
        p_variant_id: variant.id,
        p_barcode: variant.barcode,
        p_qty: qty,
        p_sale_price_cop: parsedUnitPrice,
        p_payment_method: paymentMethod,
        p_amount_paid_cop: finalAmountPaid,
        p_note: trimmedNote || null,
      })

      if (error) {
        setErrorMessage(
          error.message || 'No se pudo registrar la venta. Intenta nuevamente.'
        )
        return
      }

      const fallbackReceipt: RegisterSaleResult = {
        movement_id: '',
        variant_id: variant.id,
        barcode: variant.barcode,
        quantity: qty,
        previous_stock: variant.stock_qty,
        new_stock: Math.max(0, variant.stock_qty - qty),
        list_price_cop: variant.price_cop,
        sale_price_cop: parsedUnitPrice,
        discount_cop: discountTotalCop,
        total_cop: totalCop,
        amount_paid_cop: finalAmountPaid,
        balance_due_cop: finalBalanceDue,
        payment_method: paymentMethod,
        payment_status: finalStatus,
        note: trimmedNote || null,
      }

      const normalized = normalizeSaleResult(data, fallbackReceipt)
      setReceipt(normalized)
      onSaleCompleted(normalized)
    } catch {
      setErrorMessage(
        'Error de conexión al registrar la venta. Verifica tu internet e intenta nuevamente.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sale-confirm-title"
      className={
        desktopInline
          ? 'fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs md:items-center md:p-4 lg:static lg:inset-auto lg:z-auto lg:block lg:bg-transparent lg:p-0 lg:backdrop-blur-none'
          : 'fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs md:items-center md:p-4'
      }
    >
      <div
        className={
          desktopInline
            ? 'flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl ring-1 ring-[#E4E4E7] md:max-h-[90vh] md:rounded-3xl lg:max-h-none lg:max-w-none lg:rounded-2xl lg:shadow-sm dark:bg-[#161619] dark:ring-[#27272A]'
            : 'flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl ring-1 ring-[#E4E4E7] md:max-h-[90vh] md:rounded-3xl dark:bg-[#161619] dark:ring-[#27272A]'
        }
      >
        {/* Header */}
        <div
          className={`flex items-center justify-between gap-3 border-b border-[#E4E4E7] px-4 py-3.5 dark:border-[#27272A] ${
            desktopInline ? 'lg:px-5' : ''
          }`}
        >
          <h2
            id="sale-confirm-title"
            className="text-base font-bold text-[#111113] dark:text-[#F4F4F5]"
          >
            {receipt ? 'Comprobante de venta' : 'Confirmar venta'}
          </h2>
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
        <div
          className={`flex-1 overflow-y-auto px-4 py-4 ${
            desktopInline ? 'lg:overflow-visible lg:p-5' : ''
          }`}
        >
          {receipt ? (
            <div className="space-y-4">
              <div className="rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:ring-emerald-900/70">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2
                    className="h-6 w-6 shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-bold text-emerald-950 dark:text-emerald-100">
                      Venta registrada correctamente
                    </p>
                    <p className="text-xs text-emerald-800 dark:text-emerald-300">
                      {variant.product.vendor
                        ? `${variant.product.vendor} · `
                        : ''}
                      {variant.product.title}
                      {specs ? ` — ${specs}` : ''}
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-[#F5F5F6] p-4 ring-1 ring-[#E4E4E7] space-y-3 dark:bg-[#0B0B0D] dark:ring-[#27272A]">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-500 dark:text-zinc-400">
                    Código
                  </span>
                  <span className="font-mono font-semibold text-[#111113] dark:text-[#F4F4F5]">
                    {receipt.barcode}
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-500 dark:text-zinc-400">
                    Stock actualizado
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#111113] dark:text-[#F4F4F5]">
                    <span className="rounded-md bg-white px-2 py-0.5 ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]">
                      {receipt.previous_stock}
                    </span>
                    <ArrowRight
                      className="h-3.5 w-3.5 text-zinc-400"
                      aria-hidden="true"
                    />
                    <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                      {receipt.new_stock}
                    </span>
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-500 dark:text-zinc-400">
                    Cantidad vendida
                  </span>
                  <span className="font-semibold text-[#111113] dark:text-[#F4F4F5]">
                    {receipt.quantity}{' '}
                    {receipt.quantity === 1 ? 'unidad' : 'unidades'}
                  </span>
                </div>

                <div className="border-t border-[#E4E4E7] pt-3 space-y-2 dark:border-[#27272A]">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-zinc-600 dark:text-zinc-400">
                      Total de la venta
                    </span>
                    <span className="font-bold text-[#111113] dark:text-[#F4F4F5]">
                      {copFormatter.format(receipt.total_cop)}
                    </span>
                  </div>

                  {receipt.discount_cop > 0 && (
                    <div className="flex items-center justify-between text-xs text-amber-700 dark:text-amber-300">
                      <span>Descuento aplicado</span>
                      <span className="font-semibold">
                        -{copFormatter.format(receipt.discount_cop)}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-500 dark:text-zinc-400">
                      Recibido ({PAYMENT_METHOD_LABELS[receipt.payment_method]})
                    </span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {copFormatter.format(receipt.amount_paid_cop)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-1 text-xs">
                    <span className="text-zinc-500 dark:text-zinc-400">
                      Estado de pago
                    </span>
                    <span
                      className={
                        receipt.payment_status === 'completo'
                          ? 'rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                          : 'rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-950/70 dark:text-amber-200'
                      }
                    >
                      {PAYMENT_STATUS_LABELS[receipt.payment_status]}
                    </span>
                  </div>

                  {receipt.balance_due_cop > 0 && (
                    <div className="flex items-center justify-between rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900/70">
                      <span>Saldo pendiente</span>
                      <span>{copFormatter.format(receipt.balance_due_cop)}</span>
                    </div>
                  )}
                </div>

                {receipt.note && (
                  <div className="border-t border-[#E4E4E7] pt-2.5 text-xs dark:border-[#27272A]">
                    <span className="text-zinc-500 dark:text-zinc-400">
                      Nota:{' '}
                    </span>
                    <span className="text-[#111113] dark:text-[#F4F4F5]">
                      {receipt.note}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={onScanNext}
                  className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 active:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                >
                  <ScanBarcode className="h-5 w-5" aria-hidden="true" />
                  <span>Escanear siguiente</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex h-10 w-full items-center justify-center rounded-xl border border-[#E4E4E7] bg-white px-4 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Cerrar comprobante
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={(event) => void handleSubmit(event)}
              noValidate
              className="space-y-4"
            >
              {/* Product summary card */}
              <div className="flex gap-3 rounded-2xl bg-[#F5F5F6] p-3 ring-1 ring-[#E4E4E7] dark:bg-[#0B0B0D] dark:ring-[#27272A]">
                <div className="h-18 w-18 shrink-0 overflow-hidden rounded-xl bg-white ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]">
                  {variant.image_url ? (
                    <img
                      src={variant.image_url}
                      alt={variant.product.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-400 dark:text-zinc-500">
                      <Package className="h-7 w-7" aria-hidden="true" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  {variant.product.vendor && (
                    <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-[#B91C1C] dark:text-red-400">
                      {variant.product.vendor}
                    </p>
                  )}
                  <p className="line-clamp-2 text-sm font-bold leading-snug text-[#111113] dark:text-[#F4F4F5]">
                    {variant.product.title}
                  </p>
                  {specs && (
                    <p className="truncate text-xs text-zinc-600 dark:text-zinc-400">
                      {specs}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      {variant.barcode}
                    </span>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                      Stock: {variant.stock_qty}
                    </span>
                    {activeHoldQty > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900 ring-1 ring-amber-300/80 dark:bg-amber-950/70 dark:text-amber-200 dark:ring-amber-800/80">
                        <Clock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                        <span>En pago web ({activeHoldQty})</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {activeHoldQty > 0 && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 ring-1 ring-amber-300 dark:bg-amber-950/45 dark:text-amber-100 dark:ring-amber-800/80"
                >
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                    aria-hidden="true"
                  />
                  <span>
                    <strong>En pago web ({activeHoldQty}):</strong>{' '}
                    {activeHoldQty === 1
                      ? 'hay 1 unidad en proceso de pago online.'
                      : `hay ${activeHoldQty} unidades en proceso de pago online.`}{' '}
                    Verifica antes de entregar el último par en tienda.
                  </span>
                </div>
              )}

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

              {/* Quantity selector */}
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#E4E4E7] bg-white p-3 dark:border-[#27272A] dark:bg-[#0B0B0D]">
                <div>
                  <p className="text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]">
                    Cantidad
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Máximo {variant.stock_qty}{' '}
                    {variant.stock_qty === 1 ? 'disponible' : 'disponibles'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={qty <= 1 || submitting}
                    onClick={() => handleQtyChange(qty - 1)}
                    aria-label="Disminuir cantidad"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] text-[#111113] transition-colors hover:bg-zinc-200 disabled:opacity-40 dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                  >
                    <Minus className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span
                    aria-live="polite"
                    className="min-w-9 text-center text-base font-bold text-[#111113] dark:text-[#F4F4F5]"
                  >
                    {qty}
                  </span>
                  <button
                    type="button"
                    disabled={qty >= maxQty || submitting}
                    onClick={() => handleQtyChange(qty + 1)}
                    aria-label="Aumentar cantidad"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] text-[#111113] transition-colors hover:bg-zinc-200 disabled:opacity-40 dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Payment method pills */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]">
                  Método de pago
                </p>
                <div
                  role="radiogroup"
                  aria-label="Método de pago"
                  className="grid grid-cols-3 gap-2"
                >
                  {PAYMENT_METHODS.map((option) => {
                    const selected = paymentMethod === option.value
                    return (
                      <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={submitting}
                        onClick={() => setPaymentMethod(option.value)}
                        className={`min-h-11 rounded-xl border px-2.5 py-2 text-xs font-semibold transition-all ${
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
              </div>

              {/* Unit price / Discount section */}
              <div className="rounded-2xl border border-[#E4E4E7] bg-white p-3.5 space-y-2.5 dark:border-[#27272A] dark:bg-[#0B0B0D]">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="sale-unit-price"
                    className="text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]"
                  >
                    Precio unitario acordado (COP)
                  </label>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Lista: {copFormatter.format(variant.price_cop)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-zinc-500 dark:text-zinc-400">
                      $
                    </span>
                    <input
                      id="sale-unit-price"
                      type="text"
                      inputMode="numeric"
                      value={unitPriceInput}
                      disabled={submitting}
                      onChange={(event) => {
                        setUnitPriceInput(event.target.value)
                        setErrorMessage(null)
                      }}
                      className="h-11 w-full rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] pl-7 pr-3 text-sm font-semibold text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24]"
                    />
                  </div>

                  {parsedUnitPrice !== variant.price_cop && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setUnitPriceInput(String(variant.price_cop))
                        setErrorMessage(null)
                      }}
                      title="Restablecer precio de lista"
                      className="inline-flex h-11 shrink-0 items-center gap-1 rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-[#27272A] dark:bg-[#161619] dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Lista</span>
                    </button>
                  )}
                </div>

                {hasDiscount && (
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900/70">
                    <span className="inline-flex items-center gap-1.5">
                      <AlertTriangle
                        className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                        aria-hidden="true"
                      />
                      Descuento total
                    </span>
                    <span>-{copFormatter.format(discountTotalCop)}</span>
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-[#E4E4E7] pt-2 text-sm dark:border-[#27272A]">
                  <span className="font-medium text-zinc-600 dark:text-zinc-400">
                    Total a cobrar ({qty} {qty === 1 ? 'und' : 'unds'})
                  </span>
                  <span className="text-base font-bold text-[#111113] dark:text-[#F4F4F5]">
                    {copFormatter.format(totalCop)}
                  </span>
                </div>
              </div>

              {/* Full payment toggle & partial payment input */}
              <div className="rounded-2xl border border-[#E4E4E7] bg-white p-3.5 space-y-3 dark:border-[#27272A] dark:bg-[#0B0B0D]">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]">
                      ¿Pago completo?
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {isFullPayment
                        ? 'El cliente paga el 100% ahora'
                        : 'Registra un abono parcial o venta pendiente'}
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={isFullPayment}
                    disabled={submitting}
                    onClick={handleToggleFullPayment}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                      isFullPayment
                        ? 'bg-emerald-600 dark:bg-emerald-500'
                        : 'bg-amber-500 dark:bg-amber-600'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                        isFullPayment ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {!isFullPayment && (
                  <div className="space-y-2.5 border-t border-[#E4E4E7] pt-3 dark:border-[#27272A]">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="sale-amount-paid"
                        className="block text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]"
                      >
                        Monto recibido ahora (COP)
                      </label>
                      <div className="relative">
                        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-zinc-500 dark:text-zinc-400">
                          $
                        </span>
                        <input
                          id="sale-amount-paid"
                          type="text"
                          inputMode="numeric"
                          placeholder="0"
                          value={amountPaidInput}
                          disabled={submitting}
                          onChange={(event) => {
                            setAmountPaidInput(event.target.value)
                            setErrorMessage(null)
                          }}
                          className="h-11 w-full rounded-xl border border-amber-300 bg-amber-50/40 pl-7 pr-3 text-sm font-semibold text-[#111113] placeholder:text-zinc-400 focus:border-amber-500 focus:bg-white focus:outline-none dark:border-amber-800 dark:bg-amber-950/20 dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-amber-500 dark:focus:bg-[#1E1E24]"
                        />
                      </div>
                    </div>

                    <div className="rounded-xl bg-amber-50 p-3 text-xs ring-1 ring-amber-200 space-y-1.5 dark:bg-amber-950/40 dark:ring-amber-900/70">
                      <div className="flex items-center justify-between text-amber-950 dark:text-amber-100">
                        <span>Saldo pendiente</span>
                        <span className="font-bold">
                          {copFormatter.format(balanceDueCop)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-amber-800 dark:text-amber-300">
                        <span>Estado resultante</span>
                        <span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-950 dark:bg-amber-900/70 dark:text-amber-100">
                          {computedPaymentStatus}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Note field */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="sale-note"
                    className="text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]"
                  >
                    Nota{' '}
                    {noteRequired ? (
                      <span className="text-amber-700 dark:text-amber-400">
                        (obligatoria)
                      </span>
                    ) : (
                      <span className="font-normal text-zinc-500 dark:text-zinc-400">
                        (opcional)
                      </span>
                    )}
                  </label>
                </div>

                {noteRequired && (
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                    <AlertTriangle
                      className="h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      Requerida por{' '}
                      {hasDiscount && hasPendingBalance
                        ? 'descuento y saldo pendiente'
                        : hasDiscount
                          ? 'descuento aplicado'
                          : 'saldo pendiente'}
                      .
                    </span>
                  </p>
                )}

                <textarea
                  id="sale-note"
                  rows={2}
                  value={note}
                  disabled={submitting}
                  onChange={(event) => {
                    setNote(event.target.value)
                    setErrorMessage(null)
                  }}
                  placeholder={
                    noteRequired
                      ? 'Ej. Cliente frecuente, abona el resto el sábado...'
                      : 'Observación opcional de la venta...'
                  }
                  className={`w-full resize-none rounded-xl border px-3 py-2.5 text-sm text-[#111113] placeholder:text-zinc-400 focus:outline-none dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 ${
                    noteRequired && !note.trim()
                      ? 'border-amber-400 bg-amber-50/40 focus:border-amber-500 dark:border-amber-700 dark:bg-amber-950/20'
                      : 'border-[#E4E4E7] bg-[#F5F5F6] focus:border-[#B91C1C] focus:bg-white dark:border-[#27272A] dark:bg-[#0B0B0D] dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24]'
                  }`}
                />
              </div>

              {/* Submit button in emerald */}
              <div className="pt-1">
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-60 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                >
                  {submitting ? (
                    <>
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                      <span>Registrando venta...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                      <span>
                        Confirmar venta · {copFormatter.format(totalCop)}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
