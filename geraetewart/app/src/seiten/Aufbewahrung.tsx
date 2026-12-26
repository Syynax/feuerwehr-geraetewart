import { useCallback, useEffect, useState } from 'react';
import { ruf, type Methode } from '../api';
import { datumDe, ladeHerunter, zahlDe, zeitDe } from '../hilfen';
import { useApp } from '../kontext';
import type { AufbewahrungAnsicht, Auskunft, RechteAnsicht } from '../typen';
import { Dialog, Feld, Formular, Haken, Knopf, Leer, Seite, SuchWahl } from '../ui';

type Speichern = (methode: Methode, pfad: string, body: unknown, erfolg: string) => Promise<void>;

const jahre = (n: number) => (n === 1 ? '1 Jahr' : `${n} Jahre`);
const anzahl = (n: number, eins: string, viele: string) => `${zahlDe(n)} ${n === 1 ? eins : viele}`;
const summe = (a: AufbewahrungAnsicht) => a.sonstiges.reservierungen + a.sonstiges.buchungen + a.sonstiges.protokoll + a.sonstiges.dateien;

/** Nur für Administratoren. Von selbst löscht das Programm nichts, hier wird ausgesucht und bestätigt. */
export function Aufbewahrung() {
  const { stand, sende, tue, oeffne, oeffneAkte } = useApp();
  const [a, setA] = useState<AufbewahrungAnsicht | null>(null);
  const [fehler, setFehler] = useState('');
  // Nichts ist vorausgewählt: Was weg ist, ist weg.
  const [dabei, setDabei] = useState<number[]>([]);
  const [ausgaben, setAusgaben] = useState(false);
  const [sonstiges, setSonstiges] = useState(false);
  const lade = useCallback(() => ruf<AufbewahrungAnsicht>('GET', '/aufbewahrung').then(neu => { setA(neu); setFehler(''); }, (e: Error) => setFehler(e.message)), []);
  // `stand` wechselt nach jeder Änderung, auch wenn jemand eine Sperre setzt.
  useEffect(() => { void lade(); }, [lade, stand]);
  if (!a) return <Seite titel="Aufbewahrung">{fehler && <p className="hinweis rot" role="alert">{fehler}</p>}</Seite>;

  const uebriges = summe(a);
  const nichts = a.geraete.length === 0 && a.ausgaben === 0 && uebriges === 0;
  const geraete = a.geraete.filter(g => dabei.includes(g.id));
  const wahl = { geraete: geraete.map(g => g.id), ausgaben: ausgaben && a.ausgaben > 0, sonstiges: sonstiges && uebriges > 0, liste: a.liste };
  const gewaehlt = wahl.geraete.length > 0 || wahl.ausgaben || wahl.sonstiges;
  /** Nicht alles hier ändert auch `stand`, deshalb eigens neu laden. */
  const speichere: Speichern = async (...args) => { await sende(...args); await lade(); };
  const { nachweiseJahre, ausgabenJahre, sonstigesJahre, zuletzt } = a.fristen;

  return (
    <Seite titel="Aufbewahrung">
      <p className="blass">Von selbst löscht das Programm nichts. Einmal im Jahr erinnert es, und hier wählst du aus, was weg soll.</p>
      {fehler && <p className="hinweis rot" role="alert">{fehler}</p>}

      <section className="karte">
        <h2>Abgelaufen</h2>
        {nichts && <Leer icon="circle-check">Im Moment ist nichts abgelaufen.</Leer>}
        {a.geraete.length > 0 && <>
          <h3>Ausgemusterte Geräte</h3>
          {a.geraete.length > 1 && <Haken label="Alle auswählen" wert={geraete.length === a.geraete.length} setze={an => setDabei(an ? a.geraete.map(g => g.id) : [])} />}
          {a.geraete.map(g => (
            <Haken key={g.id} wert={dabei.includes(g.id)} setze={an => setDabei(an ? [...dabei, g.id] : dabei.filter(x => x !== g.id))}
              label={<><strong>{g.name}</strong>{stand.nummernZeigen && ` ${g.nummer}`}<br /><small>Letzter Eintrag {datumDe(g.letztes)}, {anzahl(g.pruefungen, 'Prüfung', 'Prüfungen')}, {anzahl(g.maengel, 'Mangel', 'Mängel')}</small></>} />
          ))}
        </>}
        {(a.ausgaben > 0 || uebriges > 0) && <h3>Einträge</h3>}
        {a.ausgaben > 0 && <Haken wert={ausgaben} setze={setAusgaben} label={<>Ausgaben an Personen, zurück seit über {jahre(ausgabenJahre)}<br /><small>{anzahl(a.ausgaben, 'Eintrag', 'Einträge')} in Akten und Protokoll</small></>} />}
        {uebriges > 0 && <Haken wert={sonstiges} setze={setSonstiges} label={<>Übriges, älter als {jahre(sonstigesJahre)}<br /><small>{[
          a.sonstiges.reservierungen > 0 && anzahl(a.sonstiges.reservierungen, 'Reservierung', 'Reservierungen'), a.sonstiges.buchungen > 0 && anzahl(a.sonstiges.buchungen, 'Materialbuchung', 'Materialbuchungen'),
          a.sonstiges.protokoll > 0 && `${anzahl(a.sonstiges.protokoll, 'Eintrag', 'Einträge')} im Protokoll`, a.sonstiges.dateien > 0 && anzahl(a.sonstiges.dateien, 'alte Kopie', 'alte Kopien'),
        ].filter(Boolean).join(', ')}</small></>} />}
        <div className="knoepfe">
          {!nichts && <Knopf icon="trash" art="gefahr" disabled={!gewaehlt} onClick={() => oeffne(
            <Formular titel="Endgültig löschen?" knopf="Endgültig löschen" art="gefahr" absenden={() => speichere('POST', '/aufbewahrung/loeschen', wahl, 'Gelöscht und im Protokoll vermerkt')}>
              <ul className="punkte">
                {geraete.length > 0 && <li>{geraete.length === 1 ? `„${geraete[0].name}“ mit allen Prüfungen, Mängeln und Bildern` : `${geraete.length} Geräte mit allen Prüfungen, Mängeln und Bildern`}</li>}
                {wahl.ausgaben && <li>{anzahl(a.ausgaben, 'Eintrag', 'Einträge')} zu Ausgaben</li>}
                {wahl.sonstiges && <li>{anzahl(uebriges, 'übriger Eintrag', 'übrige Einträge')}</li>}
              </ul>
              <p>Das lässt sich nicht zurücknehmen. Im Protokoll bleiben Nummer, Zeit und Prüfsumme, der Inhalt ist weg.</p>
              <Kopien />
            </Formular>)}>Ausgewähltes löschen</Knopf>}
          <Knopf icon="check" onClick={() => void tue('POST', '/aufbewahrung/loeschen', { geraete: [], ausgaben: false, sonstiges: false, liste: a.liste }, 'Durchsicht im Protokoll vermerkt').then(lade)}>
            {nichts ? 'Als durchgesehen vermerken' : 'Durchgesehen, nichts löschen'}</Knopf>
        </div>
        {zuletzt && <p className="blass">Zuletzt durchgesehen: {zeitDe(zuletzt.am)}, {zuletzt.von.name}</p>}
      </section>

      <section className="karte">
        <h2>Fristen</h2>
        <dl className="paare">
          <div><dt>Prüfungen, Mängel, Bilder</dt><dd>{jahre(nachweiseJahre)} nach dem Ausmustern</dd></div>
          <div><dt>Ausgaben an Personen</dt><dd>{jahre(ausgabenJahre)} nach der Rückgabe</dd></div>
          <div><dt>Reservierungen, Material, Einstellungen</dt><dd>{jahre(sonstigesJahre)}</dd></div>
          <div><dt>Anmeldungen</dt><dd>90 Tage, dann von selbst</dd></div>
        </dl>
        <p className="blass">Das sind Vorschläge, keine Rechtsauskunft. Bitte mit Gemeinde und Unfallkasse abstimmen.</p>
        <Knopf icon="pen" onClick={() => oeffne(<FristenAendern a={a} speichere={speichere} />)}>Fristen ändern</Knopf>
      </section>

      <section className="karte">
        <h2>Nach Unfall gesperrt</h2>
        <p>Dazu wird nichts gelöscht. Setzen lässt sich die Sperre unten in der Akte.</p>
        {a.gesperrt.length > 0 ? (
          <ul className="liste klickbar">{a.gesperrt.map(g => <li key={g.id}><button type="button" onClick={() => oeffneAkte(g.id)}><div><strong>{g.name}</strong><small className="umbruch">{g.grund}</small></div></button></li>)}</ul>
        ) : <p className="blass">Zurzeit nichts.</p>}
      </section>

      <section className="karte">
        <h2>Auskunft zu einer Person</h2>
        <p>Zeigt, was über jemanden gespeichert ist, etwa wenn die Person danach fragt oder ausgetreten ist. An Prüfungen und Mängeln bleibt der Name stehen, bis die Frist des Geräts abgelaufen ist.</p>
        <Knopf icon="magnifying-glass" onClick={() => oeffne(<AuskunftDialog />)}>Auskunft erstellen</Knopf>
      </section>
    </Seite>
  );
}

const Kopien = () => (
  <p className="hinweis gelb">Kopien an anderen Orten bleiben: Nachweise, Bilder und Prüfberichte in SharePoint, Sicherungen von Home Assistant und heruntergeladene Dateien. Die muss jemand von Hand löschen. Die täglichen Sicherungen im Add-on laufen von selbst aus, die Monatssicherungen in SharePoint nach zwölf Monaten.</p>
);

function FristenAendern({ a, speichere }: { a: AufbewahrungAnsicht; speichere: Speichern }) {
  const [n, setN] = useState(String(a.fristen.nachweiseJahre));
  const [g, setG] = useState(String(a.fristen.ausgabenJahre));
  const [s, setS] = useState(String(a.fristen.sonstigesJahre));
  const zahl = { type: 'number', min: 1, max: 100, required: true } as const;
  return (
    <Formular titel="Fristen ändern" knopf="Speichern" absenden={() => speichere('PUT', '/aufbewahrung', { nachweiseJahre: Number(n), ausgabenJahre: Number(g), sonstigesJahre: Number(s) }, 'Fristen gespeichert')}>
      <Feld label="Prüfungen und Mängel (Jahre)" {...zahl} wert={n} setze={setN} hilfe="Ab dem letzten Eintrag zu einem ausgemusterten Gerät. Bei Geräten im Dienst wird nichts gelöscht." />
      <Feld label="Ausgaben an Personen (Jahre)" {...zahl} wert={g} setze={setG} hilfe="Ab der Rückgabe." />
      <Feld label="Übriges (Jahre)" {...zahl} wert={s} setze={setS} hilfe="Reservierungen, Materialbuchungen und Änderungen an Einstellungen und Rechten." />
    </Formular>
  );
}

function AuskunftDialog() {
  const { stand } = useApp();
  const [personen, setPersonen] = useState<RechteAnsicht['personen']>([]);
  const [name, setName] = useState('');
  const [ergebnis, setErgebnis] = useState<Auskunft | null>(null);
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  // Ohne die Liste geht es auch, dann eben mit getipptem Namen.
  useEffect(() => { ruf<RechteAnsicht>('GET', '/rechte').then(r => setPersonen(r.personen), () => {}); }, []);
  const suche = async () => {
    setLaeuft(true);
    try {
      setErgebnis(await ruf<Auskunft>('POST', '/auskunft', { name, konto: personen.find(p => p.name === name)?.schluessel ?? '' }));
      setFehler('');
    } catch (err) {
      setFehler(err instanceof Error ? err.message : String(err));
    } finally {
      setLaeuft(false);
    }
  };
  const zeit = (z: string) => (z === '' ? '' : z.length > 10 ? zeitDe(z) : datumDe(z));
  const alsText = (e: Auskunft) => [`Auskunft: Was ist im Gerätewart über ${e.name} gespeichert?`, `Stand: ${datumDe(stand.heute)}`, '',
    ...e.gruppen.flatMap(g => [`${g.titel} (${g.eintraege.length})`, ...g.eintraege.map(x => `- ${[zeit(x.zeit), x.text].filter(Boolean).join(': ')}`), '']),
    'Nicht enthalten: Bilder, Prüfberichte und Sicherungen an anderen Orten.'].join('\r\n');
  return (
    <Dialog titel="Auskunft zu einer Person" breit>
      <div className="inhalt">
        <form onSubmit={e => { e.preventDefault(); void suche(); }}>
          <SuchWahl label="Name" frei required maxLength={80} wert={name} setze={n => { setName(n); setErgebnis(null); }} optionen={[...new Set(personen.map(p => p.name))].map(n => [n, n])} />
          <p className="blass">Gesucht wird der ganze Name, wie er eingetragen ist. Andere Schreibweisen und Spitznamen bitte einzeln suchen. Bei gleichen Namen kann etwas von jemand anderem dabei sein.</p>
          <div className="knoepfe"><button type="submit" className="knopf haupt" disabled={laeuft}>{laeuft ? 'Wird gesucht …' : 'Suchen'}</button></div>
        </form>
        {fehler && <p className="hinweis rot" role="alert">{fehler}</p>}
        {ergebnis?.gruppen.length === 0 && <Leer icon="user">Zu diesem Namen ist nichts gespeichert.</Leer>}
        {ergebnis && ergebnis.gruppen.length > 0 && <>
          <Knopf icon="download" onClick={() => ladeHerunter(`geraetewart-auskunft-${stand.heute}.txt`, `\uFEFF${alsText(ergebnis)}`, 'text/plain;charset=utf-8')}>Als Textdatei herunterladen</Knopf>
          <p className="blass">Vor dem Weitergeben bitte durchsehen: Es können auch Namen anderer darin stehen.</p>
          {ergebnis.gruppen.map(g => (
            <details key={g.titel}><summary>{g.titel} ({zahlDe(g.eintraege.length)})</summary>
              <ul className="liste">{g.eintraege.map((x, i) => <li key={i}><div><span className="umbruch">{x.text}</span>{x.zeit && <small>{zeit(x.zeit)}</small>}</div></li>)}</ul>
            </details>
          ))}
        </>}
      </div>
    </Dialog>
  );
}
