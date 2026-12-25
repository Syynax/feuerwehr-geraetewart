import { useCallback, useEffect, useRef, useState } from 'react';
import { NAMEN } from '../../../server/src/domain/vergleich';
import { ladeDatei, ruf } from '../api';
import { NachweisPruefen } from '../dialoge/nachweis';
import { STATUS_NAME, artikelName, datumDe, ladeHerunter, zahlDe, zeitDe } from '../hilfen';
import { useApp } from '../kontext';
import type { Anmeldung, ProtokollEintrag, ProtokollPruefung, Status } from '../typen';
import { Dialog, Feld, Formular, Knopf, Leer, Seite } from '../ui';

interface Blatt { eintraege: ProtokollEintrag[]; mehr: boolean }

/** Wer hat wann was geändert. Nur zum Lesen: Ändern lässt sich hier nichts, auch nicht als Administrator. */
export function Protokoll({ artikelId }: { artikelId: number | null }) {
  const { stand, darf, meldung, oeffne, gehe } = useApp();
  const [suche, setSuche] = useState('');
  const [von, setVon] = useState('');
  const [bis, setBis] = useState('');
  const [blatt, setBlatt] = useState<Blatt | null>(null);
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const lauf = useRef(0);
  const artikel = artikelId === null ? undefined : stand.artikel.find(a => a.id === artikelId);

  const hole = useCallback(async (vor?: number): Promise<Blatt> => {
    const p = new URLSearchParams();
    for (const [k, w] of Object.entries({ suche: suche.trim(), von, bis, artikel: artikelId ?? '', vor: vor ?? '' })) if (w !== '') p.set(k, String(w));
    return ruf<Blatt>('GET', `/protokoll?${p}`);
  }, [suche, von, bis, artikelId]);
  // `stand` wechselt nach jeder Änderung, dann gibt es auch hier Neues.
  useEffect(() => {
    const nr = ++lauf.current;
    const timer = setTimeout(() => hole().then(b => { if (nr === lauf.current) { setBlatt(b); setFehler(''); } }, (e: Error) => { if (nr === lauf.current) setFehler(e.message); }), 250);
    return () => clearTimeout(timer);
  }, [hole, stand]);

  const mehr = async () => {
    const nr = lauf.current;
    setLaeuft(true);
    try {
      const neu = await hole(blatt!.eintraege.at(-1)!.nr);
      if (nr === lauf.current) setBlatt(alt => ({ mehr: neu.mehr, eintraege: [...alt!.eintraege, ...neu.eintraege] }));
    } catch (err) {
      meldung(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLaeuft(false);
    }
  };

  return (
    <Seite titel="Protokoll" aktionen={<>
      {darf.irgendwo('pruefungen', 2) && <Knopf icon="file-pdf" onClick={() => oeffne(<NachweisPruefen />)}>Nachweis prüfen</Knopf>}
      <Knopf icon="shield-halved" onClick={() => oeffne(<Pruefung />)}>Protokoll prüfen</Knopf></>}>
      <p className="blass">Hier steht jede Änderung mit Konto, Zeit, altem und neuem Wert. Bearbeiten lässt sich nichts. Nur nach Ablauf der Aufbewahrung kann ein Administrator Inhalte löschen, die Prüfsummen bleiben.</p>
      {artikelId !== null && (
        <div className="hinweis blau"><div>Nur zu: <strong>{artikel ? artikelName(artikel) : `Artikel Nr. ${artikelId}`}</strong></div>
          <Knopf icon="xmark" onClick={() => gehe('protokoll')}>Alles zeigen</Knopf></div>
      )}
      <div className="felder">
        <Feld label="Suchen" type="search" wert={suche} setze={setSuche} placeholder="Name, Gerät, Änderung …" maxLength={200} />
        <Feld label="Von" type="date" wert={von} setze={setVon} max={bis || undefined} />
        <Feld label="Bis" type="date" wert={bis} setze={setBis} min={von || undefined} />
      </div>
      {fehler && <p className="hinweis rot" role="alert">{fehler}</p>}
      {blatt?.eintraege.length === 0 && <Leer icon="clock-rotate-left">{suche || von || bis || artikelId ? 'Dazu steht nichts im Protokoll.' : 'Noch nichts eingetragen.'}</Leer>}
      {blatt && blatt.eintraege.length > 0 && (
        <section className="karte">
          <ul className="liste protokoll">{blatt.eintraege.map(e => <li key={e.nr}><Eintrag e={e} /></li>)}</ul>
          {blatt.mehr && <Knopf icon="chevron-down" disabled={laeuft} onClick={() => void mehr()}>{laeuft ? 'Wird geladen …' : 'Ältere anzeigen'}</Knopf>}
        </section>
      )}
      {stand.ich.admin && <Verwalten />}
    </Seite>
  );
}

function Eintrag({ e }: { e: ProtokollEintrag }) {
  const i = e.inhalt;
  return (
    <details>
      <summary><span><strong>{e.aktion}{i?.bezeichnung && `: ${i.bezeichnung}`}</strong>
        <small>{zeitDe(e.zeit)} · {i ? i.name : 'Inhalt nach Ablauf der Aufbewahrung gelöscht'}</small></span></summary>
      {i && i.felder.length > 0 && (
        <dl>{i.felder.map((f, n) => <div key={n}><dt>{f.feld}</dt><dd className="umbruch">{f.alt !== null && <><del>{wert(f.alt)}</del>{' '}</>}{f.neu !== null ? wert(f.neu) : <em>leer</em>}</dd></div>)}</dl>
      )}
      {i?.grund && <p className="umbruch">Grund: {i.grund}</p>}
      <small className="blass">Nr. {e.nr} · {e.art}{i && ` · ${i.weg}${i.rechtesystem || i.weg === 'Automatisch' ? '' : ' · Rechtesystem war aus'}`} · Prüfsumme {e.hash.slice(0, 16)}…</small>
    </details>
  );
}

/** Werte aus dem Protokoll in Worten, auch verschachtelte. */
function wert(w: unknown): string {
  if (w === null || w === undefined || w === '') return 'leer';
  if (typeof w === 'boolean') return w ? 'ja' : 'nein';
  if (typeof w === 'number') return zahlDe(w);
  if (typeof w === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(w)) return datumDe(w);
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(w)) return zeitDe(w);
    return Object.hasOwn(STATUS_NAME, w) ? STATUS_NAME[w as Status] : w;
  }
  if (Array.isArray(w)) return w.map(x => (x !== null && typeof x === 'object' ? `(${wert(x)})` : wert(x))).join(', ') || 'leer';
  return Object.entries(w).filter(([k, x]) => k !== 'id' && x !== null && x !== '' && !(Array.isArray(x) && x.length === 0)).map(([k, x]) => `${NAMEN[k] ?? k}: ${wert(x)}`).join(', ');
}

/** Rechnet auf dem Server alle Prüfsummen nach. */
function Pruefung() {
  const [p, setP] = useState<ProtokollPruefung | null>(null);
  const [fehler, setFehler] = useState('');
  useEffect(() => { ruf<ProtokollPruefung>('GET', '/protokoll/pruefen').then(setP, (e: Error) => setFehler(e.message)); }, []);
  return (
    <Dialog titel="Protokoll prüfen">
      <div className="inhalt">
        {fehler && <p className="hinweis rot" role="alert">{fehler}</p>}
        {!p && !fehler && <p role="status">Wird geprüft …</p>}
        {p && (p.fehler
          ? <div className="hinweis rot" role="alert"><div><strong>Ab Nr. {zahlDe(p.fehler.nr)} stimmt es nicht.</strong><br />{p.fehler.grund} Alles davor ist unverändert.</div></div>
          : <p className="hinweis gruen" role="status">Alle {zahlDe(p.eintraege)} Einträge sind vollständig und unverändert.</p>)}
        {p?.seit && <p>Das Protokoll beginnt am {zeitDe(p.seit)} Uhr. Was davor geschah, ist darin nicht nachgewiesen.</p>}
        {p?.letzter && <p className="umbruch">Letzter Eintrag: Nr. {zahlDe(p.letzter.nr)}, Prüfsumme<br /><code>{p.letzter.hash}</code></p>}
        {p && p.reste > 0 && <p className="blass">{p.reste === 1 ? 'Einmal wurde' : `${p.reste}-mal wurde`} beim Schreiben unterbrochen, etwa durch einen Stromausfall. Die halbe Zeile liegt als eigene Datei daneben.</p>}
        <p className="blass">Jeder Eintrag enthält die Prüfsumme des vorigen. Ändert, entfernt oder vertauscht jemand etwas, fällt es hier auf. Wer vollen Zugriff auf den Server hat, könnte die Kette aber ganz neu schreiben. Dagegen hilft nur eine Kopie an einem anderen Ort. Mit SharePoint legt das Programm dort jeden Tag die Prüfsumme ab und vergleicht sie.</p>
      </div>
    </Dialog>
  );
}

function Verwalten() {
  const { stand, oeffne, sende, meldung, gehe } = useApp();
  const datei = useRef<HTMLInputElement>(null);
  const sichere = async () => {
    try {
      ladeHerunter(`geraetewart-protokoll-${stand.heute}.jsonl`, await ladeDatei('/protokoll/datei'), 'application/x-ndjson');
    } catch (err) {
      meldung(err instanceof Error ? err.message : String(err), true);
    }
  };
  return (
    <section className="karte">
      <h2>Aufbewahren</h2>
      <p>Mit SharePoint liegt neben jeder Sicherung auch das Protokoll. Übernehmen muss man es nur, wenn das Add-on ganz neu aufgesetzt wurde.</p>
      <div className="knoepfe">
        <Knopf icon="download" onClick={() => void sichere()}>Protokoll herunterladen</Knopf>
        <Knopf icon="upload" onClick={() => datei.current?.click()}>Aus Sicherung übernehmen</Knopf>
        <Knopf icon="right-to-bracket" onClick={() => oeffne(<Anmeldungen />)}>Anmeldungen</Knopf>
        <Knopf icon="box-archive" onClick={() => gehe('aufbewahrung')}>Fristen und Auskunft</Knopf>
        <input ref={datei} type="file" accept=".jsonl" hidden aria-label="Protokolldatei" onChange={e => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) oeffne(
            <Formular titel="Protokoll übernehmen?" knopf="Übernehmen" art="gefahr" absenden={() => sende('POST', '/protokoll/einspielen', new Blob([f], { type: 'application/x-ndjson' }), 'Protokoll übernommen')}>
              <p>Das Protokoll aus „{f.name}“ kommt an die Stelle des jetzigen und geht danach hier weiter. Es wird nur angenommen, wenn alle Prüfsummen stimmen. Die jetzigen Einträge bleiben als Datei im Add-on liegen.</p>
            </Formular>);
        }} />
      </div>
    </section>
  );
}

function Anmeldungen() {
  const [liste, setListe] = useState<Anmeldung[] | null>(null);
  const [fehler, setFehler] = useState('');
  useEffect(() => { ruf<Anmeldung[]>('GET', '/anmeldungen').then(setListe, (e: Error) => setFehler(e.message)); }, []);
  return (
    <Dialog titel="Anmeldungen">
      <div className="inhalt">
        <p className="blass">Nur Anmeldungen mit Benutzername und Passwort im Programm. Wer über Home Assistant kommt, meldet sich dort an. Nach 90 Tagen wird das hier gelöscht.</p>
        {fehler && <p className="hinweis rot" role="alert">{fehler}</p>}
        {liste?.length === 0 && <Leer icon="right-to-bracket">Noch keine.</Leer>}
        <ul className="liste">{liste?.map((a, i) => (
          <li key={i}><div><strong>{a.ergebnis === 'gesperrt' ? 'Zu viele falsche Versuche' : a.name}</strong><small>{zeitDe(a.zeit)}</small></div></li>
        ))}</ul>
      </div>
    </Dialog>
  );
}
