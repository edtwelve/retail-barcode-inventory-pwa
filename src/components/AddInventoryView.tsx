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
  AlertTriangle,
  Barcode,
  Camera,
  CheckCircle2,
  Globe,
  Loader2,
  Minus,
  Package,
  PackagePlus,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import { compressImageToWebP } from '../lib/imageCompression'
import { uploadCompressedProductImage } from '../lib/productImages'
import { supabase } from '../lib/supabase'
import type {
  Product,
  ProductStatus,
  Variant,
  VariantWithProduct,
} from '../types/database'
import { BarcodeScanner } from './BarcodeScanner'
import { ProductPhotoField } from './ProductPhotoField'
import { QrLabelSheet } from './QrLabelSheet'
import { StockAdjustModal } from './StockAdjustModal'

type FormMode = 'new-product' | 'existing-product'

interface SavedResult {
  variantWithProduct: VariantWithProduct
  initialStockRegistered: number
  costRegistered: number | null
  warnings: string[]
}

interface QrSheetState {
  title: string
  variants: VariantWithProduct[]
}

interface RawVariantWithProductRow extends Variant {
  product: Product | Product[] | null
}

interface ProductsLoadState {
  attempt: number
  items: Product[]
  error: string | null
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

function slugifySegment(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function buildProductSlug(vendor: string, title: string): string {
  const vendorSlug = slugifySegment(vendor)
  const titleSlug = slugifySegment(title)

  if (!vendorSlug && !titleSlug) {
    return 'producto'
  }
  if (!vendorSlug) {
    return titleSlug
  }
  if (!titleSlug) {
    return vendorSlug
  }
  if (titleSlug === vendorSlug || titleSlug.startsWith(`${vendorSlug}-`)) {
    return titleSlug
  }

  return `${vendorSlug}-${titleSlug}`
}

function parseNonNegativeInt(raw: string): number | null {
  const digits = raw.replace(/[.\s,]/g, '').trim()
  if (!digits || !/^\d+$/.test(digits)) {
    return null
  }
  const value = Number.parseInt(digits, 10)
  return Number.isSafeInteger(value) && value >= 0 ? value : null
}

function generateShortSuffix(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().slice(0, 4)
  }
  return Math.random().toString(36).slice(2, 6)
}

async function createProductWithUniqueHandle(
  vendor: string,
  title: string,
  status: ProductStatus
): Promise<Product> {
  const baseHandle = buildProductSlug(vendor, title)
  const maxAttempts = 6

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const handle =
      attempt === 0 ? baseHandle : `${baseHandle}-${generateShortSuffix()}`

    const { data, error } = await supabase
      .from('products')
      .insert({
        handle,
        title,
        vendor,
        status,
      })
      .select('id, handle, title, vendor, status')
      .single()

    if (!error && data) {
      return data as Product
    }

    const combinedError =
      `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase()
    const isHandleCollision =
      error?.code === '23505' &&
      (combinedError.includes('handle') || combinedError.includes('duplicate'))

    if (!isHandleCollision) {
      throw new Error(
        error?.message || 'No se pudo crear el producto en el catálogo.'
      )
    }
  }

  throw new Error(
    'No se pudo generar un identificador único para el producto. Intenta nuevamente.'
  )
}

export interface AddInventoryViewProps {
  prefilledBarcode?: string | null
  onClearPrefilledBarcode?: () => void
}

interface DuplicateLookupState {
  barcode: string
  attempt: number
  variant: VariantWithProduct | null
}

interface StockUpdateNotice {
  productLabel: string
  specs: string
  barcode: string
  previousStock: number
  newStock: number
}

const VARIANT_PUBLIC_SELECT =
  'id, product_id, barcode, is_internal_barcode, is_archived, archived_at, sku, option1_value, option2_value, price_cop, stock_qty, image_url, product:products(id, handle, title, vendor, status)'

export function AddInventoryView({
  prefilledBarcode = null,
  onClearPrefilledBarcode,
}: AddInventoryViewProps) {
  const normalizedPrefilledBarcode = prefilledBarcode?.trim() ?? ''
  const [mode, setMode] = useState<FormMode>('new-product')

  // Product fields ("Nuevo modelo")
  const [vendor, setVendor] = useState('')
  const [title, setTitle] = useState('')
  const [publishToWeb, setPublishToWeb] = useState(false)

  // Existing product picker ("Agregar talla/color")
  const [productsAttempt, setProductsAttempt] = useState(0)
  const [productsState, setProductsState] = useState<ProductsLoadState | null>(
    null
  )
  const [productSearch, setProductSearch] = useState('')
  const [selectedProductId, setSelectedProductId] = useState<string>('')

  // Variant fields
  const [barcodeInput, setBarcodeInput] = useState(normalizedPrefilledBarcode)
  const [appliedPrefilledBarcode, setAppliedPrefilledBarcode] = useState(
    normalizedPrefilledBarcode
  )
  const [skuInput, setSkuInput] = useState('')
  const [sizeInput, setSizeInput] = useState('')
  const [colorInput, setColorInput] = useState('')
  const [priceInput, setPriceInput] = useState('')
  const [costInput, setCostInput] = useState('')
  const [initialStockInput, setInitialStockInput] = useState('0')

  // Barcode scanner & duplicate check state
  const [scannerModalOpen, setScannerModalOpen] = useState(false)
  const [barcodeToCheck, setBarcodeToCheck] = useState(
    normalizedPrefilledBarcode
  )
  const [barcodeCheckAttempt, setBarcodeCheckAttempt] = useState(0)
  const [duplicateLookupState, setDuplicateLookupState] =
    useState<DuplicateLookupState | null>(null)
  const [stockAdjustVariant, setStockAdjustVariant] =
    useState<VariantWithProduct | null>(null)
  const [stockUpdateNotice, setStockUpdateNotice] =
    useState<StockUpdateNotice | null>(null)

  // Photo state
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null)
  const latestPreviewUrlRef = useRef<string | null>(null)

  // Submission & status state
  const [submitting, setSubmitting] = useState(false)
  const [submitStep, setSubmitStep] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [savedResult, setSavedResult] = useState<SavedResult | null>(null)

  // QR label sheet state
  const [qrSheet, setQrSheet] = useState<QrSheetState | null>(null)
  const [loadingAllQr, setLoadingAllQr] = useState(false)

  if (normalizedPrefilledBarcode !== appliedPrefilledBarcode) {
    setAppliedPrefilledBarcode(normalizedPrefilledBarcode)
    if (normalizedPrefilledBarcode) {
      setBarcodeInput(normalizedPrefilledBarcode)
      setSavedResult(null)
      setStockUpdateNotice(null)
      setErrorMessage(null)
      setBarcodeToCheck(normalizedPrefilledBarcode)
      setBarcodeCheckAttempt((prev) => prev + 1)
    }
  }

  useEffect(() => {
    let active = true

    async function fetchProducts(attempt: number) {
      try {
        const { data, error } = await supabase
          .from('products')
          .select('id, handle, title, vendor, status')
          .order('title', { ascending: true })

        if (!active) return

        if (error) {
          setProductsState((prev) => ({
            attempt,
            items: prev?.items ?? [],
            error: 'No se pudo cargar la lista de modelos existentes.',
          }))
          return
        }

        setProductsState({
          attempt,
          items: (data ?? []) as Product[],
          error: null,
        })
      } catch {
        if (!active) return
        setProductsState((prev) => ({
          attempt,
          items: prev?.items ?? [],
          error: 'Error de conexión al consultar los modelos existentes.',
        }))
      }
    }

    void fetchProducts(productsAttempt)

    return () => {
      active = false
    }
  }, [productsAttempt])

  useEffect(() => {
    latestPreviewUrlRef.current = photoPreviewUrl
  }, [photoPreviewUrl])

  useEffect(() => {
    return () => {
      if (latestPreviewUrlRef.current) {
        URL.revokeObjectURL(latestPreviewUrlRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!normalizedPrefilledBarcode) return
    onClearPrefilledBarcode?.()
  }, [normalizedPrefilledBarcode, onClearPrefilledBarcode])

  useEffect(() => {
    const trimmedCode = barcodeToCheck.trim()
    if (!trimmedCode) return

    let active = true

    async function lookupDuplicate(code: string, attempt: number) {
      try {
        const { data, error } = await supabase
          .from('variants')
          .select(VARIANT_PUBLIC_SELECT)
          .eq('barcode', code)
          .eq('is_archived', false)
          .maybeSingle()

        if (!active) return

        if (error || !data) {
          setDuplicateLookupState({ barcode: code, attempt, variant: null })
          return
        }

        const row = data as RawVariantWithProductRow
        const product = Array.isArray(row.product)
          ? row.product[0]
          : row.product

        setDuplicateLookupState({
          barcode: code,
          attempt,
          variant: product
            ? {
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
            : null,
        })
      } catch {
        if (!active) return
        setDuplicateLookupState({ barcode: code, attempt, variant: null })
      }
    }

    void lookupDuplicate(trimmedCode, barcodeCheckAttempt)

    return () => {
      active = false
    }
  }, [barcodeToCheck, barcodeCheckAttempt])

  useEffect(() => {
    if (!scannerModalOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setScannerModalOpen(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [scannerModalOpen])

  const checkingBarcode =
    barcodeToCheck.trim() !== '' &&
    (duplicateLookupState === null ||
      duplicateLookupState.barcode !== barcodeToCheck.trim() ||
      duplicateLookupState.attempt !== barcodeCheckAttempt)

  const duplicateVariant =
    barcodeToCheck.trim() !== '' &&
    duplicateLookupState !== null &&
    duplicateLookupState.barcode === barcodeToCheck.trim() &&
    duplicateLookupState.attempt === barcodeCheckAttempt &&
    barcodeInput.trim() === barcodeToCheck.trim()
      ? duplicateLookupState.variant
      : null

  const handleScannerSuccess = useCallback((decodedText: string) => {
    const trimmed = decodedText.trim()
    setScannerModalOpen(false)
    if (!trimmed) return

    setBarcodeInput(trimmed)
    setErrorMessage(null)
    setStockUpdateNotice(null)
    setBarcodeToCheck(trimmed)
    setBarcodeCheckAttempt((prev) => prev + 1)
  }, [])

  const handleStockAdjusted = (
    variant: VariantWithProduct,
    newStock: number
  ) => {
    const specParts: string[] = []
    if (variant.option1_value?.trim()) {
      specParts.push(`Talla ${variant.option1_value.trim()}`)
    }
    if (variant.option2_value?.trim()) {
      specParts.push(variant.option2_value.trim())
    }

    const productLabel = `${
      variant.product.vendor ? `${variant.product.vendor} · ` : ''
    }${variant.product.title}`

    setStockAdjustVariant(null)
    setBarcodeInput('')
    setBarcodeToCheck('')
    setDuplicateLookupState(null)
    setErrorMessage(null)
    setSavedResult(null)
    onClearPrefilledBarcode?.()
    setStockUpdateNotice({
      productLabel,
      specs: specParts.join(' · '),
      barcode: variant.barcode,
      previousStock: variant.stock_qty,
      newStock,
    })
  }

  const products = useMemo(
    () => productsState?.items ?? [],
    [productsState]
  )
  const loadingProducts =
    productsState === null || productsState.attempt !== productsAttempt
  const productsError =
    productsState !== null && productsState.attempt === productsAttempt
      ? productsState.error
      : null

  const refreshProducts = () => {
    setProductsAttempt((prev) => prev + 1)
  }

  const filteredProducts = useMemo(() => {
    const query = normalizeSearchText(productSearch)
    if (!query) return products

    return products.filter((product) => {
      const haystack = normalizeSearchText(
        `${product.vendor ?? ''} ${product.title} ${product.handle}`
      )
      return haystack.includes(query)
    })
  }, [products, productSearch])

  const selectedProduct = useMemo(
    () => products.find((product) => product.id === selectedProductId) ?? null,
    [products, selectedProductId]
  )

  const handlePhotoSelect = (file: File) => {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl)
    }

    setErrorMessage(null)
    setPhotoFile(file)
    setPhotoPreviewUrl(URL.createObjectURL(file))
  }

  const clearPhoto = () => {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl)
    }
    setPhotoFile(null)
    setPhotoPreviewUrl(null)
  }

  const resetVariantFields = () => {
    setBarcodeToCheck('')
    setDuplicateLookupState(null)
    setBarcodeInput('')
    setSkuInput('')
    setSizeInput('')
    setColorInput('')
    setPriceInput('')
    setCostInput('')
    setInitialStockInput('0')
    clearPhoto()
  }

  const adjustInitialStock = (delta: number) => {
    const current = parseNonNegativeInt(initialStockInput) ?? 0
    const next = Math.max(0, current + delta)
    setInitialStockInput(String(next))
  }

  const openAllInternalQrLabels = async () => {
    setLoadingAllQr(true)
    setErrorMessage(null)

    try {
      const { data, error } = await supabase
        .from('variants')
        .select(VARIANT_PUBLIC_SELECT)
        .eq('is_internal_barcode', true)
        .eq('is_archived', false)
        .order('barcode', { ascending: true })

      if (error) {
        setErrorMessage(
          'No se pudieron cargar las etiquetas QR internas. Intenta nuevamente.'
        )
        return
      }

      const rows = (data ?? []) as RawVariantWithProductRow[]
      const normalized: VariantWithProduct[] = []

      for (const row of rows) {
        const product = Array.isArray(row.product)
          ? row.product[0]
          : row.product
        if (!product) continue

        normalized.push({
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
        })
      }

      setQrSheet({
        title: 'Todas las etiquetas QR internas',
        variants: normalized,
      })
    } catch {
      setErrorMessage(
        'Error de conexión al consultar las etiquetas QR internas.'
      )
    } finally {
      setLoadingAllQr(false)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)
    setStockUpdateNotice(null)

    const trimmedVendor = vendor.trim()
    const trimmedTitle = title.trim()
    const trimmedBarcode = barcodeInput.trim()
    const trimmedSku = skuInput.trim()
    const trimmedSize = sizeInput.trim()
    const trimmedColor = colorInput.trim()

    if (mode === 'new-product') {
      if (!trimmedVendor) {
        setErrorMessage('Ingresa la marca del modelo (ej. Nike, Adidas).')
        return
      }
      if (!trimmedTitle) {
        setErrorMessage('Ingresa el nombre o referencia del modelo.')
        return
      }
    } else if (!selectedProduct) {
      setErrorMessage('Selecciona un modelo existente antes de guardar.')
      return
    }

    if (!trimmedSize) {
      setErrorMessage('La talla es obligatoria.')
      return
    }

    const parsedPrice = parseNonNegativeInt(priceInput)
    if (parsedPrice === null || parsedPrice <= 0) {
      setErrorMessage('Ingresa un precio de venta válido en COP mayor a 0.')
      return
    }

    let parsedCost: number | null = null
    if (costInput.trim() !== '') {
      parsedCost = parseNonNegativeInt(costInput)
      if (parsedCost === null) {
        setErrorMessage('Ingresa un costo de compra válido en COP (número entero).')
        return
      }
    }

    const parsedInitialStock =
      initialStockInput.trim() === ''
        ? 0
        : parseNonNegativeInt(initialStockInput)

    if (parsedInitialStock === null) {
      setErrorMessage(
        'Las unidades iniciales deben ser un número entero mayor o igual a 0.'
      )
      return
    }

    setSubmitting(true)
    setSubmitStep('Validando información...')

    try {
      let compressedBlob: Blob | null = null
      if (photoFile) {
        setSubmitStep('Comprimiendo foto a WebP...')
        compressedBlob = await compressImageToWebP(photoFile)
      }

      let targetProduct: Product
      if (mode === 'new-product') {
        setSubmitStep('Creando modelo...')
        targetProduct = await createProductWithUniqueHandle(
          trimmedVendor,
          trimmedTitle,
          publishToWeb ? 'active' : 'draft'
        )
        setProductsState((prev) => ({
          attempt: prev?.attempt ?? productsAttempt,
          items: [...(prev?.items ?? []), targetProduct].sort((a, b) =>
            a.title.localeCompare(b.title, 'es')
          ),
          error: null,
        }))
      } else {
        targetProduct = selectedProduct as Product
      }

      let imageUrl: string | null = null
      if (compressedBlob) {
        setSubmitStep('Subiendo foto...')
        imageUrl = await uploadCompressedProductImage(
          targetProduct.id,
          compressedBlob
        )
      }

      setSubmitStep('Registrando variante...')
      const { data: createdVariantData, error: variantError } = await supabase
        .from('variants')
        .insert({
          product_id: targetProduct.id,
          barcode: trimmedBarcode || '',
          sku: trimmedSku || null,
          option1_value: trimmedSize,
          option2_value: trimmedColor || null,
          price_cop: parsedPrice,
          stock_qty: 0,
          image_url: imageUrl,
        })
        .select()
        .single()

      if (variantError || !createdVariantData) {
        if (variantError?.code === '23505') {
          throw new Error(
            'Ya existe una variante con ese código de barras o SKU.'
          )
        }
        throw new Error(
          variantError?.message || 'No se pudo registrar la variante.'
        )
      }

      const createdVariant = createdVariantData as Variant
      const warnings: string[] = []

      if (parsedCost !== null) {
        setSubmitStep('Guardando costo de compra...')
        const { error: costError } = await supabase
          .from('variant_costs')
          .insert({
            variant_id: createdVariant.id,
            cost_cop: parsedCost,
          })

        if (costError) {
          warnings.push(
            `La variante se creó, pero no se pudo guardar el costo: ${costError.message}`
          )
        }
      }

      let stockRegistered = 0
      if (parsedInitialStock > 0) {
        setSubmitStep('Registrando entrada inicial en Kardex...')
        const { error: stockError } = await supabase.rpc('admin_adjust_stock', {
          p_variant_id: createdVariant.id,
          p_movement_type: 'entrada',
          p_quantity_delta: parsedInitialStock,
          p_note: 'Inventario inicial',
        })

        if (stockError) {
          warnings.push(
            `La variante se creó con stock 0, pero falló la entrada inicial en Kardex: ${stockError.message}`
          )
        } else {
          stockRegistered = parsedInitialStock
        }
      }

      const variantWithProduct: VariantWithProduct = {
        ...createdVariant,
        stock_qty: stockRegistered,
        product: targetProduct,
      }

      setSavedResult({
        variantWithProduct,
        initialStockRegistered: stockRegistered,
        costRegistered: parsedCost,
        warnings,
      })

      resetVariantFields()
      if (mode === 'new-product') {
        setVendor('')
        setTitle('')
        setPublishToWeb(false)
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Ocurrió un error inesperado al guardar.'
      setErrorMessage(message)
    } finally {
      setSubmitting(false)
      setSubmitStep(null)
    }
  }

  if (qrSheet) {
    return (
      <QrLabelSheet
        title={qrSheet.title}
        variants={qrSheet.variants}
        onClose={() => setQrSheet(null)}
      />
    )
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[#111113] dark:text-[#F4F4F5]">
            Agregar inventario
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Crea modelos, tallas, costos y etiquetas QR internas
          </p>
        </div>

        <button
          type="button"
          disabled={loadingAllQr}
          onClick={() => void openAllInternalQrLabels()}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#111113] shadow-xs transition-colors hover:bg-zinc-100 active:bg-zinc-200 disabled:opacity-60 dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
        >
          {loadingAllQr ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <QrCode className="h-4 w-4" aria-hidden="true" />
          )}
          <span>QR internos</span>
        </button>
      </div>

      {savedResult && (
        <section
          aria-live="polite"
          className="rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-200 space-y-3 dark:bg-emerald-950/40 dark:ring-emerald-900/70"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2
              className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400"
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-bold text-emerald-950 dark:text-emerald-100">
                Artículo registrado correctamente
              </h2>
              <p className="mt-0.5 text-xs text-emerald-900 dark:text-emerald-200/90">
                {savedResult.variantWithProduct.product.vendor
                  ? `${savedResult.variantWithProduct.product.vendor} · `
                  : ''}
                {savedResult.variantWithProduct.product.title} — Talla{' '}
                {savedResult.variantWithProduct.option1_value}
                {savedResult.variantWithProduct.option2_value
                  ? ` · ${savedResult.variantWithProduct.option2_value}`
                  : ''}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-white p-3 ring-1 ring-emerald-200/80 space-y-1.5 dark:bg-[#161619] dark:ring-emerald-900/60">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Código asignado
              </span>
              {savedResult.variantWithProduct.is_internal_barcode && (
                <span className="rounded-full bg-[#B91C1C]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#B91C1C] dark:bg-[#DC2626]/20 dark:text-red-400">
                  QR interno
                </span>
              )}
            </div>
            <p className="font-mono text-base font-bold tracking-wider text-[#111113] dark:text-[#F4F4F5]">
              {savedResult.variantWithProduct.barcode}
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs text-zinc-600 dark:text-zinc-400">
              <span>
                Venta:{' '}
                <strong className="text-[#111113] dark:text-[#F4F4F5]">
                  {copFormatter.format(savedResult.variantWithProduct.price_cop)}
                </strong>
              </span>
              {savedResult.costRegistered !== null && (
                <span>
                  Costo:{' '}
                  <strong className="text-[#111113] dark:text-[#F4F4F5]">
                    {copFormatter.format(savedResult.costRegistered)}
                  </strong>
                </span>
              )}
              <span>
                Stock inicial:{' '}
                <strong className="text-[#111113] dark:text-[#F4F4F5]">
                  {savedResult.initialStockRegistered}
                </strong>
              </span>
            </div>
          </div>

          {savedResult.warnings.length > 0 && (
            <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-200 space-y-1 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900/70">
              {savedResult.warnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          )}

          <div className="flex flex-col gap-2">
            {savedResult.variantWithProduct.is_internal_barcode && (
              <button
                type="button"
                onClick={() =>
                  setQrSheet({
                    title: 'Etiqueta QR recién creada',
                    variants: [savedResult.variantWithProduct],
                  })
                }
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#B91C1C] px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#991B1B] active:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
              >
                <QrCode className="h-5 w-5" aria-hidden="true" />
                <span>Abrir etiqueta QR para imprimir</span>
              </button>
            )}

            <button
              type="button"
              disabled={loadingAllQr}
              onClick={() => void openAllInternalQrLabels()}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#E4E4E7] bg-white px-4 text-sm font-semibold text-[#111113] transition-colors hover:bg-zinc-50 active:bg-zinc-100 disabled:opacity-60 dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
            >
              {loadingAllQr ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <QrCode className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Ver todas las etiquetas QR internas</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMode('existing-product')
                  setSelectedProductId(savedResult.variantWithProduct.product.id)
                  setSavedResult(null)
                }}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-emerald-300 bg-white px-3 text-xs font-semibold text-emerald-900 transition-colors hover:bg-emerald-100/50 dark:border-emerald-800 dark:bg-[#161619] dark:text-emerald-300 dark:hover:bg-emerald-950/60"
              >
                + Otra talla/color
              </button>
              <button
                type="button"
                onClick={() => setSavedResult(null)}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 dark:border-[#27272A] dark:bg-[#161619] dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Cerrar aviso
              </button>
            </div>
          </div>
        </section>
      )}

      <div
        role="tablist"
        aria-label="Modo de registro"
        className="grid grid-cols-2 gap-1 rounded-2xl bg-[#E4E4E7]/80 p-1 dark:bg-[#161619] dark:ring-1 dark:ring-[#27272A]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'new-product'}
          onClick={() => {
            setMode('new-product')
            setErrorMessage(null)
          }}
          className={`h-11 rounded-xl text-sm font-semibold transition-all ${
            mode === 'new-product'
              ? 'bg-white text-[#111113] shadow-xs dark:bg-[#B91C1C] dark:text-white'
              : 'text-zinc-600 hover:text-[#111113] dark:text-zinc-400 dark:hover:text-[#F4F4F5]'
          }`}
        >
          Nuevo modelo
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'existing-product'}
          onClick={() => {
            setMode('existing-product')
            setErrorMessage(null)
          }}
          className={`h-11 rounded-xl text-sm font-semibold transition-all ${
            mode === 'existing-product'
              ? 'bg-white text-[#111113] shadow-xs dark:bg-[#B91C1C] dark:text-white'
              : 'text-zinc-600 hover:text-[#111113] dark:text-zinc-400 dark:hover:text-[#F4F4F5]'
          }`}
        >
          Agregar talla/color
        </button>
      </div>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
        className="space-y-4"
      >
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl bg-rose-50 px-3.5 py-3 text-sm text-rose-800 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:ring-rose-900/70"
          >
            <AlertCircle
              className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400"
              aria-hidden="true"
            />
            <span>{errorMessage}</span>
          </div>
        )}

        {mode === 'new-product' ? (
          <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-[#E4E4E7] space-y-4 md:p-5 dark:bg-[#161619] dark:ring-[#27272A]">
            <h2 className="text-sm font-bold text-[#111113] dark:text-[#F4F4F5]">
              Datos del modelo
            </h2>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="product-vendor"
                  className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Marca{' '}
                  <span className="text-[#B91C1C] dark:text-[#EF4444]">*</span>
                </label>
                <input
                  id="product-vendor"
                  type="text"
                  required
                  disabled={submitting}
                  value={vendor}
                  onChange={(event) => setVendor(event.target.value)}
                  placeholder="Ej. Nike, Adidas, Zara"
                  className="h-12 w-full rounded-xl border border-[#E4E4E7] bg-white px-3.5 text-base text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20 disabled:bg-zinc-100 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24] dark:focus:ring-[#DC2626]/25 dark:disabled:bg-zinc-900"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="product-title"
                  className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Nombre del modelo{' '}
                  <span className="text-[#B91C1C] dark:text-[#EF4444]">*</span>
                </label>
                <input
                  id="product-title"
                  type="text"
                  required
                  disabled={submitting}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Ej. Air Force 1 Low Blanco"
                  className="h-12 w-full rounded-xl border border-[#E4E4E7] bg-white px-3.5 text-base text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20 disabled:bg-zinc-100 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24] dark:focus:ring-[#DC2626]/25 dark:disabled:bg-zinc-900"
                />
              </div>
            </div>

            {(vendor.trim() || title.trim()) && (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Handle sugerido:{' '}
                <span className="font-mono font-medium text-zinc-700 dark:text-zinc-300">
                  {buildProductSlug(vendor.trim(), title.trim())}
                </span>
              </p>
            )}

            <div className="space-y-2.5 border-t border-[#E4E4E7] pt-3.5 dark:border-[#27272A]">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-[#F5F5F6] px-3 py-2.5 dark:bg-[#0B0B0D]">
                <div className="flex min-w-0 items-start gap-2.5">
                  <Globe
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      publishToWeb
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-zinc-400 dark:text-zinc-500'
                    }`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]">
                      Publicar en tienda web
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {publishToWeb
                        ? 'Visible en el catálogo web al guardar (active)'
                        : 'Solo inventario interno por defecto (borrador)'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={publishToWeb}
                  aria-label="Publicar en tienda web"
                  disabled={submitting}
                  onClick={() => setPublishToWeb((prev) => !prev)}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
                    publishToWeb
                      ? 'bg-emerald-600 dark:bg-emerald-500'
                      : 'bg-zinc-300 dark:bg-zinc-700'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                      publishToWeb ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {publishToWeb && !photoFile && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900/70"
                >
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                    aria-hidden="true"
                  />
                  <span>
                    Sin foto: considera subir una imagen antes de publicarlo
                  </span>
                </div>
              )}
            </div>
          </section>
        ) : (
          <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-[#E4E4E7] space-y-3 dark:bg-[#161619] dark:ring-[#27272A]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#111113] dark:text-[#F4F4F5]">
                Seleccionar modelo existente
              </h2>
              <button
                type="button"
                disabled={loadingProducts}
                onClick={refreshProducts}
                className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-zinc-600 hover:bg-zinc-100 disabled:opacity-50 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingProducts ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Actualizar</span>
              </button>
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
                aria-hidden="true"
              />
              <input
                type="search"
                value={productSearch}
                onChange={(event) => setProductSearch(event.target.value)}
                placeholder="Buscar por marca o nombre..."
                aria-label="Buscar modelo existente"
                className="h-11 w-full rounded-xl border border-[#E4E4E7] bg-white pl-10 pr-3.5 text-sm text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24] dark:focus:ring-[#DC2626]/25"
              />
            </div>

            {productsError && (
              <p className="text-xs text-rose-600 dark:text-rose-400">
                {productsError}
              </p>
            )}

            {selectedProduct && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#B91C1C]/8 px-3 py-2.5 ring-1 ring-[#B91C1C]/25 dark:bg-[#DC2626]/15 dark:ring-[#DC2626]/40">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#B91C1C] dark:text-red-400">
                    Modelo seleccionado
                  </p>
                  <p className="truncate text-sm font-bold text-[#111113] dark:text-[#F4F4F5]">
                    {selectedProduct.vendor
                      ? `${selectedProduct.vendor} · `
                      : ''}
                    {selectedProduct.title}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedProductId('')}
                  className="shrink-0 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-[#B91C1C] ring-1 ring-[#B91C1C]/25 hover:bg-zinc-50 dark:bg-[#161619] dark:text-red-400 dark:ring-[#DC2626]/40 dark:hover:bg-zinc-800"
                >
                  Cambiar
                </button>
              </div>
            )}

            {!selectedProduct && (
              <div className="max-h-52 overflow-y-auto rounded-xl border border-[#E4E4E7] divide-y divide-[#E4E4E7]/80 dark:border-[#27272A] dark:divide-[#27272A]">
                {loadingProducts ? (
                  <div className="flex items-center justify-center gap-2 py-6 text-xs text-zinc-500 dark:text-zinc-400">
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Cargando modelos...</span>
                  </div>
                ) : filteredProducts.length === 0 ? (
                  <p className="px-3 py-5 text-center text-xs text-zinc-500 dark:text-zinc-400">
                    {products.length === 0
                      ? 'Todavía no hay modelos registrados. Crea uno en "Nuevo modelo".'
                      : 'No hay modelos que coincidan con tu búsqueda.'}
                  </p>
                ) : (
                  filteredProducts.map((product) => (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => setSelectedProductId(product.id)}
                      className="flex w-full items-center justify-between gap-2 px-3.5 py-3 text-left transition-colors hover:bg-zinc-50 active:bg-zinc-100 dark:hover:bg-zinc-800/70 dark:active:bg-zinc-800"
                    >
                      <div className="min-w-0">
                        {product.vendor && (
                          <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                            {product.vendor}
                          </p>
                        )}
                        <p className="truncate text-sm font-semibold text-[#111113] dark:text-[#F4F4F5]">
                          {product.title}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-lg bg-[#F5F5F6] px-2 py-1 text-[11px] font-medium text-zinc-600 dark:bg-[#0B0B0D] dark:text-zinc-300">
                        Elegir
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </section>
        )}

        <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-[#E4E4E7] space-y-4 md:p-5 dark:bg-[#161619] dark:ring-[#27272A]">
          <h2 className="text-sm font-bold text-[#111113] dark:text-[#F4F4F5]">
            Datos de la variante
          </h2>

          <div className="space-y-1.5">
            <label
              htmlFor="variant-barcode"
              className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
            >
              Código de barras (opcional)
            </label>
            <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Barcode
                  className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
                  aria-hidden="true"
                />
                <input
                  id="variant-barcode"
                  type="text"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={submitting}
                  value={barcodeInput}
                  onChange={(event) => {
                    const nextValue = event.target.value
                    setBarcodeInput(nextValue)
                    if (nextValue.trim() !== barcodeToCheck.trim()) {
                      setBarcodeToCheck('')
                    }
                  }}
                  placeholder="Escanea o escribe el código (o déjalo vacío)"
                  className="h-12 w-full rounded-xl border border-[#E4E4E7] bg-white pl-11 pr-3.5 text-base text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20 disabled:bg-zinc-100 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24] dark:focus:ring-[#DC2626]/25 dark:disabled:bg-zinc-900"
                />
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setScannerModalOpen(true)}
                className="inline-flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#B91C1C] px-3.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#991B1B] active:bg-[#7F1D1D] disabled:opacity-60 dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                <span>Escanear</span>
              </button>
            </div>
            {checkingBarcode && (
              <p
                role="status"
                aria-live="polite"
                className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400"
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Verificando si el código ya existe en inventario...</span>
              </p>
            )}
            {stockUpdateNotice && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-start justify-between gap-2.5 rounded-xl bg-emerald-50 p-3.5 text-emerald-950 ring-1 ring-emerald-200 dark:bg-emerald-950/45 dark:text-emerald-100 dark:ring-emerald-900/70"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-bold text-emerald-950 dark:text-emerald-100">
                      Stock actualizado: {stockUpdateNotice.previousStock} {'->'}{' '}
                      {stockUpdateNotice.newStock}
                    </p>
                    <p className="truncate text-xs text-emerald-900 dark:text-emerald-200">
                      {stockUpdateNotice.productLabel}
                      {stockUpdateNotice.specs
                        ? ` — ${stockUpdateNotice.specs}`
                        : ''}
                    </p>
                    <p className="font-mono text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                      {stockUpdateNotice.barcode} · Listo para escanear otra
                      prenda
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStockUpdateNotice(null)}
                  aria-label="Cerrar confirmación de stock"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-emerald-700 transition-colors hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
            {duplicateVariant && (
              <div
                role="alert"
                className="rounded-xl bg-amber-50 p-3.5 text-amber-950 ring-1 ring-amber-300 space-y-3 dark:bg-amber-950/45 dark:text-amber-100 dark:ring-amber-800/80"
              >
                <div className="flex items-center gap-2">
                  <AlertTriangle
                    className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400"
                    aria-hidden="true"
                  />
                  <p className="text-xs font-bold text-amber-950 dark:text-amber-100">
                    Este código ya está registrado en inventario
                  </p>
                </div>

                <div className="flex items-start gap-3">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-white ring-1 ring-amber-200 dark:bg-[#161619] dark:ring-amber-800/80">
                    {duplicateVariant.image_url ? (
                      <img
                        src={duplicateVariant.image_url}
                        alt={duplicateVariant.product.title}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-amber-700/60 dark:text-amber-400/60">
                        <Package className="h-6 w-6" aria-hidden="true" />
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    {duplicateVariant.product.vendor && (
                      <p className="truncate text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                        {duplicateVariant.product.vendor}
                      </p>
                    )}
                    <p className="line-clamp-2 text-xs font-bold leading-snug text-amber-950 dark:text-amber-100">
                      {duplicateVariant.product.title}
                    </p>
                    {(duplicateVariant.option1_value ||
                      duplicateVariant.option2_value) && (
                      <p className="truncate text-xs text-amber-900 dark:text-amber-200">
                        {duplicateVariant.option1_value
                          ? `Talla ${duplicateVariant.option1_value}`
                          : ''}
                        {duplicateVariant.option1_value &&
                        duplicateVariant.option2_value
                          ? ' · '
                          : ''}
                        {duplicateVariant.option2_value ?? ''}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-0.5 text-[11px] text-amber-900/90 dark:text-amber-200/90">
                      <span>
                        Stock actual:{' '}
                        <strong className="font-bold text-amber-950 dark:text-amber-100">
                          {duplicateVariant.stock_qty}
                        </strong>
                      </span>
                      <span className="font-mono">
                        Código: {duplicateVariant.barcode}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setStockAdjustVariant(duplicateVariant)}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#B91C1C] px-4 text-sm font-bold text-white shadow-xs transition-colors hover:bg-[#991B1B] active:bg-[#7F1D1D] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
                >
                  <PackagePlus className="h-4 w-4" aria-hidden="true" />
                  <span>+ Sumar stock</span>
                </button>
              </div>
            )}
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Déjalo vacío para zapatillas o artículos sin etiqueta: se generará
              un código QR interno.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 md:gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="variant-size"
                className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
              >
                Talla <span className="text-[#B91C1C] dark:text-[#EF4444]">*</span>
              </label>
              <input
                id="variant-size"
                type="text"
                required
                disabled={submitting}
                value={sizeInput}
                onChange={(event) => setSizeInput(event.target.value)}
                placeholder="Ej. 40, M, Única"
                className="h-12 w-full rounded-xl border border-[#E4E4E7] bg-white px-3.5 text-base text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20 disabled:bg-zinc-100 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24] dark:focus:ring-[#DC2626]/25 dark:disabled:bg-zinc-900"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="variant-color"
                className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
              >
                Color (opcional)
              </label>
              <input
                id="variant-color"
                type="text"
                disabled={submitting}
                value={colorInput}
                onChange={(event) => setColorInput(event.target.value)}
                placeholder="Ej. Negro, Blanco"
                className="h-12 w-full rounded-xl border border-[#E4E4E7] bg-white px-3.5 text-base text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20 disabled:bg-zinc-100 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24] dark:focus:ring-[#DC2626]/25 dark:disabled:bg-zinc-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 md:gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="variant-price"
                className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
              >
                Precio venta (COP){' '}
                <span className="text-[#B91C1C] dark:text-[#EF4444]">*</span>
              </label>
              <input
                id="variant-price"
                type="text"
                inputMode="numeric"
                required
                disabled={submitting}
                value={priceInput}
                onChange={(event) => setPriceInput(event.target.value)}
                placeholder="Ej. 185000"
                className="h-12 w-full rounded-xl border border-[#E4E4E7] bg-white px-3.5 text-base text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20 disabled:bg-zinc-100 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24] dark:focus:ring-[#DC2626]/25 dark:disabled:bg-zinc-900"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="variant-cost"
                className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
              >
                Costo compra (COP)
              </label>
              <input
                id="variant-cost"
                type="text"
                inputMode="numeric"
                disabled={submitting}
                value={costInput}
                onChange={(event) => setCostInput(event.target.value)}
                placeholder="Opcional"
                className="h-12 w-full rounded-xl border border-[#E4E4E7] bg-white px-3.5 text-base text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20 disabled:bg-zinc-100 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24] dark:focus:ring-[#DC2626]/25 dark:disabled:bg-zinc-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-start">
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="variant-sku"
                  className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                >
                  SKU interno / referencia (opcional)
                </label>
                <input
                  id="variant-sku"
                  type="text"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  disabled={submitting}
                  value={skuInput}
                  onChange={(event) => setSkuInput(event.target.value)}
                  placeholder="Ej. NK-AF1-40-BL"
                  className="h-12 w-full rounded-xl border border-[#E4E4E7] bg-white px-3.5 text-base text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20 disabled:bg-zinc-100 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24] dark:focus:ring-[#DC2626]/25 dark:disabled:bg-zinc-900"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="variant-initial-stock"
                  className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Unidades iniciales (Kardex)
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => adjustInitialStock(-1)}
                    aria-label="Disminuir unidades iniciales"
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-[#111113] transition-colors hover:bg-zinc-50 active:bg-zinc-100 disabled:opacity-50 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                  >
                    <Minus className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <input
                    id="variant-initial-stock"
                    type="text"
                    inputMode="numeric"
                    disabled={submitting}
                    value={initialStockInput}
                    onChange={(event) => setInitialStockInput(event.target.value)}
                    className="h-12 w-full rounded-xl border border-[#E4E4E7] bg-white px-3.5 text-center text-base font-semibold text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#B91C1C]/20 disabled:bg-zinc-100 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626] dark:focus:bg-[#1E1E24] dark:focus:ring-[#DC2626]/25 dark:disabled:bg-zinc-900"
                  />
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => adjustInitialStock(1)}
                    aria-label="Aumentar unidades iniciales"
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-[#111113] transition-colors hover:bg-zinc-50 active:bg-zinc-100 disabled:opacity-50 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Si ingresas más de 0, el stock se acreditará automáticamente
                  como entrada de inventario inicial en el Kardex.
                </p>
              </div>
            </div>

            <div className="min-w-0">
              <ProductPhotoField
                label="Foto del artículo (opcional)"
                selectedFile={photoFile}
                previewUrl={photoPreviewUrl}
                disabled={submitting}
                onSelectFile={handlePhotoSelect}
                onClearSelected={clearPhoto}
                onValidationError={(message) => setErrorMessage(message)}
              />
            </div>
          </div>
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-[#B91C1C] px-4 text-base font-semibold text-white shadow-sm transition-colors hover:bg-[#991B1B] active:bg-[#7F1D1D] focus:outline-none focus:ring-2 focus:ring-[#B91C1C] focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70 md:w-auto md:min-w-[260px] md:px-8 dark:bg-[#DC2626] dark:hover:bg-[#EF4444] dark:focus:ring-[#DC2626] dark:focus:ring-offset-[#0B0B0D]"
          >
          {submitting ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              <span>{submitStep || 'Guardando...'}</span>
            </>
          ) : (
            <>
              <PackagePlus className="h-5 w-5" aria-hidden="true" />
              <span>
                {mode === 'new-product'
                  ? 'Crear modelo y variante'
                  : 'Guardar variante'}
              </span>
            </>
          )}
        </button>
        </div>
      </form>

      {stockAdjustVariant && (
        <StockAdjustModal
          variant={stockAdjustVariant}
          defaultMovementType="entrada"
          onClose={() => setStockAdjustVariant(null)}
          onAdjusted={(newStock) => {
            handleStockAdjusted(stockAdjustVariant, newStock)
          }}
        />
      )}

      {scannerModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Escanear código de barras"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setScannerModalOpen(false)
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-[#F5F5F6] p-3.5 shadow-2xl ring-1 ring-[#E4E4E7] space-y-3 dark:bg-[#0B0B0D] dark:ring-[#27272A]">
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-[#111113] dark:text-[#F4F4F5]">
                  Escanear código de barras
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Apunta a la etiqueta para completar el campo
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScannerModalOpen(false)}
                aria-label="Cerrar escáner"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-[#111113] transition-colors hover:bg-zinc-100 dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <BarcodeScanner
              autoStart={true}
              onScanSuccess={handleScannerSuccess}
              onClose={() => setScannerModalOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  )
}
