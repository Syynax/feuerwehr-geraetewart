import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { merker } from './api';
import { useHandscanner } from './handscanner';
import { useApp } from './kontext';
import { Dialog, Icon, Knopf } from './ui';

interface Erkenner { detect(quelle: HTMLVideoElement | HTMLCanvasElement): Promise<{ rawValue: string }[]> }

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

// --- Kamera einstellen -------------------------------------------------

/** Was TypeScript noch nicht kennt. Jeder Browser kann etwas anderes davon, iPhones am wenigsten. */
interface Bereich { min: number; max: number; step?: number }
interface Faehigkeiten { focusMode?: string[]; focusDistance?: Bereich; zoom?: Bereich; torch?: boolean }
interface Einstellung { focusMode?: string; focusDistance?: number; zoom?: number; torch?: boolean; pointsOfInterest?: { x: number; y: number }[] }

const KAMERA = 'geraetewart.kamera';
/** Viel Auflösung: Dann muss man mit kleinen Strichcodes nicht so nah heran, dass die Kamera nicht mehr scharf stellt. */
const BILD = { width: { ideal: 1920 }, height: { ideal: 1080 } };

async function oeffneKamera(deviceId: string | null): Promise<MediaStream> {
  const hole = (video: MediaTrackConstraints) => navigator.mediaDevices.getUserMedia({ video: { ...BILD, ...video } });
  if (!deviceId) return hole({ facingMode: 'environment' });
  // Die gemerkte Kamera kann es nicht mehr geben.
  return hole({ deviceId: { exact: deviceId } }).catch((err: Error) => {
    if (err.name !== 'OverconstrainedError' && err.name !== 'NotFoundError') throw err;
    return hole({ facingMode: 'environment' });
  });
}

function Regler({ name, icon, bereich, wert, setze }: { name: string; icon: string; bereich: Bereich; wert: number; setze: (w: number) => void }) {
  return (
    <label className="regler"><Icon name={icon} /><span>{name}</span>
      <input type="range" min={bereich.min} max={bereich.max} step={bereich.step || (bereich.max - bereich.min) / 100} value={wert} onChange={e => setze(Number(e.target.value))} />
    </label>
  );
}

/** Foto mit der Kamera-App des Handys. Die stellt immer scharf und geht auch ohne https. */
function FotoKnopf({ treffer }: { treffer: (code: string) => void }) {
  const datei = useRef<HTMLInputElement>(null);
  const [zustand, setZustand] = useState<'' | 'sucht' | 'nichts'>('');
  const lies = async (f: File | undefined) => {
    if (!f) return;
    setZustand('sucht');
    try {
      const [erkenner, bild] = await Promise.all([ladeErkenner(), createImageBitmap(f)]);
      // Erst verkleinert, das geht schneller und glättet Rauschen; dann in voller Größe für kleine Codes.
      for (const laenge of [1600, 4000]) {
        const faktor = Math.min(1, laenge / Math.max(bild.width, bild.height));
        const flaeche = document.createElement('canvas');
        flaeche.width = Math.round(bild.width * faktor);
        flaeche.height = Math.round(bild.height * faktor);
        flaeche.getContext('2d')!.drawImage(bild, 0, 0, flaeche.width, flaeche.height);
        const [fund] = await erkenner.detect(flaeche);
        if (fund?.rawValue) {
          setZustand('');
          return treffer(fund.rawValue);
        }
      }
    } catch (err) {
      console.warn('Foto nicht lesbar', err);
    }
    setZustand('nichts');
  };
  return <>
    <Knopf icon="image" disabled={zustand === 'sucht'} onClick={() => datei.current?.click()}>{zustand === 'sucht' ? 'Sucht …' : 'Foto machen'}</Knopf>
    <input ref={datei} type="file" accept="image/*" capture="environment" hidden onChange={e => {
      void lies(e.target.files?.[0]);
      e.target.value = '';
    }} />
    {zustand === 'nichts' && <p className="hinweis gelb" role="alert">Auf dem Foto war kein Code zu erkennen. Bitte näher heran, gerade halten und vor dem Auslösen auf den Code tippen.</p>}
  </>;
}

/** Kamera-Scan. Schliesst nach dem ersten Treffer, mit `serie` bleibt er offen. Mit `aufnahme` statt `treffer` macht er ein Foto. */
export function Scanner({ titel = 'Code scannen', serie, treffer = () => {}, aufnahme, children }: {
  titel?: string; serie?: boolean; treffer?: (code: string) => void; aufnahme?: (video: HTMLVideoElement) => void; children?: ReactNode;
}) {
  const foto = Boolean(aufnahme);
  const [bereit, setBereit] = useState(false);
  const { schliesse } = useApp();
  const video = useRef<HTMLVideoElement>(null);
  const spur = useRef<MediaStreamTrack | null>(null);
  const [fehler, setFehler] = useState('');
  const [letzter, setLetzter] = useState('');
  const [kameraId, setKameraId] = useState(() => merker.lies(KAMERA));
  const [kameras, setKameras] = useState<string[]>([]);
  const [kann, setKann] = useState<Faehigkeiten>({});
  const [ist, setIst] = useState<Einstellung>({});
  const [ziel, setZiel] = useState<{ x: number; y: number; nr: number } | null>(null);
  const fertig = useRef(false);

  const uebernimm = (code: string) => {
    if (fertig.current) return;
    navigator.vibrate?.(60);
    setLetzter(code);
    if (!serie) {
      fertig.current = true;
      schliesse();
    }
    treffer(code);
  };
  // Auch bei offener Kamera darf der Scanner am PC benutzt werden.
  useHandscanner(foto ? null : uebernimm);
  const melde = useRef(uebernimm);
  useEffect(() => { melde.current = uebernimm; });

  /** Alles auf einmal, denn der Browser vergisst, was beim nächsten Mal fehlt. */
  const stelleEin = async (neu: Einstellung) => {
    const { pointsOfInterest, ...rest } = { ...ist, ...neu };
    setIst(rest);
    const wende = (e: Einstellung) => spur.current?.applyConstraints({ ...BILD, advanced: [e as MediaTrackConstraintSet] });
    try {
      await wende(pointsOfInterest ? { ...rest, pointsOfInterest } : rest);
    } catch {
      // Nicht jede Kamera nimmt einen Punkt an; scharf stellen soll sie trotzdem.
      if (pointsOfInterest) await wende(rest)?.catch(() => {});
    }
  };

  useEffect(() => {
    let aktiv = true;
    let strom: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout>;

    const starte = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Das Live-Bild geht nur über https. „Foto machen“ geht trotzdem, oder du tippst den Code ein.');
      }
      const [erkenner, kamera] = await Promise.all([foto ? null : ladeErkenner(), oeffneKamera(kameraId)]);
      strom = kamera;
      if (!aktiv) return kamera.getTracks().forEach(t => t.stop());
      video.current!.srcObject = kamera;
      await video.current!.play();

      const [track] = kamera.getVideoTracks();
      spur.current = track;
      setBereit(true);
      const f = (track.getCapabilities?.() ?? {}) as Faehigkeiten;
      const jetzt = track.getSettings() as Einstellung;
      setKann(f);
      setIst({ ...(f.zoom && { zoom: jetzt.zoom ?? f.zoom.min }), ...(f.focusMode?.includes('continuous') && { focusMode: 'continuous' }) });
      if (f.focusMode?.includes('continuous')) {
        await track.applyConstraints({ ...BILD, advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {});
      }
      // Erst nach der Erlaubnis nennt der Browser die Kameras.
      const alle = (await navigator.mediaDevices.enumerateDevices()).filter(g => g.kind === 'videoinput' && g.deviceId);
      const hinten = alle.filter(g => !/front|vorder|facetime/i.test(g.label));
      if (!aktiv) return;
      setKameras((hinten.length > 0 ? hinten : alle).map(g => g.deviceId));

      if (!erkenner) return;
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
          if (fund.rawValue !== zuletzt || Date.now() - zeit > 2000) melde.current(fund.rawValue);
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
      setBereit(false);
      clearTimeout(timer);
      strom?.getTracks().forEach(t => t.stop());
    };
  }, [kameraId, foto]);

  // Nach dem Antippen bleibt die Schärfe kurz stehen, dann regelt die Kamera wieder selbst – sonst wäre der nächste Aufkleber unscharf.
  useEffect(() => {
    if (ist.focusMode !== 'single-shot' || !kann.focusMode?.includes('continuous')) return;
    const timer = setTimeout(() => void stelleEin({ focusMode: 'continuous' }), 5000);
    return () => clearTimeout(timer);
    // Jedes Antippen (`ziel`) fängt von vorn an.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ist, ziel, kann]);

  const kannFokus = ['single-shot', 'continuous'].some(m => kann.focusMode?.includes(m));
  const tippe = (e: PointerEvent<HTMLElement>) => {
    const v = video.current!;
    const r = v.getBoundingClientRect();
    const [x, y] = [e.clientX - r.left, e.clientY - r.top];
    setZiel({ x, y, nr: Date.now() });
    // Das Bild füllt den Rahmen und ist an den Rändern beschnitten.
    const faktor = Math.max(r.width / v.videoWidth, r.height / v.videoHeight);
    const anteil = (p: number, rahmen: number, bild: number) => Math.min(1, Math.max(0, (p - (rahmen - bild * faktor) / 2) / (bild * faktor)));
    void stelleEin({
      focusMode: kann.focusMode!.includes('single-shot') ? 'single-shot' : 'continuous', focusDistance: undefined,
      pointsOfInterest: [{ x: anteil(x, r.width, v.videoWidth), y: anteil(y, r.height, v.videoHeight) }],
    });
  };
  const wechsle = () => {
    const jetzige = spur.current?.getSettings().deviceId ?? '';
    const naechste = kameras[(kameras.indexOf(jetzige) + 1) % kameras.length];
    merker.setze(KAMERA, naechste);
    setKann({});
    setIst({});
    setZiel(null);
    setKameraId(naechste);
  };
  const vonHand = kann.focusMode?.includes('manual') && kann.focusDistance && kann.focusDistance.max > kann.focusDistance.min ? kann.focusDistance : null;

  return (
    <Dialog titel={titel}>
      <div className="inhalt">
        {fehler
          ? <p className="hinweis rot"><Icon name="triangle-exclamation" /> {fehler}</p>
          : <>
            <div className="kamera">
              <video ref={video} muted playsInline onPointerDown={kannFokus ? tippe : undefined} />
              {ziel && <span key={ziel.nr} className="fokus" style={{ left: ziel.x, top: ziel.y }} />}
            </div>
            {kannFokus && <p className="blass">Unscharf? Im Bild auf {foto ? 'die Stelle' : 'den Code'} tippen.</p>}
            {kann.zoom && kann.zoom.max > kann.zoom.min && <Regler name="Zoom" icon="magnifying-glass-plus" bereich={{ ...kann.zoom, max: Math.min(kann.zoom.max, 8 * (kann.zoom.min || 1)) }} wert={ist.zoom ?? kann.zoom.min} setze={zoom => void stelleEin({ zoom })} />}
            {vonHand && <Regler name="Schärfe" icon="crosshairs" bereich={vonHand} wert={ist.focusDistance ?? vonHand.min}
              setze={focusDistance => { setZiel(null); void stelleEin({ focusMode: 'manual', focusDistance }); }} />}
          </>}
        <div className="knoepfe">
          {!fehler && kann.torch && <Knopf icon="lightbulb" aria-pressed={Boolean(ist.torch)} onClick={() => void stelleEin({ torch: !ist.torch })}>Licht</Knopf>}
          {!fehler && kameras.length > 1 && <Knopf icon="camera-rotate" onClick={wechsle}>Andere Kamera</Knopf>}
          {!foto && <FotoKnopf treffer={uebernimm} />}
        </div>
        {aufnahme && !fehler && <Knopf icon="camera" art="haupt" disabled={!bereit} onClick={() => {
          aufnahme(video.current!);
          schliesse();
        }}>Auslösen</Knopf>}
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
  useHandscanner(treffer);
  return (
    <form className="scanfeld" onSubmit={e => {
      e.preventDefault();
      if (text.trim()) treffer(text);
      setText('');
    }}>
      <Icon name="barcode" />
      <input data-scan value={text} onChange={e => setText(e.target.value)} placeholder={platzhalter} aria-label={platzhalter} autoComplete="off" />
      <button type="button" className="knopf flach" aria-label="Mit der Kamera scannen" onClick={kamera ?? (() => oeffne(<Scanner serie treffer={code => neueste.current(code)} />))}>
        <Icon name="camera" />
      </button>
    </form>
  );
}
