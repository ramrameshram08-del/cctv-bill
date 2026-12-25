/**
 * Zero-dependency client-side image compression using HTML Canvas.
 * Keeps Supabase Free 1 GB Storage healthy (logos, signatures, job photos).
 */
export async function compressImage(
  file: File,
  options: { maxWidth: number; maxHeight: number; quality?: number } = {
    maxWidth: 1200,
    maxHeight: 1200,
    quality: 0.82,
  },
): Promise<{ blob: Blob; ext: 'webp' | 'jpg'; mimeType: 'image/webp' | 'image/jpeg' }> {
  const bitmap = await createImageBitmap(file)
  const ratio = Math.min(1, options.maxWidth / bitmap.width, options.maxHeight / bitmap.height)
  const width = Math.max(1, Math.round(bitmap.width * ratio))
  const height = Math.max(1, Math.round(bitmap.height * ratio))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    bitmap.close()
    throw new Error('Could not initialize image compressor.')
  }
  ctx.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()

  const quality = options.quality ?? 0.82
  const toBlob = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))

  const webp = await toBlob('image/webp')
  if (webp && webp.type === 'image/webp') {
    return { blob: webp, ext: 'webp', mimeType: 'image/webp' }
  }
  const jpeg = await toBlob('image/jpeg')
  if (!jpeg) {
    throw new Error('Failed to compress image.')
  }
  return { blob: jpeg, ext: 'jpg', mimeType: 'image/jpeg' }
}
