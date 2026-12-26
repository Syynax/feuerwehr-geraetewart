import { useState } from 'react';
import { berichtFehlt, unbestaetigt } from '../../../server/src/domain/befaehigung';
import { barcodesVon } from '../../../server/src/domain/nummern';
import { AusmusternFormular } from '../dialoge/artikel';
import { NachweisFormular } from '../dialoge/nachweis';
import { ImportierteLoeschen, PruefFormular } from '../dialoge/pruefen';
import { Druck } from '../druck';
import { artikelName, datumDe, ladeCsv, nachDringlichkeit, ort, passt, termine, zahlDe, zeitDe, type Termin } from '../hilfen';
import { useApp } from '../kontext';
import type { Pruefung } from '../typen';
import { Frist, Knopf, Leer, Schalter, Seite, TabellenKennung, WahlFeld, useAuswahl } from '../ui';

type Ansicht = 'ueberfaellig' | 'bald' | 'alle' | 'buch';

export function Pruefungen({ start }: { start?: string }) {
  const { darf, gehe } = useApp();
  const mitBuch = darf.irgendwo('pruefungen', 2);
  const ansicht: Ansicht = start === 'ueberfaellig' || start === 'bald' || (start === 'buch' && mitBuch) ? start : 'alle';
  return (
    <Seite titel="Prüfungen">
      <Schalter label="Ansicht" wert={ansicht} setze={a => gehe(`pruefungen/${a}`)} optionen={[
        { wert: 'alle', text: <>Alle<span className="nur-breit"> Fristen</span></> }, { wert: 'ueberfaellig', text: 'Überfällig' }, { wert: 'bald', text: <><span className="nur-breit">Nächste </span>30 Tage</> },
        ...(mitBuch ? [{ wert: 'buch' as const, text: 'Prüfbuch' }] : []),
      ]} />
      {ansicht === 'buch' ? <Pruefbuch /> : <Fristen key={ansicht} ansicht={ansicht} />}
    </Seite>
  );
}

const schluessel = (t: Termin) => `${t.artikel.id}-${t.pruefartId}`;

function Fristen({ ansicht }: { ansicht: 'ueberfaellig' | 'bald' | 'alle' }) {
  const { stand, darf, oeffne, oeffneAkte } = useApp();
  const [suche, setSuche] = useState('');
  const liste = stand.artikel.flatMap(termine)
    .filter(t => (ansicht === 'alle' || t.dringlichkeit === ansicht) && (passt(stand, t.artikel, suche) || t.name.toLowerCase().includes(suche.toLowerCase())))
    .sort(nachDringlichkeit);
  const pruefbar = liste.filter(t => t.pruefartId !== null && darf('pruefungen', 3, t.artikel));
  const auswahl = useAuswahl(pruefbar.map(schluessel));
  const gewaehlt = pruefbar.filter(t => auswahl.hat(schluessel(t)));

  const pruefe = (ts: Termin[]) => oeffne(<PruefFormular
    artikel={[...new Map(ts.map(t => [t.artikel.id, t.artikel])).values()]}
    auftraege={ts.map(t => ({ artikelId: t.artikel.id, pruefartId: t.pruefartId! }))}
    fertig={auswahl.leere} />);

  return <>
    <div className="filter"><input type="search" placeholder="Suchen, z. B. Leiter oder HLF" aria-label="Suchen" value={suche} onChange={e => setSuche(e.target.value)} /></div>
    {gewaehlt.length > 0 && (
      <div className="sammelleiste" role="toolbar" aria-label="Auswahl">
        <strong>{gewaehlt.length} gewählt</strong>
        <Knopf icon="clipboard-check" onClick={() => pruefe(gewaehlt)}>Gemeinsam prüfen</Knopf>
        <Knopf icon="xmark" art="flach" aria-label="Auswahl aufheben" onClick={auswahl.leere} />
      </div>
    )}
    {liste.length === 0 ? <Leer>{suche ? 'Nichts gefunden.' : 'Hier ist nichts fällig.'}</Leer> : (
      <div className="karte tabelle">
        <table>
          <thead><tr>
            {pruefbar.length > 0 && <th className="wahl"><WahlFeld label="Alle wählen" text="Alle wählen" wert={auswahl.alle} setze={auswahl.schalteAlle} /></th>}
            <th>Fällig</th><th>Name</th>{stand.nummernZeigen && <th>Nummer</th>}<th>Prüfung</th><th>Standort</th><th />
          </tr></thead>
          <tbody>
            {liste.map(t => (
              <tr key={schluessel(t)} className={auswahl.hat(schluessel(t)) ? 'gewaehlt' : ''} onClick={() => oeffneAkte(t.artikel.id)}>
                {pruefbar.length > 0 && <td className="wahl" onClick={e => e.stopPropagation()}>
                  {pruefbar.includes(t) && <WahlFeld label={`${artikelName(t.artikel)} ${t.name} wählen`}
                    wert={auswahl.hat(schluessel(t))} setze={() => auswahl.schalte(schluessel(t))} />}
                </td>}
                <td><Frist {...t} /></td>
                <td className="name">
                  <button type="button" className="textknopf">{t.artikel.bezeichnung}</button> <TabellenKennung a={t.artikel} />
                  <small className="nur-schmal">{t.name} · {ort(stand, t.artikel)}</small>
                </td>
                {stand.nummernZeigen && <td className="nur-breit nr">{t.artikel.nummer}</td>}
                <td className="nur-breit">{t.name}</td>
                <td className="nur-breit">{ort(stand, t.artikel)}</td>
                <td className="aktion rechts" onClick={e => e.stopPropagation()}>
                  {t.pruefartId === null
                    ? darf('bestand', 3, t.artikel) && <Knopf onClick={() => oeffne(<AusmusternFormular artikel={[t.artikel]} />)}>Ausmustern</Knopf>
                    : pruefbar.includes(t) && <Knopf onClick={() => pruefe([t])}>Prüfen</Knopf>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </>;
}

const prueferText = (p: Pruefung): string => [p.pruefer, p.prueferFirma].filter(Boolean).join(', ');
/** Samt allem, was man beim Lesen eines Nachweises wissen muss. */
const bemerkung = (p: Pruefung): string => [
  p.storniert && `Storniert: ${p.storniert.grund}`, p.bemerkung, p.nachtragGrund && `Nachgetragen: ${p.nachtragGrund}`, p.fassungen.length > 0 && 'Berichtigt',
  unbestaetigt(p) && 'Noch nicht bestätigt', berichtFehlt(p) && 'Prüfbericht fehlt',
].filter(Boolean).join('. ');

/** Alle eingetragenen Prüfungen eines Jahres – zum Vorzeigen und Abheften. */
function Pruefbuch() {
  const { stand, sitzung, darf, oeffne, oeffneAkte } = useApp();
  const dieses = stand.heute.slice(0, 4);
  const jahre = [...new Set([dieses, ...stand.pruefungen.map(p => p.datum.slice(0, 4))])].sort().reverse();
  const [jahr, setJahr] = useState(dieses);
  const [suche, setSuche] = useState('');
  const [drucken, setDrucken] = useState(false);
  const artikel = new Map(stand.artikel.map(a => [a.id, a]));
  const liste = stand.pruefungen.filter(p => p.datum.startsWith(jahr) && (passt(stand, artikel.get(p.artikelId)!, suche)
    || `${p.pruefart} ${prueferText(p)}`.toLowerCase().includes(suche.toLowerCase())))
    .sort((a, b) => b.datum.localeCompare(a.datum) || b.id - a.id);

  const tabelle = (
    <table>
      <thead><tr><th>Datum</th><th>Name</th>{stand.nummernZeigen && <th>Nummer</th>}<th>Prüfung</th><th>Ergebnis</th><th>Geprüft von</th><th>Druck</th><th>Bemerkung</th></tr></thead>
      <tbody>
        {liste.map(p => {
          const a = artikel.get(p.artikelId)!;
          return (
            <tr key={p.id} className={p.storniert ? 'storniert' : ''} onClick={() => oeffneAkte(a.id)}>
              <td className="nur-breit">{datumDe(p.datum)}</td>
              <td className="name">
                <strong>{a.bezeichnung}</strong> <TabellenKennung a={a} />
                <small className="nur-schmal">{[datumDe(p.datum), p.pruefart, prueferText(p), p.druck !== null && `${zahlDe(p.druck)} bar`, bemerkung(p)].filter(Boolean).join(' · ')}</small>
              </td>
              {stand.nummernZeigen && <td className="nur-breit nr">{a.nummer}</td>}<td className="nur-breit">{p.pruefart}</td>
              <td className="aktion">{p.storniert ? <span className="marke grau">Storniert</span> : <span className={`marke ${p.bestanden ? 'gruen' : 'rot'}`}>{p.bestanden ? 'Bestanden' : 'Durchgefallen'}</span>}</td>
              <td className="nur-breit">{prueferText(p)}</td><td className="nur-breit">{p.druck === null ? '' : `${zahlDe(p.druck)} bar`}</td><td className="nur-breit">{bemerkung(p)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  return <>
    <div className="filter">
      <select aria-label="Jahr" value={jahr} onChange={e => setJahr(e.target.value)}>{jahre.map(j => <option key={j}>{j}</option>)}</select>
      <input type="search" placeholder="Suchen, z. B. Prüfer oder Name" aria-label="Suchen" value={suche} onChange={e => setSuche(e.target.value)} />
      {darf.irgendwo('maengel', 1) && <Knopf icon="file-pdf" onClick={() => oeffne(<NachweisFormular />)}>Nachweis</Knopf>}
      <Knopf icon="print" aria-label="Drucken" disabled={liste.length === 0} onClick={() => setDrucken(true)}><span className="nur-breit">Drucken</span></Knopf>
      <Knopf icon="file-csv" aria-label="Excel-Liste" disabled={liste.length === 0} onClick={() => ladeCsv(`pruefbuch-${jahr}.csv`,
        ['Datum', 'Name', stand.nummernZeigen ? 'Nummer' : 'Barcode', 'Prüfung', 'Ergebnis', 'Geprüft von', 'Druck (bar)', 'Bemerkung', 'Geprüft nach', 'Eingetragen am', 'Eingetragen von'],
        liste.map(p => {
          const a = artikel.get(p.artikelId)!;
          return [datumDe(p.datum), a.bezeichnung, stand.nummernZeigen ? a.nummer : barcodesVon(a).join(', '), p.pruefart, p.storniert ? 'storniert' : p.bestanden ? 'bestanden' : 'nicht bestanden', prueferText(p), p.druck, bemerkung(p),
            p.grundlage, p.eingetragenAm ? zeitDe(p.eingetragenAm) : '', p.eingetragenVon?.name ?? ''];
        }))}><span className="nur-breit">Excel-Liste</span></Knopf>
    </div>
    {liste.length === 0 ? <Leer icon="book">Für {jahr} ist nichts eingetragen.</Leer> : <div className="karte tabelle">{tabelle}</div>}
    {stand.importiert.length > 0 && <Knopf icon="trash" art="flach" onClick={() => oeffne(<ImportierteLoeschen />)}>Importierte Prüfungen löschen</Knopf>}
    {drucken && <Druck fertig={() => setDrucken(false)}><h1>{sitzung.feuerwehr} – Prüfbuch {jahr}</h1><p>Stand {datumDe(stand.heute)}</p>{tabelle}</Druck>}
  </>;
}
