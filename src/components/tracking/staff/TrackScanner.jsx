/**
 * TrackScanner: the Tracking page's Scan window (Nov 18 2026). The camera reads a package barcode or the QR on a label
 * (the browser's BarcodeDetector, else @zxing/browser as Dispatch's scanner does) and hands the text to the search.
 * A barcode gun needs none of this: it types into the search box and presses Enter. Without a camera the window says so.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScanBarcode, X, CameraOff } from 'lucide-react';
import { BrowserMultiFormatReader } from '@zxing/browser';

const FORMATS = ['code_128', 'ean_13', 'ean_8', 'code_39', 'upc_a', 'upc_e', 'itf', 'codabar', 'qr_code', 'data_matrix'];

export default function TrackScanner({ onScan, onClose }) {
  const { t } = useTranslation();
  const videoRef = useRef(null);
  const doneRef = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stream = null, frame = null, controls = null, stopped = false;
    const finish = (text) => {
      if (doneRef.current || !text) return;
      doneRef.current = true;
      onScan(String(text).trim());
    };
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
        if (stopped) { stream.getTracks().forEach(tr => tr.stop()); return; }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        if ('BarcodeDetector' in window) {
          const detector = new window.BarcodeDetector({ formats: FORMATS });
          const look = async () => {
            if (stopped || doneRef.current) return;
            if (video.readyState === 4) {
              try { const found = await detector.detect(video); if (found[0]?.rawValue) { finish(found[0].rawValue); return; } } catch { /* next frame */ }
            }
            frame = requestAnimationFrame(look);
          };
          video.addEventListener('loadeddata', look, { once: true });
        } else {
          controls = await new BrowserMultiFormatReader().decodeFromVideoElement(video, (result) => { if (result && !stopped) finish(result.getText()); });
        }
      } catch {
        if (!stopped) setFailed(true);
      }
    })();
    return () => {
      stopped = true;
      if (frame) cancelAnimationFrame(frame);
      if (controls) controls.stop();
      if (stream) stream.getTracks().forEach(tr => tr.stop());
    };
  }, [onScan]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="trk-scan-scrim" onClick={onClose}>
      <div className="trk-scan" role="dialog" aria-modal="true" aria-label={t('trackPage.scan_title', 'Scan a barcode')} onClick={e => e.stopPropagation()}>
        <div className="trk-scan-head">
          <span className="trk-scan-ico"><ScanBarcode size={20} aria-hidden="true" /></span>
          <div>
            <b>{t('trackPage.scan_title', 'Scan a barcode')}</b>
            <span>{t('trackPage.scan_hint', 'Hold the label in the frame. The order opens by itself.')}</span>
          </div>
          <button type="button" className="trk-icon-btn on-dark" onClick={onClose} aria-label={t('common.close', 'Close')}><X size={18} /></button>
        </div>
        <div className="trk-scan-view">
          {failed ? (
            <div className="trk-scan-fail">
              <CameraOff size={34} aria-hidden="true" />
              <b>{t('trackPage.scan_no_camera', 'No camera here')}</b>
              <span>{t('trackPage.scan_no_camera_hint', 'A barcode scanner works too: it types into the search box and opens the order.')}</span>
              <button type="button" className="trk-btn" onClick={onClose}>{t('trackPage.scan_type', 'Type it instead')}</button>
            </div>
          ) : (
            <>
              <video ref={videoRef} autoPlay playsInline muted />
              <span className="trk-scan-frame" aria-hidden="true" />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
