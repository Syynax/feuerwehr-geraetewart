import { useState } from 'react';
import { barcodesVon } from '../../../server/src/domain/nummern';
import { AusgebenFormular, AusmusternFormular, ArtikelFormular, UmlagernFormular } from '../dialoge/artikel';
import { Etiketten } from '../dialoge/Etiketten';
import { PruefFormular } from '../dialoge/pruefen';
import { STATUS_NAME, artikelName, datumDe, ladeCsv, nachName, ort, passt, standortName, termine, zahlDe } from '../hilfen';
import { useApp } from '../kontext';
import type { ArtikelAnsicht, Stand } from '../typen';
import { Knopf, Leer, NaechsterTermin, Seite, StatusMarke, TabellenKennung, WahlFeld, useAuswahl } from '../ui';

export function exportiere(stand: Stand, artikel: ArtikelAnsicht[], name: string): void {
  const mitAusgabe = stand.ausgabeZeigen || artikel.some(a => a.ausgabe);
  ladeCsv(`${name}-${stand.heute}.csv`,
    ['Name', ...(stand.nummernZeigen ? ['Nummer'] : []), 'Kategorie', 'Status', 'Standort', 'Fach', ...(mitAusgabe ? ['Ausgegeben an'] : []), 'Länge (m)', 'Hersteller', 'Seriennummer',
      'Baujahr', 'Barcode', 'Nächster Termin', 'Termin am', 'Bemerkung'],
    artikel.map(a => {
      const t = termine(a).at(0);
      return [a.bezeichnung, ...(stand.nummernZeigen ? [a.nummer] : []), stand.kategorien.find(k => k.id === a.kategorieId)!.name, STATUS_NAME[a.status],
        standortName(stand, a.standortId), a.fach, ...(mitAusgabe ? [a.ausgabe ? a.ausgabe.an || 'ja' : ''] : []), a.laenge, a.hersteller, a.seriennummer, a.baujahr, barcodesVon(a).join(', '),
        t?.name ?? '', t ? (t.datum ? datumDe(t.datum) : 'nie geprüft') : '', a.bemerkung];
    }));
}

/** Bestandsliste. */
export function Inventar() {
  const { stand, darf, oeffne, oeffneAkte } = useApp();
  const mitTermin = darf.irgendwo('pruefungen', 1);
  // Ausgegebenes bleibt auffindbar, auch wenn das Ausgeben inzwischen abgeschaltet ist.
  const mitAusgabe = stand.ausgabeZeigen || stand.artikel.some(a => a.ausgabe);
  const waehlbar = darf.irgendwo('bestand', 2) || (stand.ausgabeZeigen && darf.irgendwo('ausgabe', 2)) || darf.irgendwo('pruefungen', 3);
  const [suche, setSuche] = useState('');
  const [kategorie, setKategorie] = useState('');
  const [standort, setStandort] = useState('');
  const [status, setStatus] = useState('');
  /** Nur am Handy von Belang, sonst sind die Filter immer zu sehen. */
  const [filterOffen, setFilterOffen] = useState(false);

  const kategorien = stand.kategorien;
  const liste = stand.artikel.filter(a => (status === 'ausgemustert' ? a.status === 'ausgemustert' : a.status !== 'ausgemustert')
    && (!status || status === 'ausgemustert' || (status === 'ausgegeben' ? a.ausgabe !== null : a.status === status))
    && (!kategorie || a.kategorieId === Number(kategorie))
    && (!standort || a.standortId === (standort === 'ohne' ? null : Number(standort)))
    && passt(stand, a, suche)).sort(nachName);
  const auswahl = useAuswahl(liste.map(a => a.id));
  const gewaehlt = liste.filter(a => auswahl.hat(a.id));
  const fertig = auswahl.leere;
  const filterZahl = [kategorie, standort, status].filter(Boolean).length;

  return (
    <Seite titel="Geräte" aktionen={<>
      <Knopf icon="file-csv" aria-label="Excel-Liste" onClick={() => exportiere(stand, liste, 'geraete')}><span className="nur-breit">Excel-Liste</span></Knopf>
      {darf.irgendwo('bestand', 3) && <Knopf icon="plus" art="haupt" onClick={() => oeffne(<ArtikelFormular />)}>Anlegen</Knopf>}
    </>}>
      <div className={`filter ${filterOffen ? 'offen' : ''}`}>
        <input type="search" placeholder="Suchen …" aria-label="Suchen" value={suche} onChange={e => setSuche(e.target.value)} />
        <span className="nur-schmal"><Knopf icon="filter" aria-expanded={filterOffen} onClick={() => setFilterOffen(o => !o)}>Filter{filterZahl > 0 && ` (${filterZahl})`}</Knopf></span>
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
          {(['schmutzig', 'trocknet'] as const).filter(x => status === x || stand.artikel.some(a => a.status === x)).map(x => <option key={x} value={x}>{STATUS_NAME[x]}</option>)}
          <option value="defekt">Defekt</option>
          {(mitAusgabe || status === 'ausgegeben') && <option value="ausgegeben">Ausgegeben</option>}
          <option value="ausgemustert">Ausgemustert</option>
        </select>
      </div>

      {gewaehlt.length > 0 && (
        <div className="sammelleiste" role="toolbar" aria-label="Auswahl">
          <strong>{gewaehlt.length} gewählt</strong>
          {status !== 'ausgemustert' && <>
            {darf('pruefungen', 3, ...gewaehlt) && <Knopf icon="clipboard-check" onClick={() => oeffne(<PruefFormular artikel={gewaehlt} fertig={fertig} />)}>Prüfen</Knopf>}
            {darf('bestand', 2, ...gewaehlt) && <Knopf icon="right-left" onClick={() => oeffne(<UmlagernFormular artikel={gewaehlt} fertig={fertig} />)}>Umlagern</Knopf>}
            {stand.ausgabeZeigen && darf('ausgabe', 2, ...gewaehlt) && <Knopf icon="user" onClick={() => oeffne(<AusgebenFormular artikel={gewaehlt} fertig={fertig} />)}>Ausgeben</Knopf>}
            {darf('bestand', 3, ...gewaehlt) && <Knopf icon="box-archive" onClick={() => oeffne(<AusmusternFormular artikel={gewaehlt} fertig={fertig} />)}>Ausmustern</Knopf>}
          </>}
          {darf('bestand', 3, ...gewaehlt) && gewaehlt.some(a => a.barcodeMoeglich) && <Knopf icon="qrcode" onClick={() => oeffne(<Etiketten artikel={gewaehlt.filter(a => a.barcodeMoeglich)} />)}>Etiketten</Knopf>}
          <Knopf icon="xmark" art="flach" aria-label="Auswahl aufheben" onClick={fertig} />
        </div>
      )}

      {liste.length === 0
        ? <Leer icon="magnifying-glass">{stand.artikel.length > 0 ? 'Nichts gefunden.' : 'Noch keine Geräte angelegt.'}</Leer>
        : (
          <div className="karte tabelle">
            <table>
              <thead><tr>
                {waehlbar && <th className="wahl"><WahlFeld label="Alle wählen" text="Alle wählen" wert={auswahl.alle} setze={auswahl.schalteAlle} /></th>}
                <th>Name</th>{stand.nummernZeigen && <th>Nummer</th>}<th>Standort</th><th>Status</th>{mitTermin && <th>Nächster Termin</th>}
              </tr></thead>
              <tbody>
                {liste.map(a => (
                  <tr key={a.id} className={auswahl.hat(a.id) ? 'gewaehlt' : ''} onClick={() => oeffneAkte(a.id)}>
                    {waehlbar && <td className="wahl" onClick={e => e.stopPropagation()}>
                      <WahlFeld label={`${artikelName(a)} wählen`} wert={auswahl.hat(a.id)} setze={() => auswahl.schalte(a.id)} />
                    </td>}
                    <td className="name">
                      <button type="button" className="textknopf">{a.bezeichnung}</button> <TabellenKennung a={a} />
                      <small className="nur-schmal">{[a.laenge && `${zahlDe(a.laenge)} m`, ort(stand, a)].filter(Boolean).join(' · ')}</small>
                    </td>
                    {stand.nummernZeigen && <td className="nur-breit nr">{a.nummer}</td>}
                    <td className="nur-breit">{ort(stand, a)}</td>
                    <td><StatusMarke a={a} />{a.offeneMaengel > 0 && a.status !== 'defekt' && <> <span className="marke rot">Mangel</span></>}</td>
                    {mitTermin && <td><NaechsterTermin a={a} /></td>}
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
