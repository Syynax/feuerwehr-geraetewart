import { Etiketten } from '../dialoge/Etiketten';
import { ArtikelFormular } from '../dialoge/artikel';
import { datumDe, nachDringlichkeit, ort, termine, zahlDe, zeitDe } from '../hilfen';
import { useApp } from '../kontext';
import { Formular, Frist, Icon, Knopf, Leer, Seite } from '../ui';

export function Uebersicht() {
  const { stand, sitzung, gehe, oeffne, oeffneAkte, sende } = useApp();
  const z = stand.kennzahlen;
  const aktiv = stand.artikel.filter(a => a.status !== 'ausgemustert');

  if (stand.artikel.length === 0) {
    return (
      <Seite titel="Willkommen im Gerätewart">
        <div className="karte start">
          <p>Hier ist noch nichts erfasst. So geht es los:</p>
          <ol>
            <li><strong>Fahrzeuge und Lager anlegen</strong>, damit alles einen Platz hat. <Knopf onClick={() => gehe('standorte')}>Fahrzeuge & Lager</Knopf></li>
            <li><strong>Schläuche anlegen</strong>, auch gleich mehrere mit fortlaufender Nummer. <Knopf onClick={() => oeffne(<ArtikelFormular art="schlauch" />)}>Schläuche anlegen</Knopf></li>
            <li><strong>Geräte anlegen</strong> und die letzte Prüfung von der Prüfkarte übernehmen. <Knopf onClick={() => oeffne(<ArtikelFormular art="geraet" />)}>Gerät anlegen</Knopf></li>
          </ol>
          <p>Erst einmal ausprobieren? <Knopf icon="wand-magic-sparkles" onClick={() => oeffne(
            <Formular titel="Beispieldaten laden?" knopf="Laden" absenden={() => sende('POST', '/beispieldaten', {}, 'Beispieldaten geladen')}>
              <p>Lädt einen erfundenen Bestand der „FF Musterdorf“. Bisher angelegte Fahrzeuge, Kategorien und Material werden dabei ersetzt.
                Zurücksetzen geht später unter „Einstellungen“ mit einer vorher gespeicherten Sicherung.</p>
            </Formular>)}>Beispieldaten laden</Knopf></p>
        </div>
      </Seite>
    );
  }

  const kacheln: [titel: string, wert: number, icon: string, ziel: string, farbe: string][] = [
    ['Prüfung überfällig', z.ueberfaellig, 'circle-exclamation', 'pruefungen/ueberfaellig', 'rot'],
    ['Bald fällig', z.bald, 'clock', 'pruefungen/bald', 'gelb'],
    ['Offene Mängel', z.maengel, 'wrench', 'maengel', 'rot'],
    ['Schläuche in Pflege', z.schlaeucheInPflege, 'droplet', 'pflege', 'blau'],
  ];
  const anstehend = aktiv.flatMap(termine).filter(t => t.dringlichkeit !== 'ok').sort(nachDringlichkeit);
  const nachbestellen = stand.material.filter(m => m.bestand < m.mindestbestand);
  const zurueck = aktiv.filter(a => a.ausgabe?.rueckgabeBis && a.ausgabe.rueckgabeBis < stand.heute);
  const jetzt = `${stand.heute}T00:00`;
  const fahrten = stand.reservierungen.filter(r => r.bis >= jetzt).sort((a, b) => a.von.localeCompare(b.von)).slice(0, 4);

  return (
    <Seite titel={sitzung.feuerwehr} aktionen={<>
      <Knopf icon="plus" onClick={() => oeffne(<ArtikelFormular art="geraet" />)}>Gerät</Knopf>
      <Knopf icon="plus" onClick={() => oeffne(<ArtikelFormular art="schlauch" />)}>Schlauch</Knopf>
    </>}>
      <div className="kacheln">
        {kacheln.map(([titel, wert, icon, ziel, farbe]) => (
          <button key={titel} type="button" className={`kachel ${wert ? farbe : 'ruhig'}`} onClick={() => gehe(ziel)}>
            <Icon name={icon} /><strong>{wert}</strong><span>{titel}</span>
          </button>
        ))}
      </div>

      <div className="spalten">
        <section className="karte">
          <h2>Als Nächstes zu tun</h2>
          {anstehend.length === 0 ? <Leer>In den nächsten 30 Tagen ist nichts fällig.</Leer> : (
            <ul className="liste klickbar">
              {anstehend.slice(0, 8).map(t => (
                <li key={`${t.artikel.id}-${t.pruefartId}`}>
                  <button type="button" onClick={() => oeffneAkte(t.artikel.id)}>
                    <div><strong>{t.artikel.nummer} · {t.artikel.bezeichnung}</strong><small>{t.name} · {ort(stand, t.artikel)}</small></div>
                    <Frist datum={t.datum} dringlichkeit={t.dringlichkeit} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {anstehend.length > 8 && <Knopf art="flach" onClick={() => gehe('pruefungen')}>Alle {anstehend.length} anzeigen</Knopf>}
        </section>

        <div>
          <section className="karte">
            <h2>Fahrzeuge</h2>
            <ul className="liste klickbar">
              {stand.standorte.filter(s => s.art === 'fahrzeug').map(s => {
                const hier = aktiv.filter(a => a.standortId === s.id);
                const fehlt = hier.filter(a => a.status !== 'einsatzbereit' || a.ausgabe).length;
                return (
                  <li key={s.id}><button type="button" onClick={() => gehe(`standorte/${s.id}`)}>
                    <div><strong>{s.name}</strong><small>{s.info}</small></div>
                    <span className={`marke ${fehlt ? 'gelb' : 'gruen'}`}>{fehlt ? `${fehlt} von ${hier.length} nicht bereit` : 'Einsatzbereit'}</span>
                  </button></li>
                );
              })}
            </ul>
          </section>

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
                    <div><strong>{a.nummer} · {a.bezeichnung}</strong><small>ausgegeben an {a.ausgabe!.an}</small></div>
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
          <Knopf icon="qrcode" art="flach" onClick={() => oeffne(<Etiketten artikel={aktiv} />)}>Etiketten für alles drucken</Knopf>
        </div>
      </div>
    </Seite>
  );
}
