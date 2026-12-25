import { useRef, useState } from 'react';
import { ruf } from '../api';
import { artikelName, ladeHerunter, zeitDe } from '../hilfen';
import { useApp } from '../kontext';
import type { ArtikelAnsicht, NachweisAuskunft } from '../typen';
import { Dialog, Feld, Formular, Knopf } from '../ui';

const bytes = (b64: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(b64), z => z.charCodeAt(0));

/** Der Server zeichnet das PDF und vermerkt es im Protokoll. `artikel`: nur zu diesem. */
export function NachweisFormular({ artikel }: { artikel?: ArtikelAnsicht }) {
  const { stand, darf, meldung } = useApp();
  const kategorien = stand.kategorien.filter(k => darf('pruefungen', 2, { kategorieId: k.id }) && darf('maengel', 1, { kategorieId: k.id }));
  const allesErlaubt = stand.ich.admin || kategorien.length === stand.kategorien.length;
  const [umfang, setUmfang] = useState(allesErlaubt ? '' : String(kategorien[0]?.id ?? ''));
  const [von, setVon] = useState(artikel ? '' : `${stand.heute.slice(0, 4)}-01-01`);
  const [bis, setBis] = useState(stand.heute);
  return (
    <Formular titel={artikel ? `Nachweis: ${artikelName(artikel)}` : 'Nachweis erstellen'} knopf="PDF erstellen" absenden={async () => {
      const n = await ruf<{ name: string; nummer: string; pdf: string }>('POST', '/nachweis', {
        umfang: artikel ? { art: 'artikel', id: artikel.id } : umfang === '' ? { art: 'alles' } : { art: 'kategorie', id: Number(umfang) }, von, bis,
      });
      ladeHerunter(n.name, bytes(n.pdf), 'application/pdf');
      meldung(`Nachweis ${n.nummer} erstellt`);
    }}>
      <p>Enthält Prüfungen, Mängel und Fristen, auch Storniertes und Berichtigtes. Zum Vorlegen, Unterschreiben und Abheften.</p>
      <div className="felder">
        {!artikel && (
          <label className="feld"><span>Umfang</span>
            <select value={umfang} onChange={e => setUmfang(e.target.value)}>
              {allesErlaubt && <option value="">Alle Schläuche und Geräte</option>}
              {kategorien.map(k => <option key={k.id} value={k.id}>{k.name}</option>)}
            </select>
          </label>
        )}
        <Feld label="Von" type="date" wert={von} setze={setVon} max={bis || undefined} hilfe="Leer heißt: von Beginn an" />
        <Feld label="Bis" type="date" required wert={bis} setze={setBis} min={von || undefined} max={stand.heute} />
      </div>
    </Formular>
  );
}

/** Ist ein vorgelegter Nachweis echt? */
export function NachweisPruefen() {
  const datei = useRef<HTMLInputElement>(null);
  const [nummer, setNummer] = useState('');
  const [antwort, setAntwort] = useState<(NachweisAuskunft & { ausDatei: boolean }) | null>(null);
  const [fehler, setFehler] = useState('');
  const frage = async (ausDatei: boolean, anfrage: Promise<NachweisAuskunft>) => {
    setAntwort(null);
    setFehler('');
    try {
      setAntwort({ ...await anfrage, ausDatei });
    } catch (err) {
      setFehler(err instanceof Error ? err.message : String(err));
    }
  };
  const g = antwort?.gefunden;
  return (
    <Dialog titel="Nachweis prüfen">
      <div className="inhalt">
        <p>Mit der PDF-Datei ist es am sichersten: Schon eine kleine Änderung fällt auf.</p>
        <Knopf icon="file-pdf" onClick={() => datei.current?.click()}>PDF-Datei wählen</Knopf>
        <input ref={datei} type="file" accept="application/pdf,.pdf" hidden aria-label="Nachweis als PDF" onChange={e => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void frage(true, ruf('POST', '/nachweis/pruefen', new Blob([f], { type: 'application/pdf' })));
        }} />
        <form className="felder" onSubmit={e => { e.preventDefault(); e.stopPropagation(); void frage(false, ruf('GET', `/nachweis/${encodeURIComponent(nummer.trim())}`)); }}>
          <Feld label="Oder die Nachweis-Nr. vom Ausdruck" required wert={nummer} setze={setNummer} maxLength={40} placeholder="z. B. 2026-12-25-3F8A1C2B" />
          <div className="ganz"><Knopf type="submit" icon="magnifying-glass">Suchen</Knopf></div>
        </form>
        {fehler && <p className="hinweis rot" role="alert">{fehler}</p>}
        {antwort?.protokollFehler && <p className="hinweis rot" role="alert">Das Protokoll selbst ist nicht unversehrt. {antwort.protokollFehler}</p>}
        {antwort && !g && <p className="hinweis rot" role="alert">{antwort.ausDatei ? 'Diese Datei wurde hier so nicht erstellt, oder sie wurde danach verändert.' : 'Diese Nummer steht nicht im Protokoll.'}</p>}
        {g && <>
          <p className="hinweis gruen" role="status">{antwort.ausDatei ? 'Die Datei ist unverändert.' : 'Diesen Nachweis gibt es. Bitte die Angaben mit dem Ausdruck vergleichen.'} Erstellt {zeitDe(g.zeit)} von {g.name}.</p>
          <dl className="paare">{g.felder.map(f => <div key={f.feld}><dt>{f.feld}</dt><dd className="umbruch">{f.wert}</dd></div>)}</dl>
        </>}
      </div>
    </Dialog>
  );
}
