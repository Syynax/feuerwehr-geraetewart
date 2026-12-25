import { useState } from 'react';
import { pruefungBeimWaschen } from '../../../server/src/domain/fristen';
import { WaschFormular } from '../dialoge/pruefen';
import { artikelName, findeCode, nachName, ort, STATUS_NAME } from '../hilfen';
import { useHandscanner } from '../handscanner';
import { useApp } from '../kontext';
import { ScanFeld } from '../Scanner';
import type { ArtikelAnsicht } from '../typen';
import { ArtikelName, Dialog, Formular, Haken, Icon, Knopf, Leer, Seite, useAuswahl, Wahl } from '../ui';

/** Der Weg eines gebrauchten Schlauchs in drei Schritten. */
export function Schlauchpflege() {
  const { stand, darf, oeffne, oeffneAkte, tue, meldung } = useApp();
  const melden = darf.irgendwo('pflege', 2, 'schlauch');
  const waschbar = darf.irgendwo('pflege', 3, 'schlauch');
  const mit = (status: string) => stand.artikel.filter(a => a.art === 'schlauch' && a.status === status && darf('pflege', 1, a)).sort(nachName);
  const darfWaschen = (a: ArtikelAnsicht) => {
    const k = stand.kategorien.find(x => x.id === a.kategorieId)!;
    return darf('pflege', 3, a) && (a.status !== 'schmutzig' || !k.pruefungGeraetewart || !pruefungBeimWaschen(a, k) || darf('pruefungen', 3, a));
  };
  const schmutzig = mit('schmutzig');
  const trocknet = mit('trocknet');
  const waschen = useAuswahl(schmutzig.filter(darfWaschen).map(a => a.id));
  const trocken = useAuswahl(trocknet.filter(darfWaschen).map(a => a.id));

  // Ein Scan macht je nach Zustand des Schlauchs das Naheliegende.
  const gescannt = (code: string) => {
    const a = findeCode(stand, code);
    if (!a) return meldung(`„${code.trim()}“ ist nicht bekannt.`, true);
    if (a.art !== 'schlauch') return meldung(`${artikelName(a)} ist kein Schlauch.`, true);
    if (a.status === 'einsatzbereit' ? !darf('pflege', 2, a) : !darfWaschen(a)) return meldung(`${artikelName(a)}: Dafür fehlt dir das Recht.`, true);
    if (a.status === 'einsatzbereit') {
      void tue('POST', '/schlauchpflege', { schritt: 'schmutzig', ids: [a.id] }, `${artikelName(a)} muss gewaschen werden`);
    } else if (a.status === 'schmutzig') {
      waschen.waehle(a.id);
      meldung(`${artikelName(a)} bei „Waschen“ ausgewählt`);
    } else if (a.status === 'trocknet') {
      trocken.waehle(a.id);
      meldung(`${artikelName(a)} bei „Trocknen“ ausgewählt`);
    } else {
      meldung(`${artikelName(a)} ist ${STATUS_NAME[a.status].toLowerCase()}.`, true);
    }
  };

  const spalte = (liste: ArtikelAnsicht[], auswahl: ReturnType<typeof useAuswahl<number>>, leer: string) => (
    liste.length === 0 ? <Leer>{leer}</Leer> : <>
      {waschbar && <div className="alle"><Haken label={`Alle ${liste.length}`} wert={auswahl.alle} setze={auswahl.schalteAlle} /></div>}
      <ul className="liste">
        {liste.map(a => (
          <li key={a.id}>
            {darfWaschen(a)
              ? <Haken wert={auswahl.hat(a.id)} setze={() => auswahl.schalte(a.id)} label={<><ArtikelName a={a} /><small>{ort(stand, a)}</small></>} />
              : <div><ArtikelName a={a} /><small>{ort(stand, a)}</small></div>}
            <Knopf icon="folder-open" art="flach" aria-label={`Akte ${artikelName(a)}`} onClick={() => oeffneAkte(a.id)} />
          </li>
        ))}
      </ul>
    </>
  );

  return (
    <Seite titel="Schlauchpflege">
      {melden && <ScanFeld platzhalter="Scannen oder Code eintippen" treffer={gescannt} />}
      <div className="schritte">
        {melden && <section className="karte">
          <h2><b>1</b> Gebraucht</h2>
          <p className="blass">Nach Einsatz oder Übung: Welche Schläuche müssen gewaschen werden?</p>
          <Knopf icon="plus" art="haupt" onClick={() => oeffne(<GebrauchtDialog />)}>Schläuche auswählen</Knopf>
          <p className="blass">Oder oben einfach nacheinander scannen.</p>
        </section>}
        <section className="karte">
          <h2><b>2</b> Waschen & prüfen</h2>
          {spalte(schmutzig, waschen, 'Nichts zu waschen.')}
          {waschbar && schmutzig.length > 0 && <Knopf icon="check" art="haupt" disabled={waschen.gewaehlt.length === 0} onClick={() =>
            oeffne(<WaschFormular artikel={schmutzig.filter(a => waschen.hat(a.id))} fertig={waschen.leere} />)}>
            Gewaschen & geprüft ({waschen.gewaehlt.length})</Knopf>}
        </section>
        <section className="karte">
          <h2><b>3</b> Trocknen</h2>
          {spalte(trocknet, trocken, 'Nichts am Trocknen.')}
          {waschbar && trocknet.length > 0 && <Knopf icon="box" art="haupt" disabled={trocken.gewaehlt.length === 0} onClick={() =>
            oeffne(<EinlagernDialog ids={trocken.gewaehlt} fertig={trocken.leere} />)}>
            Trocken, einlagern ({trocken.gewaehlt.length})</Knopf>}
        </section>
      </div>
    </Seite>
  );
}

export function GebrauchtDialog({ standortId }: { standortId?: number }) {
  const { stand, darf, tue, schliesse, meldung } = useApp();
  const [standort, setStandort] = useState(String(standortId ?? ''));
  const liste = stand.artikel.filter(a => a.art === 'schlauch' && a.status === 'einsatzbereit' && !a.ausgabe && darf('pflege', 2, a)
    && (!standort || a.standortId === Number(standort))).sort(nachName);
  const auswahl = useAuswahl(liste.map(a => a.id));
  useHandscanner(code => {
    const a = findeCode(stand, code);
    if (!a) return meldung(`„${code}“ ist nicht bekannt.`, true);
    if (!liste.some(x => x.id === a.id)) return meldung(`${artikelName(a)} steht hier nicht zur Auswahl.`, true);
    auswahl.waehle(a.id);
  });
  return (
    <Dialog titel="Welche Schläuche wurden gebraucht?" breit>
      <div className="inhalt">
        <Wahl label="Von welchem Fahrzeug?" wert={standort} setze={setStandort}
          optionen={[['', 'Alle Standorte'], ...stand.standorte.map(s => [s.id, s.name] as [number, string])]} />
        {liste.length === 0 ? <Leer icon="circle-info">Hier liegen keine einsatzbereiten Schläuche.</Leer> : <>
          <Haken label={`Alle ${liste.length}`} wert={auswahl.alle} setze={auswahl.schalteAlle} />
          <div className="chips">
            {liste.map(a => (
              <button key={a.id} type="button" aria-pressed={auswahl.hat(a.id)} onClick={() => auswahl.schalte(a.id)}>
                {auswahl.hat(a.id) && <Icon name="check" />} {artikelName(a)}
              </button>
            ))}
          </div>
        </>}
      </div>
      <footer>
        <Knopf onClick={schliesse}>Abbrechen</Knopf>
        <Knopf art="haupt" disabled={auswahl.gewaehlt.length === 0} onClick={async () => {
          if (await tue('POST', '/schlauchpflege', { schritt: 'schmutzig', ids: auswahl.gewaehlt }, `${auswahl.gewaehlt.length} zum Waschen gemeldet`)) schliesse();
        }}>{auswahl.gewaehlt.length} zum Waschen</Knopf>
      </footer>
    </Dialog>
  );
}

function EinlagernDialog({ ids, fertig }: { ids: number[]; fertig: () => void }) {
  const { stand, sende } = useApp();
  const [ziel, setZiel] = useState('zurueck');
  return (
    <Formular titel={`${ids.length} ${ids.length === 1 ? 'Schlauch' : 'Schläuche'} einlagern`} knopf="Einlagern" absenden={async () => {
      await sende('POST', '/schlauchpflege', { schritt: 'einlagern', ids, ...(ziel === 'zurueck' ? {} : { standortId: Number(ziel) }) }, 'Wieder einsatzbereit');
      fertig();
    }}>
      <Wahl label="Wohin?" wert={ziel} setze={setZiel}
        optionen={[['zurueck', 'Zurück an den alten Platz'], ...stand.standorte.map(s => [s.id, s.name] as [number, string])]} />
    </Formular>
  );
}
