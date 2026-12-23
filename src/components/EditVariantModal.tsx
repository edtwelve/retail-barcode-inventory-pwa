import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Loader2,
  Package,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import { compressAndUploadProductImage } from '../lib/productImages'
import { deleteProductImageByUrl } from '../lib/storageCleanup'
import { supabase } from '../lib/supabase'
import type {
  RemoveOrArchiveVariantResult,
  VariantWithProduct,
} from '../types/database'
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

function normalizeRemoveResult(
  rawData: unknown,
  fallbackVariantId: string
): RemoveOrArchiveVariantResult {
  const candidate = Array.isArray(rawData) ? rawData[0] : rawData
  const record =
    candidate && typeof candidate === 'object'
      ? (candidate as Record<string, unknown>)
      : {}

  const action =
    record.action === 'deleted' ||
    record.action === 'archived' ||
    record.action === 'already_archived'
      ? record.action
      : 'archived'

  return {
    action,
    variant_id:
      typeof record.variant_id === 'string'
        ? record.variant_id
        : fallbackVariantId,
    product_deleted:
      typeof record.product_deleted === 'boolean'
        ? record.product_deleted
        : undefined,
    stock_cleared:
      typeof record.stock_cleared === 'number'
        ? record.stock_cleared
        : undefined,
    barcode_released:
      typeof record.barcode_released === 'string'
        ? record.barcode_released
        : undefined,
    image_url_to_delete:
      typeof record.image_url_to_delete === 'string'
        ? record.image_url_to_delete
        : null,
  }
}

export interface EditVariantModalProps {
  variant: VariantWithProduct
  initialCostCop: number | null
  onClose: () => void
  onSaved: () => void
  onRemoved?: (result: RemoveOrArchiveVariantResult) => void
}

export function EditVariantModal({
  variant,
  initialCostCop,
  onClose,
  onSaved,
  onRemoved,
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

  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false)
  const [removeNote, setRemoveNote] = useState('')
  const [removing, setRemoving] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)

  const isBusy = submitting || removing
  const removeNoteRequired = variant.stock_qty > 0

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
      if (event.key === 'Escape' && !isBusy) {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isBusy, onClose])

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

  async function handleConfirmRemove() {
    if (isBusy) return
    setRemoveError(null)

    const trimmedNote = removeNote.trim()
    if (removeNoteRequired && !trimmedNote) {
      setRemoveError(
        'Ingresa una nota breve obligatoria porque esta variante aún tiene stock disponible.'
      )
      return
    }

    setRemoving(true)

    try {
      const { data, error } = await supabase.rpc(
        'admin_remove_or_archive_variant',
        {
          p_variant_id: variant.id,
          p_note: trimmedNote || null,
        }
      )

      if (error) {
        setRemoveError(
          error.message || 'No se pudo retirar la variante del catálogo.'
        )
        return
      }

      const result = normalizeRemoveResult(data, variant.id)

      if (result.image_url_to_delete) {
        await deleteProductImageByUrl(result.image_url_to_delete)
      }

      if (onRemoved) {
        onRemoved(result)
      } else {
        onSaved()
      }
      onClose()
    } catch {
      setRemoveError(
        'Error de conexión al retirar la variante. Intenta nuevamente.'
      )
    } finally {
      setRemoving(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-variant-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs md:items-center md:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl ring-1 ring-[#E4E4E7] md:max-h-[90vh] md:max-w-2xl md:rounded-3xl dark:bg-[#161619] dark:ring-[#27272A]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E4E4E7] px-4 py-3.5 md:px-6 dark:border-[#27272A]">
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
            disabled={isBusy}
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
          className="flex-1 space-y-4 overflow-y-auto px-4 py-4 md:px-6 md:py-5"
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
            disabled={isBusy}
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
                disabled={isBusy}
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
                disabled={isBusy}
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
              disabled={isBusy}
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
                  disabled={isBusy}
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
                  disabled={isBusy}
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
              disabled={isBusy}
              onClick={onClose}
              className="inline-flex h-12 flex-1 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white px-4 text-sm font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isBusy}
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

          {/* Danger zone */}
          <div className="border-t border-[#E4E4E7] pt-4 dark:border-[#27272A]">
            <div className="rounded-2xl border border-rose-200/80 bg-rose-50/50 p-3.5 space-y-3 dark:border-rose-900/60 dark:bg-rose-950/20">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-rose-900 dark:text-rose-200">
                    Zona de peligro
                  </p>
                  <p className="text-[11px] text-rose-800/80 dark:text-rose-300/80">
                    Retira esta talla del catálogo activo
                  </p>
                </div>

                {!confirmRemoveOpen && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setConfirmRemoveOpen(true)
                      setRemoveError(null)
                    }}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800/80 dark:bg-[#0B0B0D] dark:text-rose-300 dark:hover:bg-rose-950/50"
                  >
                    <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Retirar del catálogo</span>
                  </button>
                )}
              </div>

              {confirmRemoveOpen && (
                <div className="space-y-3 border-t border-rose-200/80 pt-3 dark:border-rose-900/60">
                  <div className="flex items-start gap-2 text-xs text-rose-900 dark:text-rose-200">
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400"
                      aria-hidden="true"
                    />
                    <ul className="list-disc space-y-1 pl-4 leading-relaxed">
                      <li>
                        Si esta talla <strong>no tiene movimientos en Kardex</strong>, se
                        borrará permanentemente junto con su foto.
                      </li>
                      <li>
                        Si <strong>ya tiene movimientos</strong>, su stock pasará a{' '}
                        <strong>0</strong> en el Kardex, quedará archivada y su código de
                        barras quedará libre.
                      </li>
                    </ul>
                  </div>

                  {removeNoteRequired && (
                    <p className="rounded-lg bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900/70">
                      Stock actual: <strong>{variant.stock_qty}</strong>{' '}
                      {variant.stock_qty === 1 ? 'unidad' : 'unidades'}. Ingresa
                      una nota breve para registrar el retiro en Kardex.
                    </p>
                  )}

                  {removeError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl bg-rose-100/90 px-3 py-2.5 text-xs text-rose-900 ring-1 ring-rose-300 dark:bg-rose-950/80 dark:text-rose-200 dark:ring-rose-800"
                    >
                      <AlertCircle
                        className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400"
                        aria-hidden="true"
                      />
                      <span>{removeError}</span>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label
                      htmlFor="edit-variant-remove-note"
                      className="flex items-center justify-between text-xs font-semibold text-rose-950 dark:text-rose-100"
                    >
                      <span>Nota de retiro</span>
                      <span
                        className={`text-[11px] font-medium ${
                          removeNoteRequired
                            ? 'text-rose-700 dark:text-rose-300'
                            : 'text-zinc-500 dark:text-zinc-400'
                        }`}
                      >
                        {removeNoteRequired ? 'Obligatoria' : 'Opcional'}
                      </span>
                    </label>
                    <textarea
                      id="edit-variant-remove-note"
                      rows={2}
                      value={removeNote}
                      disabled={isBusy}
                      onChange={(event) => {
                        setRemoveNote(event.target.value)
                        setRemoveError(null)
                      }}
                      placeholder="Ej: Error de carga, prenda dañada o talla descontinuada"
                      className="w-full resize-none rounded-xl border border-rose-200 bg-white px-3 py-2 text-sm text-[#111113] placeholder:text-zinc-400 focus:border-rose-600 focus:bg-white focus:outline-none disabled:opacity-60 dark:border-rose-900/80 dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:placeholder:text-zinc-500 dark:focus:border-rose-500 dark:focus:bg-[#1E1E24]"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setConfirmRemoveOpen(false)
                        setRemoveError(null)
                        setRemoveNote('')
                      }}
                      className="inline-flex h-10 flex-1 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleConfirmRemove()}
                      className="inline-flex h-10 flex-[1.5] items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 text-xs font-bold text-white shadow-xs transition-colors hover:bg-rose-700 active:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-rose-600 dark:hover:bg-rose-500"
                    >
                      {removing ? (
                        <>
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                          <span>Retirando...</span>
                        </>
                      ) : (
                        <>
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Confirmar retiro</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
