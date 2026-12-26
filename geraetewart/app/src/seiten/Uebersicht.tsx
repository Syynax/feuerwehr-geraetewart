import { useState } from 'react';
import { Etiketten } from '../dialoge/Etiketten';
import { alteSchlaeuche, ArtikelFormular, ausPflege, FreigebenFormular, SchlaeucheEntfernen } from '../dialoge/artikel';
import { datumDe, nachDringlichkeit, ort, termine, zahlDe, zeitDe } from '../hilfen';
import { BestaetigenFormular } from '../dialoge/pruefen';
import { useApp } from '../kontext';
import { ArtikelName, BereitMarken, Feld, Formular, Frist, Icon, Knopf, Leer, Seite } from '../ui';

function Abweichung() {
  const { stand, sende } = useApp();
  const [grund, setGrund] = useState('');
  return (
    <Formular titel="Das Protokoll passt nicht zu SharePoint" knopf="Zur Kenntnis genommen" absenden={() => sende('POST', '/sharepoint/abweichung', { grund }, 'Im Protokoll vermerkt')}>
      <p>{stand.protokollWarnung}</p>
      <p>Wurde eine Sicherung von Home Assistant zurückgespielt oder das Add-on neu aufgesetzt? Dann liegt es daran. Fehlende Einträge stehen in SharePoint in der Datei mit <strong>protokoll.jsonl</strong> am Ende. Sie lässt sich unter „Protokoll“ übernehmen. Bitte bald, denn dort liegen nur zwei.</p>
      <p>Sonst bitte klären, wer Zugriff auf den Server hatte.</p>
      <Feld label="Was war der Grund?" required wert={grund} setze={setGrund} maxLength={500} hilfe="Steht danach im Protokoll. Die Warnung verschwindet." />
    </Formular>
  );
}

export function Uebersicht() {
  const { stand, darf, sitzung, gehe, oeffne, oeffneAkte, sende } = useApp();
  const { admin, rollen } = stand.ich;
  const z = stand.kennzahlen;
  const aktiv = stand.artikel.filter(a => a.status !== 'ausgemustert');

  if (!admin && rollen.length === 0) {
    return (
      <Seite titel={sitzung.feuerwehr}>
        <Leer icon="user-lock"><strong>Du hast noch keine Rolle{sitzung.benutzer && `, ${sitzung.benutzer}`}.</strong>
          <p>Bitte sag Bescheid, wer bei euch den Gerätewart verwaltet. Rollen gibt es dort unter „Personen & Rechte“. Danach diese Seite neu laden.</p></Leer>
      </Seite>
    );
  }
  if (stand.artikel.length === 0 && !darf.irgendwo('bestand', 3)) {
    return <Seite titel={sitzung.feuerwehr}><Leer icon="box-open">Für deine Rolle ist hier noch nichts erfasst.</Leer></Seite>;
  }
  if (stand.artikel.length === 0) {
    return (
      <Seite titel="Willkommen im Gerätewart">
        <div className="karte start">
          <p>Hier ist noch nichts erfasst. So geht es los:</p>
          <ol>
            {darf('standorte', 2) && <li><strong>Fahrzeuge und Lager anlegen</strong>, damit alles einen Platz hat. <Knopf onClick={() => gehe('standorte')}>Fahrzeuge & Lager</Knopf></li>}
            {darf.irgendwo('bestand', 3) && <li><strong>Geräte anlegen</strong> und die letzte Prüfung von der Prüfkarte übernehmen. <Knopf onClick={() => oeffne(<ArtikelFormular />)}>Gerät anlegen</Knopf></li>}
          </ol>
          {admin && <p>Erst einmal ausprobieren? <Knopf icon="wand-magic-sparkles" onClick={() => oeffne(
            <Formular titel="Beispieldaten laden?" knopf="Laden" absenden={() => sende('POST', '/beispieldaten', {}, 'Beispieldaten geladen')}>
              <p>Lädt einen erfundenen Bestand der „FF Musterdorf“. Bisher angelegte Fahrzeuge, Kategorien und Material werden dabei ersetzt.
                Zurücksetzen geht später unter „Einstellungen“ mit einer vorher gespeicherten Sicherung.</p>
            </Formular>)}>Beispieldaten laden</Knopf></p>}
        </div>
      </Seite>
    );
  }

  const fristen = darf.irgendwo('pruefungen', 1);
  const kacheln = ([
    [fristen, 'Prüfung überfällig', z.ueberfaellig, 'circle-exclamation', 'pruefungen/ueberfaellig', 'rot'],
    [fristen, 'Bald fällig', z.bald, 'clock', 'pruefungen/bald', 'gelb'],
    [darf.irgendwo('maengel', 1), 'Offene Mängel', z.maengel, 'wrench', 'maengel', 'rot'],
  ] as [sichtbar: boolean, titel: string, wert: number, icon: string, ziel: string, farbe: string][]).filter(([sichtbar]) => sichtbar);
  const anstehend = aktiv.flatMap(termine).filter(t => t.dringlichkeit !== 'ok').sort(nachDringlichkeit);
  const nachbestellen = stand.material.filter(m => m.bestand < m.mindestbestand);
  const zurueck = aktiv.filter(a => a.ausgabe?.rueckgabeBis && a.ausgabe.rueckgabeBis < stand.heute);
  const druckbar = aktiv.filter(a => darf('bestand', 3, a));
  const freizugeben = ausPflege(stand).filter(a => darf('bestand', 3, a)).length;
  const schlaeuche = alteSchlaeuche(stand).filter(a => darf('bestand', 4, a)).length;
  const jetzt = `${stand.heute}T00:00`;
  const fahrten = stand.reservierungen.filter(r => r.bis >= jetzt).sort((a, b) => a.von.localeCompare(b.von)).slice(0, 4);

  return (
    <Seite titel={sitzung.feuerwehr} aktionen={<>
      {darf.irgendwo('bestand', 3) && <Knopf icon="plus" onClick={() => oeffne(<ArtikelFormular />)}>Gerät</Knopf>}
    </>}>
      {stand.protokollWarnung && <div className="hinweis rot" role="alert"><div><strong>Bitte das Protokoll prüfen</strong><br />{stand.protokollWarnung}</div><Knopf onClick={() => oeffne(<Abweichung />)}>Was tun?</Knopf></div>}
      {stand.aufbewahrungFaellig && <div className="hinweis blau" role="status"><div><strong>Einmal im Jahr: Was kann gelöscht werden?</strong><br />Das Programm zeigt, was abgelaufen ist. Gelöscht wird nur, was du auswählst.</div>
        <Knopf onClick={() => gehe('aufbewahrung')}>Durchsehen</Knopf></div>}
      {stand.zuBestaetigen.length > 0 && <div className="hinweis blau" role="status"><div><strong>{stand.zuBestaetigen.length === 1 ? 'Eine Prüfung wartet' : `${stand.zuBestaetigen.length} Prüfungen warten`} auf deine Bestätigung</strong></div>
        <Knopf onClick={() => oeffne(<BestaetigenFormular />)}>Ansehen</Knopf></div>}
      {schlaeuche > 0 && <div className="hinweis blau" role="status"><div><strong>{schlaeuche === 1 ? 'Ein Schlauch ist' : `${schlaeuche} Schläuche sind`} noch hier eingetragen</strong><br />Schläuche laufen jetzt über das andere Programm. Hier kannst du sie auf einmal entfernen.</div>
        <Knopf onClick={() => oeffne(<SchlaeucheEntfernen />)}>Ansehen</Knopf></div>}
      {freizugeben > 0 && <div className="hinweis gelb" role="status"><div><strong>{freizugeben === 1 ? 'Ein Saugschlauch ist' : `${freizugeben} Saugschläuche sind`} noch „Schmutzig“ oder „Trocknet“</strong><br />Die Schlauchpflege gibt es hier nicht mehr. Bitte melde einmal, was wieder einsatzbereit ist.</div>
        <Knopf onClick={() => oeffne(<FreigebenFormular />)}>Ansehen</Knopf></div>}
      <div className="kacheln">
        {kacheln.map(([, titel, wert, icon, ziel, farbe]) => (
          <button key={titel} type="button" className={`kachel ${wert ? farbe : 'ruhig'}`} onClick={() => gehe(ziel)}>
            <Icon name={icon} /><strong>{wert}</strong><span>{titel}</span>
          </button>
        ))}
      </div>

      <div className="spalten">
        {fristen && <section className="karte">
          <h2>Als Nächstes zu tun</h2>
          {anstehend.length === 0 ? <Leer>In den nächsten 30 Tagen ist nichts fällig.</Leer> : (
            <ul className="liste klickbar">
              {anstehend.slice(0, 8).map(t => (
                <li key={`${t.artikel.id}-${t.pruefartId}`}>
                  <button type="button" onClick={() => oeffneAkte(t.artikel.id)}>
                    <div><ArtikelName a={t.artikel} /><small>{t.name} · {ort(stand, t.artikel)}</small></div>
                    <Frist {...t} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {anstehend.length > 8 && <Knopf art="flach" onClick={() => gehe('pruefungen')}>Alle {anstehend.length} anzeigen</Knopf>}
        </section>}

        <div>
          {darf('standorte', 1) && <section className="karte">
            <h2>Fahrzeuge</h2>
            <ul className="liste klickbar">
              {stand.standorte.filter(s => s.art === 'fahrzeug').map(s => {
                return (
                  <li key={s.id}><button type="button" onClick={() => gehe(`standorte/${s.id}`)}>
                    <div><strong>{s.name}</strong><small>{s.info}</small></div>
                    <BereitMarken fahrzeug artikel={aktiv.filter(a => a.standortId === s.id)} />
                  </button></li>
                );
              })}
            </ul>
          </section>}

          {(nachbestellen.length > 0 || zurueck.length > 0) && (
            <section className="karte">
              <h2>Außerdem</h2>
              <ul className="liste klickbar">
                {nachbestellen.map(m => (
                  <li key={m.id}><button type="button" onClick={() => gehe('material')}>
                    <div><strong>{m.name} nachbestellen</strong><small>Mindestbestand {zahlDe(m.mindestbestand)} {m.einheit}</small></div>
                    <span className="marke gelb">noch {zahlDe(m.bestand)}</span>
                  </button></li>
                ))}
                {zurueck.map(a => (
                  <li key={a.id}><button type="button" onClick={() => oeffneAkte(a.id)}>
                    <div><ArtikelName a={a} /><small>ausgegeben an {a.ausgabe!.an}</small></div>
                    <span className="marke rot">Rückgabe war {datumDe(a.ausgabe!.rueckgabeBis)}</span>
                  </button></li>
                ))}
              </ul>
            </section>
          )}

          {fahrten.length > 0 && (
            <section className="karte">
              <h2>Reservierte Fahrzeuge</h2>
              <ul className="liste">
                {fahrten.map(r => (
                  <li key={r.id}><div><strong>{stand.standorte.find(s => s.id === r.standortId)?.name} · {r.zweck}</strong><small>{zeitDe(r.von)} · {r.wer}</small></div></li>
                ))}
              </ul>
            </section>
          )}
          {druckbar.length > 0 && <Knopf icon="qrcode" art="flach" onClick={() => oeffne(<Etiketten artikel={druckbar} />)}>Etiketten für alles drucken</Knopf>}
        </div>
      </div>
    </Seite>
  );
}
