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
    <section aria-label={title} className="space-y-4 print:space-y-0">
      <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/80 space-y-3 print:hidden">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Volver"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 active:bg-slate-100"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold text-slate-900">
                  {title}
                </h2>
                <p className="text-xs text-slate-500">{labelCountText}</p>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={generating || variants.length === 0}
            onClick={() => window.print()}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-slate-800 active:bg-slate-950 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>Imprimir etiquetas</span>
          </button>
        </div>

        <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Al imprimir, la barra de navegación y los botones se ocultarán
          automáticamente para dejar únicamente las etiquetas adhesivas.
        </p>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-700 ring-1 ring-red-200 print:hidden"
        >
          <AlertCircle
            className="mt-0.5 h-5 w-5 shrink-0 text-red-600"
            aria-hidden="true"
          />
          <span>{errorMessage}</span>
        </div>
      )}

      {generating ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200/80 print:hidden">
          <Loader2
            className="h-7 w-7 animate-spin text-slate-900"
            aria-hidden="true"
          />
          <p className="mt-3 text-sm font-medium text-slate-700">
            Generando códigos QR...
          </p>
        </div>
      ) : variants.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-200/80 print:hidden">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
            <QrCode className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-900">
            No hay etiquetas QR internas
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Cuando registres un artículo sin código de barras aparecerá aquí
            para imprimir su etiqueta.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 print:grid-cols-3 print:gap-2">
          {variants.map((variant) => {
            const qrSrc = qrMap[variant.id]
            const specs = formatVariantSpecs(variant)

            return (
              <article
                key={variant.id}
                className="flex break-inside-avoid items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-white p-3 shadow-xs print:break-inside-avoid print:gap-2 print:rounded-md print:border-slate-400 print:p-2 print:shadow-none"
              >
                <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white ring-1 ring-slate-200 print:h-20 print:w-20 print:ring-0">
                  {qrSrc ? (
                    <img
                      src={qrSrc}
                      alt={`Código QR ${variant.barcode}`}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <QrCode
                      className="h-8 w-8 text-slate-300"
                      aria-hidden="true"
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-0.5">
                  {variant.product.vendor && (
                    <p className="truncate text-[10px] font-bold uppercase tracking-wider text-slate-500 print:text-slate-700">
                      {variant.product.vendor}
                    </p>
                  )}
                  <h3 className="line-clamp-2 text-xs font-bold leading-snug text-slate-900">
                    {variant.product.title}
                  </h3>
                  {specs && (
                    <p className="truncate text-[11px] font-medium text-slate-700">
                      {specs}
                    </p>
                  )}
                  <p className="pt-0.5 text-sm font-extrabold text-slate-900">
                    {formatCop(variant.price_cop)}
                  </p>
                  <p className="truncate font-mono text-[10px] font-semibold tracking-wider text-slate-600 print:text-slate-800">
                    {variant.barcode}
                  </p>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
