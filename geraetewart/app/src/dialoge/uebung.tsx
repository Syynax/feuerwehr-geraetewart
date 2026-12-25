import type { ReactNode } from 'react';
import { plusTage } from '../../../server/src/domain/fristen';
import { Kontext, useApp } from '../kontext';
import type { ArtikelAnsicht, ArtikelArt, Kategorie, Pruefung } from '../typen';
import { PruefFormular, StornoFormular } from './pruefen';

/** Zum Üben in der Einführung: das echte Formular mit einem ausgedachten Gerät. */

const ID = -1;

function ausgedacht(art: ArtikelArt): { artikel: ArtikelAnsicht; kategorie: Kategorie } {
  const schlauch = art === 'schlauch';
  const pruefart = {
    id: ID, name: schlauch ? 'Druckprüfung' : 'Sicht- und Funktionsprüfung', intervallMonate: 12, grundlage: '',
    checkliste: schlauch ? ['Schlauch ist dicht', 'Kupplungen sitzen fest'] : ['Keine Risse oder Beulen', 'Hebel geht leicht', 'Kupplung und Dichtung in Ordnung'],
  };
  return {
    kategorie: { id: ID, name: 'Beispiel', art, praefix: 'BSP', maxAlterJahre: null, pruefungGeraetewart: false, pruefarten: [pruefart] },
    artikel: {
      id: ID, kategorieId: ID, nummer: 'BSP-001', bezeichnung: schlauch ? 'Beispiel-Schlauch' : 'Beispiel-Strahlrohr', barcode: '', weitereBarcodes: [], barcodeMoeglich: true, sperre: null,
      hersteller: '', seriennummer: '', baujahr: null, laenge: schlauch ? 20 : null, standortId: ID, fach: 'G3', status: 'einsatzbereit', pflegeOffen: null, bemerkung: '', ausmusternAm: null,
      ausgabe: null, startPruefungen: {}, eigenePruefarten: [], fristen: {}, art, kennung: '', faelligkeiten: [], ausmustern: null, offeneMaengel: 0, statusNachMangel: 'einsatzbereit',
    },
  };
}

/** Nur hier drin gibt es das ausgedachte Gerät, und Speichern tut nichts. */
function Uebung({ art, children }: { art: ArtikelArt; children: ReactNode }) {
  const app = useApp();
  const { artikel, kategorie } = ausgedacht(art);
  const stand = {
    ...app.stand, artikel: [artikel], kategorien: [...app.stand.kategorien, kategorie],
    standorte: [...app.stand.standorte, { id: ID, name: 'LF 20', art: 'fahrzeug' as const, info: '', kennzeichen: '' }],
  };
  return <Kontext.Provider value={{ ...app, stand, sende: async () => {}, tue: async () => false }}>{children}</Kontext.Provider>;
}

/** `bis`: wie weit es schon ausgefüllt ist. `spaet`: Die Prüfung ist schon länger her. */
export function PruefBeispiel({ art, bis = 'leer', spaet }: { art: ArtikelArt; bis?: 'leer' | 'punkte' | 'ergebnis'; spaet?: boolean }) {
  const { stand } = useApp();
  return (
    <Uebung art={art}>
      <PruefFormular artikel={[ausgedacht(art).artikel]} beispiel={{ punkte: bis !== 'leer', bestanden: bis === 'ergebnis', druck: art === 'schlauch' && bis === 'ergebnis' ? '16' : '', pruefer: 'Alex Beispiel', datum: spaet ? plusTage(stand.heute, -30) : stand.heute }} />
    </Uebung>
  );
}

export function StornoBeispiel({ art }: { art: ArtikelArt }) {
  const { stand, sitzung } = useApp();
  const { kategorie: { pruefarten: [p] } } = ausgedacht(art);
  const pruefung: Pruefung = {
    id: ID, artikelId: ID, pruefartId: ID, pruefart: p.name, datum: stand.heute, bestanden: true, pruefer: sitzung.benutzer, druck: null, bemerkung: '', checkliste: [], prueferKonto: '', prueferFirma: '',
    grundlage: '', eingetragenAm: null, eingetragenVon: null, nachtragGrund: '', storniert: null, fassungen: [], befaehigung: null, bestaetigt: null, berichte: [],
  };
  return <Uebung art={art}><StornoFormular pruefung={pruefung} /></Uebung>;
}
