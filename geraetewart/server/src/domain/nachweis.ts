import type { Artikel, Daten, Fassung, Konto, Mangel, Pruefung } from '../typen';
import { berichtFehlt, unbestaetigt } from './befaehigung';
import { STATUS_TEXT } from './bestand';
import { Eingabefehler, datum, id, objekt } from './eingabe';
import { artikelAnsichten, heute } from './fristen';
import { barcodesVon } from './nummern';

/** Stellt zusammen, was in einem Nachweis steht. Gezeichnet wird er in `nachweisPdf.ts`. */

export type Umfang = { art: 'alles' } | { art: 'kategorie' | 'artikel'; id: number };
/** `von` null = seit Beginn. */
export interface Auftrag { umfang: Umfang; von: string | null; bis: string }

export function pruefeAuftrag(eingabe: unknown, stichtag: string): Auftrag {
  const roh = objekt(eingabe);
  const u = objekt(roh.umfang, 'Umfang');
  if (u.art !== 'alles' && u.art !== 'kategorie' && u.art !== 'artikel') throw new Eingabefehler('Bitte den Umfang wählen.');
  const von = roh.von ? datum(roh.von, 'Von') : null;
  const bis = roh.bis ? datum(roh.bis, 'Bis') : stichtag;
  if (von && von > bis) throw new Eingabefehler('„Von“ liegt nach „Bis“.');
  return { umfang: u.art === 'alles' ? { art: 'alles' } : { art: u.art, id: id(u.id) }, von, bis };
}

export function artikelIm(d: Daten, u: Umfang): Artikel[] {
  const liste = d.artikel.filter(a => u.art === 'alles' || (u.art === 'kategorie' ? a.kategorieId : a.id) === u.id);
  if (u.art === 'artikel' && liste.length === 0) throw new Eingabefehler('Diesen Artikel gibt es nicht (mehr).', 404);
  if (u.art === 'kategorie' && !d.kategorien.some(k => k.id === u.id)) throw new Eingabefehler('Diese Kategorie gibt es nicht (mehr).', 404);
  return liste;
}

export interface NachweisFrist { name: string; letzte: string | null; ohneBericht: boolean; naechste: string | null; ueberfaellig: boolean; ohneFrist: boolean }
export interface NachweisArtikel {
  name: string; nummer: string; kategorie: string; barcodes: string[]; seriennummer: string; hersteller: string; baujahr: number | null;
  standort: string; status: string; fristen: NachweisFrist[];
  pruefungen: (Omit<Pruefung, 'artikelId' | 'pruefartId' | 'prueferKonto' | 'eingetragenVon' | 'storniert' | 'fassungen' | 'bestaetigt' | 'berichte'> & {
    eingetragenVon: string | null; storniert: { am: string; von: string; grund: string } | null; bestaetigtAm: string | null; bestaetigungFehlt: boolean;
    berichte: { foto: boolean; name: string; summe: string; entfernt: string | null }[]; berichtFehlt: boolean; fassungen: NachweisFassung[] })[];
  maengel: (Pick<Mangel, 'id' | 'gemeldetAm' | 'gemeldetVon' | 'beschreibung' | 'behobenAm' | 'behobenVon' | 'massnahme' | 'eingetragenAm'> & {
    eingetragenVon: string | null; behobenEingetragenVon: string | null; bilder: number; fassungen: NachweisFassung[] })[];
}
type NachweisFassung = Omit<Fassung, 'von'> & { von: string };

export interface Protokollstand { eintraege: number; nr: number; hash: string; seit: string | null; fehler: string | null }
export interface Nachweis {
  erstelltAm: string; erstelltVon: string; feuerwehr: string; umfang: string; von: string | null; bis: string;
  protokoll: Protokollstand; rechtesystem: boolean;
  /** false: Im Programm ist für niemanden eine Befähigung hinterlegt. */
  befaehigungen: boolean;
  zahlen: { artikel: number; pruefungen: number; bestanden: number; nichtBestanden: number; storniert: number; berichtigt: number; nachgetragen: number; ohneEintragender: number; ohneBefaehigung: number; unbestaetigt: number; berichtFehlt: number; maengel: number; maengelOffen: number; ueberfaellig: number };
  artikel: NachweisArtikel[];
}

const nameVon = (k: Konto | null): string | null => k && k.name;
const fassungen = (f: Fassung[]): NachweisFassung[] => f.map(x => ({ ...x, von: x.von.name }));

export function stelleZusammen(d: Daten, { umfang, von, bis }: Auftrag, mehr: Pick<Nachweis, 'erstelltAm' | 'erstelltVon' | 'feuerwehr' | 'protokoll'>): Nachweis {
  const tag = (zeit: string | null) => (zeit === null ? '' : zeit.length === 10 ? zeit : heute(new Date(zeit)));
  const drin = (...zeiten: (string | null)[]) => zeiten.some(z => { const t = tag(z); return t !== '' && (von === null || t >= von) && t <= bis; });
  const kategorien = new Map(d.kategorien.map(k => [k.id, k]));
  const standorte = new Map(d.standorte.map(s => [s.id, s.name]));
  const gewollt = new Set(artikelIm(d, umfang).map(a => a.id));
  const nach = <T extends { artikelId: number }>(liste: T[]) => {
    const m = new Map<number, T[]>();
    for (const x of liste) {
      if (!gewollt.has(x.artikelId)) continue;
      const bisher = m.get(x.artikelId);
      if (bisher) bisher.push(x);
      else m.set(x.artikelId, [x]);
    }
    return m;
  };
  // Auch, was im Zeitraum nur nachgetragen, berichtigt oder storniert wurde: Sonst fehlte es in jedem Monatsnachweis.
  const pruefungen = nach(d.pruefungen.filter(p => drin(p.datum, p.eingetragenAm, p.storniert?.am ?? null, ...p.fassungen.map(f => f.bis))));
  const mitBericht = new Set(d.pruefungen.filter(p => p.bestanden && !p.storniert).map(p => `${p.artikelId}|${p.pruefartId}|${p.datum}`));
  // Alles, was im Zeitraum irgendwann offen war.
  const maengel = nach(d.maengel.filter(m => (m.gemeldetAm <= bis && (m.behobenAm === null || von === null || m.behobenAm >= von)) || drin(m.eingetragenAm, ...m.fassungen.map(f => f.bis))));

  const artikel = artikelAnsichten(d, heute(new Date(mehr.erstelltAm))).filter(a => gewollt.has(a.id))
    // Ausgemusterte ohne Eintrag im Zeitraum sagen nichts aus. Ausdrücklich verlangt, kommen sie trotzdem hinein.
    .filter(a => umfang.art === 'artikel' || a.status !== 'ausgemustert' || pruefungen.has(a.id) || maengel.has(a.id))
    .map((a): NachweisArtikel => ({
      name: a.bezeichnung, nummer: a.nummer, kategorie: kategorien.get(a.kategorieId)!.name, barcodes: barcodesVon(a), seriennummer: a.seriennummer,
      hersteller: a.hersteller, baujahr: a.baujahr, standort: [a.standortId === null ? '' : standorte.get(a.standortId) ?? '', a.fach].filter(Boolean).join(' · '), status: STATUS_TEXT[a.status],
      fristen: a.status === 'ausgemustert' ? [] : a.faelligkeiten.map(f => ({
        name: f.name, letzte: f.letzte, ohneBericht: f.letzte !== null && !mitBericht.has(`${a.id}|${f.pruefartId}|${f.letzte}`),
        naechste: f.naechste, ueberfaellig: f.dringlichkeit === 'ueberfaellig', ohneFrist: f.intervallMonate === 0 && f.naechste === null,
      })),
      pruefungen: (pruefungen.get(a.id) ?? []).sort((x, y) => x.datum.localeCompare(y.datum) || x.id - y.id).map(p => ({
        id: p.id, datum: p.datum, pruefart: p.pruefart, bestanden: p.bestanden, pruefer: p.pruefer, prueferFirma: p.prueferFirma, druck: p.druck, bemerkung: p.bemerkung,
        checkliste: p.checkliste, grundlage: p.grundlage, eingetragenAm: p.eingetragenAm, eingetragenVon: nameVon(p.eingetragenVon), nachtragGrund: p.nachtragGrund,
        storniert: p.storniert && { ...p.storniert, von: p.storniert.von.name }, fassungen: fassungen(p.fassungen),
        befaehigung: p.befaehigung, bestaetigtAm: p.bestaetigt?.am ?? null, bestaetigungFehlt: unbestaetigt(p), berichtFehlt: berichtFehlt(p),
        berichte: p.berichte.map(b => ({ foto: b.foto === true, name: b.name, summe: b.summe, entfernt: b.entfernt?.grund ?? null })),
      })),
      maengel: (maengel.get(a.id) ?? []).sort((x, y) => x.gemeldetAm.localeCompare(y.gemeldetAm) || x.id - y.id).map(m => ({
        id: m.id, gemeldetAm: m.gemeldetAm, gemeldetVon: m.gemeldetVon, beschreibung: m.beschreibung, behobenAm: m.behobenAm, behobenVon: m.behobenVon, massnahme: m.massnahme,
        eingetragenAm: m.eingetragenAm, eingetragenVon: nameVon(m.eingetragenVon), behobenEingetragenVon: nameVon(m.behobenEingetragenVon), bilder: m.bilder.length, fassungen: fassungen(m.fassungen),
      })),
    }))
    .sort((a, b) => a.kategorie.localeCompare(b.kategorie, 'de') || a.name.localeCompare(b.name, 'de') || a.nummer.localeCompare(b.nummer, 'de', { numeric: true }));

  const alleP = artikel.flatMap(a => a.pruefungen);
  const gueltig = alleP.filter(p => !p.storniert);
  const alleM = artikel.flatMap(a => a.maengel);
  return {
    ...mehr, von, bis, rechtesystem: d.rechte.aktiv, befaehigungen: d.rechte.befaehigungen.length > 0, artikel,
    umfang: umfang.art === 'alles' ? 'Alle Geräte' : umfang.art === 'kategorie' ? `Kategorie ${kategorien.get(umfang.id)!.name}` : `${artikel[0].name} (Nr. ${artikel[0].nummer})`,
    zahlen: {
      artikel: artikel.length, pruefungen: alleP.length, bestanden: gueltig.filter(p => p.bestanden).length, nichtBestanden: gueltig.filter(p => !p.bestanden).length,
      storniert: alleP.length - gueltig.length, berichtigt: alleP.filter(p => p.fassungen.length > 0).length, nachgetragen: alleP.filter(p => p.nachtragGrund).length,
      ohneEintragender: alleP.filter(p => p.eingetragenAm === null).length,
      ohneBefaehigung: gueltig.filter(p => p.befaehigung?.art === 'fehlt' || p.befaehigung?.art === 'ungueltig').length, unbestaetigt: gueltig.filter(p => p.bestaetigungFehlt).length,
      berichtFehlt: gueltig.filter(p => p.berichtFehlt).length, maengel: alleM.length, maengelOffen: alleM.filter(m => m.behobenAm === null).length,
      ueberfaellig: artikel.filter(a => a.fristen.some(f => f.ueberfaellig)).length,
    },
  };
}
