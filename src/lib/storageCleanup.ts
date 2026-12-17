import { supabase } from './supabase'

const PUBLIC_PRODUCT_IMAGES_MARKER =
  '/storage/v1/object/public/product-images/'

function extractProductImageRelativePath(publicUrl: string): string | null {
  const trimmed = publicUrl.trim()
  if (!trimmed) return null

  let candidatePath = trimmed
  try {
    const parsed = new URL(trimmed)
    candidatePath = parsed.pathname
  } catch {
    const withoutHash = trimmed.split('#')[0] ?? ''
    candidatePath = withoutHash.split('?')[0] ?? ''
  }

  const markerIndex = candidatePath.indexOf(PUBLIC_PRODUCT_IMAGES_MARKER)
  if (markerIndex === -1) {
    return null
  }

  const rawRelativePath = candidatePath
    .slice(markerIndex + PUBLIC_PRODUCT_IMAGES_MARKER.length)
    .replace(/^\/+/, '')

  if (!rawRelativePath) {
    return null
  }

  try {
    const decoded = decodeURIComponent(rawRelativePath).replace(/^\/+/, '')
    return decoded || null
  } catch {
    return rawRelativePath
  }
}

/**
 * Deletes an image from the `product-images` bucket given its public Storage URL.
 * Errors are caught and logged with `console.warn` so callers are never blocked.
 */
export async function deleteProductImageByUrl(
  publicUrl: string | null | undefined
): Promise<void> {
  if (!publicUrl) return

  const relativePath = extractProductImageRelativePath(publicUrl)
  if (!relativePath) return

  try {
    const { error } = await supabase.storage
      .from('product-images')
      .remove([relativePath])

    if (error) {
      console.warn(
        '[storageCleanup] No se pudo eliminar la imagen del almacenamiento:',
        error.message
      )
    }
  } catch (error) {
    console.warn(
      '[storageCleanup] Error inesperado al eliminar la imagen del almacenamiento:',
      error
    )
  }
}
