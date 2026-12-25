import { useEffect, useRef, useState } from 'react';
import { barcodesVon, stueckzahl } from '../../../server/src/domain/nummern';
import { ArtikelFormular } from '../dialoge/artikel';
import { artikelName, findeCode, nachName, ort, passt } from '../hilfen';
import { useHandscanner } from '../handscanner';
import { Kontext, useApp } from '../kontext';
import { ScanFeld, Scanner } from '../Scanner';
import type { ArtikelAnsicht } from '../typen';
import { ArtikelName, Haken, Icon, Knopf, Leer, Seite } from '../ui';

/** Handscanner brauchen den Cursor im Feld. Am Handy ginge dabei jedes Mal die Tastatur auf. */
const MIT_MAUS = matchMedia('(pointer: fine)').matches;

/** „2x …“ braucht zwei Aufkleber und bleibt so lange in der Liste. */
const fehlt = (a: ArtikelAnsicht) => barcodesVon(a).length < stueckzahl(a.bezeichnung);

const hat = (a: ArtikelAnsicht, code: string) => barcodesVon(a).some(b => b.toLowerCase() === code.toLowerCase());

function entschluesselt(text = ''): string {
  try { return decodeURIComponent(text); } catch { return text; }
}

/**
 * Vorhandene Barcode-Aufkleber zuordnen, in beide Richtungen: erst den Aufkleber scannen und dann das
 * Gerät antippen, oder ein Gerät antippen und dann die Liste entlang einen Aufkleber nach dem anderen scannen.
 */
export function Anlernen({ start }: { start?: string }) {
  const app = useApp();
  const { stand, darf, sende, oeffne, meldung, gehe } = app;
  const [code, setCode] = useState(() => entschluesselt(start));
  const [aktuellId, setAktuellId] = useState<number | null>(null);
  const [suche, setSuche] = useState('');
  const [standort, setStandort] = useState('');
  const [auchFertige, setAuchFertige] = useState(false);
  const [zuletzt, setZuletzt] = useState<{ id: number; barcode: string }[]>([]);
  /** Bei „reihe“ bleibt die Kamera offen und geht nach jedem Aufkleber zum nächsten Gerät. */
  const [kamera, setKamera] = useState<'reihe' | 'einzeln' | null>(null);
  const bereich = useRef<HTMLDivElement>(null);
  // Ein zweiter Scan, solange der erste noch speichert, träfe sonst dasselbe Gerät.
  const laeuft = useRef(false);

  const bearbeitbar = stand.artikel.filter(a => a.status !== 'ausgemustert' && darf('bestand', 3, a));
  const alle = bearbeitbar.filter(a => a.barcodeMoeglich);
  const ohne = bearbeitbar.length - alle.length;
  const liste = alle.filter(a => (auchFertige || fehlt(a)) && (!standort || a.standortId === (standort === 'ohne' ? null : Number(standort))) && passt(stand, a, suche))
    .sort((a, b) => ort(stand, a).localeCompare(ort(stand, b), 'de', { numeric: true }) || nachName(a, b));
  const aktuell = alle.find(a => a.id === aktuellId);
  // Wurde damit inzwischen ein Gerät angelegt, ist der Aufkleber vergeben.
  const offen = code && !findeCode(stand, code) ? code : '';

  const zumFeld = () => { if (MIT_MAUS) bereich.current?.querySelector('input')?.focus(); };
  useEffect(zumFeld, [aktuellId, code]);

  const danach = (a: ArtikelAnsicht) => liste.slice(liste.findIndex(x => x.id === a.id) + 1).find(fehlt);

  const ordneZu = async (a: ArtikelAnsicht, barcode: string, weiter: ArtikelAnsicht | undefined) => {
    if (laeuft.current) return;
    laeuft.current = true;
    try {
      await sende('POST', `/artikel/${a.id}/barcodes`, { barcode }, `${artikelName(a)} hat jetzt ${barcode}`);
      setZuletzt(alt => [{ id: a.id, barcode }, ...alt.filter(x => x.barcode !== barcode)]);
      setCode('');
      setAktuellId(weiter?.id ?? null);
    } catch (err) {
      meldung(err instanceof Error ? err.message : String(err), true);
    } finally {
      laeuft.current = false;
    }
  };

  const gescannt = (roh: string) => {
    const neu = roh.trim();
    const besitzer = findeCode(stand, neu);
    // Steht auf dem Aufkleber die eigene Nummer, passt das.
    if (besitzer && besitzer.id !== aktuell?.id) {
      return meldung(hat(besitzer, neu) ? `„${neu}“ gehört schon zu ${artikelName(besitzer)}.`
        : `„${neu}“ ist schon die Nummer von ${artikelName(besitzer)}.${stand.nummernZeigen ? '' : ' Nummern lassen sich unter „Einstellungen“ einblenden.'}`, true);
    }
    if (aktuell && hat(aktuell, neu)) return meldung(`„${neu}“ ist hier schon angelernt.`);
    // Bei „2x …“ bleibt es dran, bis alle Aufkleber gescannt sind.
    if (aktuell) return void ordneZu(aktuell, neu, barcodesVon(aktuell).length + 1 < stueckzahl(aktuell.bezeichnung) ? aktuell : danach(aktuell));
    setCode(neu);
  };
  useHandscanner(gescannt);
  const ueberspringe = () => setAktuellId((aktuell && danach(aktuell)?.id) ?? null);

  const waehle = (a: ArtikelAnsicht) => {
    if (offen) return void ordneZu(a, offen, undefined);
    setAktuellId(a.id);
    window.scrollTo(0, 0);
  };
  const macheRueckgaengig = async (z: typeof zuletzt[number]) => {
    try {
      await sende('POST', `/artikel/${z.id}/barcodes/entfernen`, { barcode: z.barcode }, 'Zuordnung zurückgenommen');
      setZuletzt(alt => alt.filter(x => x !== z));
    } catch (err) {
      meldung(err instanceof Error ? err.message : String(err), true);
    }
  };
  const fertige = alle.filter(a => !fehlt(a)).length;

  return (
    <Seite titel="Barcodes anlernen">
      <section className="karte anlernen" ref={bereich}>
        {offen ? <>
          <p><strong>Aufkleber „{offen}“ ist neu.</strong> Zu welchem Gerät gehört er? Unten antippen oder neu anlegen.</p>
          {offen.includes('ß') && <p className="hinweis gelb">Ein „ß“ im Barcode heißt meist, dass der Scanner auf eine amerikanische Tastatur eingestellt ist. Bitte zuerst unter „Einstellungen“ den Scanner testen.</p>}
          <div className="knoepfe">
            {darf.irgendwo('bestand', 3, 'geraet') && <Knopf icon="plus" onClick={() => oeffne(<ArtikelFormular art="geraet" barcode={offen} />)}>Neues Gerät</Knopf>}
            {darf.irgendwo('bestand', 3, 'schlauch') && <Knopf icon="plus" onClick={() => oeffne(<ArtikelFormular art="schlauch" barcode={offen} />)}>Neuer Schlauch</Knopf>}
            <Knopf icon="xmark" art="flach" onClick={() => (start ? gehe('anlernen') : setCode(''))}>Verwerfen</Knopf>
          </div>
        </> : aktuell ? <>
          <p>Jetzt den Aufkleber scannen für:</p>
          <p className="gross"><ArtikelName a={aktuell} /><small>{ort(stand, aktuell)}</small></p>
          <Fortschritt a={aktuell} />
          {aktuell.barcode && <p className="blass">Hat schon {barcodesVon(aktuell).join(', ')}. Der neue kommt dazu; entfernen geht in der Akte unter „Bearbeiten“.</p>}
          <div className="knoepfe">
            <Knopf icon="camera" art="haupt" onClick={() => setKamera('reihe')}>Mit der Kamera</Knopf>
            <Knopf icon="forward-step" onClick={ueberspringe}>Überspringen</Knopf>
            <Knopf icon="xmark" art="flach" onClick={() => setAktuellId(null)}>Abbrechen</Knopf>
          </div>
        </> : <p>Einen Aufkleber scannen und dann das Gerät antippen. Oder unten beim ersten Gerät anfangen und die Aufkleber der Reihe nach scannen.</p>}
        {!offen && <ScanFeld platzhalter="Aufkleber scannen oder Code eintippen" treffer={gescannt} kamera={() => setKamera(aktuell ? 'reihe' : 'einzeln')} />}
      </section>

      {zuletzt.length > 0 && (
        <section className="karte">
          <h2>Gerade angelernt <small>{zuletzt.length}</small></h2>
          <ul className="liste">
            {zuletzt.slice(0, 5).map(z => {
              const a = stand.artikel.find(x => x.id === z.id);
              return a && <li key={z.barcode}><div><strong>{a.bezeichnung}</strong><small><Icon name="barcode" /> {z.barcode}{stand.nummernZeigen && ` · ${a.nummer}`}</small></div>
                <Knopf icon="arrow-rotate-left" art="flach" aria-label={`Zuordnung von ${artikelName(a)} zurücknehmen`} onClick={() => void macheRueckgaengig(z)}><span className="nur-breit">Zurücknehmen</span></Knopf></li>;
            })}
          </ul>
        </section>
      )}

      <section className="karte">
        <h2>{auchFertige ? 'Alle' : 'Noch anzulernen'} <small>{liste.length}</small></h2>
        <p className="blass">{fertige} von {alle.length} sind fertig. Geräte mit „2x“ vor dem Namen brauchen zwei Barcodes.{ohne > 0 && ` Nicht dabei: ${ohne}, die keinen Barcode haben können.`}</p>
        <div className="filter offen">
          <input type="search" placeholder="Suchen …" aria-label="Liste durchsuchen" value={suche} onChange={e => setSuche(e.target.value)} />
          <select aria-label="Standort" value={standort} onChange={e => setStandort(e.target.value)}>
            <option value="">Alle Standorte</option>
            {stand.standorte.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            <option value="ohne">Ohne Standort</option>
          </select>
        </div>
        <Haken label="Auch fertige Geräte zeigen" wert={auchFertige} setze={setAuchFertige} />
        {liste.length === 0 ? <Leer>{suche || standort ? 'Nichts gefunden.' : 'Alles ist angelernt.'}</Leer> : (
          <ul className="liste klickbar">
            {liste.map(a => (
              <li key={a.id}><button type="button" aria-current={a.id === aktuellId || undefined} onClick={() => waehle(a)}>
                <div><ArtikelName a={a} /><small>{ort(stand, a)}{a.barcode && (a.kennung !== a.barcode || a.weitereBarcodes.length > 0) && ` · ${barcodesVon(a).join(', ')}`}</small><Fortschritt a={a} /></div>
                <span className="blass"><Icon name={offen ? 'link' : 'chevron-right'} /></span>
              </button></li>
            ))}
          </ul>
        )}
      </section>

      {/* Hier statt über `oeffne`, damit der Dialog immer zeigt, wer gerade dran ist. */}
      {kamera && (
        <Kontext.Provider value={{ ...app, schliesse: () => setKamera(null) }}>
          {kamera === 'einzeln' ? <Scanner titel="Aufkleber scannen" treffer={gescannt} /> : (
            <Scanner serie titel="Aufkleber scannen" treffer={c => { if (aktuell) gescannt(c); }}>
              {aktuell ? <>
                <p className="gross" aria-live="polite"><ArtikelName a={aktuell} /><small>{ort(stand, aktuell)}</small></p>
                <Fortschritt a={aktuell} />
                <Knopf icon="forward-step" onClick={ueberspringe}>Überspringen</Knopf>
              </> : <>
                <p className="gross" aria-live="polite">Fertig, das war das letzte Gerät der Liste.</p>
                <Knopf art="haupt" onClick={() => setKamera(null)}>Schließen</Knopf>
              </>}
            </Scanner>
          )}
        </Kontext.Provider>
      )}
    </Seite>
  );
}

/** Nur bei „2x …“: wie viele Aufkleber schon dran sind. */
function Fortschritt({ a }: { a: ArtikelAnsicht }) {
  const n = stueckzahl(a.bezeichnung);
  return n > 1 ? <small className="fortschritt" aria-live="polite">{barcodesVon(a).length} von {n} Aufklebern</small> : null;
}
