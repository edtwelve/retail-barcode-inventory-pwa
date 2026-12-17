import { compressImageToWebP } from './imageCompression'
import { supabase } from './supabase'

function generateUploadId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Uploads an already-compressed WebP blob to Supabase Storage under
 * `product-images/<productId>/<uuid>.webp` and returns its public URL.
 */
export async function uploadCompressedProductImage(
  productId: string,
  compressedBlob: Blob
): Promise<string> {
  const storagePath = `${productId}/${generateUploadId()}.webp`
  const { error: uploadError } = await supabase.storage
    .from('product-images')
    .upload(storagePath, compressedBlob, {
      contentType: 'image/webp',
      upsert: false,
    })

  if (uploadError) {
    throw new Error(
      `No se pudo subir la imagen al almacenamiento: ${uploadError.message}`
    )
  }

  const { data: publicUrlData } = supabase.storage
    .from('product-images')
    .getPublicUrl(storagePath)

  return publicUrlData.publicUrl
}

/**
 * Compresses a raw image File to WebP (max 800px, quality 0.75) and uploads it
 * to Supabase Storage.
 */
export async function compressAndUploadProductImage(
  productId: string,
  file: File,
  onStep?: (step: string) => void
): Promise<string> {
  onStep?.('Comprimiendo foto a WebP...')
  const compressedBlob = await compressImageToWebP(file)

  onStep?.('Subiendo foto...')
  return uploadCompressedProductImage(productId, compressedBlob)
}
