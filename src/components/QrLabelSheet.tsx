import { useEffect, useState } from 'react'
import { toDataURL } from 'qrcode'
import { AlertCircle, ArrowLeft, Loader2, Printer, QrCode } from 'lucide-react'
import type { VariantWithProduct } from '../types/database'

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
})

function formatCop(amount: number): string {
  return copFormatter.format(amount)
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

interface QrGenerationResult {
  key: string
  map: Record<string, string>
  error: string | null
}

export interface QrLabelSheetProps {
  variants: VariantWithProduct[]
  title?: string
  onClose?: () => void
}

export function QrLabelSheet({
  variants,
  title = 'Etiquetas QR',
  onClose,
}: QrLabelSheetProps) {
  const [result, setResult] = useState<QrGenerationResult | null>(null)

  const variantsKey = variants
    .map((variant) => `${variant.id}:${variant.barcode}`)
    .join('|')

  useEffect(() => {
    if (variants.length === 0) {
      return
    }

    let active = true

    async function generateAll(currentKey: string) {
      try {
        const entries = await Promise.all(
          variants.map(async (variant) => {
            const dataUrl = await toDataURL(variant.barcode, {
              width: 240,
              margin: 1,
              errorCorrectionLevel: 'M',
              color: {
                dark: '#000000',
                light: '#FFFFFF',
              },
            })
            return [variant.id, dataUrl] as const
          })
        )

        if (!active) return
        setResult({
          key: currentKey,
          map: Object.fromEntries(entries),
          error: null,
        })
      } catch {
        if (!active) return
        setResult({
          key: currentKey,
          map: {},
          error:
            'No se pudieron generar los códigos QR. Intenta nuevamente.',
        })
      }
    }

    void generateAll(variantsKey)

    return () => {
      active = false
    }
  }, [variants, variantsKey])

  const hasCurrentResult =
    variants.length === 0 || (result !== null && result.key === variantsKey)
  const generating = variants.length > 0 && !hasCurrentResult
  const qrMap =
    variants.length === 0 || !hasCurrentResult || !result ? {} : result.map
  const errorMessage =
    variants.length === 0 || !hasCurrentResult || !result ? null : result.error

  const labelCountText =
    variants.length === 1
      ? '1 etiqueta lista para imprimir'
      : `${variants.length} etiquetas listas para imprimir`

  return (
    <div className="md:mx-auto md:flex md:min-h-[calc(100dvh-8rem)] md:items-center md:justify-center md:p-4 print:block print:min-h-0 print:p-0">
      <section
        aria-label={title}
        className="w-full space-y-4 md:max-h-[90vh] md:max-w-2xl md:overflow-y-auto md:rounded-3xl md:bg-white md:p-5 md:shadow-xl md:ring-1 md:ring-[#E4E4E7] dark:md:bg-[#161619] dark:md:ring-[#27272A] print:max-h-none print:max-w-none print:space-y-0 print:overflow-visible print:rounded-none print:bg-white print:p-0 print:shadow-none print:ring-0"
      >
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-[#E4E4E7] space-y-3 dark:bg-[#161619] dark:ring-[#27272A] print:hidden">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Volver"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-[#111113] transition-colors hover:bg-zinc-100 active:bg-zinc-200 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold text-[#111113] dark:text-[#F4F4F5]">
                  {title}
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {labelCountText}
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={generating || variants.length === 0}
            onClick={() => window.print()}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#B91C1C] px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#991B1B] active:bg-[#7F1D1D] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>Imprimir etiquetas</span>
          </button>
        </div>

        <p className="rounded-xl bg-[#F5F5F6] px-3 py-2 text-xs text-zinc-600 dark:bg-[#0B0B0D] dark:text-zinc-400">
          Al imprimir, la barra de navegación y los botones se ocultarán
          automáticamente para dejar únicamente las etiquetas adhesivas en fondo
          blanco puro.
        </p>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl bg-rose-50 px-3.5 py-3 text-sm text-rose-800 ring-1 ring-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:ring-rose-900/70 print:hidden"
        >
          <AlertCircle
            className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400"
            aria-hidden="true"
          />
          <span>{errorMessage}</span>
        </div>
      )}

      {generating ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A] print:hidden">
          <Loader2
            className="h-7 w-7 animate-spin text-[#B91C1C] dark:text-[#DC2626]"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Generando códigos QR...
          </p>
        </div>
      ) : variants.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-[#E4E4E7] dark:bg-[#161619] dark:ring-[#27272A] print:hidden">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F5F5F6] text-zinc-500 dark:bg-[#0B0B0D] dark:text-zinc-400">
            <QrCode className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-semibold text-[#111113] dark:text-[#F4F4F5]">
            No hay etiquetas QR internas
          </p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Cuando registres un artículo sin código de barras aparecerá aquí
            para imprimir su etiqueta.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-white p-3 text-black ring-1 ring-[#E4E4E7] dark:ring-[#27272A] print:rounded-none print:bg-white print:p-0 print:text-black print:ring-0">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 print:grid-cols-3 print:gap-2">
            {variants.map((variant) => {
              const qrSrc = qrMap[variant.id]
              const specs = formatVariantSpecs(variant)

              return (
                <article
                  key={variant.id}
                  className="flex break-inside-avoid items-center gap-3 rounded-xl border border-dashed border-neutral-400 bg-white p-3 text-black shadow-xs print:break-inside-avoid print:gap-2 print:rounded-md print:border-neutral-500 print:bg-white print:p-2 print:text-black print:shadow-none"
                >
                  <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white ring-1 ring-neutral-200 print:h-20 print:w-20 print:bg-white print:ring-0">
                    {qrSrc ? (
                      <img
                        src={qrSrc}
                        alt={`Código QR ${variant.barcode}`}
                        className="h-full w-full bg-white object-contain"
                      />
                    ) : (
                      <QrCode
                        className="h-8 w-8 text-neutral-400"
                        aria-hidden="true"
                      />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-0.5 text-black">
                    {variant.product.vendor && (
                      <p className="truncate text-[10px] font-bold uppercase tracking-wider text-neutral-700 print:text-black">
                        {variant.product.vendor}
                      </p>
                    )}
                    <h3 className="line-clamp-2 text-xs font-bold leading-snug text-black">
                      {variant.product.title}
                    </h3>
                    {specs && (
                      <p className="truncate text-[11px] font-medium text-neutral-800 print:text-black">
                        {specs}
                      </p>
                    )}
                    <p className="pt-0.5 text-sm font-extrabold text-black">
                      {formatCop(variant.price_cop)}
                    </p>
                    <p className="truncate font-mono text-[10px] font-semibold tracking-wider text-neutral-800 print:text-black">
                      {variant.barcode}
                    </p>
                  </div>
                </article>
              )
            })}
          </div>
        </div>
      )}
      </section>
    </div>
  )
}
