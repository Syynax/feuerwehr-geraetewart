import { useState } from 'react';
import { AusgebenFormular, AusmusternFormular, ArtikelFormular, UmlagernFormular } from '../dialoge/artikel';
import { Etiketten } from '../dialoge/Etiketten';
import { PruefFormular } from '../dialoge/pruefen';
import { STATUS_NAME, artikelName, datumDe, ladeCsv, nachName, ort, passt, standortName, termine, zahlDe } from '../hilfen';
import { useApp } from '../kontext';
import type { ArtikelAnsicht, ArtikelArt, Stand } from '../typen';
import { Knopf, Leer, NaechsterTermin, Seite, StatusMarke, useAuswahl } from '../ui';

export function exportiere(stand: Stand, artikel: ArtikelAnsicht[], name: string): void {
  ladeCsv(`${name}-${stand.heute}.csv`,
    ['Name', 'Nummer', 'Kategorie', 'Status', 'Standort', 'Fach', 'Ausgegeben an', 'Länge (m)', 'Hersteller', 'Seriennummer',
      'Baujahr', 'Barcode', 'Nächster Termin', 'Termin am', 'Bemerkung'],
    artikel.map(a => {
      const t = termine(a).at(0);
      return [a.bezeichnung, a.nummer, stand.kategorien.find(k => k.id === a.kategorieId)!.name, STATUS_NAME[a.status],
        standortName(stand, a.standortId), a.fach, a.ausgabe?.an ?? '', a.laenge, a.hersteller, a.seriennummer, a.baujahr, a.barcode,
        t?.name ?? '', t ? (t.datum ? datumDe(t.datum) : 'nie geprüft') : '', a.bemerkung];
    }));
}

/** Bestandsliste – dieselbe Seite für Schläuche und Geräte. */
export function Inventar({ art }: { art: ArtikelArt }) {
  const { stand, oeffne, oeffneAkte, tue, gehe } = useApp();
  const schlauch = art === 'schlauch';
  const [suche, setSuche] = useState('');
  const [kategorie, setKategorie] = useState('');
  const [standort, setStandort] = useState('');
  const [status, setStatus] = useState('');

  const kategorien = stand.kategorien.filter(k => k.art === art);
  const liste = stand.artikel.filter(a => a.art === art
    && (status === 'ausgemustert' ? a.status === 'ausgemustert' : a.status !== 'ausgemustert')
    && (!status || status === 'ausgemustert' || (status === 'ausgegeben' ? a.ausgabe !== null : a.status === status))
    && (!kategorie || a.kategorieId === Number(kategorie))
    && (!standort || a.standortId === (standort === 'ohne' ? null : Number(standort)))
    && passt(stand, a, suche)).sort(nachName);
  const auswahl = useAuswahl(liste.map(a => a.id));
  const gewaehlt = liste.filter(a => auswahl.hat(a.id));
  const fertig = auswahl.leere;
  const titel = schlauch ? 'Schläuche' : 'Geräte';

  return (
    <Seite titel={titel} aktionen={<>
      {schlauch && <Knopf icon="droplet" onClick={() => gehe('pflege')}>Schlauchpflege</Knopf>}
      <Knopf icon="file-csv" onClick={() => exportiere(stand, liste, titel.toLowerCase())}>Excel-Liste</Knopf>
      <Knopf icon="plus" art="haupt" onClick={() => oeffne(<ArtikelFormular art={art} />)}>{schlauch ? 'Schlauch' : 'Gerät'} anlegen</Knopf>
    </>}>
      <div className="filter">
        <input type="search" placeholder="Suchen …" aria-label="Suchen" value={suche} onChange={e => setSuche(e.target.value)} />
        <select aria-label="Kategorie" value={kategorie} onChange={e => setKategorie(e.target.value)}>
          <option value="">Alle Kategorien</option>
          {kategorien.map(k => <option key={k.id} value={k.id}>{k.name}</option>)}
        </select>
        <select aria-label="Standort" value={standort} onChange={e => setStandort(e.target.value)}>
          <option value="">Alle Standorte</option>
          {stand.standorte.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          <option value="ohne">Ohne Standort</option>
        </select>
        <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">Alle im Dienst</option>
          <option value="einsatzbereit">Einsatzbereit</option>
          {schlauch && <><option value="schmutzig">Schmutzig</option><option value="trocknet">Trocknet</option></>}
          <option value="defekt">Defekt</option>
          <option value="ausgegeben">Ausgegeben</option>
          <option value="ausgemustert">Ausgemustert</option>
        </select>
      </div>

      {gewaehlt.length > 0 && (
        <div className="sammelleiste" role="toolbar" aria-label="Auswahl">
          <strong>{gewaehlt.length} gewählt</strong>
          {status !== 'ausgemustert' && <>
            {schlauch && <Knopf icon="droplet" onClick={async () => {
              if (await tue('POST', '/schlauchpflege', { schritt: 'schmutzig', ids: auswahl.gewaehlt }, 'Zum Waschen gemeldet')) fertig();
            }}>Muss gewaschen werden</Knopf>}
            <Knopf icon="clipboard-check" onClick={() => oeffne(<PruefFormular artikel={gewaehlt} fertig={fertig} />)}>Prüfen</Knopf>
            <Knopf icon="right-left" onClick={() => oeffne(<UmlagernFormular artikel={gewaehlt} fertig={fertig} />)}>Umlagern</Knopf>
            <Knopf icon="user" onClick={() => oeffne(<AusgebenFormular artikel={gewaehlt} fertig={fertig} />)}>Ausgeben</Knopf>
            <Knopf icon="box-archive" onClick={() => oeffne(<AusmusternFormular artikel={gewaehlt} fertig={fertig} />)}>Ausmustern</Knopf>
          </>}
          <Knopf icon="qrcode" onClick={() => oeffne(<Etiketten artikel={gewaehlt} />)}>Etiketten</Knopf>
          <Knopf icon="xmark" art="flach" aria-label="Auswahl aufheben" onClick={fertig} />
        </div>
      )}

      {liste.length === 0
        ? <Leer icon="magnifying-glass">{stand.artikel.some(a => a.art === art) ? 'Nichts gefunden.' : `Noch keine ${titel} angelegt.`}</Leer>
        : (
          <div className="karte tabelle">
            <table>
              <thead><tr>
                <th className="wahl"><input type="checkbox" aria-label="Alle wählen" checked={auswahl.alle} onChange={auswahl.schalteAlle} /></th>
                <th>Name</th><th>Nummer</th>{schlauch && <th className="rechts">Länge</th>}<th>Standort</th><th>Status</th><th>Nächster Termin</th>
              </tr></thead>
              <tbody>
                {liste.map(a => (
                  <tr key={a.id} className={auswahl.hat(a.id) ? 'gewaehlt' : ''} onClick={() => oeffneAkte(a.id)}>
                    <td className="wahl" onClick={e => e.stopPropagation()}>
                      <input type="checkbox" aria-label={`${artikelName(a)} wählen`} checked={auswahl.hat(a.id)} onChange={() => auswahl.schalte(a.id)} />
                    </td>
                    <td><button type="button" className="textknopf">{a.bezeichnung}</button></td>
                    <td className="nr">{a.nummer}</td>
                    {schlauch && <td className="rechts">{a.laenge ? `${zahlDe(a.laenge)} m` : '–'}</td>}
                    <td>{ort(stand, a)}</td>
                    <td><StatusMarke a={a} />{a.offeneMaengel > 0 && a.status !== 'defekt' && <> <span className="marke rot">Mangel</span></>}</td>
                    <td><NaechsterTermin a={a} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      <p className="blass">{liste.length} {liste.length === 1 ? 'Eintrag' : 'Einträge'}</p>
    </Seite>
  );
}
