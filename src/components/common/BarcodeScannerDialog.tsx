import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser'
import { Camera, CheckCircle2, ImageUp, Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { AlertBanner } from '@/components/common/StateFeedback'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/form-controls'
import { Dialog, DialogContent } from '@/components/ui/overlays'

function friendlyCameraError(err: unknown): string {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Camera requires HTTPS (or http://localhost / http://127.0.0.1). On a phone over Wi-Fi HTTP, use "Scan from photo" below or deploy to HTTPS first.'
  }
  const name = err instanceof Error ? err.name : ''
  const msg = err instanceof Error ? err.message : String(err)
  if (name === 'NotAllowedError' || /permission denied/i.test(msg)) {
    return 'Camera permission was blocked. Allow Camera access for this site in your browser address bar, then reopen the scanner.'
  }
  if (name === 'NotFoundError' || /requested device not found/i.test(msg)) {
    return 'No camera found on this device. Use a USB barcode scanner, type the code, or upload a photo.'
  }
  if (name === 'NotReadableError' || /could not start video source|in use/i.test(msg)) {
    return 'Camera is busy in another app (Zoom, Meet, Camera app, etc.). Close that app and try again.'
  }
  return msg || 'Could not start camera.'
}

export function BarcodeScannerDialog({
  open,
  onOpenChange,
  onScan,
  continuous = false,
  title = 'Scan Barcode',
  description = 'Point your camera at the product barcode or QR code.',
  lastScannedMessage,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onScan: (value: string) => void
  continuous?: boolean
  title?: string
  description?: string
  lastScannedMessage?: string | null
}) {
  // Callback ref state ensures effect runs ONLY after Radix Portal mounts <video> in the DOM
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('')
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoError, setPhotoError] = useState<string | null>(null)

  const onScanRef = useRef(onScan)
  const onOpenChangeRef = useRef(onOpenChange)
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 })

  useEffect(() => {
    onScanRef.current = onScan
    onOpenChangeRef.current = onOpenChange
  })

  useEffect(() => {
    if (!open || !videoEl) return

    let active = true
    let controls: IScannerControls | null = null
    const reader = new BrowserMultiFormatReader()
    lastScanRef.current = { code: '', at: 0 }

    const handleResult = (text: string) => {
      const clean = text.trim()
      if (!clean || !active) return
      const now = Date.now()
      if (continuous) {
        if (clean === lastScanRef.current.code && now - lastScanRef.current.at < 1500) return
        lastScanRef.current = { code: clean, at: now }
        onScanRef.current(clean)
      } else {
        onScanRef.current(clean)
        onOpenChangeRef.current(false)
      }
    }

    const start = async () => {
      setError(null)
      setPhotoError(null)
      setStarting(true)
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
          setError(friendlyCameraError(new Error('No mediaDevices')))
          return
        }

        const primaryConstraints: MediaStreamConstraints = {
          audio: false,
          video: selectedDeviceId
            ? { deviceId: { exact: selectedDeviceId } }
            : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        }

        try {
          controls = await reader.decodeFromConstraints(primaryConstraints, videoEl, (result) => {
            if (result) handleResult(result.getText())
          })
        } catch (firstErr) {
          const fname = firstErr instanceof Error ? firstErr.name : ''
          // Fallback to bare { video: true } if preferred constraints rejected by webcam
          if (fname === 'OverconstrainedError' || fname === 'ConstraintNotSatisfiedError') {
            controls = await reader.decodeFromConstraints({ audio: false, video: true }, videoEl, (result) => {
              if (result) handleResult(result.getText())
            })
          } else {
            throw firstErr
          }
        }

        if (!active) {
          controls.stop()
          return
        }

        // Populate camera switcher list after permission is granted
        try {
          const list = await BrowserMultiFormatReader.listVideoInputDevices()
          if (active) setDevices(list)
        } catch {
          // ignore device enumeration errors
        }
      } catch (err) {
        if (active) setError(friendlyCameraError(err))
      } finally {
        if (active) setStarting(false)
      }
    }

    void start()

    return () => {
      active = false
      try {
        controls?.stop()
      } catch {
        // ignore stop errors
      }
      const stream = videoEl.srcObject as MediaStream | null
      if (stream) {
        stream.getTracks().forEach((t) => t.stop())
        videoEl.srcObject = null
      }
    }
  }, [open, videoEl, selectedDeviceId, continuous])

  const handlePhotoScan = async (file: File | undefined) => {
    if (!file) return
    setPhotoBusy(true)
    setPhotoError(null)
    const url = URL.createObjectURL(file)
    try {
      const reader = new BrowserMultiFormatReader()
      const res = await reader.decodeFromImageUrl(url)
      const text = res.getText().trim()
      if (!text) throw new Error('No barcode found in that photo.')
      onScanRef.current(text)
      if (!continuous) onOpenChangeRef.current(false)
    } catch {
      setPhotoError('Could not read a barcode from that photo. Hold closer, ensure good light, and retry.')
    } finally {
      URL.revokeObjectURL(url)
      setPhotoBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setError(null)
        onOpenChange(next)
      }}
    >
      <DialogContent title={title} description={description}>
        <div className="space-y-3">
          {devices.length > 1 && !error ? (
            <div className="flex items-center gap-2">
              <Camera className="h-4 w-4 shrink-0 text-[rgb(var(--fg-muted))]" />
              <NativeSelect
                aria-label="Choose camera"
                value={selectedDeviceId}
                onChange={(e) => setSelectedDeviceId(e.target.value)}
                className="h-9 text-xs"
              >
                <option value="">Default (Rear / Main camera)</option>
                {devices.map((d, i) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Camera ${i + 1}`}
                  </option>
                ))}
              </NativeSelect>
            </div>
          ) : null}

          {error ? (
            <AlertBanner variant="warning" title="Camera unavailable">
              {error}
            </AlertBanner>
          ) : (
            <div className="relative overflow-hidden rounded-lg bg-black">
              <video
                ref={setVideoEl}
                className="aspect-video w-full object-cover"
                autoPlay
                muted
                playsInline
              />
              {starting ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 text-xs text-white">
                  <Loader2 className="h-6 w-6 animate-spin" />
                  <span>Starting camera…</span>
                </div>
              ) : (
                <div className="pointer-events-none absolute inset-x-[10%] top-1/2 h-0.5 -translate-y-1/2 bg-red-500/80 shadow" />
              )}
            </div>
          )}

          {photoError ? <AlertBanner variant="danger">{photoError}</AlertBanner> : null}

          {continuous && lastScannedMessage ? (
            <div className="flex items-center gap-2 rounded-lg border border-[rgb(var(--success))]/30 bg-[rgb(var(--success-soft))] px-3 py-2 text-xs font-medium text-[rgb(var(--success))]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span className="truncate">{lastScannedMessage}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <label className="inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-[rgb(var(--border))] bg-[rgb(var(--surface))] px-3 text-sm font-medium hover:bg-[rgb(var(--surface-muted))]">
              <ImageUp className="h-4 w-4" />
              {photoBusy ? 'Reading photo…' : 'Scan from photo'}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                disabled={photoBusy}
                onChange={(e) => {
                  void handlePhotoScan(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
            {continuous || error ? (
              <Button className="flex-1" onClick={() => onOpenChange(false)}>
                {continuous ? 'Done scanning' : 'Close'}
              </Button>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
