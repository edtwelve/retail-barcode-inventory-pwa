import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  Box,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  MapPin,
  MessageCircle,
  PackageCheck,
  Phone,
  RefreshCw,
  Store,
  Truck,
  User,
  X,
  XCircle,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import type {
  DispatchOrder,
  DispatchOrderItem,
  UserProfile,
  WebOrderDeliveryType,
  WebOrderFulfillmentStatus,
} from '../types/database'

interface OrdersLoadState {
  attempt: number
  includeCompleted: boolean
  items: DispatchOrder[]
  error: string | null
}

interface ViewFeedback {
  kind: 'success' | 'error'
  message: string
}

const CARRIER_SUGGESTIONS = [
  'Coordinadora',
  'Servientrega',
  'Interrapidísimo',
] as const

const FULFILLMENT_META: Record<
  WebOrderFulfillmentStatus,
  { label: string; className: string }
> = {
  pending: {
    label: 'Pendiente',
    className:
      'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200',
  },
  packed: {
    label: 'Empacado',
    className: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300',
  },
  shipped: {
    label: 'Despachado',
    className:
      'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300',
  },
  delivered: {
    label: 'Entregado',
    className:
      'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  },
  cancelled: {
    label: 'Cancelado',
    className:
      'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  },
}

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
})

const dateTimeFormatter = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function formatLocalDateTime(isoString: string | null | undefined): string {
  if (!isoString) return '—'
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return isoString
  return dateTimeFormatter.format(date)
}

function readOptionalString(
  source: Record<string, unknown>,
  keys: readonly string[]
): string | null {
  for (const key of keys) {
    const val = source[key]
    if (typeof val === 'string' && val.trim() !== '') {
      return val.trim()
    }
  }
  return null
}

function readOptionalNumber(
  source: Record<string, unknown>,
  keys: readonly string[]
): number | null {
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
  return null
}

function parseFulfillmentStatus(value: unknown): WebOrderFulfillmentStatus {
  if (
    value === 'pending' ||
    value === 'packed' ||
    value === 'shipped' ||
    value === 'delivered' ||
    value === 'cancelled'
  ) {
    return value
  }
  return 'pending'
}

function parseDeliveryType(value: unknown): WebOrderDeliveryType {
  if (value === 'recoger_en_tienda') {
    return 'recoger_en_tienda'
  }
  return 'envio_al_cobro'
}

function normalizeOrderItems(rawItems: unknown): DispatchOrderItem[] {
  let parsedList: unknown = rawItems
  if (typeof rawItems === 'string') {
    try {
      parsedList = JSON.parse(rawItems)
    } catch {
      return []
    }
  }
  if (!Array.isArray(parsedList)) return []

  const items: DispatchOrderItem[] = []
  for (const entry of parsedList) {
    if (!entry || typeof entry !== 'object') continue
    const rec = entry as Record<string, unknown>
    const quantity = readOptionalNumber(rec, ['quantity', 'qty']) ?? 1
    items.push({
      variant_id: readOptionalString(rec, ['variant_id']),
      product_title:
        readOptionalString(rec, ['product_title', 'title', 'name']) ??
        'Artículo sin título',
      product_vendor: readOptionalString(rec, ['product_vendor', 'vendor']),
      option1_value: readOptionalString(rec, ['option1_value', 'size', 'talla']),
      option2_value: readOptionalString(rec, ['option2_value', 'color']),
      barcode: readOptionalString(rec, ['barcode']),
      sku: readOptionalString(rec, ['sku']),
      quantity: Math.max(1, quantity),
      unit_price_cop: readOptionalNumber(rec, ['unit_price_cop', 'price_cop']),
      image_url: readOptionalString(rec, ['image_url']),
    })
  }
  return items
}

function normalizeDispatchOrder(raw: unknown): DispatchOrder | null {
  if (!raw || typeof raw !== 'object') return null
  const rec = raw as Record<string, unknown>
  const id = readOptionalString(rec, ['id', 'order_id'])
  if (!id) return null

  return {
    id,
    reference:
      readOptionalString(rec, ['reference', 'order_reference', 'code']) ??
      id.slice(0, 8).toUpperCase(),
    payment_status:
      readOptionalString(rec, ['payment_status']) ?? 'paid',
    fulfillment_status: parseFulfillmentStatus(rec.fulfillment_status),
    delivery_type: parseDeliveryType(rec.delivery_type),
    customer_name:
      readOptionalString(rec, ['customer_name', 'full_name']) ?? 'Cliente web',
    customer_phone: readOptionalString(rec, ['customer_phone', 'phone']) ?? '',
    customer_email: readOptionalString(rec, ['customer_email', 'email']),
    customer_document: readOptionalString(rec, [
      'customer_document',
      'customer_doc',
      'document_number',
    ]),
    shipping_department: readOptionalString(rec, [
      'shipping_department',
      'department',
    ]),
    shipping_city: readOptionalString(rec, ['shipping_city', 'city']),
    shipping_address: readOptionalString(rec, ['shipping_address', 'address']),
    shipping_notes: readOptionalString(rec, ['shipping_notes', 'notes']),
    shipping_carrier: readOptionalString(rec, ['shipping_carrier', 'carrier']),
    tracking_number: readOptionalString(rec, [
      'tracking_number',
      'shipping_tracking_number',
    ]),
    subtotal_cop: readOptionalNumber(rec, ['subtotal_cop']),
    commission_cop: readOptionalNumber(rec, ['commission_cop']),
    total_cop: readOptionalNumber(rec, ['total_cop']),
    paid_at: readOptionalString(rec, ['paid_at']),
    created_at:
      readOptionalString(rec, ['created_at']) ?? new Date().toISOString(),
    items: normalizeOrderItems(rec.items),
  }
}

function buildTelHref(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '')
  return `tel:${cleaned}`
}

function buildWhatsAppHref(phone: string, reference: string): string {
  const digits = phone.replace(/\D/g, '')
  const normalized =
    digits.length === 10 && digits.startsWith('3') ? `57${digits}` : digits
  const text = encodeURIComponent(
    `Hola, te escribimos respecto a tu pedido web ${reference}.`
  )
  return `https://wa.me/${normalized}?text=${text}`
}

async function callUpdateOrderFulfillment(params: {
  orderId: string
  fulfillmentStatus: WebOrderFulfillmentStatus
  carrier?: string | null
  trackingNumber?: string | null
}) {
  const primary = await supabase.rpc('update_web_order_fulfillment', {
    p_order_id: params.orderId,
    p_fulfillment_status: params.fulfillmentStatus,
    p_shipping_carrier: params.carrier ?? null,
    p_tracking_number: params.trackingNumber ?? null,
  })

  if (primary.error && primary.error.code === 'PGRST202') {
    return supabase.rpc('update_web_order_fulfillment', {
      p_order_id: params.orderId,
      p_fulfillment_status: params.fulfillmentStatus,
      p_carrier: params.carrier ?? null,
      p_tracking_number: params.trackingNumber ?? null,
    })
  }

  return primary
}

export interface WebOrdersViewProps {
  profile: UserProfile
}

export function WebOrdersView({ profile }: WebOrdersViewProps) {
  const isAdmin = profile.role === 'admin'

  const [showCompleted, setShowCompleted] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [loadState, setLoadState] = useState<OrdersLoadState | null>(null)

  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<ViewFeedback | null>(null)

  // Inline shipping form state
  const [shippingOrderId, setShippingOrderId] = useState<string | null>(null)
  const [carrierInput, setCarrierInput] = useState('')
  const [trackingInput, setTrackingInput] = useState('')
  const [shippingFormError, setShippingFormError] = useState<string | null>(
    null
  )

  // Admin inline cancel/resolve confirmation
  const [confirmCancelOrderId, setConfirmCancelOrderId] = useState<
    string | null
  >(null)

  const reloadOrders = useCallback(() => {
    setLoadAttempt((prev) => prev + 1)
  }, [])

  useEffect(() => {
    let active = true

    async function fetchOrders(includeCompleted: boolean, attempt: number) {
      try {
        const { data, error } = await supabase.rpc('get_dispatch_orders', {
          p_include_completed: includeCompleted,
        })

        if (!active) return

        if (error) {
          setLoadState((prev) => ({
            attempt,
            includeCompleted,
            items:
              prev?.includeCompleted === includeCompleted ? prev.items : [],
            error:
              error.message || 'No se pudieron cargar los pedidos web.',
          }))
          return
        }

        const rows = Array.isArray(data) ? data : []
        const normalized: DispatchOrder[] = []
        for (const row of rows) {
          const parsed = normalizeDispatchOrder(row)
          if (parsed) {
            normalized.push(parsed)
          }
        }

        // Prioritize unresolved paid_out_of_stock orders at the top
        normalized.sort((a, b) => {
          const aUrgent =
            a.payment_status === 'paid_out_of_stock' &&
            a.fulfillment_status !== 'cancelled'
          const bUrgent =
            b.payment_status === 'paid_out_of_stock' &&
            b.fulfillment_status !== 'cancelled'
          if (aUrgent && !bUrgent) return -1
          if (!aUrgent && bUrgent) return 1
          const aTime = new Date(a.paid_at ?? a.created_at).getTime()
          const bTime = new Date(b.paid_at ?? b.created_at).getTime()
          return bTime - aTime
        })

        setLoadState({
          attempt,
          includeCompleted,
          items: normalized,
          error: null,
        })
      } catch {
        if (!active) return
        setLoadState((prev) => ({
          attempt,
          includeCompleted,
          items:
            prev?.includeCompleted === includeCompleted ? prev.items : [],
          error: 'Error de conexión al consultar los pedidos web.',
        }))
      }
    }

    void fetchOrders(showCompleted, loadAttempt)

    return () => {
      active = false
    }
  }, [showCompleted, loadAttempt])

  const hasCurrentData =
    loadState !== null && loadState.includeCompleted === showCompleted
  const orders = useMemo(
    () => (hasCurrentData ? loadState.items : []),
    [hasCurrentData, loadState]
  )
  const isInitialLoading = !hasCurrentData
  const isRefreshing =
    hasCurrentData && loadState.attempt !== loadAttempt
  const loadError =
    hasCurrentData && loadState.attempt === loadAttempt
      ? loadState.error
      : null

  const urgentOutOfStockOrders = useMemo(
    () =>
      orders.filter(
        (order) =>
          order.payment_status === 'paid_out_of_stock' &&
          order.fulfillment_status !== 'cancelled'
      ),
    [orders]
  )

  const handleUpdateFulfillment = async (
    order: DispatchOrder,
    nextStatus: WebOrderFulfillmentStatus,
    options?: { carrier?: string | null; trackingNumber?: string | null }
  ) => {
    if (updatingOrderId !== null) return

    setUpdatingOrderId(order.id)
    setFeedback(null)

    try {
      const { error } = await callUpdateOrderFulfillment({
        orderId: order.id,
        fulfillmentStatus: nextStatus,
        carrier: options?.carrier ?? null,
        trackingNumber: options?.trackingNumber ?? null,
      })

      if (error) {
        setFeedback({
          kind: 'error',
          message:
            error.message ||
            `No se pudo actualizar el pedido ${order.reference}.`,
        })
        return
      }

      setShippingOrderId(null)
      setCarrierInput('')
      setTrackingInput('')
      setShippingFormError(null)
      setConfirmCancelOrderId(null)

      const statusLabel = FULFILLMENT_META[nextStatus].label.toLowerCase()
      setFeedback({
        kind: 'success',
        message: `Pedido ${order.reference} marcado como ${statusLabel}.`,
      })
      reloadOrders()
    } catch {
      setFeedback({
        kind: 'error',
        message: 'Error de conexión al actualizar el estado del pedido.',
      })
    } finally {
      setUpdatingOrderId(null)
    }
  }

  const openShippingForm = (order: DispatchOrder) => {
    setShippingOrderId(order.id)
    setCarrierInput(order.shipping_carrier ?? '')
    setTrackingInput(order.tracking_number ?? '')
    setShippingFormError(null)
    setConfirmCancelOrderId(null)
  }

  const handleSubmitShippingForm = (
    event: FormEvent<HTMLFormElement>,
    order: DispatchOrder
  ) => {
    event.preventDefault()
    const trimmedCarrier = carrierInput.trim()
    const trimmedTracking = trackingInput.trim()

    if (!trimmedCarrier) {
      setShippingFormError('Ingresa o selecciona la transportadora.')
      return
    }
    if (!trimmedTracking) {
      setShippingFormError('Ingresa el número de guía del envío.')
      return
    }

    setShippingFormError(null)
    void handleUpdateFulfillment(order, 'shipped', {
      carrier: trimmedCarrier,
      trackingNumber: trimmedTracking,
    })
  }

  return (
    <section aria-label="Pedidos web y despachos" className="space-y-4">
      {/* Header & Filter Card */}
      <div className="rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-[#E4E4E7] space-y-3 md:p-4 dark:bg-[#161619] dark:ring-[#27272A]">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center justify-between gap-2 md:justify-start">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#B91C1C]/10 text-[#B91C1C] dark:bg-[#DC2626]/20 dark:text-[#EF4444]">
                <Truck className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-sm font-bold text-[#111113] dark:text-[#F4F4F5]">
                  Pedidos Web
                </h1>
                <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                  Despachos y entregas en tienda
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={isInitialLoading || isRefreshing}
              onClick={reloadOrders}
              aria-label="Actualizar pedidos"
              title="Actualizar pedidos"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 md:hidden dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <RefreshCw
                className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {/* Toggle: Pendientes vs Todos */}
            <div
              role="group"
              aria-label="Filtrar pedidos"
              className="grid flex-1 grid-cols-2 gap-1.5 rounded-xl bg-[#F5F5F6] p-1 md:flex md:flex-initial dark:bg-[#0B0B0D]"
            >
              <button
                type="button"
                aria-pressed={!showCompleted}
                onClick={() => setShowCompleted(false)}
                className={`h-9 rounded-lg px-2 text-xs font-semibold transition-all md:px-3.5 ${
                  !showCompleted
                    ? 'bg-[#B91C1C] text-white shadow-xs dark:bg-[#DC2626]'
                    : 'text-zinc-600 hover:text-[#111113] dark:text-zinc-400 dark:hover:text-[#F4F4F5]'
                }`}
              >
                Pendientes
              </button>
              <button
                type="button"
                aria-pressed={showCompleted}
                onClick={() => setShowCompleted(true)}
                className={`h-9 rounded-lg px-2 text-xs font-semibold transition-all md:whitespace-nowrap md:px-3.5 ${
                  showCompleted
                    ? 'bg-[#B91C1C] text-white shadow-xs dark:bg-[#DC2626]'
                    : 'text-zinc-600 hover:text-[#111113] dark:text-zinc-400 dark:hover:text-[#F4F4F5]'
                }`}
              >
                Todos (incl. despachados)
              </button>
            </div>

            <button
              type="button"
              disabled={isInitialLoading || isRefreshing}
              onClick={reloadOrders}
              aria-label="Actualizar pedidos"
              title="Actualizar pedidos"
              className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 md:inline-flex dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <RefreshCw
                className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {feedback && (
          <div
            role={feedback.kind === 'error' ? 'alert' : 'status'}
            className={`flex items-start justify-between gap-2 rounded-xl px-3 py-2.5 text-xs ring-1 ${
              feedback.kind === 'success'
                ? 'bg-emerald-50 text-emerald-900 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:ring-emerald-900/70'
                : 'bg-rose-50 text-rose-800 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:ring-rose-900/70'
            }`}
          >
            <span className="flex items-start gap-2">
              {feedback.kind === 'success' ? (
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
              ) : (
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400"
                  aria-hidden="true"
                />
              )}
              <span>{feedback.message}</span>
            </span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Cerrar aviso"
              className="shrink-0 opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Urgent Alert Card: paid_out_of_stock */}
      {urgentOutOfStockOrders.length > 0 && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 p-4 shadow-sm ring-2 ring-rose-500/70 space-y-2 dark:bg-rose-950/55 dark:ring-rose-500/60"
        >
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <h2 className="text-sm font-extrabold text-rose-950 dark:text-rose-100">
                Alerta urgente: {urgentOutOfStockOrders.length}{' '}
                {urgentOutOfStockOrders.length === 1
                  ? 'pago entró sin stock suficiente'
                  : 'pagos entraron sin stock suficiente'}
              </h2>
              <p className="text-xs leading-relaxed text-rose-900 dark:text-rose-200">
                El pago por Wompi se aprobó cuando ya no había inventario
                disponible.{' '}
                {isAdmin
                  ? 'Contacta al cliente de inmediato para ofrecer cambio o gestionar devolución y luego marca el pedido como resuelto.'
                  : 'Informa de inmediato al administrador para contactar al cliente o gestionar devolución.'}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {urgentOutOfStockOrders.map((urgentOrder) => (
                  <span
                    key={urgentOrder.id}
                    className="rounded-lg bg-white/90 px-2 py-0.5 font-mono text-[11px] font-bold text-rose-800 ring-1 ring-rose-300 dark:bg-[#161619] dark:text-rose-300 dark:ring-rose-800"
                  >
                    {urgentOrder.reference}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Load error */}
      {loadError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-2xl bg-rose-50 px-4 py-3 text-xs text-rose-800 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:ring-rose-900/70"
        >
          <div className="flex items-start gap-2">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400"
              aria-hidden="true"
            />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={reloadOrders}
            className="shrink-0 font-bold underline underline-offset-2"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Orders list */}
      {isInitialLoading ? (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center justify-center gap-2.5 rounded-2xl bg-white py-12 text-center shadow-sm ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]"
        >
          <Loader2
            className="h-6 w-6 animate-spin text-[#B91C1C] dark:text-[#DC2626]"
            aria-hidden="true"
          />
          <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
            Cargando pedidos web...
          </p>
        </div>
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-white px-6 py-10 text-center shadow-sm ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F5F5F6] text-zinc-500 dark:bg-[#0B0B0D] dark:text-zinc-400">
            <PackageCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-semibold text-[#111113] dark:text-[#F4F4F5]">
            {showCompleted
              ? 'No hay pedidos web registrados'
              : 'Sin pedidos pendientes por despachar'}
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {showCompleted
              ? 'Cuando entren compras desde la tienda web aparecerán aquí.'
              : 'Todos los pedidos pagados están despachados o entregados.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="px-1 text-xs text-zinc-500 dark:text-zinc-400">
            <strong className="text-[#111113] dark:text-[#F4F4F5]">
              {orders.length}
            </strong>{' '}
            {orders.length === 1 ? 'pedido' : 'pedidos'}
          </p>

          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {orders.map((order) => {
            const fulfillmentMeta = FULFILLMENT_META[order.fulfillment_status]
            const isOutOfStockPaid =
              order.payment_status === 'paid_out_of_stock'
            const isUnresolvedOutOfStock =
              isOutOfStockPaid && order.fulfillment_status !== 'cancelled'
            const isPickup = order.delivery_type === 'recoger_en_tienda'
            const isBusy = updatingOrderId === order.id
            const isShippingFormOpen = shippingOrderId === order.id
            const isConfirmCancelOpen = confirmCancelOrderId === order.id
            const isFinished =
              order.fulfillment_status === 'delivered' ||
              order.fulfillment_status === 'cancelled'
            const canAdminCancel =
              isAdmin &&
              !isFinished &&
              (isOutOfStockPaid ||
                order.fulfillment_status === 'pending' ||
                order.fulfillment_status === 'packed')

            const locationLine = [
              order.shipping_city,
              order.shipping_department,
            ]
              .filter(Boolean)
              .join(', ')

            return (
              <article
                key={order.id}
                className={`rounded-2xl bg-white p-4 shadow-sm ring-1 space-y-3 dark:bg-[#161619] ${
                  isUnresolvedOutOfStock
                    ? 'ring-2 ring-rose-500/80 dark:ring-rose-500/70'
                    : 'ring-[#E4E4E7] dark:ring-[#27272A]'
                }`}
              >
                {/* Top row: reference, badges & timestamp */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-sm font-extrabold tracking-tight text-[#111113] dark:text-[#F4F4F5]">
                        {order.reference}
                      </span>
                      {isOutOfStockPaid && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-800 dark:bg-rose-950/80 dark:text-rose-200">
                          <AlertTriangle
                            className="h-2.5 w-2.5"
                            aria-hidden="true"
                          />
                          <span>Sin stock</span>
                        </span>
                      )}
                    </div>
                    <p className="inline-flex items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <time dateTime={order.paid_at ?? order.created_at}>
                        {formatLocalDateTime(order.paid_at ?? order.created_at)}
                      </time>
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${fulfillmentMeta.className}`}
                    >
                      {fulfillmentMeta.label}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#F5F5F6] px-2 py-0.5 text-[10px] font-semibold text-zinc-700 dark:bg-[#0B0B0D] dark:text-zinc-300">
                      {isPickup ? (
                        <Store className="h-2.5 w-2.5" aria-hidden="true" />
                      ) : (
                        <Truck className="h-2.5 w-2.5" aria-hidden="true" />
                      )}
                      <span>
                        {isPickup ? 'Recoger en tienda' : 'Envío al cobro'}
                      </span>
                    </span>
                  </div>
                </div>

                {/* Customer block */}
                <div className="rounded-xl bg-[#F5F5F6] p-3 space-y-2 dark:bg-[#0B0B0D]">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <p className="flex items-center gap-1.5 text-xs font-bold text-[#111113] dark:text-[#F4F4F5]">
                        <User
                          className="h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400"
                          aria-hidden="true"
                        />
                        <span className="truncate">{order.customer_name}</span>
                      </p>
                      {order.customer_document && (
                        <p className="flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                          <FileText
                            className="h-3 w-3 shrink-0 text-zinc-400"
                            aria-hidden="true"
                          />
                          <span>Doc: {order.customer_document}</span>
                        </p>
                      )}
                      {order.customer_phone && (
                        <p className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                          {order.customer_phone}
                        </p>
                      )}
                    </div>

                    {order.customer_phone && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <a
                          href={buildTelHref(order.customer_phone)}
                          aria-label={`Llamar a ${order.customer_name}`}
                          className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#E4E4E7] bg-white px-2.5 text-xs font-semibold text-[#111113] transition-colors hover:bg-zinc-100 dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                        >
                          <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Llamar</span>
                        </a>
                        <a
                          href={buildWhatsAppHref(
                            order.customer_phone,
                            order.reference
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Enviar WhatsApp a ${order.customer_name}`}
                          className="inline-flex h-9 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                        >
                          <MessageCircle
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                          <span>WhatsApp</span>
                        </a>
                      </div>
                    )}
                  </div>

                  {/* Destination / Pickup details */}
                  <div className="border-t border-[#E4E4E7] pt-2 text-xs text-zinc-700 space-y-0.5 dark:border-[#27272A] dark:text-zinc-300">
                    {isPickup ? (
                      <p className="flex items-start gap-1.5 font-medium">
                        <Store
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400"
                          aria-hidden="true"
                        />
                        <span>El cliente recoge directamente en tienda física.</span>
                      </p>
                    ) : (
                      <div className="flex items-start gap-1.5">
                        <MapPin
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B91C1C] dark:text-red-400"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 space-y-0.5">
                          {locationLine && (
                            <p className="font-semibold text-[#111113] dark:text-[#F4F4F5]">
                              {locationLine}
                            </p>
                          )}
                          {order.shipping_address && (
                            <p className="break-words">
                              {order.shipping_address}
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                    {order.shipping_notes && (
                      <p className="pt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                        <strong className="text-zinc-700 dark:text-zinc-300">
                          Notas:
                        </strong>{' '}
                        {order.shipping_notes}
                      </p>
                    )}

                    {(order.shipping_carrier || order.tracking_number) && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]">
                        {order.shipping_carrier && (
                          <span>
                            Transportadora:{' '}
                            <strong className="text-[#111113] dark:text-[#F4F4F5]">
                              {order.shipping_carrier}
                            </strong>
                          </span>
                        )}
                        {order.tracking_number && (
                          <span className="font-mono">
                            Guía:{' '}
                            <strong className="text-[#111113] dark:text-[#F4F4F5]">
                              {order.tracking_number}
                            </strong>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Items list */}
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                    Prendas del pedido ({order.items.length})
                  </p>
                  {order.items.length === 0 ? (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Sin detalle de prendas registrado.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#E4E4E7] rounded-xl border border-[#E4E4E7] bg-white dark:divide-[#27272A] dark:border-[#27272A] dark:bg-[#0B0B0D]/60">
                      {order.items.map((item, index) => {
                        const specs = [
                          item.option1_value
                            ? `Talla ${item.option1_value}`
                            : null,
                          item.option2_value,
                        ]
                          .filter(Boolean)
                          .join(' · ')

                        return (
                          <li
                            key={`${order.id}-${item.variant_id ?? index}`}
                            className="flex items-center justify-between gap-2.5 px-3 py-2 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-semibold text-[#111113] dark:text-[#F4F4F5]">
                                {item.product_vendor
                                  ? `${item.product_vendor} · `
                                  : ''}
                                {item.product_title}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                                {specs && <span>{specs}</span>}
                                {item.barcode && (
                                  <span className="font-mono">
                                    {item.barcode}
                                  </span>
                                )}
                              </div>
                            </div>
                            <span className="shrink-0 rounded-lg bg-[#F5F5F6] px-2 py-0.5 font-mono text-xs font-bold text-[#111113] ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:text-[#F4F4F5] dark:ring-[#27272A]">
                              x{item.quantity}
                            </span>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>

                {/* Admin-only Financial section (strictly gated on total_cop !== null) */}
                {order.total_cop !== null && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50/70 px-3 py-2 text-xs ring-1 ring-emerald-200/80 dark:bg-emerald-950/30 dark:ring-emerald-900/60">
                    <div>
                      <span className="text-emerald-900/80 dark:text-emerald-300/80">
                        Total pagado:{' '}
                      </span>
                      <strong className="font-extrabold text-emerald-800 dark:text-emerald-300">
                        {copFormatter.format(order.total_cop)}
                      </strong>
                    </div>
                    {order.commission_cop !== null && (
                      <div className="text-amber-900 dark:text-amber-300">
                        <span>Comisión web: </span>
                        <strong className="font-bold">
                          {copFormatter.format(order.commission_cop)}
                        </strong>
                      </div>
                    )}
                  </div>
                )}

                {/* Inline shipping mini-form (envio_al_cobro -> shipped) */}
                {isShippingFormOpen && (
                  <form
                    onSubmit={(event) => handleSubmitShippingForm(event, order)}
                    noValidate
                    className="rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] p-3 space-y-3 dark:border-[#27272A] dark:bg-[#0B0B0D]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-[#111113] dark:text-[#F4F4F5]">
                        Datos de despacho ({order.reference})
                      </p>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setShippingOrderId(null)
                          setShippingFormError(null)
                        }}
                        aria-label="Cerrar formulario de envío"
                        className="text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {CARRIER_SUGGESTIONS.map((suggestion) => (
                        <button
                          key={suggestion}
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setCarrierInput(suggestion)
                            setShippingFormError(null)
                          }}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                            carrierInput.trim().toLowerCase() ===
                            suggestion.toLowerCase()
                              ? 'bg-[#B91C1C] text-white dark:bg-[#DC2626]'
                              : 'bg-white text-zinc-700 ring-1 ring-[#E4E4E7] hover:bg-zinc-100 dark:bg-[#161619] dark:text-zinc-300 dark:ring-[#27272A] dark:hover:bg-zinc-800'
                          }`}
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>

                    <div className="space-y-2">
                      <div className="space-y-1">
                        <label
                          htmlFor={`carrier-${order.id}`}
                          className="block text-[11px] font-semibold text-zinc-700 dark:text-zinc-300"
                        >
                          Transportadora{' '}
                          <span className="text-[#B91C1C] dark:text-[#EF4444]">
                            *
                          </span>
                        </label>
                        <input
                          id={`carrier-${order.id}`}
                          type="text"
                          required
                          disabled={isBusy}
                          value={carrierInput}
                          onChange={(event) => {
                            setCarrierInput(event.target.value)
                            setShippingFormError(null)
                          }}
                          placeholder="Ej. Coordinadora, Servientrega, Interrapidísimo"
                          className="h-10 w-full rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs font-medium text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24]"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor={`tracking-${order.id}`}
                          className="block text-[11px] font-semibold text-zinc-700 dark:text-zinc-300"
                        >
                          Número de guía{' '}
                          <span className="text-[#B91C1C] dark:text-[#EF4444]">
                            *
                          </span>
                        </label>
                        <input
                          id={`tracking-${order.id}`}
                          type="text"
                          required
                          disabled={isBusy}
                          value={trackingInput}
                          onChange={(event) => {
                            setTrackingInput(event.target.value)
                            setShippingFormError(null)
                          }}
                          placeholder="Ej. 90012345678"
                          className="h-10 w-full rounded-xl border border-[#E4E4E7] bg-white px-3 font-mono text-xs font-semibold text-[#111113] placeholder:font-sans placeholder:font-normal placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24]"
                        />
                      </div>
                    </div>

                    {shippingFormError && (
                      <p
                        role="alert"
                        className="text-xs font-medium text-rose-700 dark:text-rose-300"
                      >
                        {shippingFormError}
                      </p>
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={isBusy}
                        className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>Confirmar despacho</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setShippingOrderId(null)
                          setShippingFormError(null)
                        }}
                        className="inline-flex h-10 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-[#27272A] dark:bg-[#161619] dark:text-zinc-300 dark:hover:bg-zinc-800"
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                )}

                {/* Inline Admin Cancel / Resolve confirmation */}
                {isAdmin && isConfirmCancelOpen && (
                  <div className="rounded-xl bg-rose-50 p-3 text-xs text-rose-950 ring-1 ring-rose-200 space-y-2.5 dark:bg-rose-950/50 dark:text-rose-100 dark:ring-rose-900/70">
                    <p className="font-semibold">
                      ¿Marcar {order.reference} como cancelado / resuelto?
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void handleUpdateFulfillment(order, 'cancelled')
                        }
                        className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>Sí, cancelar / resolver</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmCancelOrderId(null)}
                        className="inline-flex h-9 items-center justify-center rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-900 hover:bg-rose-100/50 dark:border-rose-800 dark:bg-[#161619] dark:text-rose-200 dark:hover:bg-rose-950/60"
                      >
                        Volver
                      </button>
                    </div>
                  </div>
                )}

                {/* Fulfillment Action Buttons */}
                {!isFinished && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-[#E4E4E7] pt-3 dark:border-[#27272A]">
                    {!isOutOfStockPaid &&
                      order.fulfillment_status === 'pending' && (
                        <button
                          type="button"
                          disabled={updatingOrderId !== null}
                          onClick={() =>
                            void handleUpdateFulfillment(order, 'packed')
                          }
                          className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] px-3 text-xs font-bold text-[#111113] transition-colors hover:bg-zinc-200 disabled:opacity-50 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                        >
                          {isBusy ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Box className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>Marcar empacado</span>
                        </button>
                      )}

                    {!isOutOfStockPaid &&
                      (order.fulfillment_status === 'pending' ||
                        order.fulfillment_status === 'packed') &&
                      (isPickup ? (
                        <button
                          type="button"
                          disabled={updatingOrderId !== null}
                          onClick={() =>
                            void handleUpdateFulfillment(order, 'delivered')
                          }
                          className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <PackageCheck
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          )}
                          <span>Entregado</span>
                        </button>
                      ) : (
                        !isShippingFormOpen && (
                          <button
                            type="button"
                            disabled={updatingOrderId !== null}
                            onClick={() => openShippingForm(order)}
                            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-50"
                          >
                            <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Despachado</span>
                          </button>
                        )
                      ))}

                    {!isOutOfStockPaid &&
                      order.fulfillment_status === 'shipped' && (
                        <button
                          type="button"
                          disabled={updatingOrderId !== null}
                          onClick={() =>
                            void handleUpdateFulfillment(order, 'delivered')
                          }
                          className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 active:bg-emerald-800 disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <PackageCheck
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          )}
                          <span>Marcar entregado</span>
                        </button>
                      )}

                    {canAdminCancel && !isConfirmCancelOpen && (
                      <button
                        type="button"
                        disabled={updatingOrderId !== null}
                        onClick={() => {
                          setConfirmCancelOrderId(order.id)
                          setShippingOrderId(null)
                        }}
                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 text-xs font-bold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800/80 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70"
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Cancelar / Resolver</span>
                      </button>
                    )}
                  </div>
                )}
              </article>
            )
          })}
          </div>
        </div>
      )}
    </section>
  )
}
