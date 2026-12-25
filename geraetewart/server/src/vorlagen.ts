import type { ArtikelArt, Daten } from './typen';
import {
  behebeMangel, bucheMaterial, gebeAus, legeArtikelAn, legeSerieAn, meldeMangel, pruefe, reserviere, schlauchpflege,
  prueftGeraetewart, speichereMaterial, speichereStandort, uebernimmGrundlage,
} from './domain/bestand';
import { heute, plusTage } from './domain/fristen';
import { AUFBEWAHRUNG } from './domain/aufbewahrung';
import { OHNE_RECHTE } from './domain/rollen';

/**
 * Startausstattung an Kategorien. Die Abstände orientieren sich am DGUV
 * Grundsatz 305-002, sind aber nur ein Vorschlag: massgeblich sind dessen
 * aktuelle Fassung, die Herstellerangaben und die Regeln des Landes. Jede Wehr
 * kann sie unter "Einstellungen" anpassen.
 *
 * Abstand 0 heisst "ohne feste Frist" – bei Druckschläuchen gehört die Prüfung
 * zu jeder Wäsche.
 */
type Pruefvorlage = [name: string, monate: number, checkliste?: string[]];
const VORLAGEN: [name: string, art: ArtikelArt, praefix: string, maxAlter: number | null, pruefungen: Pruefvorlage[]][] = [
  ['B-Druckschlauch', 'schlauch', 'B', null, [['Druckprüfung', 0]]],
  ['C-Druckschlauch', 'schlauch', 'C', null, [['Druckprüfung', 0]]],
  ['D-Druckschlauch', 'schlauch', 'D', null, [['Druckprüfung', 0]]],
  ['A-Saugschlauch', 'schlauch', 'A', null, [['Sicht-, Druck- und Saugprüfung', 12]]],
  ['Strahlrohr / Armatur', 'geraet', 'ARM', null, [['Sicht- und Funktionsprüfung', 12]]],
  ['Tragbare Leiter', 'geraet', 'LEI', null, [['Sicht-, Funktions- und Belastungsprüfung', 12, [
    'Holme und Sprossen ohne Risse, Verformung oder Splitter', 'Beschläge, Bolzen und Verriegelungen fest und gängig',
    'Seile und Rollen in Ordnung', 'Belastungsprobe ohne bleibende Verformung', 'Kennzeichnung lesbar',
  ]]]],
  ['Feuerwehrleine', 'geraet', 'FL', 20, [['Sicht- und Belastungsprüfung', 12]]],
  ['Haltegurt', 'geraet', 'HG', null, [['Sichtprüfung', 12]]],
  ['Pressluftatmer', 'geraet', 'PA', null, [['Sicht-, Dicht- und Funktionsprüfung', 6]]],
  ['Atemschutzmaske', 'geraet', 'MA', null, [['Sicht-, Dicht- und Funktionsprüfung', 6]]],
  ['Hydraulisches Rettungsgerät', 'geraet', 'HYD', null, [['Sicht- und Funktionsprüfung', 12], ['Funktions- und Belastungsprüfung', 36]]],
  ['Hebekissen', 'geraet', 'HK', null, [['Sicht- und Funktionsprüfung', 12], ['Prüfung alle 5 Jahre', 60]]],
  ['Motorsäge', 'geraet', 'MS', null, [['Sicht- und Funktionsprüfung', 12, [
    'Kettenbremse löst aus und lässt sich lösen', 'Kette scharf, richtig gespannt, Kettenfang vorhanden',
    'Gehäuse, Griffe und Dämpfer unbeschädigt', 'Gashebelsperre und Stopp-Schalter funktionieren', 'Probelauf in Ordnung',
  ]]]],
  ['Tragkraftspritze / Pumpe', 'geraet', 'TS', null, [['Sicht- und Funktionsprüfung', 12]]],
  ['Stromerzeuger / Elektrogerät', 'geraet', 'EL', null, [['Elektrische Prüfung', 12]]],
  ['Feuerlöscher', 'geraet', 'FLO', null, [['Wartung', 24]]],
  ['Funkgerät', 'geraet', 'FUG', null, []],
  ['Fahrzeug', 'geraet', 'FZ', null, [['Hauptuntersuchung', 12], ['UVV-Prüfung', 12]]],
  ['Sonstiges', 'geraet', 'G', null, []],
];

export function leererBestand(): Daten {
  const d: Daten = {
    version: 1, naechsteId: 1, kategorien: [], standorte: [], artikel: [], pruefungen: [], maengel: [],
    material: [], reservierungen: [], verlauf: [], gruppen: [], benachrichtigungen: [], nummernZeigen: false, ausgabeZeigen: true, rechte: OHNE_RECHTE(), aufbewahrung: AUFBEWAHRUNG(),
  };
  for (const [name, art, praefix, maxAlterJahre, pruefungen] of VORLAGEN) {
    d.kategorien.push({
      id: d.naechsteId++, name, art, praefix, maxAlterJahre, pruefungGeraetewart: prueftGeraetewart(name, art),
      pruefarten: pruefungen.map(([n, intervallMonate, checkliste = []]) => ({ id: d.naechsteId++, name: n, intervallMonate, checkliste, grundlage: uebernimmGrundlage(n) })),
    });
  }
  d.standorte.push({ id: d.naechsteId++, name: 'Schlauchlager', art: 'lager', info: '', kennzeichen: '' });
  return d;
}

/** Erfundener Bestand zum Ausprobieren. */
export function beispielBestand(): Daten {
  const d = leererBestand();
  const wer = 'Beispiel';
  const vor = (tage: number) => plusTage(heute(), -tage);
  const kat = (name: string) => d.kategorien.find(k => k.name === name)!;
  const start = (name: string, ...tage: number[]) =>
    Object.fromEntries(kat(name).pruefarten.slice(0, tage.length).map((p, i) => [p.id, vor(tage[i])]));

  const lager = d.standorte[0].id;
  const hlf = speichereStandort(d, null, { name: 'HLF 20', art: 'fahrzeug', info: 'Florian Musterdorf 40/1', kennzeichen: 'MU-FW 401' }).id;
  const lf = speichereStandort(d, null, { name: 'LF 10', art: 'fahrzeug', info: 'Florian Musterdorf 43/1', kennzeichen: 'MU-FW 431' }).id;
  const mtw = speichereStandort(d, null, { name: 'MTW', art: 'fahrzeug', info: 'Florian Musterdorf 14/1', kennzeichen: 'MU-FW 141' }).id;
  const werkstatt = speichereStandort(d, null, { name: 'Gerätewerkstatt', art: 'lager' }).id;

  const serie = (name: string, von: number, anzahl: number, laenge: number, standortId: number, fach: string, baujahr: number) =>
    legeSerieAn(d, {
      kategorieId: kat(name).id, praefix: kat(name).praefix, von, anzahl, laenge, standortId, fach, baujahr, hersteller: 'Muster Schlauch',
    }, wer).map(a => a.id);
  serie('B-Druckschlauch', 1, 8, 20, hlf, 'G4', 2019);
  serie('B-Druckschlauch', 9, 6, 20, lf, 'G4', 2016);
  const c1 = serie('C-Druckschlauch', 1, 12, 15, hlf, 'G2', 2021);
  const c2 = serie('C-Druckschlauch', 13, 8, 15, lf, 'G2', 2018);
  serie('C-Druckschlauch', 21, 6, 15, lager, 'Regal 1', 2023);
  serie('D-Druckschlauch', 1, 4, 5, lf, 'G2', 2020);

  schlauchpflege(d, { schritt: 'schmutzig', ids: [...c1.slice(0, 5), ...c2.slice(0, 4)] }, wer);
  schlauchpflege(d, { schritt: 'gewaschen', ids: c2.slice(0, 4), durchgefallen: [c2[3]], datum: vor(1), druck: 12, pruefer: 'M. Muster' }, wer);

  const geraet = (name: string, nummer: string, bezeichnung: string, standortId: number, fach: string, tage: number[], mehr = {}) =>
    legeArtikelAn(d, { kategorieId: kat(name).id, nummer, bezeichnung, standortId, fach, startPruefungen: start(name, ...tage), ...mehr }, wer).id;
  geraet('A-Saugschlauch', 'A-001', 'A-Saugschlauch', lf, 'Dach', [200], { laenge: 1.6 });
  geraet('A-Saugschlauch', 'A-002', 'A-Saugschlauch', lf, 'Dach', [390], { laenge: 1.6 });
  geraet('Tragbare Leiter', 'LEI-001', 'Steckleiter 4-teilig', hlf, 'Dach', [352]);
  geraet('Tragbare Leiter', 'LEI-002', 'Schiebleiter 3-teilig', hlf, 'Dach', [120]);
  geraet('Hydraulisches Rettungsgerät', 'HYD-001', 'Hydraulikaggregat', hlf, 'G1', [100, 800]);
  geraet('Hydraulisches Rettungsgerät', 'HYD-002', 'Rettungsschere', hlf, 'G1', [100, 1090], { baujahr: 2017 });
  const spreizer = geraet('Hydraulisches Rettungsgerät', 'HYD-003', 'Spreizer', hlf, 'G1', [100, 800], { baujahr: 2017 });
  geraet('Hebekissen', 'HK-001', 'Hebekissensatz', hlf, 'G1', [300, 900]);
  const saege = geraet('Motorsäge', 'MS-001', 'Motorsäge 50 cm', lf, 'G5', [60]);
  geraet('Stromerzeuger / Elektrogerät', 'EL-001', 'Stromerzeuger 13 kVA', hlf, 'G3', [340]);
  geraet('Stromerzeuger / Elektrogerät', 'EL-002', 'Tauchpumpe TP 4/1', lf, 'G5', [30]);
  for (let i = 1; i <= 4; i++) geraet('Pressluftatmer', `PA-00${i}`, 'Pressluftatmer', hlf, 'Mannschaftsraum', [i === 4 ? 190 : 90]);
  geraet('Feuerwehrleine', 'FL-001', 'Feuerwehrleine 30 m', hlf, 'Mannschaftsraum', [160], { baujahr: new Date().getFullYear() - 8 });
  geraet('Feuerwehrleine', 'FL-002', 'Feuerwehrleine 30 m', lf, 'Mannschaftsraum', [160], { baujahr: new Date().getFullYear() - 21 });
  geraet('Feuerlöscher', 'FLO-001', 'Pulverlöscher 6 kg', mtw, '', [400]);
  geraet('Fahrzeug', 'FZ-001', 'HLF 20', hlf, '', [345, 200]);
  geraet('Sonstiges', 'G-001', 'Schlauchwaschanlage', werkstatt, '', []);

  meldeMangel(d, { artikelId: spreizer, beschreibung: 'Spitze links verbogen, Ersatzteil bestellt', gemeldetVon: 'A. Beispiel' }, wer);
  const m = meldeMangel(d, { artikelId: saege, beschreibung: 'Kette stumpf', gemeldetVon: 'A. Beispiel' }, wer);
  behebeMangel(d, m.id, { massnahme: 'Kette getauscht', behobenVon: 'M. Muster' }, wer);
  pruefe(d, {
    auftraege: kat('Motorsäge').pruefarten.map(p => ({ artikelId: saege, pruefartId: p.id })), datum: vor(2), bestanden: true, pruefer: 'M. Muster',
    checklisten: Object.fromEntries(kat('Motorsäge').pruefarten.map(p => [p.id, p.checkliste.map(() => true)])),
  }, wer);

  const funk = geraet('Funkgerät', 'FUG-001', 'Handfunkgerät HRT', mtw, '', []);
  geraet('Funkgerät', 'FUG-002', 'Handfunkgerät HRT', mtw, '', []);
  gebeAus(d, { ids: [funk], an: 'A. Beispiel', rueckgabeBis: plusTage(heute(), 5) }, wer);

  const oel = speichereMaterial(d, null, { name: 'Ölbindemittel', einheit: 'Sack', bestand: 12, mindestbestand: 8, standortId: lager });
  bucheMaterial(d, oel.id, { menge: -6, grund: 'Ölspur Hauptstraße' }, wer);
  speichereMaterial(d, null, { name: 'Schaummittel', einheit: 'Kanister', bestand: 6, mindestbestand: 4, standortId: lager });
  speichereMaterial(d, null, { name: 'Einweghandschuhe', einheit: 'Packung', bestand: 9, mindestbestand: 5, standortId: werkstatt });
  reserviere(d, { standortId: mtw, von: `${plusTage(heute(), 3)}T17:30`, bis: `${plusTage(heute(), 3)}T21:00`, zweck: 'Jugendfeuerwehr' }, 'A. Beispiel');
  return d;
}
