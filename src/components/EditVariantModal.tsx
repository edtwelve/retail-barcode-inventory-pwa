import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AlertCircle, Loader2, Package, Save, X } from 'lucide-react'
import { compressAndUploadProductImage } from '../lib/productImages'
import { supabase } from '../lib/supabase'
import type { VariantWithProduct } from '../types/database'
import { ProductPhotoField } from './ProductPhotoField'

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
})

function parseNonNegativeInt(raw: string): number | null {
  const digits = raw.replace(/[.\s,]/g, '').trim()
  if (!digits || !/^\d+$/.test(digits)) {
    return null
  }
  const value = Number.parseInt(digits, 10)
  return Number.isSafeInteger(value) && value >= 0 ? value : null
}

export interface EditVariantModalProps {
  variant: VariantWithProduct
  initialCostCop: number | null
  onClose: () => void
  onSaved: () => void
}

export function EditVariantModal({
  variant,
  initialCostCop,
  onClose,
  onSaved,
}: EditVariantModalProps) {
  const [sizeInput, setSizeInput] = useState(variant.option1_value ?? '')
  const [colorInput, setColorInput] = useState(variant.option2_value ?? '')
  const [skuInput, setSkuInput] = useState(variant.sku ?? '')
  const [priceInput, setPriceInput] = useState(String(variant.price_cop))
  const [costInput, setCostInput] = useState(
    initialCostCop !== null ? String(initialCostCop) : ''
  )
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null)
  const [removeExistingPhoto, setRemoveExistingPhoto] = useState(false)
  const latestPreviewUrlRef = useRef<string | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [submitStep, setSubmitStep] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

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
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape' && !submitting) {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose, submitting])

  const handlePhotoSelect = (file: File) => {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl)
    }
    setErrorMessage(null)
    setPhotoFile(file)
    setPhotoPreviewUrl(URL.createObjectURL(file))
    setRemoveExistingPhoto(false)
  }

  const handleClearSelectedPhoto = () => {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl)
    }
    setPhotoFile(null)
    setPhotoPreviewUrl(null)
  }

  const displayedImageUrl =
    photoPreviewUrl ?? (removeExistingPhoto ? null : variant.image_url)

  const parsedPrice = parseNonNegativeInt(priceInput)
  const parsedCost =
    costInput.trim() === '' ? null : parseNonNegativeInt(costInput)
  const estimatedMarginCop =
    parsedPrice !== null && parsedPrice > 0 && parsedCost !== null
      ? parsedPrice - parsedCost
      : null
  const estimatedMarginPct =
    estimatedMarginCop !== null && parsedPrice !== null && parsedPrice > 0
      ? Math.round((estimatedMarginCop / parsedPrice) * 100)
      : null

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)

    const trimmedSize = sizeInput.trim()
    const trimmedColor = colorInput.trim()
    const trimmedSku = skuInput.trim()

    if (!trimmedSize) {
      setErrorMessage('La talla es obligatoria.')
      return
    }

    if (parsedPrice === null || parsedPrice <= 0) {
      setErrorMessage('Ingresa un precio de venta válido en COP mayor a 0.')
      return
    }

    if (costInput.trim() !== '' && parsedCost === null) {
      setErrorMessage(
        'Ingresa un costo de compra válido en COP (número entero mayor o igual a 0).'
      )
      return
    }

    setSubmitting(true)
    setSubmitStep('Guardando cambios...')

    try {
      const photoChanged = photoFile !== null || removeExistingPhoto
      let nextImageUrl: string | null = variant.image_url

      if (photoFile) {
        nextImageUrl = await compressAndUploadProductImage(
          variant.product_id,
          photoFile,
          setSubmitStep
        )
      } else if (removeExistingPhoto) {
        nextImageUrl = null
      }

      setSubmitStep('Guardando cambios...')
      const { error: variantError } = await supabase
        .from('variants')
        .update({
          price_cop: parsedPrice,
          option1_value: trimmedSize,
          option2_value: trimmedColor || null,
          sku: trimmedSku || null,
          ...(photoChanged ? { image_url: nextImageUrl } : {}),
        })
        .eq('id', variant.id)

      if (variantError) {
        if (variantError.code === '23505') {
          setErrorMessage(
            'Ya existe otra variante con ese SKU. Usa un SKU diferente.'
          )
        } else {
          setErrorMessage(
            variantError.message || 'No se pudieron actualizar los datos de la variante.'
          )
        }
        return
      }

      if (parsedCost !== null) {
        const { error: costError } = await supabase
          .from('variant_costs')
          .upsert(
            {
              variant_id: variant.id,
              cost_cop: parsedCost,
            },
            { onConflict: 'variant_id' }
          )

        if (costError) {
          setErrorMessage(
            `La variante se actualizó, pero no se pudo guardar el costo: ${costError.message}`
          )
          onSaved()
          return
        }
      }

      onSaved()
      onClose()
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Error de conexión al guardar los cambios. Intenta nuevamente.'
      )
    } finally {
      setSubmitting(false)
      setSubmitStep(null)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-variant-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl ring-1 ring-[#E4E4E7] sm:rounded-3xl dark:bg-[#161619] dark:ring-[#27272A]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E4E4E7] px-4 py-3.5 dark:border-[#27272A]">
          <div>
            <h2
              id="edit-variant-title"
              className="text-base font-bold text-[#111113] dark:text-[#F4F4F5]"
            >
              Editar variante
            </h2>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Foto, precio, talla, color, SKU y costo de compra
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
              {displayedImageUrl ? (
                <img
                  src={displayedImageUrl}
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
              <p className="line-clamp-2 text-sm font-bold leading-snug text-[#111113] dark:text-[#F4F4F5]">
                {variant.product.title}
              </p>
              <p className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                Código: {variant.barcode}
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

          {/* Photo */}
          <ProductPhotoField
            label="Foto del artículo"
            selectedFile={photoFile}
            previewUrl={photoPreviewUrl}
            existingImageUrl={variant.image_url}
            existingRemoved={removeExistingPhoto}
            disabled={submitting}
            onSelectFile={handlePhotoSelect}
            onClearSelected={handleClearSelectedPhoto}
            onRemoveExisting={() => {
              setErrorMessage(null)
              setRemoveExistingPhoto(true)
            }}
            onRestoreExisting={() => {
              setErrorMessage(null)
              setRemoveExistingPhoto(false)
            }}
            onValidationError={(message) => setErrorMessage(message)}
          />

          {/* Size & Color */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="edit-variant-size"
                className="block text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]"
              >
                Talla
              </label>
              <input
                id="edit-variant-size"
                type="text"
                value={sizeInput}
                disabled={submitting}
                onChange={(event) => {
                  setSizeInput(event.target.value)
                  setErrorMessage(null)
                }}
                placeholder="Ej: 40, US 9, M"
                className="h-11 w-full rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] px-3 text-sm font-medium text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white dark:focus:bg-[#1E1E24] focus:outline-none dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edit-variant-color"
                className="block text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]"
              >
                Color <span className="font-normal text-zinc-400">(opcional)</span>
              </label>
              <input
                id="edit-variant-color"
                type="text"
                value={colorInput}
                disabled={submitting}
                onChange={(event) => {
                  setColorInput(event.target.value)
                  setErrorMessage(null)
                }}
                placeholder="Ej: Blanco / Rojo"
                className="h-11 w-full rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] px-3 text-sm font-medium text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white dark:focus:bg-[#1E1E24] focus:outline-none dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626]"
              />
            </div>
          </div>

          {/* SKU */}
          <div className="space-y-1.5">
            <label
              htmlFor="edit-variant-sku"
              className="block text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]"
            >
              SKU <span className="font-normal text-zinc-400">(opcional)</span>
            </label>
            <input
              id="edit-variant-sku"
              type="text"
              value={skuInput}
              disabled={submitting}
              onChange={(event) => {
                setSkuInput(event.target.value)
                setErrorMessage(null)
              }}
              placeholder="Ej: NK-AF1-40-WHT"
              className="h-11 w-full rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] px-3 font-mono text-sm text-[#111113] placeholder:font-sans placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white dark:focus:bg-[#1E1E24] focus:outline-none dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626]"
            />
          </div>

          {/* Price & Cost */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="edit-variant-price"
                className="block text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]"
              >
                Precio de venta (COP)
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-zinc-500 dark:text-zinc-400">
                  $
                </span>
                <input
                  id="edit-variant-price"
                  type="text"
                  inputMode="numeric"
                  value={priceInput}
                  disabled={submitting}
                  onChange={(event) => {
                    setPriceInput(event.target.value)
                    setErrorMessage(null)
                  }}
                  placeholder="320000"
                  className="h-11 w-full rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] pl-7 pr-3 text-sm font-semibold text-[#111113] placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white dark:focus:bg-[#1E1E24] focus:outline-none dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="edit-variant-cost"
                className="block text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]"
              >
                Costo de compra (COP)
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-zinc-500 dark:text-zinc-400">
                  $
                </span>
                <input
                  id="edit-variant-cost"
                  type="text"
                  inputMode="numeric"
                  value={costInput}
                  disabled={submitting}
                  onChange={(event) => {
                    setCostInput(event.target.value)
                    setErrorMessage(null)
                  }}
                  placeholder="Opcional"
                  className="h-11 w-full rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] pl-7 pr-3 text-sm font-semibold text-[#111113] placeholder:font-normal placeholder:text-zinc-400 focus:border-[#B91C1C] focus:bg-white dark:focus:bg-[#1E1E24] focus:outline-none dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-[#DC2626]"
                />
              </div>
            </div>
          </div>

          {estimatedMarginCop !== null && (
            <div
              className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-semibold ring-1 ${
                estimatedMarginCop >= 0
                  ? 'bg-emerald-50 text-emerald-900 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:ring-emerald-900/70'
                  : 'bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900/70'
              }`}
            >
              <span>Margen estimado</span>
              <span>
                {copFormatter.format(estimatedMarginCop)}
                {estimatedMarginPct !== null ? ` (${estimatedMarginPct}%)` : ''}
              </span>
            </div>
          )}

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
              disabled={submitting}
              className="inline-flex h-12 flex-[1.5] items-center justify-center gap-2 rounded-xl bg-[#B91C1C] px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#991B1B] active:bg-[#7F1D1D] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>{submitStep || 'Guardando...'}</span>
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" aria-hidden="true" />
                  <span>Guardar cambios</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
