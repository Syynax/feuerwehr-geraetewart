import type { Artikel, Daten, Fassung, Konto, Stand } from '../typen';
import { artikelAnsichten, kennzahlen } from './fristen';
import { wartetAuf } from './befaehigung';
import { stufe, type Bereich, type Ich } from './rechte';

/** Welche Stufe jemand bei einem bestimmten Artikel hat. Unbekannte Artikel: keine. */
export function stufeBei(d: Daten, ich: Ich, bereich: Bereich, a: Pick<Artikel, 'kategorieId'> | undefined): number {
  const k = a && d.kategorien.find(x => x.id === a.kategorieId);
  return k ? stufe(ich, bereich, k) : 0;
}

/** Der Name genügt zum Lesen. Das Konto dahinter geht nur Administratoren etwas an, im Protokoll. */
const ohneKonto = <T extends Konto | null>(k: T): T => (k && { konto: '', name: k.name }) as T;
const fassungen = (x: { fassungen: Fassung[] }): Fassung[] => x.fassungen.map(f => ({ ...f, von: ohneKonto(f.von) }));

/** Alles für die Oberfläche – aber nur, was diese Person sehen darf. */
export function sichtbarerStand(d: Daten, ich: Ich, schluessel: string, stichtag: string): Omit<Stand, 'sharepoint' | 'rechteAktiv' | 'protokollWarnung' | 'aufbewahrungFaellig'> {
  const hat = (b: Bereich, n: number) => stufe(ich, b) >= n;
  const stufen = new Map(d.kategorien.map(k => [k.id, (b: Bereich) => stufe(ich, b, k)]));
  const bei = (a: Artikel, b: Bereich) => stufen.get(a.kategorieId)!(b);

  const artikel = artikelAnsichten(d, stichtag).filter(a => bei(a, 'bestand') >= 1).map(a => {
    const fristen = bei(a, 'pruefungen') >= 1;
    return {
      ...a,
      // Der Grund beschreibt oft den Unfall.
      sperre: a.sperre && { am: a.sperre.am, von: ohneKonto(a.sperre.von), grund: bei(a, 'bestand') >= 3 ? a.sperre.grund : '' },
      ausgabe: a.ausgabe && bei(a, 'ausgabe') < 1 ? { an: '', seit: a.ausgabe.seit, rueckgabeBis: null } : a.ausgabe,
      faelligkeiten: fristen ? a.faelligkeiten : [],
      ausmustern: fristen ? a.ausmustern : null,
      // Wer den Artikel bearbeiten darf, braucht sie im Formular – sonst gingen sie beim Speichern verloren.
      ...(!fristen && bei(a, 'bestand') < 3 && { startPruefungen: {}, eigenePruefarten: [], fristen: {} }),
      offeneMaengel: bei(a, 'maengel') >= 1 ? a.offeneMaengel : 0,
    };
  });
  const bis = (b: Bereich, n: number) => new Set(artikel.filter(a => bei(a, b) >= n).map(a => a.id));
  const mitPruefbuch = bis('pruefungen', 2);
  const mitMaengeln = bis('maengel', 1);
  const mitAusgeblendeten = bis('maengel', 3);
  const mitPflege = bis('pflege', 1);
  const material = hat('material', 1) ? d.material.map(m => (hat('material', 3) ? m : { ...m, buchungen: [] })) : [];
  const reservierungen = hat('kalender', 1)
    ? d.reservierungen.map(({ angelegtVon, ...r }) => ({ ...r, eigene: angelegtVon !== '' && angelegtVon === schluessel })) : [];
  // Zum Umlagern und Einlagern braucht man alle Plätze zur Auswahl, sonst nur die Namen zu dem, was man sieht.
  const allePlaetze = hat('standorte', 1) || hat('bestand', 2) || hat('pflege', 3) || hat('material', 3) || hat('kalender', 2);
  const plaetze = new Set([...artikel, ...material, ...reservierungen].map(x => x.standortId));

  return {
    ich,
    heute: stichtag,
    nummernZeigen: d.nummernZeigen,
    ausgabeZeigen: d.ausgabeZeigen,
    kategorien: d.kategorien.filter(k => hat('einstellungen', 1) || stufe(ich, 'bestand', k) >= 1),
    standorte: d.standorte.filter(s => allePlaetze || plaetze.has(s.id)),
    artikel,
    maengel: d.maengel.filter(m => mitMaengeln.has(m.artikelId)).map(m => ({
      ...m, eingetragenVon: ohneKonto(m.eingetragenVon), behobenEingetragenVon: ohneKonto(m.behobenEingetragenVon), fassungen: fassungen(m),
      ausgeblendet: mitAusgeblendeten.has(m.artikelId) ? m.ausgeblendet.map(b => ({ ...b, von: ohneKonto(b.von) })) : [],
    })),
    pruefungen: d.pruefungen.filter(p => mitPruefbuch.has(p.artikelId)).map(p => ({
      ...p, prueferKonto: '', eingetragenVon: ohneKonto(p.eingetragenVon), fassungen: fassungen(p),
      storniert: p.storniert && { ...p.storniert, von: ohneKonto(p.storniert.von) },
      bestaetigt: p.bestaetigt && { ...p.bestaetigt, von: ohneKonto(p.bestaetigt.von) },
      berichte: p.berichte.map(b => ({ ...b, von: ohneKonto(b.von), entfernt: b.entfernt && { ...b.entfernt, von: ohneKonto(b.entfernt.von) } })),
    })),
    befaehigungen: d.rechte.befaehigungen.length > 0,
    zuBestaetigen: d.pruefungen.filter(p => mitPruefbuch.has(p.artikelId) && wartetAuf(p, schluessel)).map(p => p.id),
    material,
    reservierungen,
    gruppen: hat('einstellungen', 1) ? d.gruppen : [],
    benachrichtigungen: hat('einstellungen', 1) ? d.benachrichtigungen : [],
    kennzahlen: {
      ...kennzahlen(artikel, material, stichtag),
      schlaeucheInPflege: artikel.filter(a => mitPflege.has(a.id) && (a.status === 'schmutzig' || a.status === 'trocknet')).length,
    },
  };
}
