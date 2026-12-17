const MAX_WIDTH_PX = 800
const WEBP_QUALITY = 0.75
const IMAGE_EXTENSION_REGEX = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i

export function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) {
    return true
  }
  if (file.type === '') {
    return IMAGE_EXTENSION_REGEX.test(file.name)
  }
  return false
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file)
    const image = new Image()

    image.onload = () => {
      URL.revokeObjectURL(objectUrl)
      resolve(image)
    }

    image.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new Error('No se pudo leer la imagen seleccionada.'))
    }

    image.src = objectUrl
  })
}

/**
 * Compresses an image file to WebP format (max width 800px, quality 0.75)
 * using the native browser HTML Canvas API.
 */
export async function compressImageToWebP(file: File): Promise<Blob> {
  if (!isImageFile(file)) {
    throw new Error('El archivo seleccionado no es una imagen válida.')
  }

  const image = await loadImageElement(file)
  const sourceWidth = image.naturalWidth || image.width
  const sourceHeight = image.naturalHeight || image.height

  if (sourceWidth <= 0 || sourceHeight <= 0) {
    throw new Error('La imagen no tiene dimensiones válidas.')
  }

  const shouldResize = sourceWidth > MAX_WIDTH_PX
  const targetWidth = shouldResize ? MAX_WIDTH_PX : sourceWidth
  const targetHeight = shouldResize
    ? Math.max(1, Math.round((sourceHeight * MAX_WIDTH_PX) / sourceWidth))
    : sourceHeight

  const canvas = document.createElement('canvas')
  canvas.width = targetWidth
  canvas.height = targetHeight

  const context = canvas.getContext('2d')
  if (!context) {
    canvas.width = 0
    canvas.height = 0
    throw new Error('No se pudo inicializar el lienzo para comprimir la imagen.')
  }

  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, targetWidth, targetHeight)

  try {
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/webp', WEBP_QUALITY)
    })

    if (!blob) {
      throw new Error('No se pudo convertir la imagen a formato WebP.')
    }

    return blob
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}
