import { useState } from 'react';
import { AusmusternFormular } from '../dialoge/artikel';
import { PruefFormular } from '../dialoge/pruefen';
import { Druck } from '../druck';
import { artikelName, datumDe, ladeCsv, nachDringlichkeit, ort, passt, termine, zahlDe, type Termin } from '../hilfen';
import { useApp } from '../kontext';
import { Frist, Knopf, Leer, Schalter, Seite, useAuswahl } from '../ui';

type Ansicht = 'ueberfaellig' | 'bald' | 'alle' | 'buch';

export function Pruefungen({ start }: { start?: string }) {
  const { gehe } = useApp();
  const ansicht: Ansicht = start === 'ueberfaellig' || start === 'bald' || start === 'buch' ? start : 'alle';
  return (
    <Seite titel="Prüfungen">
      <Schalter label="Ansicht" wert={ansicht} setze={a => gehe(`pruefungen/${a}`)} optionen={[
        { wert: 'alle', text: 'Alle Fristen' }, { wert: 'ueberfaellig', text: 'Überfällig' }, { wert: 'bald', text: 'Nächste 30 Tage' }, { wert: 'buch', text: 'Prüfbuch' },
      ]} />
      {ansicht === 'buch' ? <Pruefbuch /> : <Fristen key={ansicht} ansicht={ansicht} />}
    </Seite>
  );
}

const schluessel = (t: Termin) => `${t.artikel.id}-${t.pruefartId}`;

function Fristen({ ansicht }: { ansicht: 'ueberfaellig' | 'bald' | 'alle' }) {
  const { stand, oeffne, oeffneAkte } = useApp();
  const [suche, setSuche] = useState('');
  const liste = stand.artikel.flatMap(termine)
    .filter(t => (ansicht === 'alle' || t.dringlichkeit === ansicht) && (passt(stand, t.artikel, suche) || t.name.toLowerCase().includes(suche.toLowerCase())))
    .sort(nachDringlichkeit);
  const pruefbar = liste.filter(t => t.pruefartId !== null);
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
            <th className="wahl"><input type="checkbox" aria-label="Alle wählen" checked={auswahl.alle} onChange={auswahl.schalteAlle} /></th>
            <th>Fällig</th><th>Name</th><th>Nummer</th><th>Prüfung</th><th>Standort</th><th />
          </tr></thead>
          <tbody>
            {liste.map(t => (
              <tr key={schluessel(t)} className={auswahl.hat(schluessel(t)) ? 'gewaehlt' : ''} onClick={() => oeffneAkte(t.artikel.id)}>
                <td className="wahl" onClick={e => e.stopPropagation()}>
                  {t.pruefartId !== null && <input type="checkbox" aria-label={`${artikelName(t.artikel)} ${t.name} wählen`}
                    checked={auswahl.hat(schluessel(t))} onChange={() => auswahl.schalte(schluessel(t))} />}
                </td>
                <td><Frist datum={t.datum} dringlichkeit={t.dringlichkeit} /></td>
                <td><button type="button" className="textknopf">{t.artikel.bezeichnung}</button></td>
                <td className="nr">{t.artikel.nummer}</td>
                <td>{t.name}</td>
                <td>{ort(stand, t.artikel)}</td>
                <td className="rechts" onClick={e => e.stopPropagation()}>
                  {t.pruefartId === null
                    ? <Knopf onClick={() => oeffne(<AusmusternFormular artikel={[t.artikel]} />)}>Ausmustern</Knopf>
                    : <Knopf onClick={() => pruefe([t])}>Prüfen</Knopf>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </>;
}

/** Alle eingetragenen Prüfungen eines Jahres – zum Vorzeigen und Abheften. */
function Pruefbuch() {
  const { stand, sitzung, oeffneAkte } = useApp();
  const dieses = stand.heute.slice(0, 4);
  const jahre = [...new Set([dieses, ...stand.pruefungen.map(p => p.datum.slice(0, 4))])].sort().reverse();
  const [jahr, setJahr] = useState(dieses);
  const [suche, setSuche] = useState('');
  const [drucken, setDrucken] = useState(false);
  const artikel = new Map(stand.artikel.map(a => [a.id, a]));
  const liste = stand.pruefungen.filter(p => p.datum.startsWith(jahr) && (passt(stand, artikel.get(p.artikelId)!, suche)
    || `${p.pruefart} ${p.pruefer}`.toLowerCase().includes(suche.toLowerCase())))
    .sort((a, b) => b.datum.localeCompare(a.datum) || b.id - a.id);

  const tabelle = (
    <table>
      <thead><tr><th>Datum</th><th>Name</th><th>Nummer</th><th>Prüfung</th><th>Ergebnis</th><th>Prüfer</th><th>Druck</th><th>Bemerkung</th></tr></thead>
      <tbody>
        {liste.map(p => {
          const a = artikel.get(p.artikelId)!;
          return (
            <tr key={p.id} onClick={() => oeffneAkte(a.id)}>
              <td>{datumDe(p.datum)}</td><td><strong>{a.bezeichnung}</strong></td><td className="nr">{a.nummer}</td><td>{p.pruefart}</td>
              <td><span className={`marke ${p.bestanden ? 'gruen' : 'rot'}`}>{p.bestanden ? 'Bestanden' : 'Durchgefallen'}</span></td>
              <td>{p.pruefer}</td><td>{p.druck === null ? '' : `${zahlDe(p.druck)} bar`}</td><td>{p.bemerkung}</td>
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
      <Knopf icon="print" disabled={liste.length === 0} onClick={() => setDrucken(true)}>Drucken</Knopf>
      <Knopf icon="file-csv" disabled={liste.length === 0} onClick={() => ladeCsv(`pruefbuch-${jahr}.csv`,
        ['Datum', 'Name', 'Nummer', 'Prüfung', 'Ergebnis', 'Prüfer', 'Druck (bar)', 'Bemerkung'],
        liste.map(p => {
          const a = artikel.get(p.artikelId)!;
          return [datumDe(p.datum), a.bezeichnung, a.nummer, p.pruefart, p.bestanden ? 'bestanden' : 'nicht bestanden', p.pruefer, p.druck, p.bemerkung];
        }))}>Excel-Liste</Knopf>
    </div>
    {liste.length === 0 ? <Leer icon="book">Für {jahr} ist nichts eingetragen.</Leer> : <div className="karte tabelle">{tabelle}</div>}
    {drucken && <Druck fertig={() => setDrucken(false)}><h1>{sitzung.feuerwehr} – Prüfbuch {jahr}</h1><p>Stand {datumDe(stand.heute)}</p>{tabelle}</Druck>}
  </>;
}
