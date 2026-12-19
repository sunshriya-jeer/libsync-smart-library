import { useEffect, useRef, useState } from 'react'
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode'
import {
  AlertCircle,
  Barcode,
  Camera,
  CameraOff,
  CheckCircle2,
  Keyboard,
  Loader2,
  ScanLine,
} from 'lucide-react'
import { Card, CardContent } from '../ui/Card'
import { Button } from '../ui/Button'
import type { Student } from '../../types'

export type ScannerMode = 'auto' | 'entry' | 'exit'

const SCANNER_ELEMENT_ID = 'libsync-barcode-reader'
const SCAN_DEBOUNCE_MS = 2500

const SUPPORTED_FORMATS: Html5QrcodeSupportedFormats[] = [
  Html5QrcodeSupportedFormats.QR_CODE,
  Html5QrcodeSupportedFormats.CODE_128,
  Html5QrcodeSupportedFormats.CODE_39,
  Html5QrcodeSupportedFormats.EAN_13,
  Html5QrcodeSupportedFormats.UPC_A,
]

interface ScannerViewportProps {
  isScanning: boolean
  manualCode: string
  onManualCodeChange: (value: string) => void
  onManualSubmit: () => void
  onScanDetected?: (decodedText: string) => void
  registeredStudents?: Student[]
  selectedStudentBarcode: string
  onSelectStudentBarcode: (barcode: string) => void
  mode: ScannerMode
  onModeChange: (mode: ScannerMode) => void
}

function isPermissionDeniedError(err: unknown): boolean {
  const raw = err instanceof Error ? `${err.name} ${err.message}` : String(err ?? '')
  const lower = raw.toLowerCase()
  return (
    lower.includes('notallowederror') ||
    lower.includes('permissiondeniederror') ||
    lower.includes('permission')
  )
}

function getCameraErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? `${err.name} ${err.message}` : String(err ?? '')
  const lower = raw.toLowerCase()

  if (isPermissionDeniedError(err)) {
    return 'Camera permission was denied. Please allow camera access in your browser settings or use manual barcode entry below.'
  }
  if (lower.includes('notfounderror') || lower.includes('requested device not found')) {
    return 'No camera was detected on this device. You can still select a student or enter the barcode manually below.'
  }
  if (lower.includes('notreadableerror') || lower.includes('could not start video source')) {
    return 'Camera is currently in use by another application. Close the other app and try again, or use manual entry below.'
  }
  if (lower.includes('secure') || lower.includes('https')) {
    return 'Camera access requires a secure HTTPS or localhost connection. Use manual barcode entry below.'
  }
  return 'Unable to start the camera scanner. Please check browser camera permissions or use manual entry below.'
}

export function ScannerViewport({
  isScanning,
  manualCode,
  onManualCodeChange,
  onManualSubmit,
  onScanDetected,
  registeredStudents = [],
  selectedStudentBarcode,
  onSelectStudentBarcode,
  mode,
  onModeChange,
}: ScannerViewportProps) {
  // Filter registered students who have a college barcode
  const studentsWithBarcodes = registeredStudents.filter((s) => Boolean(s.college_barcode))

  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'active' | 'error'>('idle')
  const [cameraError, setCameraError] = useState<string | null>(null)

  const scannerRef = useRef<Html5Qrcode | null>(null)
  const isMountedRef = useRef(true)
  const isHandlingScanRef = useRef(false)
  const lastScanRef = useRef<{ code: string; timestamp: number }>({ code: '', timestamp: 0 })
  const onScanDetectedRef = useRef(onScanDetected)

  useEffect(() => {
    onScanDetectedRef.current = onScanDetected
  }, [onScanDetected])

  const stopCamera = async () => {
    const instance = scannerRef.current
    scannerRef.current = null

    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop()
        }
      } catch {
        // Ignore stop errors when stream is already closed
      }
      try {
        instance.clear()
      } catch {
        // Ignore clear errors during unmount
      }
    }

    if (isMountedRef.current) {
      setCameraStatus('idle')
    }
  }

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
      const instance = scannerRef.current
      scannerRef.current = null
      if (instance) {
        const stopPromise = instance.isScanning ? instance.stop() : Promise.resolve()
        void stopPromise
          .catch(() => {})
          .finally(() => {
            try {
              instance.clear()
            } catch {
              // Ignore cleanup errors on unmount
            }
          })
      }
    }
  }, [])

  // Initialize Html5Qrcode after React commits the visible container (avoiding display:none)
  useEffect(() => {
    if (cameraStatus !== 'starting') return

    let cancelled = false

    const initCamera = async () => {
      try {
        const readerEl = document.getElementById(SCANNER_ELEMENT_ID)
        if (!readerEl || readerEl.clientWidth === 0) {
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
        }
        if (cancelled || !isMountedRef.current) return

        const html5QrCode = new Html5Qrcode(SCANNER_ELEMENT_ID, {
          formatsToSupport: SUPPORTED_FORMATS,
          verbose: false,
        })
        scannerRef.current = html5QrCode

        const scanConfig = {
          fps: 10,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => ({
            width: Math.max(120, Math.min(260, Math.floor(viewfinderWidth * 0.8))),
            height: Math.max(80, Math.min(160, Math.floor(viewfinderHeight * 0.6))),
          }),
          aspectRatio: 1.333,
        }

        const handleDecoded = (decodedText: string) => {
          if (isHandlingScanRef.current) return
          const trimmed = decodedText.trim()
          if (!trimmed) return

          const now = Date.now()
          if (
            lastScanRef.current.code === trimmed &&
            now - lastScanRef.current.timestamp < SCAN_DEBOUNCE_MS
          ) {
            return
          }

          isHandlingScanRef.current = true
          lastScanRef.current = { code: trimmed, timestamp: now }

          void stopCamera()
          onScanDetectedRef.current?.(trimmed)
        }

        try {
          await html5QrCode.start(
            { facingMode: 'environment' },
            scanConfig,
            handleDecoded,
            () => {
              // Ignore per-frame decode misses
            }
          )
        } catch (envErr) {
          if (isPermissionDeniedError(envErr)) {
            throw envErr
          }
          // Fallback to first available camera (e.g., desktop webcam) if environment constraint fails
          const cameras = await Html5Qrcode.getCameras().catch(() => [])
          if (!cameras.length) {
            throw envErr
          }
          await html5QrCode.start(
            cameras[0].id,
            scanConfig,
            handleDecoded,
            () => {
              // Ignore per-frame decode misses
            }
          )
        }

        if (cancelled || !isMountedRef.current) {
          await stopCamera()
          return
        }

        setCameraStatus('active')
      } catch (err) {
        await stopCamera()
        if (!cancelled && isMountedRef.current) {
          setCameraStatus('error')
          setCameraError(getCameraErrorMessage(err))
        }
      }
    }

    void initCamera()

    return () => {
      cancelled = true
    }
  }, [cameraStatus])

  const startCamera = () => {
    if (cameraStatus === 'starting' || cameraStatus === 'active') return

    if (
      typeof window === 'undefined' ||
      !window.isSecureContext ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setCameraStatus('error')
      setCameraError(
        'Camera access is unavailable in this browser context (requires HTTPS or localhost). Use manual barcode entry below.'
      )
      return
    }

    isHandlingScanRef.current = false
    setCameraError(null)
    setCameraStatus('starting')
  }

  const isCameraVisible = cameraStatus === 'starting' || cameraStatus === 'active'

  return (
    <Card className="overflow-hidden border-slate-200">
      <CardContent className="p-5 sm:p-7">
        {/* Mode Selector */}
        <div className="mb-5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Workflow Mode
          </span>
          <div className="grid w-full grid-cols-3 rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs sm:inline-flex sm:w-auto">
            <button
              type="button"
              onClick={() => onModeChange('auto')}
              className={`truncate rounded-md px-2 py-1.5 font-medium transition-all sm:px-3 sm:py-1 ${
                mode === 'auto'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Auto Detect
            </button>
            <button
              type="button"
              onClick={() => onModeChange('entry')}
              className={`truncate rounded-md px-2 py-1.5 font-medium transition-all sm:px-3 sm:py-1 ${
                mode === 'entry'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Check-In
            </button>
            <button
              type="button"
              onClick={() => onModeChange('exit')}
              className={`truncate rounded-md px-2 py-1.5 font-medium transition-all sm:px-3 sm:py-1 ${
                mode === 'exit'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Check-Out
            </button>
          </div>
        </div>

        {/* Viewport Visualization & Live Camera Scanner */}
        <div className="relative flex min-h-[300px] flex-col items-center justify-center overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-5 text-center sm:min-h-[340px]">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(79,70,229,0.2),transparent_52%)]" />

          {/* Live Camera Container (must remain in DOM when starting/active) */}
          <div className={`relative w-full max-w-md ${isCameraVisible ? 'block' : 'hidden'}`}>
            <div
              id={SCANNER_ELEMENT_ID}
              className="overflow-hidden rounded-xl border border-indigo-400/50 bg-black"
            />
            {cameraStatus === 'starting' && (
              <div className="mt-3 flex items-center justify-center gap-2 text-xs text-indigo-200">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Initializing camera...</span>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-slate-300">
                Supports QR, CODE 128, CODE 39, EAN-13 &amp; UPC-A
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800"
                icon={<CameraOff className="h-3.5 w-3.5" />}
                onClick={() => void stopCamera()}
              >
                Stop Camera
              </Button>
            </div>
          </div>

          {!isCameraVisible && (
            <>
              <div className="relative flex h-48 w-48 flex-col justify-between rounded-2xl border-2 border-indigo-400/60 p-4 sm:h-52 sm:w-52">
                <div className="flex justify-between">
                  <Corner />
                  <Corner right />
                </div>
                <div className="flex flex-col items-center gap-3">
                  {isScanning ? (
                    <ScanLine className="h-10 w-10 animate-pulse text-indigo-300" />
                  ) : (
                    <Barcode className="h-10 w-10 text-indigo-300" />
                  )}
                  <span className="font-mono text-xs font-semibold uppercase tracking-wider text-indigo-100">
                    {isScanning ? 'Verifying Barcode...' : 'QR & Barcode Scanner'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <Corner bottom />
                  <Corner right bottom />
                </div>
              </div>
              <p className="relative mt-4 max-w-sm text-xs leading-relaxed text-slate-400">
                Start the camera to scan a student QR pass or college ID barcode (CODE 128, CODE 39, EAN-13, UPC-A), or enter the code manually below.
              </p>
              <div className="relative mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  icon={<Camera className="h-4 w-4" />}
                  onClick={() => void startCamera()}
                  disabled={isScanning}
                >
                  Start Camera Scanner
                </Button>
                {manualCode.trim() && (
                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    className="border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800"
                    icon={isScanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanLine className="h-4 w-4" />}
                    onClick={onManualSubmit}
                    disabled={isScanning}
                  >
                    {isScanning ? 'Verifying...' : 'Submit Barcode'}
                  </Button>
                )}
              </div>
            </>
          )}
        </div>

        {cameraError && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>{cameraError}</span>
          </div>
        )}

        {/* Barcode Quick Select & Manual Input Form */}
        <div className="mt-5 space-y-3 border-t border-slate-100 pt-5">
          {studentsWithBarcodes.length > 0 && (
            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
              <label htmlFor="student-barcode-select" className="text-xs font-medium text-slate-500 shrink-0">
                Quick Select Student:
              </label>
              <select
                id="student-barcode-select"
                value={selectedStudentBarcode}
                onChange={(event) => {
                  const bc = event.target.value
                  onSelectStudentBarcode(bc)
                  if (bc) {
                    onManualCodeChange(bc)
                  }
                }}
                className="w-full min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 focus:border-indigo-500 focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20"
              >
                <option value="">Select registered student with barcode...</option>
                {studentsWithBarcodes.map((s) => (
                  <option key={s.id} value={s.college_barcode || ''}>
                    {s.fullName} ({s.student_id || s.studentId}) — Barcode: {s.college_barcode} [{s.status}]
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Keyboard className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={manualCode}
                onChange={(event) => onManualCodeChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') onManualSubmit()
                }}
                placeholder="Enter college barcode, e.g. BARCODE-2026-001"
                aria-label="College barcode"
                disabled={isScanning}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-50"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="md"
              className="w-full sm:w-auto"
              onClick={onManualSubmit}
              disabled={isScanning || !manualCode.trim()}
              icon={isScanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4 text-indigo-600" />}
            >
              Verify Barcode
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

function Corner({ right = false, bottom = false }: { right?: boolean; bottom?: boolean }) {
  return (
    <span
      className={`h-5 w-5 border-indigo-400 ${bottom ? 'border-b-2' : 'border-t-2'} ${
        right ? 'border-r-2' : 'border-l-2'
      }`}
    />
  )
}
