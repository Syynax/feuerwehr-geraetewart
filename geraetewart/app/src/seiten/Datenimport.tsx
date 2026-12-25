import { useRef } from 'react';
import { ruf } from '../api';
import { liesSicherung, schickeBilder } from '../bilder';
import { zahlDe } from '../hilfen';
import { useApp } from '../kontext';
import type { Importergebnis } from '../typen';
import { Formular, Knopf } from '../ui';

export function Datenimport() {
  const { oeffne, sende, meldung } = useApp();
  const datei = useRef<HTMLInputElement>(null);

  const waehle = async (f: File | undefined) => {
    if (!f) return;
    let s: Awaited<ReturnType<typeof liesSicherung>>;
    try {
      s = await liesSicherung([f]);
    } catch {
      return meldung('Das ist keine gültige Importdatei.', true);
    }
    const { inhalt, bilder } = s;
    try {
      const v = await ruf<Importergebnis>('POST', '/import/vorschau', inhalt);
      oeffne(
        <Formular titel="Daten importieren?" knopf={v.neu || v.material ? 'Übernehmen' : 'Nichts zu übernehmen'} gesperrt={!v.neu && !v.material}
          absenden={async () => {
            await sende('POST', '/import', inhalt, `${zahlDe(v.neu)} Artikel importiert`);
            // Bilder zu übersprungenen Artikeln nimmt der Server nicht an, das ist kein Fehler.
            await schickeBilder(bilder);
          }}>
          <p>Aus „{f.name}“ kommen <strong>{zahlDe(v.neu)} Artikel</strong>{v.material > 0 && ` und ${zahlDe(v.material)}× Material`} dazu.
            Der vorhandene Bestand bleibt erhalten und wird vorher gesichert.</p>
          {v.vorhanden > 0 && <p className="hinweis gelb">{zahlDe(v.vorhanden)} Artikel werden übersprungen, weil es die Nummer oder den Barcode schon gibt.</p>}
          <Liste titel="Neue Fahrzeuge und Lager" namen={v.standorte} />
          <Liste titel="Neue Kategorien" namen={v.kategorienNeu} />
          <Liste titel="Unbenutzte Kategorien, die die Prüfungen aus der Datei bekommen" namen={v.kategorienAngepasst} />
        </Formular>);
    } catch (err) {
      meldung(err instanceof Error ? err.message : String(err), true);
    }
  };

  return (
    <section className="karte">
      <h2>Daten importieren</h2>
      <p>Übernimmt Artikel aus einer Datei, zum Beispiel aus einem anderen Programm. Was es schon gibt, bleibt unverändert.</p>
      <Knopf icon="file-import" onClick={() => datei.current?.click()}>Importdatei wählen</Knopf>
      <input ref={datei} type="file" accept=".json,application/json" hidden aria-label="Importdatei" onChange={e => {
        void waehle(e.target.files?.[0]);
        e.target.value = '';
      }} />
    </section>
  );
}

function Liste({ titel, namen }: { titel: string; namen: string[] }) {
  if (namen.length === 0) return null;
  return <details open={namen.length <= 6}><summary>{titel} ({namen.length})</summary><p className="blass">{namen.join(', ')}</p></details>;
}
