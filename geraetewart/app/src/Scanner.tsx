import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp } from './kontext';
import { Dialog, Icon } from './ui';

interface Erkenner { detect(quelle: HTMLVideoElement): Promise<{ rawValue: string }[]> }

/** Eigene Erkennung des Browsers, sonst (iPhone, Firefox) die mitgelieferte. */
async function ladeErkenner(): Promise<Erkenner> {
  const Nativ = (window as { BarcodeDetector?: { new (): Erkenner; getSupportedFormats(): Promise<string[]> } }).BarcodeDetector;
  if (Nativ && (await Nativ.getSupportedFormats()).includes('qr_code')) return new Nativ();
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasm }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  prepareZXingModule({ overrides: { locateFile: () => new URL(wasm, document.baseURI).href } });
  return new BarcodeDetector();
}

/** Kamera-Scan. Schliesst nach dem ersten Treffer, mit `serie` bleibt er offen. */
export function Scanner({ titel = 'Code scannen', serie, treffer, children }: {
  titel?: string; serie?: boolean; treffer: (code: string) => void; children?: ReactNode;
}) {
  const { schliesse } = useApp();
  const video = useRef<HTMLVideoElement>(null);
  const [fehler, setFehler] = useState('');
  const [letzter, setLetzter] = useState('');
  const melde = useRef(treffer);
  useEffect(() => { melde.current = treffer; });

  useEffect(() => {
    let aktiv = true;
    let strom: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout>;

    const starte = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Die Kamera geht nur über https. Öffne Home Assistant über die https-Adresse oder tippe die Nummer ein.');
      }
      const [erkenner, kamera] = await Promise.all([
        ladeErkenner(),
        navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } }),
      ]);
      strom = kamera;
      if (!aktiv) return kamera.getTracks().forEach(t => t.stop());
      video.current!.srcObject = kamera;
      await video.current!.play();

      // Derselbe Code zählt erst wieder, wenn er kurz aus dem Bild war.
      let zuletzt = '';
      let gesehen = '';
      let zeit = 0;
      const suche = async () => {
        if (!aktiv) return;
        const [fund] = await erkenner.detect(video.current!).catch(() => []);
        if (!aktiv) return;
        // Erst wenn zwei Bilder dasselbe ergeben: Strichcodes werden schräg gehalten gern falsch gelesen.
        const sicher = fund?.rawValue === gesehen;
        gesehen = fund?.rawValue ?? '';
        if (fund?.rawValue && sicher) {
          if (fund.rawValue !== zuletzt || Date.now() - zeit > 2000) {
            navigator.vibrate?.(60);
            setLetzter(fund.rawValue);
            if (!serie) {
              aktiv = false;
              schliesse();
            }
            melde.current(fund.rawValue);
          }
          zuletzt = fund.rawValue;
          zeit = Date.now();
        }
        timer = setTimeout(() => void suche(), 150);
      };
      void suche();
    };

    starte().catch((err: Error) => {
      if (!aktiv) return;
      setFehler(err.name === 'NotAllowedError' ? 'Der Zugriff auf die Kamera wurde nicht erlaubt.'
        : err.name === 'NotFoundError' ? 'Dieses Gerät hat keine Kamera.' : err.message);
    });
    return () => {
      aktiv = false;
      clearTimeout(timer);
      strom?.getTracks().forEach(t => t.stop());
    };
    // Kamera genau einmal je geöffnetem Dialog starten.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Dialog titel={titel}>
      <div className="inhalt">
        {fehler
          ? <p className="hinweis rot"><Icon name="triangle-exclamation" /> {fehler}</p>
          : <video ref={video} className="kamera" muted playsInline />}
        {children ?? (serie && <p className="blass" aria-live="polite">{letzter ? `Zuletzt: ${letzter}` : 'Ein Code nach dem anderen vor die Kamera halten.'}</p>)}
      </div>
    </Dialog>
  );
}

/** Eingabefeld für Handscanner (tippt + Enter), Tastatur und Kamera. */
export function ScanFeld({ platzhalter, treffer, kamera }: { platzhalter: string; treffer: (code: string) => void; kamera?: () => void }) {
  const { oeffne } = useApp();
  const [text, setText] = useState('');
  // Der Kamera-Dialog bleibt für viele Scans offen und braucht stets den neuesten Stand.
  const neueste = useRef(treffer);
  useEffect(() => { neueste.current = treffer; });
  return (
    <form className="scanfeld" onSubmit={e => {
      e.preventDefault();
      if (text.trim()) treffer(text);
      setText('');
    }}>
      <Icon name="barcode" />
      <input value={text} onChange={e => setText(e.target.value)} placeholder={platzhalter} aria-label={platzhalter} autoComplete="off" />
      <button type="button" className="knopf flach" aria-label="Mit der Kamera scannen" onClick={kamera ?? (() => oeffne(<Scanner serie treffer={code => neueste.current(code)} />))}>
        <Icon name="camera" />
      </button>
    </form>
  );
}
