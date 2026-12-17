import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
} from 'react'
import {
  AlertCircle,
  Camera,
  ImagePlus,
  Loader2,
  RefreshCw,
  RotateCcw,
  SwitchCamera,
  Trash2,
  X,
} from 'lucide-react'
import { isImageFile } from '../lib/imageCompression'

type FacingMode = 'environment' | 'user'

function supportsNativeCameraCapture(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) {
    return true
  }
  return false
}

function canUseMediaStreamCamera(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false
  }
  return (
    window.isSecureContext &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  )
}

function formatCameraError(error: unknown): string {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'La cámara requiere una conexión segura (HTTPS). Usa HTTPS o elige una foto de la galería.'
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
    return 'Permiso de cámara denegado. Habilita el acceso a la cámara en tu navegador o elige una foto de la galería.'
  }

  if (
    normalized.includes('notfounderror') ||
    normalized.includes('devicesnotfound') ||
    normalized.includes('requested device not found')
  ) {
    return 'No se encontró una cámara disponible en este dispositivo. Puedes elegir una foto de la galería.'
  }

  if (
    normalized.includes('notreadableerror') ||
    normalized.includes('trackstarterror') ||
    normalized.includes('could not start video source')
  ) {
    return 'La cámara está ocupada por otra aplicación. Ciérrala e intenta nuevamente.'
  }

  return 'No se pudo iniciar la cámara. Verifica los permisos o elige una foto de la galería.'
}

interface CameraCaptureModalProps {
  onCapture: (file: File) => void
  onFallbackToGallery: () => void
  onClose: () => void
}

function CameraCaptureModal({
  onCapture,
  onFallbackToGallery,
  onClose,
}: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)

  const [facingMode, setFacingMode] = useState<FacingMode>('environment')
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<'starting' | 'ready' | 'error'>(
    'starting'
  )
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false)
  const [capturing, setCapturing] = useState(false)

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop()
      }
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        stopStream()
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true })
    }
  }, [onClose, stopStream])

  useEffect(() => {
    let active = true

    async function startCamera() {
      stopStream()
      setStatus('starting')
      setErrorMessage(null)

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        })

        if (!active) {
          for (const track of stream.getTracks()) {
            track.stop()
          }
          return
        }

        streamRef.current = stream
        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          await video.play().catch(() => {
            // Autoplay may already be active once metadata loads
          })
        }

        if (navigator.mediaDevices.enumerateDevices) {
          try {
            const devices = await navigator.mediaDevices.enumerateDevices()
            if (active) {
              const videoInputs = devices.filter(
                (device) => device.kind === 'videoinput'
              )
              setHasMultipleCameras(videoInputs.length > 1)
            }
          } catch {
            // Optional capability check
          }
        }

        if (active) {
          setStatus('ready')
        }
      } catch (error) {
        if (!active) return
        setStatus('error')
        setErrorMessage(formatCameraError(error))
      }
    }

    void startCamera()

    return () => {
      active = false
      stopStream()
    }
  }, [attempt, facingMode, stopStream])

  const handleClose = () => {
    stopStream()
    onClose()
  }

  const handleTakeSnapshot = async () => {
    const video = videoRef.current
    if (!video || status !== 'ready' || capturing) return

    const width = video.videoWidth
    const height = video.videoHeight
    if (width <= 0 || height <= 0) {
      setErrorMessage('La cámara aún está enfocando. Intenta de nuevo.')
      return
    }

    setCapturing(true)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height

    try {
      const context = canvas.getContext('2d')
      if (!context) {
        throw new Error('No se pudo capturar la imagen de la cámara.')
      }

      context.drawImage(video, 0, 0, width, height)

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/jpeg', 0.92)
      })

      if (!blob) {
        throw new Error('No se pudo generar la foto capturada.')
      }

      const file = new File([blob], `foto-camara-${Date.now()}.jpg`, {
        type: blob.type || 'image/jpeg',
      })

      stopStream()
      onCapture(file)
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo tomar la foto. Intenta nuevamente.'
      )
    } finally {
      canvas.width = 0
      canvas.height = 0
      setCapturing(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Tomar foto con la cámara"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          handleClose()
        }
      }}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-[#F5F5F6] p-3.5 shadow-2xl ring-1 ring-[#E4E4E7] space-y-3 dark:bg-[#0B0B0D] dark:ring-[#27272A]">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[#111113] dark:text-[#F4F4F5]">
              Tomar foto del artículo
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Enfoca el producto y presiona capturar
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar cámara"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-[#111113] transition-colors hover:bg-zinc-100 dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-black ring-1 ring-[#E4E4E7] dark:ring-[#27272A]">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`h-full w-full object-cover ${
              status === 'ready' ? 'opacity-100' : 'opacity-0'
            }`}
          />

          {status === 'starting' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-zinc-200">
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
              <span className="text-xs font-medium">Iniciando cámara...</span>
            </div>
          )}

          {status === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center">
              <AlertCircle
                className="h-7 w-7 text-rose-400"
                aria-hidden="true"
              />
              <p className="text-xs text-zinc-200">{errorMessage}</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setAttempt((prev) => prev + 1)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/15 px-3 text-xs font-semibold text-white hover:bg-white/25"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reintentar</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopStream()
                    onFallbackToGallery()
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#B91C1C] px-3 text-xs font-semibold text-white hover:bg-[#991B1B]"
                >
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Elegir de galería</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {status === 'ready' && errorMessage && (
          <p className="text-xs text-rose-600 dark:text-rose-400">
            {errorMessage}
          </p>
        )}

        <div className="flex items-center gap-2">
          {hasMultipleCameras && (
            <button
              type="button"
              disabled={status !== 'ready' || capturing}
              onClick={() =>
                setFacingMode((prev) =>
                  prev === 'environment' ? 'user' : 'environment'
                )
              }
              aria-label="Cambiar cámara"
              title="Cambiar cámara"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white text-[#111113] transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
            >
              <SwitchCamera className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={handleClose}
            className="inline-flex h-11 flex-1 items-center justify-center rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-[#27272A] dark:bg-[#161619] dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Cancelar
          </button>

          <button
            type="button"
            disabled={status !== 'ready' || capturing}
            onClick={() => void handleTakeSnapshot()}
            className="inline-flex h-11 flex-[1.6] items-center justify-center gap-1.5 rounded-xl bg-[#B91C1C] px-4 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#991B1B] active:bg-[#7F1D1D] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
          >
            {capturing ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Camera className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{capturing ? 'Capturando...' : 'Capturar foto'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}

export interface ProductPhotoFieldProps {
  label?: string
  selectedFile: File | null
  previewUrl: string | null
  existingImageUrl?: string | null
  existingRemoved?: boolean
  disabled?: boolean
  onSelectFile: (file: File) => void
  onClearSelected: () => void
  onRemoveExisting?: () => void
  onRestoreExisting?: () => void
  onValidationError?: (message: string) => void
}

export function ProductPhotoField({
  label = 'Foto del artículo (opcional)',
  selectedFile,
  previewUrl,
  existingImageUrl = null,
  existingRemoved = false,
  disabled = false,
  onSelectFile,
  onClearSelected,
  onRemoveExisting,
  onRestoreExisting,
  onValidationError,
}: ProductPhotoFieldProps) {
  const baseId = useId()
  const cameraInputRef = useRef<HTMLInputElement | null>(null)
  const galleryInputRef = useRef<HTMLInputElement | null>(null)
  const [cameraModalOpen, setCameraModalOpen] = useState(false)

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null
    event.target.value = ''
    if (!file) return

    if (!isImageFile(file)) {
      onValidationError?.('Selecciona un archivo de imagen válido.')
      return
    }

    onSelectFile(file)
  }

  const handleCameraTrigger = () => {
    if (disabled) return
    if (supportsNativeCameraCapture()) {
      cameraInputRef.current?.click()
      return
    }
    if (canUseMediaStreamCamera()) {
      setCameraModalOpen(true)
      return
    }
    cameraInputRef.current?.click()
  }

  const handleGalleryTrigger = () => {
    if (disabled) return
    galleryInputRef.current?.click()
  }

  const isNewPhoto = Boolean(selectedFile && previewUrl)
  const isExistingPhoto =
    !isNewPhoto && Boolean(existingImageUrl) && !existingRemoved
  const isPendingRemoval =
    !isNewPhoto && Boolean(existingImageUrl) && existingRemoved
  const activePreviewUrl = isNewPhoto
    ? previewUrl
    : isExistingPhoto
      ? existingImageUrl
      : null

  return (
    <div className="space-y-2">
      <span className="block text-xs font-semibold text-[#111113] sm:text-sm sm:font-medium sm:text-zinc-700 dark:text-[#F4F4F5] dark:sm:text-zinc-300">
        {label}
      </span>

      {/* Direct device rear-camera capture input (mobile Android/iOS) */}
      <input
        ref={cameraInputRef}
        id={`${baseId}-camera`}
        type="file"
        accept="image/*"
        capture="environment"
        disabled={disabled}
        onChange={handleFileChange}
        className="sr-only"
      />

      {/* Gallery / file picker input */}
      <input
        ref={galleryInputRef}
        id={`${baseId}-gallery`}
        type="file"
        accept="image/*"
        disabled={disabled}
        onChange={handleFileChange}
        className="sr-only"
      />

      {activePreviewUrl ? (
        <div className="flex items-center gap-3 rounded-xl border border-[#E4E4E7] bg-[#F5F5F6] p-2.5 dark:border-[#27272A] dark:bg-[#0B0B0D]">
          <img
            src={activePreviewUrl}
            alt="Vista previa de la foto"
            className="h-20 w-20 shrink-0 rounded-lg object-cover ring-1 ring-[#E4E4E7] dark:ring-[#27272A]"
          />
          <div className="min-w-0 flex-1 space-y-2">
            <div>
              <p className="truncate text-xs font-semibold text-[#111113] dark:text-[#F4F4F5]">
                {isNewPhoto
                  ? selectedFile?.name || 'Nueva foto seleccionada'
                  : 'Foto actual del artículo'}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isNewPhoto
                  ? 'Se comprimirá automáticamente a WebP (máx. 800px).'
                  : 'Reemplázala tomando una foto nueva o desde galería.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={disabled}
                onClick={handleCameraTrigger}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#B91C1C] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#991B1B] active:bg-[#7F1D1D] disabled:opacity-50 dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tomar foto</span>
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={handleGalleryTrigger}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#E4E4E7] bg-white px-2.5 text-xs font-semibold text-[#111113] transition-colors hover:bg-zinc-50 disabled:opacity-50 dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
              >
                <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Galería</span>
              </button>
              {isNewPhoto ? (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={onClearSelected}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/70 dark:bg-[#161619] dark:text-rose-400 dark:hover:bg-rose-950/50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {existingImageUrl && !existingRemoved
                      ? 'Descartar'
                      : 'Quitar'}
                  </span>
                </button>
              ) : (
                onRemoveExisting && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={onRemoveExisting}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/70 dark:bg-[#161619] dark:text-rose-400 dark:hover:bg-rose-950/50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Quitar</span>
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5 rounded-xl border border-dashed border-[#E4E4E7] bg-[#F5F5F6]/80 p-3 dark:border-[#27272A] dark:bg-[#0B0B0D]">
          {isPendingRemoval && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-50 px-2.5 py-2 text-xs text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:ring-amber-900/70">
              <span>La foto actual se quitará al guardar.</span>
              {onRestoreExisting && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={onRestoreExisting}
                  className="inline-flex shrink-0 items-center gap-1 font-semibold underline underline-offset-2 disabled:opacity-50"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Restaurar</span>
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={handleCameraTrigger}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#B91C1C] px-3 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#991B1B] active:bg-[#7F1D1D] disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm dark:bg-[#DC2626] dark:hover:bg-[#EF4444]"
            >
              <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Tomar foto</span>
            </button>

            <button
              type="button"
              disabled={disabled}
              onClick={handleGalleryTrigger}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[#E4E4E7] bg-white px-3 text-xs font-semibold text-[#111113] transition-colors hover:bg-zinc-50 active:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm dark:border-[#27272A] dark:bg-[#161619] dark:text-[#F4F4F5] dark:hover:bg-zinc-800"
            >
              <ImagePlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Galería</span>
            </button>
          </div>

          <p className="text-center text-[11px] text-zinc-500 dark:text-zinc-400">
            Compresión automática a WebP (máx. 800px) antes de subir
          </p>
        </div>
      )}

      {cameraModalOpen && (
        <CameraCaptureModal
          onCapture={(file) => {
            setCameraModalOpen(false)
            onSelectFile(file)
          }}
          onFallbackToGallery={() => {
            setCameraModalOpen(false)
            galleryInputRef.current?.click()
          }}
          onClose={() => setCameraModalOpen(false)}
        />
      )}
    </div>
  )
}
