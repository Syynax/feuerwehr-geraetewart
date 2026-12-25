import { useState } from 'react';
import { barcodesVon, mitPraefix, naechsteNummer } from '../../../server/src/domain/nummern';
import { artikelName, termine, ueberfaellig, zuZahl } from '../hilfen';
import { useHandscanner } from '../handscanner';
import { useApp } from '../kontext';
import type { ArtikelArt, ArtikelAnsicht } from '../typen';
import { Feld, Formular, Haken, Knopf, SuchWahl, Textfeld, Wahl, Welches } from '../ui';
import { PruefplanFelder, planDaten, planVon } from './pruefplan';

const text = (n: number | null | undefined) => (n == null ? '' : String(n).replace('.', ','));

function useStandortOptionen(): [string | number, string][] {
  const { stand } = useApp();
  return [['', 'Ohne Standort'], ...stand.standorte.map(s => [s.id, s.name] as [number, string])];
}

/** Geräteräume und Fächer, die es an diesem Standort schon gibt. Neue tippt man einfach ein. */
function FachWahl({ standortId, wert, setze }: { standortId: string; wert: string; setze: (w: string) => void }) {
  const { stand } = useApp();
  const faecher = standortId ? [...new Set(stand.artikel.filter(a => a.standortId === Number(standortId) && a.fach && a.status !== 'ausgemustert').map(a => a.fach))] : [];
  return <SuchWahl frei label="Geräteraum / Fach" wert={wert} setze={setze} maxLength={60} placeholder="z. B. G3"
    optionen={faecher.sort((a, b) => a.localeCompare(b, 'de', { numeric: true })).map(f => [f, f])} />;
}

/** Anlegen (einzeln oder als Serie) und Bearbeiten. */
export function ArtikelFormular({ art, artikel, barcode }: { art: ArtikelArt; artikel?: ArtikelAnsicht; barcode?: string }) {
  const { stand, darf, sende, meldung } = useApp();
  const kategorien = stand.kategorien.filter(k => k.art === art && darf('bestand', 3, { kategorieId: k.id }));
  // Wer die Fristen nicht ändern darf, wechselt auch die Kategorie nicht: Damit gälten andere.
  const mitFristen = !artikel || darf.fristen(artikel);
  const waehlbar = kategorien.filter(k => !artikel || k.id === artikel.kategorieId || (mitFristen && darf.fristen({ kategorieId: k.id })));
  const standortOptionen = useStandortOptionen();
  const name = art === 'schlauch' ? 'Schlauch' : 'Gerät';
  const nummern = stand.nummernZeigen;

  const ersteKategorie = kategorien[0];
  const vorschlag = (praefix: string) => mitPraefix(praefix, naechsteNummer(stand.artikel, praefix));
  const [f, setF] = useState(() => ({
    kategorieId: String(artikel?.kategorieId ?? ersteKategorie?.id ?? ''),
    nummer: artikel?.nummer ?? vorschlag(ersteKategorie?.praefix ?? ''),
    bezeichnung: artikel?.bezeichnung ?? '',
    hersteller: artikel?.hersteller ?? '',
    seriennummer: artikel?.seriennummer ?? '',
    baujahr: text(artikel?.baujahr),
    laenge: text(artikel?.laenge ?? (art === 'schlauch' ? 15 : null)),
    standortId: String(artikel?.standortId ?? ''),
    fach: artikel?.fach ?? '',
    ausmusternAm: artikel?.ausmusternAm ?? '',
    bemerkung: artikel?.bemerkung ?? '',
  }));
  const [barcodes, setBarcodes] = useState(() => [...(artikel ? barcodesVon(artikel) : []), ...(barcode ? [barcode] : [])]);
  const [barcodeMoeglich, setBarcodeMoeglich] = useState(artikel?.barcodeMoeglich ?? true);
  const [plan, setPlan] = useState(() => planVon(artikel));
  /** Unveränderte Fristen gehen gar nicht erst mit, damit sie nichts überschreiben. */
  const [planVorher] = useState(() => (artikel && kategorien.find(k => k.id === artikel.kategorieId) ? JSON.stringify(planDaten(plan, kategorien.find(k => k.id === artikel.kategorieId)!)) : ''));
  const [serie, setSerie] = useState(false);
  const [anzahl, setAnzahl] = useState('10');
  const setze = (feld: keyof typeof f) => (wert: string) => setF(alt => ({ ...alt, [feld]: wert }));
  const kategorie = kategorien.find(k => k.id === Number(f.kategorieId));
  // Ein Scan kommt dazu, in das erste leere Feld.
  useHandscanner(code => {
    if (!barcodeMoeglich) return meldung('Hier ist „Kann einen Barcode haben“ aus.', true);
    if (barcodes.some(b => b.trim().toLowerCase() === code.toLowerCase())) return meldung(`Barcode ${code} steht schon da`);
    setBarcodes(alt => [...alt.filter(b => b.trim()), code]);
    meldung(`Barcode ${code} übernommen`);
  });

  if (!kategorie) {
    return (
      <Formular titel={`${name} anlegen`} knopf="Anlegen" gesperrt absenden={async () => {}}>
        <p>Es gibt noch keine passende Kategorie. Bitte zuerst unter „Einstellungen“ anlegen.</p>
      </Formular>
    );
  }

  const absenden = async () => {
    const pruefplan = planDaten(plan, kategorie);
    const daten = {
      ...f,
      barcodeMoeglich,
      barcode: barcodeMoeglich ? barcodes[0] ?? '' : '',
      weitereBarcodes: barcodeMoeglich ? barcodes.slice(1) : [],
      // Ausgeblendet: Neue Nummern vergibt der Server, vorhandene bleiben.
      nummer: nummern ? f.nummer : artikel?.nummer ?? '',
      kategorieId: kategorie.id,
      standortId: f.standortId ? Number(f.standortId) : null,
      baujahr: zuZahl(f.baujahr),
      laenge: zuZahl(f.laenge),
      ausmusternAm: f.ausmusternAm || null,
      pruefplan: !mitFristen || JSON.stringify(pruefplan) === planVorher ? undefined : pruefplan,
      vorher: artikel,
    };
    if (artikel) return sende('PUT', `/artikel/${artikel.id}`, daten, `${f.bezeichnung || kategorie.name} gespeichert`);
    if (!serie) return sende('POST', '/artikel', daten, `${f.bezeichnung || kategorie.name}${nummern ? ` (${f.nummer})` : ''} angelegt`);
    if (!nummern) return sende('POST', '/artikel/serie', { ...daten, anzahl: zuZahl(anzahl) }, `${anzahl} Stück angelegt`);
    const teile = /^(.*?)-?(\d+)$/.exec(f.nummer.trim());
    if (!teile) throw new Error('Die erste Nummer muss mit einer Zahl enden, z.B. C-001.');
    return sende('POST', '/artikel/serie', { ...daten, praefix: teile[1], von: Number(teile[2]), anzahl: zuZahl(anzahl) },
      `${anzahl} Stück angelegt`);
  };

  return (
    <Formular titel={artikel ? `${artikel.bezeichnung} bearbeiten` : `${name} anlegen`} knopf={artikel ? 'Speichern' : 'Anlegen'} breit absenden={absenden}>
      <div className="felder">
        <SuchWahl label="Kategorie" required wert={f.kategorieId} optionen={waehlbar.map(k => [k.id, k.name])} setze={w => {
          setze('kategorieId')(w);
          // Beim Anlegen die Nummer mitziehen, solange sie noch der Vorschlag ist.
          if (!artikel && f.nummer === vorschlag(kategorie.praefix)) {
            setze('nummer')(vorschlag(kategorien.find(k => k.id === Number(w))!.praefix));
          }
        }} />
        <Feld label="Name" wert={f.bezeichnung} setze={setze('bezeichnung')} placeholder={kategorie.name} maxLength={200} />
        {nummern && <Feld label={serie ? 'Erste Nummer' : 'Nummer'} required maxLength={40} wert={f.nummer} setze={setze('nummer')} />}
        {art === 'schlauch' && <Feld label="Länge (m)" inputMode="decimal" wert={f.laenge} setze={setze('laenge')} />}
        <Wahl label="Standort" wert={f.standortId} setze={setze('standortId')} optionen={standortOptionen} />
        <FachWahl standortId={f.standortId} wert={f.fach} setze={setze('fach')} />
      </div>

      <Haken label={<><strong>Kann einen Barcode haben</strong><small>Aus, wenn kein Aufkleber darauf hält. Dann fehlt es unter „Barcodes anlernen“.</small></>}
        wert={barcodeMoeglich} setze={setBarcodeMoeglich} />
      {!barcodeMoeglich && artikel?.barcode && <p className="hinweis gelb">Beim Speichern wird der Barcode {barcodesVon(artikel).join(', ')} entfernt.</p>}

      {!artikel && !barcode && (
        <div className="kasten">
          <Haken label={`Gleich mehrere ${nummern ? 'mit fortlaufender Nummer ' : ''}anlegen`} wert={serie} setze={setSerie} />
          {serie && <Feld label="Anzahl" type="number" min={1} max={300} required wert={anzahl} setze={setAnzahl} />}
        </div>
      )}

      {mitFristen && <>
        <h3>Prüfungen und Fristen</h3>
        <p className="blass">Ohne „Zuletzt geprüft“ gilt eine Prüfung mit fester Frist als überfällig.</p>
        <PruefplanFelder plan={plan} setze={setPlan} kategorie={kategorie} artikel={artikel} />
      </>}

      <details open={Boolean(artikel || barcode)}>
        <summary>Weitere Angaben</summary>
        <div className="felder">
          {!serie && barcodeMoeglich && (barcodes.length > 0 ? barcodes : ['']).map((b, i) => (
            <Feld key={i} label={i === 0 ? 'Barcode' : `Barcode ${i + 1}`} wert={b} maxLength={100}
              setze={w => setBarcodes(alt => (alt.length > 0 ? alt.map((x, j) => (j === i ? w : x)) : [w]))}
              hilfe={i === 0 ? 'Nur nötig, wenn schon ein Etikett klebt. Viele auf einmal: „Barcodes anlernen“' : 'Zum Entfernen leeren'} />
          ))}
          {!serie && barcodeMoeglich && barcodes.length > 0 && barcodes.every(b => b.trim()) && (
            <div className="feld-knopf"><Knopf icon="plus" onClick={() => setBarcodes(alt => [...alt, ''])}>Weiterer Barcode</Knopf></div>
          )}
          {!serie && <Feld label="Seriennummer" wert={f.seriennummer} setze={setze('seriennummer')} maxLength={200} />}
          <Feld label="Hersteller" wert={f.hersteller} setze={setze('hersteller')} maxLength={200} />
          <Feld label="Baujahr" inputMode="numeric" wert={f.baujahr} setze={setze('baujahr')}
            hilfe={kategorie.maxAlterJahre ? `Auszumustern nach ${kategorie.maxAlterJahre} Jahren` : undefined} />
          <Feld label="Auszumustern am" type="date" wert={f.ausmusternAm} setze={setze('ausmusternAm')} />
          <Textfeld label="Bemerkung" wert={f.bemerkung} setze={setze('bemerkung')} maxLength={2000} />
        </div>
      </details>
    </Formular>
  );
}

interface MitArtikeln { artikel: ArtikelAnsicht[]; fertig?: () => void }

const anzahlText = (a: ArtikelAnsicht[]) => (a.length === 1 ? artikelName(a[0]) : `${a.length} Artikel`);

export function UmlagernFormular({ artikel, fertig }: MitArtikeln) {
  const { sende } = useApp();
  const standortOptionen = useStandortOptionen();
  const [standortId, setStandortId] = useState(String(artikel[0].standortId ?? ''));
  const [fach, setFach] = useState('');
  return (
    <Formular titel={`${anzahlText(artikel)} umlagern`} knopf="Umlagern" absenden={async () => {
      await sende('POST', '/umlagern', { ids: artikel.map(a => a.id), standortId: standortId ? Number(standortId) : null, fach }, 'Umgelagert');
      fertig?.();
    }}>
      <div className="felder">
        <Wahl label="Neuer Standort" wert={standortId} setze={setStandortId} optionen={standortOptionen} />
        <FachWahl standortId={standortId} wert={fach} setze={setFach} />
      </div>
    </Formular>
  );
}

export function AusgebenFormular({ artikel, fertig }: MitArtikeln) {
  const { stand, sende } = useApp();
  const [an, setAn] = useState('');
  const [bis, setBis] = useState('');
  const zuSpaet = artikel.filter(ueberfaellig);
  return (
    <Formular titel={`${anzahlText(artikel)} ausgeben`} knopf="Ausgeben" absenden={async () => {
      await sende('POST', '/ausgeben', { ids: artikel.map(a => a.id), an, rueckgabeBis: bis || null }, `Ausgegeben an ${an}`);
      fertig?.();
    }}>
      {zuSpaet.length > 0 && <p className="hinweis rot">Achtung, überfällig: {zuSpaet.map(a => `${artikelName(a)} (${termine(a)[0].name})`).join(', ')}. Bitte erst prüfen.</p>}
      <div className="felder">
        <Feld label="An wen?" required wert={an} setze={setAn} maxLength={80} autoFocus />
        <Feld label="Rückgabe bis" type="date" min={stand.heute} wert={bis} setze={setBis} hilfe="Leer lassen bei dauerhafter Ausgabe" />
      </div>
    </Formular>
  );
}

export function AusmusternFormular({ artikel, fertig }: MitArtikeln) {
  const { sende } = useApp();
  const [grund, setGrund] = useState('');
  return (
    <Formular titel={`${anzahlText(artikel)} ausmustern`} knopf="Ausmustern" art="gefahr" absenden={async () => {
      await sende('POST', '/ausmustern', { ids: artikel.map(a => a.id), grund }, 'Ausgemustert');
      fertig?.();
    }}>
      <p>Ausgemustertes verschwindet aus den Listen. Die Akte mit allen Prüfungen bleibt erhalten.</p>
      <Feld label="Grund" wert={grund} setze={setGrund} maxLength={500} />
    </Formular>
  );
}

/** Nach einem Unfall darf nichts verschwinden, bis alles geklärt ist. */
export function SperreFormular({ artikel }: { artikel: ArtikelAnsicht }) {
  const { sende } = useApp();
  const [grund, setGrund] = useState('');
  const sperren = !artikel.sperre;
  return (
    <Formular titel={sperren ? 'Nach Unfall sperren' : 'Sperre aufheben'} knopf={sperren ? 'Sperren' : 'Aufheben'}
      absenden={() => sende('POST', `/artikel/${artikel.id}/sperre`, { sperren, grund }, sperren ? 'Gesperrt' : 'Sperre aufgehoben')}>
      <Welches a={artikel} />
      <p>{sperren
        ? 'Alles zu diesem Gerät bleibt gespeichert, auch nach Ablauf der Aufbewahrung. Aufheben kann das nur ein Administrator. Benutzen lässt sich das Gerät weiter. Soll es außer Dienst, melde zusätzlich einen Mangel.'
        : 'Danach gelten für dieses Gerät wieder die normalen Fristen. Bitte erst, wenn der Fall bei allen Beteiligten abgeschlossen ist.'}</p>
      <Feld label={sperren ? 'Was ist passiert?' : 'Grund'} required wert={grund} setze={setGrund} maxLength={500} hilfe={sperren ? 'Kurz und ohne Namen von Verletzten, zum Beispiel „Unfall bei der Übung am 3. Mai“.' : undefined} />
    </Formular>
  );
}
