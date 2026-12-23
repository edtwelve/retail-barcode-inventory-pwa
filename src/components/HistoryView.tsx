import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Clock,
  CreditCard,
  Globe,
  Loader2,
  Package,
  Percent,
  Receipt,
  RefreshCw,
  Store,
  Tag,
  User,
  Wallet,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import type {
  InventoryMovementWithDetails,
  MovementType,
  PaymentMethod,
  PaymentStatus,
  Product,
  SalesChannel,
  UserProfile,
  Variant,
  VariantWithProduct,
} from '../types/database'

type DateRangeFilter = 'today' | '7d' | 'month' | 'all'
type AdminMovementFilter = 'all' | 'ventas' | 'entradas' | 'ajustes'
type AdminChannelFilter = 'all' | SalesChannel

interface WebCommissionSummary {
  paidOrdersCount: number
  grossSalesCop: number
  commissionCop: number
}

interface RawVariantWithProductRow extends Variant {
  product: Product | Product[] | null
}

interface RawProfileRow {
  full_name: string
}

interface RawMovementRow {
  id: string
  variant_id: string
  movement_type: string
  quantity_delta: number
  created_at: string
  variant?: RawVariantWithProductRow | RawVariantWithProductRow[] | null
  profile?: RawProfileRow | RawProfileRow[] | null
  [key: string]: unknown
}

interface HistoryLoadState {
  attempt: number
  range: DateRangeFilter
  items: InventoryMovementWithDetails[]
  webSummary: WebCommissionSummary
  webSummaryError: string | null
  error: string | null
}

const EMPTY_WEB_SUMMARY: WebCommissionSummary = {
  paidOrdersCount: 0,
  grossSalesCop: 0,
  commissionCop: 0,
}

const DATE_RANGE_OPTIONS: readonly { id: DateRangeFilter; label: string }[] = [
  { id: 'today', label: 'Hoy' },
  { id: '7d', label: '7 días' },
  { id: 'month', label: 'Este mes' },
  { id: 'all', label: 'Todo' },
]

const ADMIN_TYPE_FILTERS: readonly {
  id: AdminMovementFilter
  label: string
}[] = [
  { id: 'all', label: 'Todos' },
  { id: 'ventas', label: 'Ventas' },
  { id: 'entradas', label: 'Entradas' },
  { id: 'ajustes', label: 'Ajustes' },
]

const ADMIN_CHANNEL_FILTERS: readonly {
  id: AdminChannelFilter
  label: string
}[] = [
  { id: 'all', label: 'Todos' },
  { id: 'tienda_fisica', label: 'Tienda física' },
  { id: 'web', label: 'Web' },
]

const PAYMENT_METHODS_ORDER: readonly PaymentMethod[] = [
  'efectivo',
  'nequi',
  'daviplata',
  'transferencia',
  'tarjeta',
  'mixto',
  'wompi',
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

const MOVEMENT_TYPE_META: Record<
  MovementType,
  { label: string; badgeClassName: string }
> = {
  venta: {
    label: 'Venta',
    badgeClassName:
      'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
  },
  entrada: {
    label: 'Entrada',
    badgeClassName:
      'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300',
  },
  devolucion: {
    label: 'Devolución',
    badgeClassName:
      'bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300',
  },
  reserva: {
    label: 'Reserva',
    badgeClassName:
      'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200',
  },
  ajuste: {
    label: 'Ajuste',
    badgeClassName:
      'bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200',
  },
}

const HISTORY_STAFF_SELECT =
  '*, variant:variants(id, product_id, barcode, is_internal_barcode, is_archived, archived_at, sku, option1_value, option2_value, price_cop, stock_qty, image_url, product:products(id, handle, title, vendor))'

const HISTORY_ADMIN_SELECT =
  '*, variant:variants(id, product_id, barcode, is_internal_barcode, is_archived, archived_at, sku, option1_value, option2_value, price_cop, stock_qty, image_url, product:products(id, handle, title, vendor)), profile:profiles(full_name)'

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
})

const dateTimeFormatter = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function getLocalRangeStartIso(range: DateRangeFilter): string | null {
  if (range === 'all') {
    return null
  }

  const now = new Date()
  const year = now.getFullYear()
  const month = now.getMonth()
  const day = now.getDate()

  if (range === 'today') {
    return new Date(year, month, day, 0, 0, 0, 0).toISOString()
  }

  if (range === '7d') {
    return new Date(year, month, day - 6, 0, 0, 0, 0).toISOString()
  }

  return new Date(year, month, 1, 0, 0, 0, 0).toISOString()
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

function readOptionalString(
  source: Record<string, unknown>,
  keys: readonly string[]
): string | null {
  for (const key of keys) {
    const val = source[key]
    if (typeof val === 'string' && val.trim() !== '') {
      return val
    }
  }
  return null
}

function parseMovementType(value: unknown): MovementType {
  if (
    value === 'entrada' ||
    value === 'venta' ||
    value === 'reserva' ||
    value === 'ajuste' ||
    value === 'devolucion'
  ) {
    return value
  }
  return 'ajuste'
}

function parsePaymentMethod(value: unknown): PaymentMethod | null {
  if (
    value === 'efectivo' ||
    value === 'nequi' ||
    value === 'daviplata' ||
    value === 'transferencia' ||
    value === 'tarjeta' ||
    value === 'mixto' ||
    value === 'wompi'
  ) {
    return value
  }
  return null
}

function parsePaymentStatus(value: unknown): PaymentStatus | null {
  if (value === 'completo' || value === 'parcial' || value === 'pendiente') {
    return value
  }
  return null
}

function normalizeVariant(
  rawVariant: RawVariantWithProductRow | RawVariantWithProductRow[] | null | undefined
): VariantWithProduct | null {
  const row = Array.isArray(rawVariant) ? rawVariant[0] : rawVariant
  if (!row) return null

  const product = Array.isArray(row.product) ? row.product[0] : row.product
  if (!product) return null

  return {
    id: row.id,
    product_id: row.product_id,
    barcode: row.barcode,
    is_internal_barcode: row.is_internal_barcode,
    is_archived: Boolean(row.is_archived),
    archived_at: row.archived_at ?? null,
    sku: row.sku,
    option1_value: row.option1_value,
    option2_value: row.option2_value,
    price_cop: row.price_cop,
    stock_qty: row.stock_qty,
    image_url: row.image_url,
    product,
  }
}

function normalizeMovementRow(
  raw: RawMovementRow,
  fallbackProfilesById?: Record<string, string>
): InventoryMovementWithDetails {
  const movementType = parseMovementType(raw.movement_type)
  const quantityDelta =
    readOptionalNumber(raw, ['quantity_delta', 'qty_delta', 'delta']) ?? 0
  const userId = readOptionalString(raw, [
    'user_id',
    'performed_by',
    'created_by',
    'profile_id',
  ])

  const embeddedProfile = Array.isArray(raw.profile)
    ? raw.profile[0]
    : raw.profile
  const resolvedFullName =
    embeddedProfile && typeof embeddedProfile.full_name === 'string'
      ? embeddedProfile.full_name
      : userId && fallbackProfilesById?.[userId]
        ? fallbackProfilesById[userId]
        : null

  const listPriceCop = readOptionalNumber(raw, [
    'list_price_cop',
    'unit_list_price_cop',
  ])
  const salePriceCop = readOptionalNumber(raw, [
    'sale_price_cop',
    'unit_sale_price_cop',
  ])
  const discountCop =
    readOptionalNumber(raw, ['discount_cop', 'total_discount_cop']) ?? 0
  const amountPaidCop =
    readOptionalNumber(raw, ['amount_paid_cop', 'paid_cop']) ?? 0
  const balanceDueCop =
    readOptionalNumber(raw, [
      'balance_due_cop',
      'pending_balance_cop',
      'balance_cop',
    ]) ?? 0

  const explicitTotalCop = readOptionalNumber(raw, [
    'total_cop',
    'total_sale_cop',
    'total_amount_cop',
  ])
  const computedTotalCop =
    explicitTotalCop !== null
      ? explicitTotalCop
      : movementType === 'venta'
        ? amountPaidCop + balanceDueCop > 0
          ? amountPaidCop + balanceDueCop
          : salePriceCop !== null
            ? salePriceCop * Math.max(1, Math.abs(quantityDelta))
            : null
        : null

  const paymentMethod = parsePaymentMethod(raw.payment_method)
  const webOrderId = readOptionalString(raw, ['web_order_id'])
  const salesChannel: SalesChannel =
    raw.sales_channel === 'web' || raw.sales_channel === 'tienda_fisica'
      ? raw.sales_channel
      : webOrderId || paymentMethod === 'wompi'
        ? 'web'
        : 'tienda_fisica'

  const resolvedProfile = resolvedFullName
    ? { full_name: resolvedFullName }
    : null

  return {
    id: String(raw.id),
    variant_id: String(raw.variant_id),
    user_id: userId,
    movement_type: movementType,
    quantity_delta: quantityDelta,
    stock_after: readOptionalNumber(raw, [
      'stock_after',
      'new_stock',
      'resulting_stock',
    ]),
    list_price_cop: listPriceCop,
    sale_price_cop: salePriceCop,
    discount_cop: discountCop,
    total_cop: computedTotalCop,
    amount_paid_cop: amountPaidCop,
    balance_due_cop: balanceDueCop,
    payment_method: paymentMethod,
    payment_status: parsePaymentStatus(raw.payment_status),
    sales_channel: salesChannel,
    web_order_id: webOrderId,
    note: typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim() : null,
    created_at: String(raw.created_at),
    variant: normalizeVariant(raw.variant),
    profile: resolvedProfile,
    profiles: resolvedProfile,
  }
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

function formatLocalDateTime(isoString: string): string {
  const parsed = new Date(isoString)
  if (Number.isNaN(parsed.getTime())) {
    return isoString
  }
  return dateTimeFormatter.format(parsed)
}

export interface HistoryViewProps {
  profile: UserProfile
}

export function HistoryView({ profile }: HistoryViewProps) {
  const isAdmin = profile.role === 'admin'

  const [dateRange, setDateRange] = useState<DateRangeFilter>('today')
  const [onlyPendingBalances, setOnlyPendingBalances] = useState(false)
  const [adminTypeFilter, setAdminTypeFilter] =
    useState<AdminMovementFilter>('all')
  const [adminChannelFilter, setAdminChannelFilter] =
    useState<AdminChannelFilter>('all')

  const [loadAttempt, setLoadAttempt] = useState(0)
  const [loadState, setLoadState] = useState<HistoryLoadState | null>(null)

  const reloadHistory = useCallback(() => {
    setLoadAttempt((prev) => prev + 1)
  }, [])

  useEffect(() => {
    let active = true

    async function fetchMovements(range: DateRangeFilter, attempt: number) {
      const startIso = getLocalRangeStartIso(range)

      try {
        let query = supabase
          .from('inventory_movements')
          .select(isAdmin ? HISTORY_ADMIN_SELECT : HISTORY_STAFF_SELECT)
          .order('created_at', { ascending: false })

        if (startIso) {
          query = query.gte('created_at', startIso)
        }

        if (!isAdmin) {
          query = query.eq('movement_type', 'venta')
        }

        const webOrdersPromise = isAdmin
          ? (() => {
              let webQuery = supabase
                .from('web_orders')
                .select('id, subtotal_cop, commission_cop, paid_at')
                .eq('payment_status', 'paid')
              if (startIso) {
                webQuery = webQuery.gte('paid_at', startIso)
              }
              return webQuery
            })()
          : Promise.resolve({ data: null, error: null })

        const [primaryResponse, webOrdersResponse] = await Promise.all([
          query,
          webOrdersPromise,
        ])
        if (!active) return

        let webSummary: WebCommissionSummary = EMPTY_WEB_SUMMARY
        let webSummaryError: string | null = null

        if (isAdmin) {
          if (webOrdersResponse.error) {
            webSummaryError =
              'No se pudo consultar el resumen de pedidos web para este rango.'
          } else if (Array.isArray(webOrdersResponse.data)) {
            let grossSalesCop = 0
            let commissionCop = 0
            for (const row of webOrdersResponse.data as Record<
              string,
              unknown
            >[]) {
              grossSalesCop += readOptionalNumber(row, ['subtotal_cop']) ?? 0
              commissionCop += readOptionalNumber(row, ['commission_cop']) ?? 0
            }
            webSummary = {
              paidOrdersCount: webOrdersResponse.data.length,
              grossSalesCop,
              commissionCop,
            }
          }
        }

        let rawRows: RawMovementRow[] = []
        let fallbackProfilesById: Record<string, string> | undefined

        if (primaryResponse.error) {
          const isProfileRelationError =
            isAdmin &&
            (primaryResponse.error.code === 'PGRST200' ||
              primaryResponse.error.message.toLowerCase().includes('profiles'))

          if (!isProfileRelationError) {
            setLoadState((prev) => ({
              attempt,
              range,
              items: prev?.items ?? [],
              webSummary,
              webSummaryError,
              error: 'No se pudo cargar el historial de movimientos.',
            }))
            return
          }

          let fallbackQuery = supabase
            .from('inventory_movements')
            .select(HISTORY_STAFF_SELECT)
            .order('created_at', { ascending: false })

          if (startIso) {
            fallbackQuery = fallbackQuery.gte('created_at', startIso)
          }

          const fallbackResponse = await fallbackQuery
          if (!active) return

          if (fallbackResponse.error) {
            setLoadState((prev) => ({
              attempt,
              range,
              items: prev?.items ?? [],
              webSummary,
              webSummaryError,
              error: 'No se pudo cargar el historial de movimientos.',
            }))
            return
          }

          rawRows = (fallbackResponse.data ?? []) as unknown as RawMovementRow[]

          const userIds = Array.from(
            new Set(
              rawRows
                .map((row) =>
                  readOptionalString(row, [
                    'user_id',
                    'performed_by',
                    'created_by',
                    'profile_id',
                  ])
                )
                .filter((id): id is string => id !== null)
            )
          )

          if (userIds.length > 0) {
            const { data: profilesData } = await supabase
              .from('profiles')
              .select('id, full_name')
              .in('id', userIds)

            if (!active) return

            if (Array.isArray(profilesData)) {
              fallbackProfilesById = Object.fromEntries(
                profilesData
                  .filter(
                    (row): row is { id: string; full_name: string } =>
                      typeof row.id === 'string' &&
                      typeof row.full_name === 'string'
                  )
                  .map((row) => [row.id, row.full_name])
              )
            }
          }
        } else {
          rawRows = (primaryResponse.data ?? []) as unknown as RawMovementRow[]
        }

        const normalized = rawRows
          .map((row) => normalizeMovementRow(row, fallbackProfilesById))
          .filter((movement) => {
            if (!isAdmin) {
              if (movement.movement_type !== 'venta') return false
              if (movement.sales_channel === 'web') return false
              if (movement.user_id && movement.user_id !== profile.id) {
                return false
              }
            }
            return true
          })

        setLoadState({
          attempt,
          range,
          items: normalized,
          webSummary,
          webSummaryError,
          error: null,
        })
      } catch {
        if (!active) return
        setLoadState((prev) => ({
          attempt,
          range,
          items: prev?.items ?? [],
          webSummary: prev?.webSummary ?? EMPTY_WEB_SUMMARY,
          webSummaryError: prev?.webSummaryError ?? null,
          error: 'Error de conexión al consultar el historial.',
        }))
      }
    }

    void fetchMovements(dateRange, loadAttempt)

    return () => {
      active = false
    }
  }, [dateRange, isAdmin, loadAttempt, profile.id])

  const movements = useMemo(() => loadState?.items ?? [], [loadState])
  const webSummary = useMemo(
    () => (isAdmin ? loadState?.webSummary ?? EMPTY_WEB_SUMMARY : EMPTY_WEB_SUMMARY),
    [isAdmin, loadState]
  )
  const webSummaryError =
    isAdmin &&
    loadState !== null &&
    loadState.attempt === loadAttempt &&
    loadState.range === dateRange
      ? loadState.webSummaryError
      : null
  const isInitialLoading = loadState === null
  const isRefreshing =
    loadState !== null &&
    (loadState.attempt !== loadAttempt || loadState.range !== dateRange)
  const loadError =
    loadState !== null &&
    loadState.attempt === loadAttempt &&
    loadState.range === dateRange
      ? loadState.error
      : null

  // Cash register summary computed strictly over 'venta' movements in the active date range (respecting admin channel filter)
  const cashSummary = useMemo(() => {
    let totalCollected = 0
    let totalPending = 0
    let totalDiscounts = 0
    let salesCount = 0
    let pendingCount = 0

    const byMethod: Record<PaymentMethod, { amount: number; count: number }> = {
      efectivo: { amount: 0, count: 0 },
      nequi: { amount: 0, count: 0 },
      daviplata: { amount: 0, count: 0 },
      transferencia: { amount: 0, count: 0 },
      tarjeta: { amount: 0, count: 0 },
      mixto: { amount: 0, count: 0 },
      wompi: { amount: 0, count: 0 },
    }

    for (const movement of movements) {
      if (movement.movement_type !== 'venta') continue
      if (
        isAdmin &&
        adminChannelFilter !== 'all' &&
        (movement.sales_channel ?? 'tienda_fisica') !== adminChannelFilter
      ) {
        continue
      }

      salesCount += 1
      totalCollected += movement.amount_paid_cop
      totalPending += movement.balance_due_cop
      totalDiscounts += movement.discount_cop

      if (
        movement.payment_status === 'parcial' ||
        movement.payment_status === 'pendiente'
      ) {
        pendingCount += 1
      }

      if (movement.payment_method) {
        byMethod[movement.payment_method].amount += movement.amount_paid_cop
        byMethod[movement.payment_method].count += 1
      }
    }

    return {
      totalCollected,
      totalPending,
      totalDiscounts,
      salesCount,
      pendingCount,
      byMethod,
    }
  }, [adminChannelFilter, isAdmin, movements])

  const filteredMovements = useMemo(() => {
    return movements.filter((movement) => {
      if (onlyPendingBalances) {
        if (
          movement.payment_status !== 'parcial' &&
          movement.payment_status !== 'pendiente'
        ) {
          return false
        }
      }

      if (isAdmin && adminChannelFilter !== 'all') {
        const channel = movement.sales_channel ?? 'tienda_fisica'
        if (channel !== adminChannelFilter) {
          return false
        }
      }

      if (isAdmin && adminTypeFilter !== 'all') {
        if (adminTypeFilter === 'ventas' && movement.movement_type !== 'venta') {
          return false
        }
        if (
          adminTypeFilter === 'entradas' &&
          movement.movement_type !== 'entrada'
        ) {
          return false
        }
        if (
          adminTypeFilter === 'ajustes' &&
          movement.movement_type !== 'ajuste' &&
          movement.movement_type !== 'reserva' &&
          movement.movement_type !== 'devolucion'
        ) {
          return false
        }
      }

      return true
    })
  }, [
    adminChannelFilter,
    adminTypeFilter,
    isAdmin,
    movements,
    onlyPendingBalances,
  ])

  const activeRangeLabel =
    DATE_RANGE_OPTIONS.find((option) => option.id === dateRange)?.label ?? 'Hoy'

  return (
    <section
      aria-label={isAdmin ? 'Historial de inventario y caja' : 'Mis ventas'}
      className="space-y-4"
    >
      {/* Filters card */}
      <div className="rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-[#E4E4E7] space-y-3 md:p-4 dark:bg-[#161619] dark:ring-[#27272A]">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center justify-between gap-2 md:justify-start">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#B91C1C]/10 text-[#B91C1C] dark:bg-[#DC2626]/20 dark:text-[#EF4444]">
                {isAdmin ? (
                  <Wallet className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Receipt className="h-4 w-4" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-sm font-bold text-[#111113] dark:text-[#F4F4F5]">
                  {isAdmin ? 'Historial y Caja' : 'Mis Ventas'}
                </h1>
                <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                  Corte en hora local · {activeRangeLabel}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={isInitialLoading || isRefreshing}
              onClick={reloadHistory}
              aria-label="Actualizar historial"
              title="Actualizar historial"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 md:hidden dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <RefreshCw
                className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {/* Date range pills */}
            <div
              role="group"
              aria-label="Filtrar por rango de fecha"
              className="grid flex-1 grid-cols-4 gap-1.5 md:flex md:flex-initial"
            >
              {DATE_RANGE_OPTIONS.map((option) => {
                const active = dateRange === option.id
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDateRange(option.id)}
                    className={`inline-flex h-9 items-center justify-center rounded-xl px-2 text-xs font-semibold transition-colors md:px-3 ${
                      active
                        ? 'bg-[#B91C1C] text-white shadow-xs dark:bg-[#DC2626]'
                        : 'bg-[#F5F5F6] text-zinc-700 hover:bg-zinc-200 dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              disabled={isInitialLoading || isRefreshing}
              onClick={reloadHistory}
              aria-label="Actualizar historial"
              title="Actualizar historial"
              className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 md:inline-flex dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <RefreshCw
                className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {/* Admin filters & pending balance toggle */}
        <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:justify-between">
          {isAdmin && (
            <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:gap-3">
              <div
                role="group"
                aria-label="Filtrar por tipo de movimiento"
                className="flex flex-wrap items-center gap-1.5"
              >
                {ADMIN_TYPE_FILTERS.map((filter) => {
                  const active = adminTypeFilter === filter.id
                  return (
                    <button
                      key={filter.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setAdminTypeFilter(filter.id)}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-[#111113] text-white dark:bg-[#F4F4F5] dark:text-[#111113]'
                          : 'bg-[#F5F5F6] text-zinc-700 hover:bg-zinc-200 dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {filter.label}
                    </button>
                  )
                })}
              </div>

              <div
                role="group"
                aria-label="Filtrar por canal de venta"
                className="flex flex-wrap items-center gap-1.5"
              >
                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                  Canal:
                </span>
                {ADMIN_CHANNEL_FILTERS.map((filter) => {
                  const active = adminChannelFilter === filter.id
                  return (
                    <button
                      key={filter.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setAdminChannelFilter(filter.id)}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-[#B91C1C] text-white dark:bg-[#DC2626]'
                          : 'bg-[#F5F5F6] text-zinc-700 hover:bg-zinc-200 dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {filter.id === 'tienda_fisica' && (
                        <Store className="h-3 w-3" aria-hidden="true" />
                      )}
                      {filter.id === 'web' && (
                        <Globe className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{filter.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Quick toggle: Solo saldos pendientes */}
          <div className="flex items-center justify-between gap-3 rounded-xl bg-[#F5F5F6] px-3 py-2 md:ml-auto md:w-auto dark:bg-[#0B0B0D]">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]">
                Solo saldos pendientes
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {cashSummary.pendingCount === 0
                  ? 'Sin abonos parciales ni saldos pendientes'
                  : `${cashSummary.pendingCount} ${
                      cashSummary.pendingCount === 1
                        ? 'venta con saldo pendiente'
                        : 'ventas con saldo pendiente'
                    }`}
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={onlyPendingBalances}
              aria-label="Solo saldos pendientes"
              onClick={() => setOnlyPendingBalances((prev) => !prev)}
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                onlyPendingBalances
                  ? 'bg-amber-500 dark:bg-amber-500'
                  : 'bg-zinc-300 dark:bg-zinc-700'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                  onlyPendingBalances ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Error banner */}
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
            onClick={reloadHistory}
            className="shrink-0 font-bold underline underline-offset-2"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Metrics summary grid */}
      <div
        className={`grid grid-cols-1 gap-4 md:grid-cols-2 ${
          isAdmin ? 'xl:grid-cols-3' : ''
        }`}
      >
        {/* Cash Register Summary Card */}
        <div className="flex h-full flex-col justify-between gap-3.5 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]">
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <Calendar
                  className="h-4 w-4 shrink-0 text-[#B91C1C] dark:text-[#DC2626]"
                  aria-hidden="true"
                />
                <h2 className="truncate text-sm font-bold text-[#111113] dark:text-[#F4F4F5]">
                  Resumen de Caja
                </h2>
              </div>
              <span className="shrink-0 rounded-full bg-[#F5F5F6] px-2.5 py-0.5 text-[11px] font-semibold text-zinc-600 dark:bg-[#0B0B0D] dark:text-zinc-300">
                {cashSummary.salesCount}{' '}
                {cashSummary.salesCount === 1 ? 'venta' : 'ventas'}
              </span>
            </div>

            {/* Main metrics */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="min-w-0 rounded-xl bg-emerald-50 p-3 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:ring-emerald-900/70">
                <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                  Total recaudado
                </p>
                <p className="mt-1 truncate text-lg font-extrabold text-emerald-700 dark:text-emerald-400">
                  {copFormatter.format(cashSummary.totalCollected)}
                </p>
              </div>

              <div className="min-w-0 rounded-xl bg-amber-50 p-3 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:ring-amber-900/70">
                <p className="text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                  Por cobrar / Saldo
                </p>
                <p className="mt-1 truncate text-lg font-extrabold text-amber-700 dark:text-amber-300">
                  {copFormatter.format(cashSummary.totalPending)}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F5F5F6] px-3 py-2 text-xs dark:bg-[#0B0B0D]">
            <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-zinc-600 dark:text-zinc-400">
              <Tag
                className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400"
                aria-hidden="true"
              />
              <span className="truncate">Total descuentos otorgados</span>
            </span>
            <span
              className={`shrink-0 font-bold ${
                cashSummary.totalDiscounts > 0
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              {copFormatter.format(cashSummary.totalDiscounts)}
            </span>
          </div>
        </div>

        {/* Payment method breakdown card */}
        <div className="flex h-full flex-col justify-between gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]">
          <div className="space-y-3">
            <div className="flex items-center gap-1.5">
              <CreditCard
                className="h-4 w-4 shrink-0 text-[#B91C1C] dark:text-[#DC2626]"
                aria-hidden="true"
              />
              <h2 className="truncate text-sm font-bold text-[#111113] dark:text-[#F4F4F5]">
                Recaudo por método de pago
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-2 2xl:grid-cols-3">
              {PAYMENT_METHODS_ORDER.map((method) => {
                const entry = cashSummary.byMethod[method]
                const hasValue = entry.amount > 0 || entry.count > 0
                return (
                  <div
                    key={method}
                    className={`min-w-0 rounded-xl px-2.5 py-2 ring-1 ${
                      hasValue
                        ? 'bg-[#F5F5F6] ring-[#E4E4E7] dark:bg-[#0B0B0D] dark:ring-[#27272A]'
                        : 'bg-zinc-50/70 opacity-65 ring-zinc-200/70 dark:bg-[#0B0B0D]/50 dark:ring-zinc-800/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="truncate font-medium text-zinc-600 dark:text-zinc-400">
                        {PAYMENT_METHOD_LABELS[method]}
                      </span>
                      {entry.count > 0 && (
                        <span className="shrink-0 text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">
                          ({entry.count})
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs font-bold text-[#111113] dark:text-[#F4F4F5]">
                      {copFormatter.format(entry.amount)}
                    </p>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        {/* Admin-only Web & 3% Commission Summary Card */}
        {isAdmin && (
          <div className="flex h-full flex-col justify-between gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-[#E4E4E7] md:col-span-2 xl:col-span-1 dark:bg-[#161619] dark:ring-[#27272A]">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <Percent
                    className="h-4 w-4 shrink-0 text-[#B91C1C] dark:text-[#DC2626]"
                    aria-hidden="true"
                  />
                  <h2 className="truncate text-sm font-bold text-[#111113] dark:text-[#F4F4F5]">
                    Resumen Web y Comisión (3%)
                  </h2>
                </div>
                <span className="shrink-0 rounded-full bg-[#F5F5F6] px-2.5 py-0.5 text-[11px] font-semibold text-zinc-600 dark:bg-[#0B0B0D] dark:text-zinc-300">
                  {webSummary.paidOrdersCount}{' '}
                  {webSummary.paidOrdersCount === 1
                    ? 'pedido pagado'
                    : 'pedidos pagados'}
                </span>
              </div>

              {webSummaryError ? (
                <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-800 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-200 dark:ring-rose-900/70">
                  {webSummaryError}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="min-w-0 rounded-xl bg-[#F5F5F6] p-3 ring-1 ring-[#E4E4E7] dark:bg-[#0B0B0D] dark:ring-[#27272A]">
                    <p className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                      Ventas brutas web
                    </p>
                    <p className="mt-1 truncate text-lg font-extrabold text-[#111113] dark:text-[#F4F4F5]">
                      {copFormatter.format(webSummary.grossSalesCop)}
                    </p>
                  </div>

                  <div className="min-w-0 rounded-xl bg-emerald-50 p-3 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:ring-emerald-900/70">
                    <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                      Comisión web (3%)
                    </p>
                    <p className="mt-1 truncate text-lg font-extrabold text-emerald-700 dark:text-emerald-400">
                      {copFormatter.format(webSummary.commissionCop)}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Liquidación sobre pedidos web pagados ({activeRangeLabel}) según
              fecha de pago local.
            </p>
          </div>
        )}
      </div>

      {/* Chronological list */}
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
            Cargando movimientos...
          </p>
        </div>
      ) : filteredMovements.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-white px-6 py-10 text-center shadow-sm ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F5F5F6] text-zinc-500 dark:bg-[#0B0B0D] dark:text-zinc-400">
            <Package className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-semibold text-[#111113] dark:text-[#F4F4F5]">
            No hay movimientos para mostrar
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {onlyPendingBalances
              ? 'No se encontraron ventas con saldo pendiente en este rango.'
              : 'Prueba cambiando el rango de fechas o los filtros seleccionados.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="px-1 text-xs text-zinc-500 dark:text-zinc-400">
            <strong className="text-[#111113] dark:text-[#F4F4F5]">
              {filteredMovements.length}
            </strong>{' '}
            {filteredMovements.length === 1 ? 'movimiento' : 'movimientos'}
          </p>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {filteredMovements.map((movement) => {
            const typeMeta = MOVEMENT_TYPE_META[movement.movement_type]
            const isSale = movement.movement_type === 'venta'
            const deltaText =
              movement.quantity_delta > 0
                ? `+${movement.quantity_delta}`
                : String(movement.quantity_delta)
            const specs = movement.variant
              ? formatVariantSpecs(movement.variant)
              : ''
            const hasDiscount = movement.discount_cop > 0
            const hasPendingBalance =
              movement.balance_due_cop > 0 ||
              movement.payment_status === 'parcial' ||
              movement.payment_status === 'pendiente'

            return (
              <article
                key={movement.id}
                className="flex h-full flex-col justify-between gap-2.5 rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]"
              >
                <div className="space-y-2.5">
                  {/* Top row: product info + badges */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      {movement.variant?.product.vendor && (
                        <p className="truncate text-[10px] font-bold uppercase tracking-wider text-[#B91C1C] dark:text-red-400">
                          {movement.variant.product.vendor}
                        </p>
                      )}
                      <h3 className="line-clamp-2 break-words text-sm font-bold leading-snug text-[#111113] dark:text-[#F4F4F5]">
                        {movement.variant?.product.title ??
                          'Producto sin referencia'}
                      </h3>
                      {specs && (
                        <p className="truncate text-xs text-zinc-600 dark:text-zinc-400">
                          {specs}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <div className="flex items-center gap-1.5">
                        {isAdmin && movement.sales_channel === 'web' && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300">
                            <Globe className="h-2.5 w-2.5" aria-hidden="true" />
                            <span>Web</span>
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${typeMeta.badgeClassName}`}
                        >
                          {typeMeta.label}
                        </span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 font-mono text-xs font-extrabold ${
                            movement.quantity_delta > 0
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                          }`}
                        >
                          {deltaText}
                        </span>
                      </div>

                      {movement.stock_after !== null && (
                        <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                          Stock final:{' '}
                          <strong className="text-[#111113] dark:text-[#F4F4F5]">
                            {movement.stock_after}
                          </strong>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Sale financial details */}
                  {isSale && (
                    <div className="rounded-xl bg-[#F5F5F6] p-2.5 space-y-1.5 dark:bg-[#0B0B0D]">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          {movement.total_cop !== null && (
                            <span className="font-bold text-[#111113] dark:text-[#F4F4F5]">
                              Total: {copFormatter.format(movement.total_cop)}
                            </span>
                          )}
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                            Cobrado: {copFormatter.format(movement.amount_paid_cop)}
                          </span>
                        </div>

                        {movement.payment_method && (
                          <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-zinc-700 ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:text-zinc-200 dark:ring-[#27272A]">
                            {PAYMENT_METHOD_LABELS[movement.payment_method]}
                          </span>
                        )}
                      </div>

                      {(hasDiscount || hasPendingBalance) && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {hasDiscount && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-950/70 dark:text-amber-200">
                              <Tag className="h-3 w-3" aria-hidden="true" />
                              <span>
                                Descuento -
                                {copFormatter.format(movement.discount_cop)}
                              </span>
                            </span>
                          )}

                          {hasPendingBalance && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-950/70 dark:text-amber-200">
                              <AlertTriangle
                                className="h-3 w-3"
                                aria-hidden="true"
                              />
                              <span>
                                {movement.payment_status === 'parcial'
                                  ? 'Abono parcial'
                                  : 'Saldo pendiente'}
                                {movement.balance_due_cop > 0
                                  ? ` · Debe ${copFormatter.format(
                                      movement.balance_due_cop
                                    )}`
                                  : ''}
                              </span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Note */}
                  {movement.note && (
                    <p className="break-words rounded-lg border border-[#E4E4E7] bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-700 dark:border-[#27272A] dark:bg-[#0B0B0D]/60 dark:text-zinc-300">
                      <span className="font-semibold text-zinc-500 dark:text-zinc-400">
                        Nota:{' '}
                      </span>
                      {movement.note}
                    </p>
                  )}
                </div>

                {/* Footer: timestamp + admin performer */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E4E4E7] pt-2 text-[11px] text-zinc-500 dark:border-[#27272A] dark:text-zinc-400">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    <time dateTime={movement.created_at}>
                      {formatLocalDateTime(movement.created_at)}
                    </time>
                  </span>

                  {isAdmin &&
                    (movement.profile?.full_name ? (
                      <span className="inline-flex items-center gap-1 font-medium text-zinc-600 dark:text-zinc-300">
                        <User className="h-3 w-3" aria-hidden="true" />
                        <span>{movement.profile.full_name}</span>
                      </span>
                    ) : movement.sales_channel === 'web' ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-indigo-700 dark:text-indigo-300">
                        <Globe className="h-3 w-3" aria-hidden="true" />
                        <span>Tienda Web (Wompi)</span>
                      </span>
                    ) : null)}
                </div>
              </article>
            )
          })}
          </div>
        </div>
      )}
    </section>
  )
}
