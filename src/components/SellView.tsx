import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import {
  AlertCircle,
  Barcode,
  Clock,
  Loader2,
  Package,
  PackagePlus,
  PackageX,
  RefreshCw,
  ScanBarcode,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import type {
  ActiveVariantHold,
  Product,
  RegisterSaleResult,
  Variant,
  VariantWithProduct,
} from '../types/database'
import { BarcodeScanner } from './BarcodeScanner'
import { SaleConfirmModal } from './SaleConfirmModal'

type SellTab = 'scan' | 'manual'

interface RawVariantWithProductRow extends Variant {
  product: Product | Product[] | null
}

type ScanLookupFeedback =
  | { kind: 'not-found'; barcode: string }
  | { kind: 'out-of-stock'; variant: VariantWithProduct }
  | { kind: 'error'; barcode: string; message: string }

interface CatalogLoadState {
  attempt: number
  items: VariantWithProduct[]
  error: string | null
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

export interface SellViewProps {
  onCreateWithBarcode?: (barcode: string) => void
}

export function SellView({ onCreateWithBarcode }: SellViewProps) {
  const [activeTab, setActiveTab] = useState<SellTab>('scan')

  // Scanner state
  const [scannerSessionKey, setScannerSessionKey] = useState(0)
  const [autoStartScanner, setAutoStartScanner] = useState(true)
  const [lookingUpCode, setLookingUpCode] = useState<string | null>(null)
  const [scanFeedback, setScanFeedback] = useState<ScanLookupFeedback | null>(
    null
  )

  // Manual search state
  const [manualQuery, setManualQuery] = useState('')
  const [usbBarcodeInput, setUsbBarcodeInput] = useState('')
  const usbInputRef = useRef<HTMLInputElement | null>(null)
  const [catalogAttempt, setCatalogAttempt] = useState(0)
  const [catalogState, setCatalogState] = useState<CatalogLoadState | null>(
    null
  )

  // Active web holds
  const [holdsByVariantId, setHoldsByVariantId] = useState<
    Record<string, ActiveVariantHold>
  >({})

  // Active sale modal
  const [selectedVariant, setSelectedVariant] =
    useState<VariantWithProduct | null>(null)

  const refreshActiveHolds = useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('get_active_variant_holds')
      if (!error) {
        setHoldsByVariantId(parseActiveHolds(data))
      }
    } catch {
      // Non-blocking: ignore transient hold fetch errors
    }
  }, [])

  useEffect(() => {
    let active = true

    async function loadInitialHolds() {
      try {
        const { data, error } = await supabase.rpc('get_active_variant_holds')
        if (!active || error) return
        setHoldsByVariantId(parseActiveHolds(data))
      } catch {
        // Non-blocking: ignore transient hold fetch errors
      }
    }

    void loadInitialHolds()

    return () => {
      active = false
    }
  }, [])

  // Load variants for manual search (lazy-triggered when manual tab is opened or refreshed)
  useEffect(() => {
    if (activeTab !== 'manual' && catalogState === null) {
      return
    }

    let active = true

    async function fetchCatalog(attempt: number) {
      try {
        const [variantsResult, holdsResult] = await Promise.all([
          supabase
            .from('variants')
            .select(VARIANT_PUBLIC_SELECT)
            .eq('is_archived', false)
            .order('stock_qty', { ascending: false })
            .order('barcode', { ascending: true }),
          supabase.rpc('get_active_variant_holds'),
        ])

        if (!active) return

        if (!holdsResult.error) {
          setHoldsByVariantId(parseActiveHolds(holdsResult.data))
        }

        const { data, error } = variantsResult

        if (error) {
          setCatalogState((prev) => ({
            attempt,
            items: prev?.items ?? [],
            error: 'No se pudo cargar el inventario para búsqueda manual.',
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

        normalized.sort((a, b) => {
          if (a.stock_qty === 0 && b.stock_qty > 0) return 1
          if (a.stock_qty > 0 && b.stock_qty === 0) return -1
          return a.product.title.localeCompare(b.product.title, 'es')
        })

        setCatalogState({
          attempt,
          items: normalized,
          error: null,
        })
      } catch {
        if (!active) return
        setCatalogState((prev) => ({
          attempt,
          items: prev?.items ?? [],
          error: 'Error de conexión al consultar el inventario.',
        }))
      }
    }

    if (
      activeTab === 'manual' &&
      (catalogState === null || catalogState.attempt !== catalogAttempt)
    ) {
      void fetchCatalog(catalogAttempt)
    }

    return () => {
      active = false
    }
  }, [activeTab, catalogAttempt, catalogState])

  const catalogItems = useMemo(
    () => catalogState?.items ?? [],
    [catalogState]
  )
  const loadingCatalog =
    activeTab === 'manual' &&
    (catalogState === null || catalogState.attempt !== catalogAttempt)
  const catalogError =
    catalogState !== null && catalogState.attempt === catalogAttempt
      ? catalogState.error
      : null

  const filteredVariants = useMemo(() => {
    const query = normalizeSearchText(manualQuery)
    if (!query) return catalogItems

    const tokens = query.split(/\s+/).filter(Boolean)

    return catalogItems.filter((variant) => {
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
  }, [catalogItems, manualQuery])

  const handleScanSuccess = useCallback(async (decodedText: string) => {
    const trimmedCode = decodedText.trim()
    if (!trimmedCode) return

    setLookingUpCode(trimmedCode)
    setScanFeedback(null)

    try {
      const [variantResult, holdsResult] = await Promise.all([
        supabase
          .from('variants')
          .select(VARIANT_PUBLIC_SELECT)
          .eq('barcode', trimmedCode)
          .eq('is_archived', false)
          .maybeSingle(),
        supabase.rpc('get_active_variant_holds'),
      ])

      if (!holdsResult.error) {
        setHoldsByVariantId(parseActiveHolds(holdsResult.data))
      }

      const { data, error } = variantResult

      if (error) {
        setScanFeedback({
          kind: 'error',
          barcode: trimmedCode,
          message:
            'No se pudo consultar el código en el inventario. Intenta nuevamente.',
        })
        return
      }

      if (!data) {
        setScanFeedback({ kind: 'not-found', barcode: trimmedCode })
        return
      }

      const normalized = normalizeVariantRow(data as RawVariantWithProductRow)
      if (!normalized) {
        setScanFeedback({ kind: 'not-found', barcode: trimmedCode })
        return
      }

      if (normalized.stock_qty <= 0) {
        setScanFeedback({ kind: 'out-of-stock', variant: normalized })
        return
      }

      setSelectedVariant(normalized)
    } catch {
      setScanFeedback({
        kind: 'error',
        barcode: trimmedCode,
        message: 'Error de conexión al buscar el código escaneado.',
      })
    } finally {
      setLookingUpCode(null)
    }
  }, [])

  const restartScanner = useCallback(() => {
    setScanFeedback(null)
    setLookingUpCode(null)
    setAutoStartScanner(true)
    setActiveTab('scan')
    setScannerSessionKey((prev) => prev + 1)
  }, [])

  const switchToManual = useCallback((prefillQuery?: string) => {
    setScanFeedback(null)
    setLookingUpCode(null)
    if (typeof prefillQuery === 'string') {
      setManualQuery(prefillQuery)
    }
    setActiveTab('manual')
  }, [])

  const handleSaleCompleted = useCallback(
    (result: RegisterSaleResult) => {
      setCatalogState((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          items: prev.items.map((item) =>
            item.id === result.variant_id
              ? { ...item, stock_qty: result.new_stock }
              : item
          ),
        }
      })
      void refreshActiveHolds()
    },
    [refreshActiveHolds]
  )

  const handleCloseModal = useCallback(() => {
    setSelectedVariant(null)
    if (activeTab === 'scan') {
      setAutoStartScanner(false)
      setScannerSessionKey((prev) => prev + 1)
    }
  }, [activeTab])

  const handleScanNext = useCallback(() => {
    setSelectedVariant(null)
    restartScanner()
    window.setTimeout(() => {
      usbInputRef.current?.focus()
    }, 0)
  }, [restartScanner])

  const handleUsbBarcodeSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = usbBarcodeInput.trim()
    if (!trimmed || lookingUpCode) return
    setUsbBarcodeInput('')
    void handleScanSuccess(trimmed)
  }

  const refreshManualCatalog = () => {
    setCatalogAttempt((prev) => prev + 1)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[#111113] dark:text-[#F4F4F5]">
            Vender
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Escanea el código de barras o busca manualmente para registrar una
            venta
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left column: USB barcode input, scanner & manual catalog search */}
        <div className="min-w-0 space-y-4 lg:col-span-5">
          {/* Desktop quick barcode entry (USB scanner / manual code) */}
          <form
            onSubmit={handleUsbBarcodeSubmit}
            className="hidden rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-[#E4E4E7] space-y-2 lg:block dark:bg-[#161619] dark:ring-[#27272A]"
          >
            <label
              htmlFor="sell-usb-barcode"
              className="flex items-center justify-between gap-2 text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]"
            >
              <span>Código de barras (lector USB o manual)</span>
              <span className="text-[11px] font-normal text-zinc-500 dark:text-zinc-400">
                Enter para buscar
              </span>
            </label>
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Barcode
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
                  aria-hidden="true"
                />
                <input
                  ref={usbInputRef}
                  id="sell-usb-barcode"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={usbBarcodeInput}
                  disabled={Boolean(lookingUpCode)}
                  onChange={(event) => setUsbBarcodeInput(event.target.value)}
                  placeholder="Escanea con lector USB o escribe el código..."
                  className="h-11 w-full rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] pr-3 pl-9 font-mono text-sm text-[#111113] placeholder:font-sans placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24]"
                />
              </div>
              <button
                type="submit"
                disabled={!usbBarcodeInput.trim() || Boolean(lookingUpCode)}
                className="inline-flex h-11 shrink-0 items-center justify-center rounded-xl bg-[#B91C1C] px-4 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#991B1B] active:bg-[#7F1D1D] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
              >
                Buscar
              </button>
            </div>
          </form>

          {/* Quick thumb tabs */}
          <div
            role="tablist"
            aria-label="Modo de venta"
            className="grid grid-cols-2 gap-1 rounded-2xl bg-[#E4E4E7]/80 p-1 dark:bg-[#161619] dark:ring-1 dark:ring-[#27272A]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'scan'}
              onClick={() => {
                setActiveTab('scan')
                setScanFeedback(null)
                setAutoStartScanner(true)
                setScannerSessionKey((prev) => prev + 1)
              }}
              className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-all ${
                activeTab === 'scan'
                  ? 'bg-white text-[#111113] shadow-xs dark:bg-[#B91C1C] dark:text-white'
                  : 'text-zinc-600 hover:text-[#111113] dark:text-zinc-400 dark:hover:text-[#F4F4F5]'
              }`}
            >
              <ScanBarcode className="h-4 w-4" aria-hidden="true" />
              <span>Escanear</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'manual'}
              onClick={() => switchToManual()}
              className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-all ${
                activeTab === 'manual'
                  ? 'bg-white text-[#111113] shadow-xs dark:bg-[#B91C1C] dark:text-white'
                  : 'text-zinc-600 hover:text-[#111113] dark:text-zinc-400 dark:hover:text-[#F4F4F5]'
              }`}
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>Buscar manual</span>
            </button>
          </div>

          {lookingUpCode && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]"
            >
              <Loader2
                className="h-5 w-5 shrink-0 animate-spin text-[#B91C1C] dark:text-[#DC2626]"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#111113] dark:text-[#F4F4F5]">
                  Buscando producto...
                </p>
                <p className="truncate font-mono text-xs text-zinc-500 dark:text-zinc-400">
                  {lookingUpCode}
                </p>
              </div>
            </div>
          )}

          {scanFeedback?.kind === 'out-of-stock' && (
            <section
              role="alert"
              className="rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200 space-y-3 dark:bg-amber-950/40 dark:ring-amber-900/70"
            >
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-200/70 text-amber-900 dark:bg-amber-900/70 dark:text-amber-200">
                  <PackageX className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-bold text-amber-950 dark:text-amber-100">
                    Producto agotado (stock 0)
                  </h2>
                  <p className="mt-0.5 text-xs text-amber-900 dark:text-amber-200">
                    {scanFeedback.variant.product.vendor
                      ? `${scanFeedback.variant.product.vendor} · `
                      : ''}
                    {scanFeedback.variant.product.title}
                    {formatVariantSpecs(scanFeedback.variant)
                      ? ` — ${formatVariantSpecs(scanFeedback.variant)}`
                      : ''}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-amber-800/90 dark:text-amber-300/90">
                    Código: {scanFeedback.variant.barcode}
                  </p>
                  {(holdsByVariantId[scanFeedback.variant.id]?.held_qty ?? 0) >
                    0 && (
                    <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-amber-200/90 px-2.5 py-0.5 text-[11px] font-bold text-amber-950 dark:bg-amber-900/80 dark:text-amber-100">
                      <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>
                        En pago web (
                        {holdsByVariantId[scanFeedback.variant.id].held_qty})
                      </span>
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={restartScanner}
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#B91C1C] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#991B1B] dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
                >
                  <ScanBarcode className="h-4 w-4" aria-hidden="true" />
                  <span>Escanear otro</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchToManual(scanFeedback.variant.product.title)}
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-950 transition-colors hover:bg-amber-100/50 dark:border-amber-800 dark:bg-[#161619] dark:text-amber-200 dark:hover:bg-amber-950/60"
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                  <span>Buscar manual</span>
                </button>
              </div>
            </section>
          )}

          {scanFeedback?.kind === 'not-found' && (
            <section
              role="alert"
              className="rounded-2xl bg-rose-50 p-4 ring-1 ring-rose-200 space-y-3 dark:bg-rose-950/40 dark:ring-rose-900/70"
            >
              <div className="flex items-start gap-3">
                <AlertCircle
                  className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-bold text-rose-950 dark:text-rose-100">
                    Código no encontrado en inventario
                  </h2>
                  <p className="mt-1 truncate rounded-lg bg-white/90 px-2.5 py-1.5 font-mono text-xs font-semibold text-rose-900 ring-1 ring-rose-200/80 dark:bg-[#161619] dark:text-rose-200 dark:ring-rose-900/60">
                    {scanFeedback.barcode}
                  </p>
                </div>
              </div>

              {onCreateWithBarcode && (
                <button
                  type="button"
                  onClick={() => onCreateWithBarcode(scanFeedback.barcode)}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#111113] px-3.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-zinc-800 active:bg-zinc-900 dark:bg-[#F4F4F5] dark:text-[#111113] dark:hover:bg-zinc-200"
                >
                  <PackagePlus className="h-4 w-4" aria-hidden="true" />
                  <span>Agregar artículo con este código</span>
                </button>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={restartScanner}
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-[#B91C1C] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#991B1B] dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>Reintentar</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchToManual('')}
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#111113] transition-colors hover:bg-zinc-50 dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                  <span>Buscar manual</span>
                </button>
              </div>
            </section>
          )}

          {scanFeedback?.kind === 'error' && (
            <section
              role="alert"
              className="rounded-2xl bg-rose-50 p-4 ring-1 ring-rose-200 space-y-3 dark:bg-rose-950/40 dark:ring-rose-900/70"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle
                  className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-rose-950 dark:text-rose-100">
                    {scanFeedback.message}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-xs text-rose-800 dark:text-rose-300">
                    Código: {scanFeedback.barcode}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={restartScanner}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#B91C1C] px-3 text-xs font-semibold text-white hover:bg-[#991B1B] dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reintentar</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchToManual()}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#111113] hover:bg-zinc-50 dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Buscar manual</span>
                </button>
              </div>
            </section>
          )}

          {activeTab === 'scan' ? (
            <div className="space-y-3">
              {!selectedVariant && !lookingUpCode && !scanFeedback && (
                <BarcodeScanner
                  key={scannerSessionKey}
                  autoStart={autoStartScanner}
                  onScanSuccess={(code) => void handleScanSuccess(code)}
                  onSwitchToManual={() => switchToManual()}
                />
              )}

              {selectedVariant && !lookingUpCode && !scanFeedback && (
                <div className="hidden flex-col items-center justify-center gap-3 rounded-2xl bg-white p-6 text-center shadow-sm ring-1 ring-[#E4E4E7] lg:flex dark:bg-[#161619] dark:ring-[#27272A]">
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
                    <ScanBarcode className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-[#111113] dark:text-[#F4F4F5]">
                      Prenda lista en el panel de cobro
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Completa la venta a la derecha o escanea otro código con el
                      lector USB.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleScanNext}
                    className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] px-4 text-xs font-semibold text-[#111113] transition-colors hover:bg-zinc-200 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Escanear otra prenda</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <section
              aria-label="Búsqueda manual de productos"
              className="space-y-3"
            >
              {/* Search bar + Refresh */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={manualQuery}
                    onChange={(event) => setManualQuery(event.target.value)}
                    placeholder="Título, marca, talla, SKU o código..."
                    aria-label="Buscar producto por título, marca, talla, SKU o código de barras"
                    className="h-12 w-full rounded-2xl border border-[#E4E4E7] bg-white pl-10 pr-9 text-sm text-[#111113] shadow-xs placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24]"
                  />
                  {manualQuery && (
                    <button
                      type="button"
                      onClick={() => setManualQuery('')}
                      aria-label="Limpiar búsqueda"
                      className="absolute top-1/2 right-2.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={loadingCatalog}
                  onClick={refreshManualCatalog}
                  aria-label="Actualizar inventario"
                  title="Actualizar inventario"
                  className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#E4E4E7] bg-white text-[#111113] shadow-xs transition-colors hover:bg-zinc-100 disabled:opacity-60 dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${loadingCatalog ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              </div>

              {catalogError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl bg-rose-50 px-3.5 py-3 text-xs text-rose-800 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:ring-rose-900/70"
                >
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400"
                    aria-hidden="true"
                  />
                  <span>{catalogError}</span>
                </div>
              )}

              {loadingCatalog && catalogItems.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-white py-12 text-center shadow-sm ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]">
                  <Loader2
                    className="h-6 w-6 animate-spin text-[#B91C1C] dark:text-[#DC2626]"
                    aria-hidden="true"
                  />
                  <p className="text-sm font-medium text-zinc-600 dark:text-zinc-400">
                    Cargando inventario...
                  </p>
                </div>
              ) : filteredVariants.length === 0 ? (
                <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A]">
                  <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F5F5F6] text-zinc-400 dark:bg-[#0B0B0D] dark:text-zinc-500">
                    <Package className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-semibold text-[#111113] dark:text-[#F4F4F5]">
                    {manualQuery.trim()
                      ? 'Sin resultados para esa búsqueda'
                      : 'No hay variantes registradas aún'}
                  </p>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    {manualQuery.trim()
                      ? 'Intenta con otra marca, talla, SKU o código de barras.'
                      : 'Cuando se agreguen productos al catálogo aparecerán aquí.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <p className="px-1 text-xs text-zinc-500 dark:text-zinc-400">
                    {filteredVariants.length}{' '}
                    {filteredVariants.length === 1
                      ? 'variante encontrada'
                      : 'variantes encontradas'}
                  </p>

                  <ul className="space-y-2.5 lg:max-h-[580px] lg:overflow-y-auto lg:pr-1">
                    {filteredVariants.map((variant) => {
                      const specs = formatVariantSpecs(variant)
                      const outOfStock = variant.stock_qty <= 0
                      const heldQty = holdsByVariantId[variant.id]?.held_qty ?? 0
                      const isSelected = selectedVariant?.id === variant.id

                      return (
                        <li
                          key={variant.id}
                          className={`rounded-2xl bg-white p-3 shadow-sm ring-1 dark:bg-[#161619] ${
                            isSelected
                              ? 'ring-2 ring-[#B91C1C] dark:ring-[#DC2626]'
                              : 'ring-[#E4E4E7] dark:ring-[#27272A]'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-[#F5F5F6] ring-1 ring-[#E4E4E7] dark:bg-[#0B0B0D] dark:ring-[#27272A]">
                              {variant.image_url ? (
                                <img
                                  src={variant.image_url}
                                  alt={variant.product.title}
                                  loading="lazy"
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
                                <p className="truncate text-[10px] font-bold uppercase tracking-wide text-[#B91C1C] dark:text-red-400">
                                  {variant.product.vendor}
                                </p>
                              )}
                              <p className="truncate text-sm font-bold text-[#111113] dark:text-[#F4F4F5]">
                                {variant.product.title}
                              </p>
                              {specs && (
                                <p className="truncate text-xs text-zinc-600 dark:text-zinc-400">
                                  {specs}
                                </p>
                              )}
                              <p className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                                {variant.barcode}
                                {variant.sku ? ` · ${variant.sku}` : ''}
                              </p>
                            </div>
                          </div>

                          <div className="mt-3 flex items-center justify-between gap-3 border-t border-[#E4E4E7] pt-2.5 dark:border-[#27272A]">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <span className="text-sm font-bold text-[#111113] dark:text-[#F4F4F5]">
                                {copFormatter.format(variant.price_cop)}
                              </span>
                              <span
                                className={
                                  outOfStock
                                    ? 'rounded-full bg-zinc-200 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                                    : 'rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                                }
                              >
                                {outOfStock
                                  ? 'Agotado'
                                  : `Stock: ${variant.stock_qty}`}
                              </span>
                              {heldQty > 0 && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900 ring-1 ring-amber-300/80 dark:bg-amber-950/70 dark:text-amber-200 dark:ring-amber-800/80">
                                  <Clock
                                    className="h-2.5 w-2.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>En pago web ({heldQty})</span>
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              disabled={outOfStock}
                              onClick={() => setSelectedVariant(variant)}
                              className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 active:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-500 dark:bg-emerald-600 dark:hover:bg-emerald-500 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500"
                            >
                              <ShoppingBag
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              <span>Vender</span>
                            </button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              )}
            </section>
          )}
        </div>

        {/* Right column: checkout panel on desktop (lg+), modal overlay on mobile/tablet (< lg) */}
        <div
          className={
            selectedVariant
              ? 'min-w-0 lg:col-span-7'
              : 'hidden min-w-0 lg:block lg:col-span-7'
          }
        >
          {selectedVariant ? (
            <SaleConfirmModal
              key={selectedVariant.id}
              variant={selectedVariant}
              activeHoldQty={holdsByVariantId[selectedVariant.id]?.held_qty ?? 0}
              desktopInline
              onClose={handleCloseModal}
              onSaleCompleted={handleSaleCompleted}
              onScanNext={handleScanNext}
            />
          ) : (
            <section
              aria-label="Panel de cobro vacío"
              className="flex min-h-[380px] flex-col items-center justify-center rounded-2xl border border-dashed border-[#E4E4E7] bg-white p-8 text-center shadow-sm dark:border-[#27272A] dark:bg-[#161619]"
            >
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F5F5F6] text-[#B91C1C] ring-1 ring-[#E4E4E7] dark:bg-[#0B0B0D] dark:text-[#EF4444] dark:ring-[#27272A]">
                <ShoppingBag className="h-7 w-7" aria-hidden="true" />
              </div>
              <h2 className="mt-4 text-base font-bold text-[#111113] dark:text-[#F4F4F5]">
                Ninguna prenda seleccionada
              </h2>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                Escanea una etiqueta con la cámara, usa el lector de código de
                barras USB o selecciona una variante en el buscador manual para
                registrar el cobro aquí.
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => usbInputRef.current?.focus()}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#B91C1C] px-4 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#991B1B] dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
                >
                  <Barcode className="h-4 w-4" aria-hidden="true" />
                  <span>Enfocar lector USB</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchToManual()}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] px-4 text-xs font-semibold text-[#111113] transition-colors hover:bg-zinc-200 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                  <span>Buscar en catálogo</span>
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
