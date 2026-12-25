import { useState } from 'react';
import { Druck } from '../druck';
import { datumDe, nachName, zahlDe } from '../hilfen';
import { useApp } from '../kontext';
import type { ArtikelAnsicht, Standort } from '../typen';
import { ArtikelName, Feld, Formular, Icon, Knopf, Leer, NaechsterTermin, Schalter, Seite, StatusMarke } from '../ui';
import { ReservierenFormular } from './Kalender';
import { GebrauchtDialog } from './Schlauchpflege';

export function Standorte({ gewaehlt }: { gewaehlt?: string }) {
  const { stand, darf, oeffne, gehe } = useApp();
  const standort = stand.standorte.find(s => s.id === Number(gewaehlt));
  if (standort) return <Beladung key={standort.id} standort={standort} />;

  return (
    <Seite titel="Fahrzeuge & Lager" aktionen={darf('standorte', 2) && <Knopf icon="plus" art="haupt" onClick={() => oeffne(<StandortFormular />)}>Anlegen</Knopf>}>
      {stand.standorte.length === 0 && <Leer icon="truck">Noch nichts angelegt.</Leer>}
      <div className="karten">
        {[...stand.standorte].sort((a, b) => a.art.localeCompare(b.art) || a.name.localeCompare(b.name, 'de')).map(s => {
          const hier = stand.artikel.filter(a => a.standortId === s.id && a.status !== 'ausgemustert');
          const fehlt = hier.filter(a => a.status !== 'einsatzbereit' || a.ausgabe).length;
          return (
            <button key={s.id} type="button" className="karte standort" onClick={() => gehe(`standorte/${s.id}`)}>
              <Icon name={s.art === 'fahrzeug' ? 'truck' : 'warehouse'} />
              <div><strong>{s.name}</strong><small>{[s.info, s.kennzeichen].filter(Boolean).join(' · ') || (s.art === 'lager' ? 'Lager' : 'Fahrzeug')}</small></div>
              <span className={`marke ${fehlt ? 'gelb' : 'gruen'}`}>{fehlt ? `${fehlt} von ${hier.length} nicht bereit` : `${hier.length} Artikel`}</span>
            </button>
          );
        })}
      </div>
    </Seite>
  );
}

const NUR_TEIL = 'Hier steht nur, was zu deiner Rolle gehört – nicht die ganze Beladung.';

/** Beladung eines Fahrzeugs, nach Geräteräumen sortiert. */
function Beladung({ standort }: { standort: Standort }) {
  const { stand, darf, sitzung, oeffne, oeffneAkte, gehe } = useApp();
  const [drucken, setDrucken] = useState(false);
  const hier = stand.artikel.filter(a => a.standortId === standort.id && a.status !== 'ausgemustert').sort(nachName);
  const material = stand.material.filter(m => m.standortId === standort.id);
  const faecher = new Map<string, ArtikelAnsicht[]>();
  for (const a of hier) faecher.set(a.fach, [...(faecher.get(a.fach) ?? []), a]);
  const sortiert = [...faecher].sort(([a], [b]) => a.localeCompare(b, 'de', { numeric: true }));
  const fahrzeug = standort.art === 'fahrzeug';

  return (
    <Seite titel={<><Knopf icon="arrow-left" art="flach" aria-label="Zurück" onClick={() => gehe('standorte')} />{standort.name}</>} aktionen={<>
      {hier.some(a => a.art === 'schlauch' && darf('pflege', 2, a)) && <Knopf icon="droplet" onClick={() => oeffne(<GebrauchtDialog standortId={standort.id} />)}>Schläuche gebraucht</Knopf>}
      {fahrzeug && darf('kalender', 2) && <Knopf icon="calendar-plus" onClick={() => oeffne(<ReservierenFormular standortId={standort.id} />)}>Reservieren</Knopf>}
      <Knopf icon="print" onClick={() => setDrucken(true)}>Liste drucken</Knopf>
      {darf('standorte', 2) && <Knopf icon="pen" onClick={() => oeffne(<StandortFormular standort={standort} />)}>Bearbeiten</Knopf>}
    </>}>
      <p className="blass">{[standort.info, standort.kennzeichen].filter(Boolean).join(' · ')}</p>
      {!darf.siehtAlles && <p className="blass">{NUR_TEIL}</p>}
      {hier.length === 0 && <Leer icon="box-open">{darf.irgendwo('bestand', 2) ? 'Hier liegt noch nichts. Artikel lassen sich in den Listen auswählen und umlagern.' : 'Hier liegt nichts.'}</Leer>}
      {sortiert.map(([fach, artikel]) => (
        <section key={fach} className="karte">
          <h2>{fach || (fahrzeug ? 'Ohne Geräteraum' : 'Ohne Fach')} <small>{artikel.length}</small></h2>
          <ul className="liste klickbar">
            {artikel.map(a => (
              <li key={a.id}><button type="button" onClick={() => oeffneAkte(a.id)}>
                <div><ArtikelName a={a} />{a.laenge && <small>{zahlDe(a.laenge)} m</small>}</div>
                <NaechsterTermin a={a} /><StatusMarke a={a} />
              </button></li>
            ))}
          </ul>
        </section>
      ))}
      {material.length > 0 && (
        <section className="karte"><h2>Verbrauchsmaterial</h2>
          <ul className="liste">{material.map(m => <li key={m.id}><strong>{m.name}</strong><span>{zahlDe(m.bestand)} {m.einheit}</span></li>)}</ul>
        </section>
      )}
      {drucken && (
        <Druck fertig={() => setDrucken(false)}>
          <h1>{sitzung.feuerwehr} – {standort.name}</h1><p>{[standort.info, standort.kennzeichen].filter(Boolean).join(' · ')} · Stand {datumDe(stand.heute)}</p>{!darf.siehtAlles && <p>{NUR_TEIL}</p>}
          {sortiert.map(([fach, artikel]) => (
            <table key={fach}>
              <thead><tr><th colSpan={3}>{fach || 'Ohne Fach'}</th><th>da</th></tr></thead>
              <tbody>{artikel.map(a => <tr key={a.id}><td>{a.bezeichnung}</td><td>{a.kennung}</td><td>{a.laenge ? `${zahlDe(a.laenge)} m` : ''}</td><td>☐</td></tr>)}</tbody>
            </table>
          ))}
        </Druck>
      )}
    </Seite>
  );
}

function StandortFormular({ standort }: { standort?: Standort }) {
  const { sende, oeffne, schliesse, gehe } = useApp();
  const [name, setName] = useState(standort?.name ?? '');
  const [art, setArt] = useState<Standort['art']>(standort?.art ?? 'fahrzeug');
  const [info, setInfo] = useState(standort?.info ?? '');
  const [kennzeichen, setKennzeichen] = useState(standort?.kennzeichen ?? '');
  return (
    <Formular titel={standort ? `${standort.name} bearbeiten` : 'Fahrzeug oder Lager anlegen'} knopf="Speichern" absenden={() =>
      sende(standort ? 'PUT' : 'POST', standort ? `/standorte/${standort.id}` : '/standorte', { name, art, info, kennzeichen }, `${name} gespeichert`)}>
      <Schalter label="Art" wert={art} setze={setArt} optionen={[{ wert: 'fahrzeug', text: 'Fahrzeug' }, { wert: 'lager', text: 'Lager' }]} />
      <Feld label="Name" required autoFocus wert={name} setze={setName} placeholder={art === 'fahrzeug' ? 'z. B. HLF 20' : 'z. B. Schlauchlager'} maxLength={60} />
      <Feld label={art === 'fahrzeug' ? 'Funkrufname' : 'Zusatz'} wert={info} setze={setInfo} maxLength={120} />
      {art === 'fahrzeug' && <Feld label="Kennzeichen" wert={kennzeichen} setze={setKennzeichen} maxLength={20} />}
      {standort && <Knopf icon="trash" art="flach" onClick={() => oeffne(
        <Formular titel={`${standort.name} löschen?`} knopf="Löschen" art="gefahr" absenden={async () => {
          await sende('DELETE', `/standorte/${standort.id}`, undefined, `${standort.name} gelöscht`);
          gehe('standorte');
          schliesse();
        }}><p>Das geht nur, wenn hier nichts mehr liegt. Reservierungen werden mit gelöscht.</p></Formular>)}>Löschen</Knopf>}
    </Formular>
  );
}
