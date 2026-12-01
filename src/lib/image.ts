/**
 * Image attachments for the composer. The picked file is downscaled and re-encoded
 * as JPEG in the browser, so a multi-megabyte phone photo becomes a small binary
 * blob before it is uploaded to the backend.
 */

const MAX_SIDE = 1600
const JPEG_QUALITY = 0.85

export async function readImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))

  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)

  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is not available in this browser.')
  // JPEG has no transparency; a white base keeps transparent PNGs from turning black.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY),
  )
  if (!blob) throw new Error('The image could not be encoded.')
  return blob
}
