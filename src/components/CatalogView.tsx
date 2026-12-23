import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArrowUpDown,
  CheckCircle2,
  Clock,
  Download,
  EyeOff,
  Globe,
  Loader2,
  Package,
  Pencil,
  QrCode,
  RefreshCw,
  RotateCcw,
  ScanBarcode,
  Search,
  ShoppingBag,
  Tag,
  X,
} from 'lucide-react'
import { exportShopifyCsv } from '../lib/csvExport'
import { supabase } from '../lib/supabase'
import type {
  ActiveVariantHold,
  Product,
  ProductStatus,
  RemoveOrArchiveVariantResult,
  ShopifyExportRow,
  UserProfile,
  Variant,
  VariantCost,
  VariantWithProduct,
} from '../types/database'
import { EditVariantModal } from './EditVariantModal'
import { QrLabelSheet } from './QrLabelSheet'
import { SaleConfirmModal } from './SaleConfirmModal'
import { StockAdjustModal } from './StockAdjustModal'

type StockFilter = 'all' | 'in-stock' | 'out-of-stock' | 'archived'
type CatalogQueryMode = 'active' | 'archived'

interface RawVariantWithProductRow extends Variant {
  product: Product | Product[] | null
}

interface CatalogLoadState {
  attempt: number
  mode: CatalogQueryMode
  items: VariantWithProduct[]
  costsByVariantId: Record<string, number>
  holdsByVariantId: Record<string, ActiveVariantHold>
  error: string | null
}

interface CatalogFeedback {
  kind: 'success' | 'empty' | 'error'
  message: string
}

const VARIANT_PUBLIC_SELECT =
  'id, product_id, barcode, is_internal_barcode, is_archived, archived_at, sku, option1_value, option2_value, price_cop, stock_qty, image_url, product:products(id, handle, title, vendor, status)'

function parseActiveHolds(raw: unknown): Record<string, ActiveVariantHold> {
  if (!Array.isArray(raw)) return {}
  const map: Record<string, ActiveVariantHold> = {}
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const variantId =
      typeof record.variant_id === 'string' ? record.variant_id : null
    const rawQty = record.held_qty
    const heldQty =
      typeof rawQty === 'number'
        ? rawQty
        : typeof rawQty === 'string'
          ? Number(rawQty)
          : 0
    if (!variantId || !Number.isFinite(heldQty) || heldQty <= 0) continue
    map[variantId] = {
      variant_id: variantId,
      held_qty: heldQty,
      latest_expires_at:
        typeof record.latest_expires_at === 'string'
          ? record.latest_expires_at
          : null,
    }
  }
  return map
}

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
})

const archivedDateFormatter = new Intl.DateTimeFormat('es-CO', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function formatArchivedDate(value: string | null | undefined): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return archivedDateFormatter.format(date)
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function normalizeVariantRow(
  row: RawVariantWithProductRow
): VariantWithProduct | null {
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

function getStockBadge(stockQty: number): { label: string; className: string } {
  if (stockQty > 2) {
    return {
      label: `Stock: ${stockQty}`,
      className:
        'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300',
    }
  }
  if (stockQty >= 1) {
    return {
      label: `Stock: ${stockQty}`,
      className:
        'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200',
    }
  }
  return {
    label: 'Agotado',
    className:
      'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300',
  }
}

export interface CatalogViewProps {
  profile: UserProfile
  onOpenScanner: () => void
}

export function CatalogView({ profile, onOpenScanner }: CatalogViewProps) {
  const isAdmin = profile.role === 'admin'

  const [loadAttempt, setLoadAttempt] = useState(0)
  const [loadState, setLoadState] = useState<CatalogLoadState | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [stockFilter, setStockFilter] = useState<StockFilter>('all')
  const [selectedVendor, setSelectedVendor] = useState('')

  const [saleVariant, setSaleVariant] = useState<VariantWithProduct | null>(null)
  const [stockVariant, setStockVariant] = useState<VariantWithProduct | null>(
    null
  )
  const [editVariant, setEditVariant] = useState<VariantWithProduct | null>(null)
  const [qrVariant, setQrVariant] = useState<VariantWithProduct | null>(null)

  const [exportingCsv, setExportingCsv] = useState(false)
  const [restoringVariantId, setRestoringVariantId] = useState<string | null>(
    null
  )
  const [togglingProductId, setTogglingProductId] = useState<string | null>(
    null
  )
  const [confirmPublishVariantId, setConfirmPublishVariantId] = useState<
    string | null
  >(null)
  const [catalogFeedback, setCatalogFeedback] =
    useState<CatalogFeedback | null>(null)

  const viewingArchived = isAdmin && stockFilter === 'archived'
  const queryMode: CatalogQueryMode = viewingArchived ? 'archived' : 'active'

  const reloadCatalog = useCallback(() => {
    setLoadAttempt((prev) => prev + 1)
  }, [])

  useEffect(() => {
    let active = true

    async function fetchCatalog(attempt: number, mode: CatalogQueryMode) {
      try {
        const baseQuery = supabase
          .from('variants')
          .select(VARIANT_PUBLIC_SELECT)
          .eq('is_archived', mode === 'archived')

        const variantsPromise =
          mode === 'archived'
            ? baseQuery.order('archived_at', {
                ascending: false,
                nullsFirst: false,
              })
            : baseQuery
                .order('stock_qty', { ascending: false })
                .order('barcode', { ascending: true })

        const holdsPromise =
          mode === 'active'
            ? supabase.rpc('get_active_variant_holds')
            : Promise.resolve({ data: null, error: null })

        const costsPromise = isAdmin
          ? supabase.from('variant_costs').select('variant_id, cost_cop')
          : Promise.resolve({ data: null, error: null })

        const [variantsResult, holdsResult, costsResult] = await Promise.all([
          variantsPromise,
          holdsPromise,
          costsPromise,
        ])

        if (!active) return

        const { data, error } = variantsResult

        if (error) {
          setLoadState((prev) => ({
            attempt,
            mode,
            items: prev?.mode === mode ? prev.items : [],
            costsByVariantId: prev?.mode === mode ? prev.costsByVariantId : {},
            holdsByVariantId: prev?.mode === mode ? prev.holdsByVariantId : {},
            error:
              mode === 'archived'
                ? 'No se pudieron cargar las variantes archivadas.'
                : 'No se pudo cargar el catálogo de inventario.',
          }))
          return
        }

        const rows = (data ?? []) as RawVariantWithProductRow[]
        const normalized: VariantWithProduct[] = []

        for (const row of rows) {
          const item = normalizeVariantRow(row)
          if (item) {
            normalized.push(item)
          }
        }

        if (mode === 'active') {
          normalized.sort((a, b) => {
            if (a.stock_qty === 0 && b.stock_qty > 0) return 1
            if (a.stock_qty > 0 && b.stock_qty === 0) return -1
            const titleDiff = a.product.title.localeCompare(b.product.title, 'es')
            if (titleDiff !== 0) return titleDiff
            return (a.option1_value ?? '').localeCompare(
              b.option1_value ?? '',
              'es',
              { numeric: true }
            )
          })
        }

        const holdsByVariantId =
          mode === 'active' && !holdsResult.error
            ? parseActiveHolds(holdsResult.data)
            : {}

        let costsByVariantId: Record<string, number> = {}
        if (
          isAdmin &&
          !costsResult.error &&
          Array.isArray(costsResult.data)
        ) {
          const costRows = costsResult.data as Pick<
            VariantCost,
            'variant_id' | 'cost_cop'
          >[]
          costsByVariantId = Object.fromEntries(
            costRows
              .filter(
                (row) =>
                  typeof row.variant_id === 'string' &&
                  typeof row.cost_cop === 'number'
              )
              .map((row) => [row.variant_id, row.cost_cop])
          )
        }

        setLoadState({
          attempt,
          mode,
          items: normalized,
          costsByVariantId,
          holdsByVariantId,
          error: null,
        })
      } catch {
        if (!active) return
        setLoadState((prev) => ({
          attempt,
          mode,
          items: prev?.mode === mode ? prev.items : [],
          costsByVariantId: prev?.mode === mode ? prev.costsByVariantId : {},
          holdsByVariantId: prev?.mode === mode ? prev.holdsByVariantId : {},
          error: 'Error de conexión al consultar el catálogo.',
        }))
      }
    }

    void fetchCatalog(loadAttempt, queryMode)

    return () => {
      active = false
    }
  }, [isAdmin, loadAttempt, queryMode])

  const hasCurrentModeData = loadState !== null && loadState.mode === queryMode
  const items = useMemo(
    () => (hasCurrentModeData ? loadState.items : []),
    [hasCurrentModeData, loadState]
  )
  const costsByVariantId = useMemo(
    () => (isAdmin && hasCurrentModeData ? loadState.costsByVariantId : {}),
    [hasCurrentModeData, isAdmin, loadState]
  )
  const holdsByVariantId = useMemo(
    () => (hasCurrentModeData ? loadState.holdsByVariantId : {}),
    [hasCurrentModeData, loadState]
  )
  const isInitialLoading = !hasCurrentModeData
  const isRefreshing =
    hasCurrentModeData && loadState.attempt !== loadAttempt
  const loadError =
    hasCurrentModeData && loadState.attempt === loadAttempt
      ? loadState.error
      : null

  const vendors = useMemo(() => {
    const unique = new Set<string>()
    for (const item of items) {
      const vendor = item.product.vendor?.trim()
      if (vendor) {
        unique.add(vendor)
      }
    }
    return Array.from(unique).sort((a, b) => a.localeCompare(b, 'es'))
  }, [items])

  const stockCounts = useMemo(() => {
    let inStock = 0
    let outOfStock = 0
    for (const item of items) {
      if (item.stock_qty > 0) {
        inStock += 1
      } else {
        outOfStock += 1
      }
    }
    return {
      all: items.length,
      inStock,
      outOfStock,
    }
  }, [items])

  const filteredItems = useMemo(() => {
    const query = normalizeSearchText(searchQuery)
    const tokens = query ? query.split(/\s+/).filter(Boolean) : []

    return items.filter((variant) => {
      if (stockFilter === 'in-stock' && variant.stock_qty <= 0) {
        return false
      }
      if (stockFilter === 'out-of-stock' && variant.stock_qty > 0) {
        return false
      }
      if (
        selectedVendor &&
        (variant.product.vendor?.trim() ?? '') !== selectedVendor
      ) {
        return false
      }

      if (tokens.length === 0) {
        return true
      }

      const haystack = normalizeSearchText(
        [
          variant.product.title,
          variant.product.vendor ?? '',
          variant.option1_value ?? '',
          variant.option2_value ?? '',
          variant.sku ?? '',
          variant.barcode,
        ].join(' ')
      )
      return tokens.every((token) => haystack.includes(token))
    })
  }, [items, searchQuery, stockFilter, selectedVendor])

  const handleExportShopifyCsv = async () => {
    if (!isAdmin || exportingCsv) return

    setExportingCsv(true)
    setCatalogFeedback(null)

    try {
      const { data, error } = await supabase
        .from('shopify_export_view')
        .select('*')

      if (error) {
        setCatalogFeedback({
          kind: 'error',
          message:
            error.message ||
            'No se pudo consultar la vista de exportación de Shopify.',
        })
        return
      }

      const rows = (data ?? []) as ShopifyExportRow[]
      if (rows.length === 0) {
        setCatalogFeedback({
          kind: 'empty',
          message: 'No hay variantes registradas para exportar a Shopify CSV.',
        })
        return
      }

      exportShopifyCsv(rows)
      setCatalogFeedback({
        kind: 'success',
        message: `CSV de Shopify descargado (${rows.length} ${
          rows.length === 1 ? 'fila' : 'filas'
        }).`,
      })
    } catch {
      setCatalogFeedback({
        kind: 'error',
        message: 'Error de conexión al exportar el archivo CSV de Shopify.',
      })
    } finally {
      setExportingCsv(false)
    }
  }

  const handleVariantRemoved = (
    variant: VariantWithProduct,
    result: RemoveOrArchiveVariantResult
  ) => {
    const specs = formatVariantSpecs(variant)
    const label = `${variant.product.vendor ? `${variant.product.vendor} · ` : ''}${
      variant.product.title
    }${specs ? ` (${specs})` : ''}`

    if (result.action === 'deleted') {
      setCatalogFeedback({
        kind: 'success',
        message: result.product_deleted
          ? `Variante eliminada permanentemente junto con su modelo: ${label}.`
          : `Variante eliminada permanentemente del catálogo: ${label}.`,
      })
    } else if (result.action === 'already_archived') {
      setCatalogFeedback({
        kind: 'empty',
        message: `La variante ${label} ya se encontraba archivada.`,
      })
    } else {
      const details: string[] = []
      if (typeof result.stock_cleared === 'number' && result.stock_cleared > 0) {
        details.push(
          `stock ajustado a 0 (-${result.stock_cleared}) en Kardex`
        )
      }
      if (result.barcode_released) {
        details.push(`código ${result.barcode_released} liberado`)
      }
      setCatalogFeedback({
        kind: 'success',
        message: `Variante archivada: ${label}${
          details.length > 0 ? ` (${details.join(' · ')})` : ''
        }.`,
      })
    }

    reloadCatalog()
  }

  const handleToggleProductStatus = async (
    variant: VariantWithProduct,
    forceWithoutPhoto = false
  ) => {
    if (!isAdmin || togglingProductId !== null) return

    const nextStatus: ProductStatus =
      variant.product.status === 'active' ? 'draft' : 'active'

    if (nextStatus === 'active' && !variant.image_url && !forceWithoutPhoto) {
      setConfirmPublishVariantId(variant.id)
      return
    }

    setConfirmPublishVariantId(null)
    setTogglingProductId(variant.product_id)
    setCatalogFeedback(null)

    try {
      const { error } = await supabase.rpc('admin_set_product_status', {
        p_product_id: variant.product_id,
        p_status: nextStatus,
      })

      if (error) {
        setCatalogFeedback({
          kind: 'error',
          message:
            error.message ||
            'No se pudo actualizar el estado web del modelo.',
        })
        return
      }

      setLoadState((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          items: prev.items.map((item) =>
            item.product_id === variant.product_id
              ? {
                  ...item,
                  product: {
                    ...item.product,
                    status: nextStatus,
                  },
                }
              : item
          ),
        }
      })

      const label = `${
        variant.product.vendor ? `${variant.product.vendor} · ` : ''
      }${variant.product.title}`

      setCatalogFeedback({
        kind: 'success',
        message:
          nextStatus === 'active'
            ? `Modelo publicado en tienda web: ${label}.`
            : `Modelo ocultado de tienda web (solo interno): ${label}.`,
      })
    } catch {
      setCatalogFeedback({
        kind: 'error',
        message: 'Error de conexión al cambiar la publicación web del modelo.',
      })
    } finally {
      setTogglingProductId(null)
    }
  }

  const handleRestoreVariant = async (variant: VariantWithProduct) => {
    if (!isAdmin || restoringVariantId !== null) return

    setRestoringVariantId(variant.id)
    setCatalogFeedback(null)

    try {
      const { error } = await supabase.rpc('admin_restore_variant', {
        p_variant_id: variant.id,
      })

      if (error) {
        setCatalogFeedback({
          kind: 'error',
          message:
            error.message || 'No se pudo reactivar la variante archivada.',
        })
        return
      }

      const specs = formatVariantSpecs(variant)
      const label = `${
        variant.product.vendor ? `${variant.product.vendor} · ` : ''
      }${variant.product.title}${specs ? ` (${specs})` : ''}`

      setCatalogFeedback({
        kind: 'success',
        message: `Variante reactivada: ${label}. Ya aparece nuevamente en el catálogo activo.`,
      })
      reloadCatalog()
    } catch {
      setCatalogFeedback({
        kind: 'error',
        message: 'Error de conexión al reactivar la variante.',
      })
    } finally {
      setRestoringVariantId(null)
    }
  }

  if (isAdmin && qrVariant) {
    return (
      <QrLabelSheet
        title={`Etiqueta QR — ${qrVariant.product.title}`}
        variants={[qrVariant]}
        onClose={() => setQrVariant(null)}
      />
    )
  }

  return (
    <section aria-label="Catálogo de inventario" className="space-y-4">
      {/* Top action bar */}
      <div className="rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-[#E4E4E7] space-y-3 md:p-4 dark:bg-[#161619] dark:ring-[#27272A]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpenScanner}
            className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#B91C1C] px-4 text-sm font-bold text-white shadow-xs transition-colors hover:bg-[#991B1B] active:bg-[#7F1D1D] sm:flex-none sm:px-5 dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
          >
            <ScanBarcode className="h-4 w-4" aria-hidden="true" />
            <span>Escanear</span>
          </button>

          <div className="flex shrink-0 items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                disabled={exportingCsv}
                onClick={() => void handleExportShopifyCsv()}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] px-3 text-xs font-semibold text-[#111113] transition-colors hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
              >
                {exportingCsv ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Exportar Shopify CSV</span>
              </button>
            )}

            <button
              type="button"
              disabled={isInitialLoading || isRefreshing}
              onClick={reloadCatalog}
              aria-label="Actualizar catálogo"
              title="Actualizar catálogo"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <RefreshCw
                className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {catalogFeedback && (
          <div
            role={catalogFeedback.kind === 'error' ? 'alert' : 'status'}
            className={`flex items-start justify-between gap-2 rounded-xl px-3 py-2.5 text-xs ring-1 ${
              catalogFeedback.kind === 'success'
                ? 'bg-emerald-50 text-emerald-900 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:ring-emerald-900/70'
                : catalogFeedback.kind === 'empty'
                  ? 'bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900/70'
                  : 'bg-rose-50 text-rose-800 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:ring-rose-900/70'
            }`}
          >
            <span className="flex items-start gap-2">
              {catalogFeedback.kind === 'success' ? (
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
              ) : (
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
              )}
              <span>{catalogFeedback.message}</span>
            </span>
            <button
              type="button"
              onClick={() => setCatalogFeedback(null)}
              aria-label="Cerrar aviso"
              className="shrink-0 opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Search, filter pills & vendor selector */}
        <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:justify-between">
          {/* Search input */}
          <div className="relative w-full md:min-w-[240px] md:max-w-md md:flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Buscar modelo, marca, talla, color, SKU o código..."
              aria-label="Buscar en el catálogo"
              className="h-11 w-full rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] pr-10 pl-10 text-sm text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white dark:focus:bg-[#1E1E24] focus:outline-none dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpiar búsqueda"
                className="absolute top-1/2 right-2.5 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Stock filter pills */}
          <div
            role="group"
            aria-label="Filtrar por disponibilidad"
            className="flex flex-wrap items-center gap-1.5"
          >
            {(
              [
                {
                  id: 'all' as const,
                  label:
                    !viewingArchived && !isInitialLoading
                      ? `Todos (${stockCounts.all})`
                      : 'Todos',
                },
                {
                  id: 'in-stock' as const,
                  label:
                    !viewingArchived && !isInitialLoading
                      ? `Con stock (${stockCounts.inStock})`
                      : 'Con stock',
                },
                {
                  id: 'out-of-stock' as const,
                  label:
                    !viewingArchived && !isInitialLoading
                      ? `Agotados (${stockCounts.outOfStock})`
                      : 'Agotados',
                },
                ...(isAdmin
                  ? [
                      {
                        id: 'archived' as const,
                        label:
                          viewingArchived && !isInitialLoading
                            ? `Archivados (${items.length})`
                            : 'Archivados',
                      },
                    ]
                  : []),
              ] as const
            ).map((pill) => {
              const active = stockFilter === pill.id
              return (
                <button
                  key={pill.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setStockFilter(pill.id)
                    setSelectedVendor('')
                  }}
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#B91C1C] text-white dark:bg-[#DC2626]'
                      : 'bg-[#F5F5F6] text-zinc-700 hover:bg-zinc-200 dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800'
                  }`}
                >
                  {pill.id === 'archived' && (
                    <Archive className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{pill.label}</span>
                </button>
              )
            })}
          </div>

          {/* Vendor dropdown filter */}
          {vendors.length > 0 && (
            <div className="flex w-full items-center gap-2 md:w-auto">
              <label
                htmlFor="catalog-vendor-filter"
                className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400"
              >
                <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Marca</span>
              </label>
              <select
                id="catalog-vendor-filter"
                value={selectedVendor}
                onChange={(event) => setSelectedVendor(event.target.value)}
                className="h-10 min-w-0 flex-1 rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] px-3 text-xs font-semibold text-[#111113] focus:border-[#B91C1C] focus:bg-white dark:focus:bg-[#1E1E24] focus:outline-none md:w-48 md:flex-none dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:focus:border-[#DC2626]"
              >
                <option value="">Todas las marcas ({vendors.length})</option>
                {vendors.map((vendor) => (
                  <option key={vendor} value={vendor}>
                    {vendor}
                  </option>
                ))}
              </select>
              {selectedVendor && (
                <button
                  type="button"
                  onClick={() => setSelectedVendor('')}
                  className="inline-flex h-10 shrink-0 items-center rounded-xl border border-[#E4E4E7] bg-white px-2.5 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Limpiar
                </button>
              )}
            </div>
          )}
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
            onClick={reloadCatalog}
            className="shrink-0 font-bold underline underline-offset-2"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Results count */}
      {!isInitialLoading && items.length > 0 && (
        <div className="flex items-center justify-between px-1 text-xs text-zinc-500 dark:text-zinc-400">
          <span>
            Mostrando <strong className="text-[#111113] dark:text-[#F4F4F5]">{filteredItems.length}</strong> de{' '}
            {items.length} {items.length === 1 ? 'variante' : 'variantes'}
          </span>
          {(searchQuery || stockFilter !== 'all' || selectedVendor) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('')
                setStockFilter('all')
                setSelectedVendor('')
              }}
              className="font-semibold text-[#B91C1C] hover:underline dark:text-red-400"
            >
              Restablecer filtros
            </button>
          )}
        </div>
      )}

      {/* Catalog list */}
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
            {viewingArchived
              ? 'Cargando variantes archivadas...'
              : 'Cargando catálogo...'}
          </p>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-white px-6 py-10 text-center shadow-sm ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F5F5F6] text-zinc-500 dark:bg-[#0B0B0D] dark:text-zinc-400">
            {viewingArchived ? (
              <Archive className="h-6 w-6" aria-hidden="true" />
            ) : (
              <Package className="h-6 w-6" aria-hidden="true" />
            )}
          </div>
          <p className="mt-3 text-sm font-semibold text-[#111113] dark:text-[#F4F4F5]">
            {items.length === 0
              ? viewingArchived
                ? 'No hay variantes archivadas'
                : 'El catálogo está vacío'
              : 'Sin coincidencias para los filtros actuales'}
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {items.length === 0
              ? viewingArchived
                ? 'Las tallas con historial en Kardex que retires del catálogo aparecerán aquí.'
                : 'Cuando se registren productos aparecerán listos para consultar y vender.'
              : 'Prueba con otro término de búsqueda o cambia los filtros.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredItems.map((variant) => {
            const specs = formatVariantSpecs(variant)
            const stockBadge = getStockBadge(variant.stock_qty)
            const variantCost = isAdmin
              ? costsByVariantId[variant.id]
              : undefined
            const hasCost = typeof variantCost === 'number'
            const marginCop = hasCost ? variant.price_cop - variantCost : null
            const outOfStock = variant.stock_qty === 0
            const isArchivedItem = viewingArchived || variant.is_archived
            const archivedDateLabel = isArchivedItem
              ? formatArchivedDate(variant.archived_at)
              : null
            const isRestoringThis = restoringVariantId === variant.id
            const isPublishedWeb = variant.product.status === 'active'
            const isTogglingThis = togglingProductId === variant.product_id
            const activeHold = !isArchivedItem
              ? holdsByVariantId[variant.id]
              : undefined
            const heldQty = activeHold?.held_qty ?? 0
            const showNoPhotoConfirm = confirmPublishVariantId === variant.id

            return (
              <article
                key={variant.id}
                className={`flex h-full flex-col justify-between gap-3 rounded-2xl p-3.5 shadow-sm ring-1 ${
                  isArchivedItem
                    ? 'bg-zinc-50/90 opacity-85 ring-zinc-300/80 dark:bg-[#161619]/75 dark:ring-[#27272A]'
                    : 'bg-white ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]'
                }`}
              >
                <div className="flex min-w-0 gap-3">
                  {/* Thumbnail */}
                  <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-[#F5F5F6] ring-1 ring-[#E4E4E7] dark:bg-[#0B0B0D] dark:ring-[#27272A]">
                    {variant.image_url ? (
                      <img
                        src={variant.image_url}
                        alt={variant.product.title}
                        loading="lazy"
                        className={`h-full w-full object-cover ${
                          isArchivedItem ? 'grayscale-[40%] opacity-80' : ''
                        }`}
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-zinc-400 dark:text-zinc-500">
                        <Package className="h-7 w-7" aria-hidden="true" />
                      </div>
                    )}
                  </div>

                  {/* Info */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        {variant.product.vendor && (
                          <p
                            className={`truncate text-[10px] font-bold uppercase tracking-wider ${
                              isArchivedItem
                                ? 'text-zinc-500 dark:text-zinc-400'
                                : 'text-[#B91C1C] dark:text-red-400'
                            }`}
                          >
                            {variant.product.vendor}
                          </p>
                        )}
                        <h3 className="line-clamp-2 break-words text-sm font-bold leading-snug text-[#111113] dark:text-[#F4F4F5]">
                          {variant.product.title}
                        </h3>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {isArchivedItem ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-zinc-200 px-2.5 py-0.5 text-[11px] font-bold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                            <Archive className="h-3 w-3" aria-hidden="true" />
                            <span>Archivado</span>
                          </span>
                        ) : (
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${stockBadge.className}`}
                          >
                            {stockBadge.label}
                          </span>
                        )}

                        <span
                          className={
                            isPublishedWeb
                              ? 'inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                              : 'inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                          }
                        >
                          {isPublishedWeb ? (
                            <Globe className="h-2.5 w-2.5" aria-hidden="true" />
                          ) : (
                            <EyeOff className="h-2.5 w-2.5" aria-hidden="true" />
                          )}
                          <span>{isPublishedWeb ? 'Web' : 'Solo interno'}</span>
                        </span>
                      </div>
                    </div>

                    {heldQty > 0 && (
                      <div className="pt-0.5">
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 ring-1 ring-amber-300/80 dark:bg-amber-950/70 dark:text-amber-200 dark:ring-amber-800/80">
                          <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>En pago web ({heldQty})</span>
                        </span>
                      </div>
                    )}

                    {specs && (
                      <p className="truncate text-xs text-zinc-600 dark:text-zinc-400">
                        {specs}
                      </p>
                    )}

                    <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 pt-0.5">
                      <p className="shrink-0 text-base font-extrabold text-[#111113] dark:text-[#F4F4F5]">
                        {copFormatter.format(variant.price_cop)}
                      </p>
                      <p className="min-w-0 max-w-full truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                        {variant.barcode}
                        {variant.sku ? ` · ${variant.sku}` : ''}
                      </p>
                    </div>

                    {archivedDateLabel && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Archivado el {archivedDateLabel}
                      </p>
                    )}

                    {isAdmin && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg bg-[#F5F5F6] px-2.5 py-1.5 text-[11px] dark:bg-[#0B0B0D]">
                        <span className="text-zinc-500 dark:text-zinc-400">
                          Costo:{' '}
                          <strong className="text-[#111113] dark:text-[#F4F4F5]">
                            {hasCost ? copFormatter.format(variantCost) : '—'}
                          </strong>
                        </span>
                        {marginCop !== null && (
                          <span
                            className={
                              marginCop >= 0
                                ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                : 'font-semibold text-amber-700 dark:text-amber-300'
                            }
                          >
                            Margen: {copFormatter.format(marginCop)}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Card actions */}
                {isArchivedItem ? (
                  isAdmin && (
                    <div className="border-t border-[#E4E4E7] pt-3 dark:border-[#27272A]">
                      <button
                        type="button"
                        disabled={restoringVariantId !== null}
                        onClick={() => void handleRestoreVariant(variant)}
                        className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs font-bold text-[#111113] shadow-xs transition-colors hover:bg-zinc-100 active:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                      >
                        {isRestoringThis ? (
                          <>
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                            <span>Reactivando...</span>
                          </>
                        ) : (
                          <>
                            <RotateCcw
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            <span>Reactivar</span>
                          </>
                        )}
                      </button>
                    </div>
                  )
                ) : (
                  <div className="space-y-2.5 border-t border-[#E4E4E7] pt-3 dark:border-[#27272A]">
                    {isAdmin && showNoPhotoConfirm && (
                      <div
                        role="status"
                        className="rounded-xl bg-amber-50 p-2.5 text-xs text-amber-950 ring-1 ring-amber-200 space-y-2 dark:bg-amber-950/40 dark:text-amber-100 dark:ring-amber-900/70"
                      >
                        <div className="flex items-start gap-2">
                          <AlertTriangle
                            className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                            aria-hidden="true"
                          />
                          <span>
                            Esta variante no tiene foto. ¿Publicar el modelo en
                            la tienda web sin imagen?
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={togglingProductId !== null}
                            onClick={() =>
                              void handleToggleProductStatus(variant, true)
                            }
                            className="inline-flex h-8 flex-1 items-center justify-center rounded-lg bg-amber-600 px-2.5 text-xs font-bold text-white transition-colors hover:bg-amber-700 disabled:opacity-50"
                          >
                            Publicar sin foto
                          </button>
                          <button
                            type="button"
                            disabled={togglingProductId !== null}
                            onClick={() => setConfirmPublishVariantId(null)}
                            className="inline-flex h-8 items-center justify-center rounded-lg border border-amber-300 bg-white px-2.5 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100/60 dark:border-amber-800 dark:bg-[#161619] dark:text-amber-200 dark:hover:bg-amber-950/60"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={outOfStock}
                        onClick={() => setSaleVariant(variant)}
                        className="inline-flex h-10 min-w-[96px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 active:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-500 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500"
                      >
                        <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{outOfStock ? 'Sin stock' : 'Vender'}</span>
                      </button>

                      {isAdmin && (
                        <>
                          <button
                            type="button"
                            disabled={togglingProductId !== null}
                            aria-pressed={isPublishedWeb}
                            title={
                              isPublishedWeb
                                ? 'Publicado en web — tocar para ocultar (Solo interno)'
                                : 'Solo interno — tocar para publicar en web'
                            }
                            onClick={() => void handleToggleProductStatus(variant)}
                            className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                              isPublishedWeb
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950/80'
                                : 'border-[#E4E4E7] bg-[#F5F5F6] text-zinc-700 hover:bg-zinc-200 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800'
                            }`}
                          >
                            {isTogglingThis ? (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                aria-hidden="true"
                              />
                            ) : isPublishedWeb ? (
                              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{isPublishedWeb ? 'Web' : 'Interno'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setStockVariant(variant)}
                            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] px-3 text-xs font-semibold text-[#111113] transition-colors hover:bg-zinc-200 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                          >
                            <ArrowUpDown
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            <span>Stock</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setEditVariant(variant)}
                            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] px-3 text-xs font-semibold text-[#111113] transition-colors hover:bg-zinc-200 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Editar</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setQrVariant(variant)}
                            aria-label={`Ver etiqueta QR de ${variant.product.title}`}
                            className="inline-flex h-10 items-center justify-center gap-1 rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] px-3 text-xs font-semibold text-[#111113] transition-colors hover:bg-zinc-200 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                          >
                            <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>QR</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}

      {/* Modals */}
      {saleVariant && (
        <SaleConfirmModal
          variant={saleVariant}
          activeHoldQty={holdsByVariantId[saleVariant.id]?.held_qty ?? 0}
          onClose={() => setSaleVariant(null)}
          onSaleCompleted={() => {
            reloadCatalog()
          }}
          onScanNext={() => {
            setSaleVariant(null)
            onOpenScanner()
          }}
        />
      )}

      {isAdmin && stockVariant && (
        <StockAdjustModal
          variant={stockVariant}
          onClose={() => setStockVariant(null)}
          onAdjusted={() => {
            reloadCatalog()
          }}
        />
      )}

      {isAdmin && editVariant && (
        <EditVariantModal
          variant={editVariant}
          initialCostCop={costsByVariantId[editVariant.id] ?? null}
          onClose={() => setEditVariant(null)}
          onSaved={() => {
            reloadCatalog()
          }}
          onRemoved={(result) => {
            handleVariantRemoved(editVariant, result)
          }}
        />
      )}
    </section>
  )
}
