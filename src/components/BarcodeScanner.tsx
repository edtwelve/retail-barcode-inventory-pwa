import { useCallback, useEffect, useId, useRef, useState } from 'react'
import {
  Html5Qrcode,
  Html5QrcodeScannerState,
  Html5QrcodeSupportedFormats,
} from 'html5-qrcode'
import {
  AlertCircle,
  Camera,
  Flashlight,
  FlashlightOff,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'

const SUPPORTED_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,
  Html5QrcodeSupportedFormats.UPC_E,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
]

type ScannerStatus = 'idle' | 'starting' | 'scanning' | 'paused' | 'error'

export interface BarcodeScannerProps {
  onScanSuccess: (decodedText: string) => void
  onSwitchToManual?: () => void
  onClose?: () => void
  autoStart?: boolean
}

function formatCameraError(error: unknown): string {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'La cámara requiere una conexión segura (HTTPS). Abre la aplicación por HTTPS o usa el buscador manual.'
  }

  const rawMessage =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === 'string'
        ? error
        : ''
  const normalized = rawMessage.toLowerCase()

  if (
    normalized.includes('notallowederror') ||
    normalized.includes('permission') ||
    normalized.includes('denied') ||
    normalized.includes('dismissed')
  ) {
    return 'Permiso de cámara denegado. Habilita el acceso a la cámara en la configuración del navegador e intenta de nuevo, o usa el buscador manual.'
  }

  if (
    normalized.includes('notfounderror') ||
    normalized.includes('devicesnotfound') ||
    normalized.includes('no camera') ||
    normalized.includes('requested device not found')
  ) {
    return 'No se encontró una cámara disponible en este dispositivo. Puedes buscar el producto manualmente.'
  }

  if (
    normalized.includes('notreadableerror') ||
    normalized.includes('trackstarterror') ||
    normalized.includes('could not start video source')
  ) {
    return 'La cámara está ocupada por otra aplicación. Ciérrala e intenta nuevamente.'
  }

  if (
    normalized.includes('not supported') ||
    normalized.includes('getusermedia') ||
    normalized.includes('streaming')
  ) {
    return 'Este navegador no admite escaneo por cámara o requiere HTTPS. Usa el buscador manual.'
  }

  return 'No se pudo iniciar la cámara. Verifica los permisos e intenta nuevamente.'
}

export function BarcodeScanner({
  onScanSuccess,
  onSwitchToManual,
  onClose,
  autoStart = true,
}: BarcodeScannerProps) {
  const rawId = useId()
  const readerElementId = `barcode-reader-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`

  const [status, setStatus] = useState<ScannerStatus>(
    autoStart ? 'starting' : 'idle'
  )
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [torchSupported, setTorchSupported] = useState(false)
  const [torchEnabled, setTorchEnabled] = useState(false)
  const [togglingTorch, setTogglingTorch] = useState(false)

  const scannerRef = useRef<Html5Qrcode | null>(null)
  const scanLockedRef = useRef(false)
  const mountedRef = useRef(true)
  const operationChainRef = useRef<Promise<void>>(Promise.resolve())
  const onScanSuccessRef = useRef(onScanSuccess)

  useEffect(() => {
    onScanSuccessRef.current = onScanSuccess
  }, [onScanSuccess])

  const safeStopAndClear = useCallback(async () => {
    const instance = scannerRef.current
    if (!instance) return

    try {
      const currentState = instance.getState()
      if (
        currentState === Html5QrcodeScannerState.SCANNING ||
        currentState === Html5QrcodeScannerState.PAUSED
      ) {
        await instance.stop()
      }
    } catch {
      // Ignora si el escáner ya estaba detenido o todavía no terminaba de iniciar.
    }

    try {
      instance.clear()
    } catch {
      // Ignora si el nodo DOM ya fue desmontado o limpiado.
    }

    scannerRef.current = null
  }, [])

  const enqueueOperation = useCallback((task: () => Promise<void>) => {
    const next = operationChainRef.current.then(task, task)
    operationChainRef.current = next.catch(() => {})
    return next
  }, [])

  const startScanner = useCallback(() => {
    return enqueueOperation(async () => {
      if (!mountedRef.current) return

      setErrorMessage(null)
      setTorchSupported(false)
      setTorchEnabled(false)

      if (typeof window !== 'undefined' && !window.isSecureContext) {
        setStatus('error')
        setErrorMessage(
          'La cámara requiere una conexión segura (HTTPS). Abre la aplicación por HTTPS o usa el buscador manual.'
        )
        return
      }

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        setStatus('error')
        setErrorMessage(
          'Este navegador no permite acceder a la cámara. Usa el buscador manual.'
        )
        return
      }

      const container = document.getElementById(readerElementId)
      if (!container) return

      setStatus('starting')
      await safeStopAndClear()
      if (!mountedRef.current) return

      scanLockedRef.current = false

      try {
        const instance = new Html5Qrcode(readerElementId, {
          formatsToSupport: SUPPORTED_FORMATS,
          verbose: false,
        })
        scannerRef.current = instance

        await instance.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
              const minEdge = Math.min(viewfinderWidth, viewfinderHeight)
              const width = Math.max(
                180,
                Math.min(Math.floor(viewfinderWidth * 0.8), 280)
              )
              const height = Math.max(
                120,
                Math.min(Math.floor(minEdge * 0.58), 200)
              )
              return { width, height }
            },
          },
          (decodedText) => {
            const trimmedCode = decodedText.trim()
            if (!trimmedCode || scanLockedRef.current) {
              return
            }

            scanLockedRef.current = true

            try {
              if (
                typeof navigator !== 'undefined' &&
                typeof navigator.vibrate === 'function'
              ) {
                navigator.vibrate(100)
              }
            } catch {
              // Ignora navegadores que bloquean la API de vibración.
            }

            void enqueueOperation(async () => {
              await safeStopAndClear()
              if (!mountedRef.current) return
              setTorchSupported(false)
              setTorchEnabled(false)
              setStatus('paused')
              onScanSuccessRef.current(trimmedCode)
            })
          },
          () => {
            // Ignora frames sin lectura para mantener el escaneo fluido.
          }
        )

        if (!mountedRef.current) {
          await safeStopAndClear()
          return
        }

        setStatus('scanning')

        try {
          const capabilities = instance.getRunningTrackCameraCapabilities()
          const torch = capabilities.torchFeature()
          if (torch.isSupported()) {
            setTorchSupported(true)
            setTorchEnabled(Boolean(torch.value()))
          } else {
            setTorchSupported(false)
            setTorchEnabled(false)
          }
        } catch {
          setTorchSupported(false)
          setTorchEnabled(false)
        }
      } catch (error) {
        await safeStopAndClear()
        if (!mountedRef.current) return
        setTorchSupported(false)
        setTorchEnabled(false)
        setStatus('error')
        setErrorMessage(formatCameraError(error))
      }
    })
  }, [enqueueOperation, readerElementId, safeStopAndClear])

  const pauseScanner = useCallback(() => {
    return enqueueOperation(async () => {
      await safeStopAndClear()
      if (!mountedRef.current) return
      setTorchSupported(false)
      setTorchEnabled(false)
      setStatus('paused')
    })
  }, [enqueueOperation, safeStopAndClear])

  const handleClose = useCallback(() => {
    void enqueueOperation(async () => {
      await safeStopAndClear()
    })
    onClose?.()
  }, [enqueueOperation, onClose, safeStopAndClear])

  const handleToggleTorch = useCallback(async () => {
    const instance = scannerRef.current
    if (!instance || status !== 'scanning' || !torchSupported || togglingTorch) {
      return
    }

    setTogglingTorch(true)
    try {
      const capabilities = instance.getRunningTrackCameraCapabilities()
      const torch = capabilities.torchFeature()
      if (!torch.isSupported()) {
        setTorchSupported(false)
        setTorchEnabled(false)
        return
      }
      const nextValue = !torchEnabled
      await torch.apply(nextValue)
      if (mountedRef.current) {
        setTorchEnabled(nextValue)
      }
    } catch {
      if (mountedRef.current) {
        setTorchSupported(false)
        setTorchEnabled(false)
      }
    } finally {
      if (mountedRef.current) {
        setTogglingTorch(false)
      }
    }
  }, [status, togglingTorch, torchEnabled, torchSupported])

  useEffect(() => {
    mountedRef.current = true

    if (autoStart) {
      void startScanner()
    }

    return () => {
      mountedRef.current = false
      void enqueueOperation(async () => {
        await safeStopAndClear()
      })
    }
  }, [autoStart, enqueueOperation, safeStopAndClear, startScanner])

  const isScanning = status === 'scanning'
  const isStarting = status === 'starting'

  return (
    <section
      aria-label="Escáner de códigos de barras y QR"
      className="rounded-2xl bg-white p-3.5 shadow-sm ring-1 ring-[#E4E4E7] space-y-3 dark:bg-[#161619] dark:ring-[#27272A]"
    >
      <div className="relative overflow-hidden rounded-xl bg-zinc-950 ring-1 ring-[#E4E4E7] dark:ring-[#27272A]">
        <div
          id={readerElementId}
          className="min-h-64 w-full [&_video]:h-full [&_video]:w-full [&_video]:object-cover"
        />

        {isStarting && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/85 px-4 text-center text-white">
            <Loader2
              className="h-7 w-7 animate-spin text-[#DC2626]"
              aria-hidden="true"
            />
            <p className="text-sm font-medium">Iniciando cámara trasera...</p>
          </div>
        )}

        {(status === 'idle' || status === 'paused') && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-zinc-950/90 px-5 text-center text-zinc-100">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-zinc-200">
              <Camera className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-sm font-semibold">
              {status === 'paused' ? 'Escáner en pausa' : 'Escáner detenido'}
            </p>
            <p className="text-xs text-zinc-400">
              Toca &ldquo;Iniciar&rdquo; para apuntar al código de barras o QR.
            </p>
          </div>
        )}

        {status === 'error' && errorMessage && (
          <div
            role="alert"
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-950/95 px-5 text-center"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400">
              <AlertCircle className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-xs leading-relaxed text-zinc-200">
              {errorMessage}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void startScanner()}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#B91C1C] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#991B1B] dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reintentar cámara</span>
              </button>
              {onSwitchToManual && (
                <button
                  type="button"
                  onClick={onSwitchToManual}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 text-xs font-semibold text-zinc-100 transition-colors hover:bg-zinc-800"
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Buscar manual</span>
                </button>
              )}
              {onClose && (
                <button
                  type="button"
                  onClick={handleClose}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 text-xs font-semibold text-zinc-100 transition-colors hover:bg-zinc-800"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cerrar</span>
                </button>
              )}
            </div>
          </div>
        )}

        {isScanning && (
          <div className="pointer-events-none absolute inset-x-3 top-3 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-xs">
              <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
              Apunta al código
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={isStarting}
          onClick={() =>
            void (isScanning ? pauseScanner() : startScanner())
          }
          className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition-colors disabled:opacity-60 ${
            isScanning
              ? 'border border-[#E4E4E7] bg-white text-[#111113] hover:bg-zinc-100 active:bg-zinc-200 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800'
              : 'bg-[#B91C1C] text-white hover:bg-[#991B1B] active:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#EF4444]'
          }`}
        >
          {isStarting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Iniciando...</span>
            </>
          ) : isScanning ? (
            <>
              <Pause className="h-4 w-4" aria-hidden="true" />
              <span>Pausar</span>
            </>
          ) : (
            <>
              <Play className="h-4 w-4" aria-hidden="true" />
              <span>Iniciar</span>
            </>
          )}
        </button>

        {torchSupported ? (
          <button
            type="button"
            disabled={!isScanning || togglingTorch}
            aria-pressed={torchEnabled}
            onClick={() => void handleToggleTorch()}
            className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors disabled:opacity-50 ${
              torchEnabled
                ? 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-600 dark:bg-amber-950/60 dark:text-amber-200'
                : 'border-[#E4E4E7] bg-white text-[#111113] hover:bg-zinc-100 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-[#F4F4F5] dark:hover:bg-zinc-800'
            }`}
          >
            {torchEnabled ? (
              <FlashlightOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Flashlight className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{torchEnabled ? 'Apagar luz' : 'Linterna'}</span>
          </button>
        ) : (
          <button
            type="button"
            disabled
            aria-label="Linterna no disponible en este dispositivo"
            title="Linterna no disponible en este dispositivo"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[#E4E4E7] bg-zinc-50 px-3 text-sm font-medium text-zinc-400 opacity-70 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-500"
          >
            <Flashlight className="h-4 w-4" aria-hidden="true" />
            <span>Linterna</span>
          </button>
        )}
      </div>

      {onSwitchToManual && (
        <button
          type="button"
          onClick={onSwitchToManual}
          className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#E4E4E7] bg-[#F5F5F6] px-3 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-200/70 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          <span>¿Etiqueta dañada? Buscar producto manualmente</span>
        </button>
      )}

      {onClose && (
        <button
          type="button"
          onClick={handleClose}
          className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 active:bg-zinc-200 dark:border-[#27272A] dark:bg-[#0B0B0D] dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Cerrar escáner</span>
        </button>
      )}
    </section>
  )
}
