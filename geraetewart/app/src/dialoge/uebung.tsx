import type { ReactNode } from 'react';
import { plusTage } from '../../../server/src/domain/fristen';
import { Kontext, useApp } from '../kontext';
import type { ArtikelAnsicht, Kategorie, Pruefung } from '../typen';
import { PruefFormular, StornoFormular } from './pruefen';

/** Zum Üben in der Einführung: das echte Formular mit einem ausgedachten Gerät. */

const ID = -1;

function ausgedacht(): { artikel: ArtikelAnsicht; kategorie: Kategorie } {
  const pruefart = {
    id: ID, name: 'Sicht- und Funktionsprüfung', intervallMonate: 12, grundlage: '',
    checkliste: ['Keine Risse oder Beulen', 'Hebel geht leicht', 'Kupplung und Dichtung in Ordnung'],
  };
  return {
    kategorie: { id: ID, name: 'Beispiel', art: 'geraet', praefix: 'BSP', maxAlterJahre: null, pruefungGeraetewart: false, pruefarten: [pruefart] },
    artikel: {
      id: ID, kategorieId: ID, nummer: 'BSP-001', bezeichnung: 'Beispiel-Strahlrohr', barcode: '', weitereBarcodes: [], barcodeMoeglich: true, sperre: null,
      hersteller: '', seriennummer: '', baujahr: null, laenge: null, standortId: ID, fach: 'G3', status: 'einsatzbereit', pflegeOffen: null, bemerkung: '', ausmusternAm: null,
      ausgabe: null, startPruefungen: {}, eigenePruefarten: [], fristen: {}, art: 'geraet', kennung: '', faelligkeiten: [], ausmustern: null, offeneMaengel: 0, statusNachMangel: 'einsatzbereit',
    },
  };
}

/** Nur hier drin gibt es das ausgedachte Gerät, und Speichern tut nichts. */
function Uebung({ children }: { children: ReactNode }) {
  const app = useApp();
  const { artikel, kategorie } = ausgedacht();
  const stand = {
    ...app.stand, artikel: [artikel], kategorien: [...app.stand.kategorien, kategorie],
    standorte: [...app.stand.standorte, { id: ID, name: 'LF 20', art: 'fahrzeug' as const, info: '', kennzeichen: '' }],
  };
  return <Kontext.Provider value={{ ...app, stand, sende: async () => {}, tue: async () => false }}>{children}</Kontext.Provider>;
}

/** `bis`: wie weit es schon ausgefüllt ist. `spaet`: Die Prüfung ist schon länger her. */
export function PruefBeispiel({ bis = 'leer', spaet }: { bis?: 'leer' | 'punkte' | 'ergebnis'; spaet?: boolean }) {
  const { stand } = useApp();
  return (
    <Uebung>
      <PruefFormular artikel={[ausgedacht().artikel]} beispiel={{ punkte: bis !== 'leer', bestanden: bis === 'ergebnis', pruefer: 'Alex Beispiel', datum: spaet ? plusTage(stand.heute, -30) : stand.heute }} />
    </Uebung>
  );
}

export function StornoBeispiel() {
  const { stand, sitzung } = useApp();
  const { kategorie: { pruefarten: [p] } } = ausgedacht();
  const pruefung: Pruefung = {
    id: ID, artikelId: ID, pruefartId: ID, pruefart: p.name, datum: stand.heute, bestanden: true, pruefer: sitzung.benutzer, druck: null, bemerkung: '', checkliste: [], prueferKonto: '', prueferFirma: '',
    grundlage: '', eingetragenAm: null, eingetragenVon: null, nachtragGrund: '', storniert: null, fassungen: [], befaehigung: null, bestaetigt: null, berichte: [],
  };
  return <Uebung><StornoFormular pruefung={pruefung} /></Uebung>;
}
