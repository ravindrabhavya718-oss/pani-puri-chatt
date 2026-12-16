import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, QrCode, X } from 'lucide-react';

interface QrScannerDialogProps {
  open: boolean;
  scanning: boolean;
  onClose: () => void;
  onScanCode: (code: string) => void;
}

export function QrScannerDialog({
  open,
  scanning,
  onClose,
  onScanCode,
}: QrScannerDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [manualCode, setManualCode] = useState('CHATORI-COUNTER-01');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Light dismiss polyfill for browsers without <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };

    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  // Camera QR decoding loop
  useEffect(() => {
    if (!open || !cameraActive) return;

    let stream: MediaStream | null = null;
    let rafId = 0;
    let cancelled = false;

    async function startCamera() {
      setCameraError(null);
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const scanFrame = () => {
          if (cancelled) return;
          const v = videoRef.current;
          const canvas = canvasRef.current;
          if (v && canvas && v.readyState === v.HAVE_ENOUGH_DATA) {
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
              const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const decoded = jsQR(imageData.data, imageData.width, imageData.height);
              if (decoded?.data) {
                setCameraActive(false);
                onScanCode(decoded.data);
                return;
              }
            }
          }
          rafId = requestAnimationFrame(scanFrame);
        };

        rafId = requestAnimationFrame(scanFrame);
      } catch {
        setCameraError(
          'Camera unavailable or permission denied. Enter or tap a stall code below.',
        );
        setCameraActive(false);
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open, cameraActive, onScanCode]);

  const handleClose = () => {
    setCameraActive(false);
    if (dialogRef.current) {
      dialogRef.current.returnValue = '';
    }
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="chaat-dialog"
      aria-labelledby="scanner-dialog-title"
      closedby="any"
      onClose={handleClose}
    >
      <div className="dialog-header">
        <h1 id="scanner-dialog-title" className="dialog-title">
          <QrCode size={20} aria-hidden="true" />
          Scan Stall QR Code
        </h1>
        <form method="dialog">
          <button
            type="submit"
            className="dialog-close-btn"
            aria-label="Close scanner"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </form>
      </div>

      <p className="dialog-copy">
        Point your camera at the counter QR placard, or enter the stall code below to
        request purchase confirmation. A stamp is added only after the vendor approves it.
      </p>

      <div className="camera-box">
        {cameraActive ? (
          <>
            <video
              ref={videoRef}
              className="camera-video"
              muted
              playsInline
            />
            <canvas ref={canvasRef} hidden />
            <div className="camera-reticle" aria-hidden="true" />
          </>
        ) : (
          <div className="camera-idle">
            <Camera size={32} aria-hidden="true" />
            <button
              type="button"
              className="btn-secondary-cream"
              onClick={() => setCameraActive(true)}
            >
              Enable Camera QR Scanner
            </button>
          </div>
        )}
      </div>

      {cameraError && (
        <p className="dialog-error" role="alert">
          {cameraError}
        </p>
      )}

      <form
        className="manual-scan-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (manualCode.trim()) {
            onScanCode(manualCode.trim());
          }
        }}
      >
        <label htmlFor="manual-qr-input" className="input-label">
          Stall QR Code or Scan URL
        </label>
        <div className="manual-input-row">
          <input
            id="manual-qr-input"
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder="e.g. CHATORI-COUNTER-01"
            autoFocus
            required
          />
          <button
            type="submit"
            className="btn-primary-chaat"
            disabled={scanning}
          >
            {scanning ? 'Sending request...' : 'Request Purchase Approval'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
