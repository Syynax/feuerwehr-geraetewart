import type { Artikel, Daten } from '../typen';
import { BEREICHE, type Bereich } from './rechte';

/**
 * Was hat eine Aktion geändert? Verglichen wird der ganze Bestand vorher und nachher. So kann kein Endpunkt einen Eintrag
 * im Protokoll vergessen, und auch Folgen erscheinen, die niemand ausdrücklich ausgelöst hat.
 */

export interface Feldaenderung { feld: string; alt: unknown; neu: unknown }
export interface Aenderung {
  art: string;
  id: number | string | null;
  /** Zu welchem Artikel es gehört. */
  artikelId: number | null;
  /** Name zu diesem Zeitpunkt, damit der Eintrag auch nach dem Löschen lesbar bleibt. */
  bezeichnung: string;
  felder: Feldaenderung[];
}

export const NAMEN: Record<string, string> = {
  kategorieId: 'Kategorie', nummer: 'Nummer', bezeichnung: 'Name', barcode: 'Barcode', weitereBarcodes: 'Weitere Barcodes',
  barcodeMoeglich: 'Kann einen Barcode haben', hersteller: 'Hersteller', seriennummer: 'Seriennummer', baujahr: 'Baujahr', laenge: 'Länge',
  standortId: 'Standort', fach: 'Fach', status: 'Status', pflegeOffen: 'Pflege offen', bemerkung: 'Bemerkung', ausmusternAm: 'Ausmustern am',
  ausgabe: 'Ausgegeben', startPruefungen: 'Zuletzt geprüft', eigenePruefarten: 'Eigene Prüfungen', fristen: 'Abweichende Fristen',
  name: 'Name', art: 'Art', praefix: 'Nummernkürzel', maxAlterJahre: 'Höchstalter', pruefungGeraetewart: 'Prüft der Gerätewart', pruefarten: 'Prüfungen',
  info: 'Zusatz', kennzeichen: 'Kennzeichen', artikelId: 'Artikel', pruefart: 'Prüfung', pruefartId: 'Prüfart-Nr.', datum: 'Datum', bestanden: 'Bestanden', pruefer: 'Prüfer',
  druck: 'Prüfdruck', checkliste: 'Checkliste', beschreibung: 'Beschreibung', gemeldetVon: 'Gemeldet von', gemeldetAm: 'Gemeldet am',
  behobenAm: 'Behoben am', behobenVon: 'Behoben von', massnahme: 'Maßnahme', bilder: 'Bilder', pruefungId: 'Aus Prüfung Nr.',
  einheit: 'Einheit', bestand: 'Bestand', mindestbestand: 'Mindestbestand', buchung: 'Buchung', von: 'Von', bis: 'Bis', zweck: 'Zweck', wer: 'Wer',
  angelegtVon: 'Konto', dienste: 'Geräte', gruppenIds: 'Gruppen', dienst: 'Gerät', weitereDienste: 'Weitere Geräte', aktiv: 'Eingeschaltet', wochentage: 'Wochentage',
  uhrzeit: 'Uhrzeit', themen: 'Themen', vorlaufTage: 'Vorlauf in Tagen', mangelSofort: 'Mängel sofort', uploadFehler: 'Fehler beim Hochladen',
  fuer: 'Gilt für', stufen: 'Rechte', admin: 'Administrator', rollenIds: 'Rollen', ohneRolle: 'Ohne eigene Rolle gilt',
  an: 'An', seit: 'Seit', rueckgabeBis: 'Rückgabe bis', entfaellt: 'Entfällt', intervallMonate: 'Abstand in Monaten', punkt: 'Punkt', ok: 'In Ordnung', menge: 'Menge', grund: 'Grund', zeit: 'Zeit', text: 'Text',
  prueferKonto: 'Konto des Prüfers', prueferFirma: 'Firma des Prüfers', grundlage: 'Prüfgrundlage', eingetragenAm: 'Eingetragen am', eingetragenVon: 'Eingetragen von', nachtragGrund: 'Nachgetragen, weil',
  storniert: 'Storniert', fassungen: 'Frühere Fassungen', bildSummen: 'Prüfsummen der Bilder', ausgeblendet: 'Ausgeblendete Bilder', behobenEingetragenVon: 'Behebung eingetragen von', am: 'Am', konto: 'Konto', bild: 'Bild', entfernt: 'Entfernt', alt: 'Davor',
  befaehigung: 'Befähigung am Prüftag', bestaetigt: 'Vom Prüfer bestätigt', berichte: 'Prüfberichte und Bilder', foto: 'Bild', datei: 'Datei', summe: 'Prüfsumme',
  qualifikation: 'Qualifikation', beauftragtVon: 'Beauftragt durch', urkunde: 'Urkunde liegt vor',
  sperre: 'Nach Unfall gesperrt', nachweiseJahre: 'Jahre für Nachweise', ausgabenJahre: 'Jahre für Ausgaben', sonstigesJahre: 'Jahre für das Übrige',
  nummernZeigen: 'Nummern anzeigen', ausgabeZeigen: 'Ausgeben anzeigen',
};

type Eintrag = Record<string, unknown>;

const artikelText = (a: Pick<Artikel, 'bezeichnung' | 'nummer'> | undefined): string => (a ? `${a.bezeichnung} (${a.nummer})` : 'Unbekannter Artikel');

/** Verweise als Name: Die Nummer allein sagt niemandem mehr etwas, wenn das Ziel gelöscht ist. */
function lesbar(d: Daten, feld: string, wert: unknown): unknown {
  if (wert === null || wert === undefined || wert === '') return null;
  const name = (menge: { id: number; name: string }[]) => menge.find(x => x.id === wert)?.name ?? `Nr. ${String(wert)}`;
  if (feld === 'kategorieId') return name(d.kategorien);
  if (feld === 'standortId') return name(d.standorte);
  if (feld === 'ohneRolle') return name(d.rechte.rollen);
  if (feld === 'artikelId') return artikelText(d.artikel.find(a => a.id === wert));
  if (feld === 'rollenIds') return (wert as number[]).map(r => d.rechte.rollen.find(x => x.id === r)?.name ?? `Nr. ${r}`);
  if (feld === 'gruppenIds') return (wert as number[]).map(g => d.gruppen.find(x => x.id === g)?.name ?? `Nr. ${g}`);
  if (feld === 'startPruefungen' || feld === 'fristen') {
    const arten = new Map([...d.kategorien.flatMap(k => k.pruefarten), ...d.artikel.flatMap(a => a.eigenePruefarten)].map(p => [String(p.id), p.name]));
    const paare = Object.entries(wert).map(([k, v]) => [arten.get(k) ?? `Prüfart Nr. ${k}`, v]);
    return paare.length > 0 ? Object.fromEntries(paare) : null;
  }
  if (feld === 'stufen') return Object.fromEntries(Object.entries(wert as Record<Bereich, number>).map(([b, n]) => [BEREICHE[b as Bereich].name, BEREICHE[b as Bereich].stufen[n]]));
  if ((Array.isArray(wert) && wert.length === 0) || (typeof wert === 'object' && Object.keys(wert).length === 0)) return null;
  return wert;
}

function felder(vorher: Daten, nachher: Daten, alt: Eintrag | undefined, neu: Eintrag | undefined, ohne: string[]): Feldaenderung[] {
  const alle = [...new Set([...Object.keys(alt ?? {}), ...Object.keys(neu ?? {})])].filter(f => f !== 'id' && !ohne.includes(f));
  return alle.flatMap(f => {
    if (JSON.stringify(alt?.[f]) === JSON.stringify(neu?.[f])) return [];
    const [a, n] = [lesbar(vorher, f, alt?.[f]), lesbar(nachher, f, neu?.[f])];
    return a === null && n === null ? [] : [{ feld: NAMEN[f] ?? f, alt: a, neu: n }];
  });
}

interface Sammlung {
  art: string;
  menge: (d: Daten) => object[];
  schluessel?: string;
  name: (d: Daten, x: any) => string;
  artikel?: (x: any) => number;
  /** Technisches, das nichts über den Bestand sagt. */
  ohne?: string[];
}

const SAMMLUNGEN: Sammlung[] = [
  { art: 'Artikel', menge: d => d.artikel, name: (_d, a) => artikelText(a), artikel: a => a.id },
  { art: 'Prüfung', menge: d => d.pruefungen, name: (d, p) => `${p.pruefart}, ${artikelText(d.artikel.find(a => a.id === p.artikelId))}`, artikel: p => p.artikelId, ohne: ['pruefartId'] },
  { art: 'Mangel', menge: d => d.maengel, name: (d, m) => artikelText(d.artikel.find(a => a.id === m.artikelId)), artikel: m => m.artikelId },
  { art: 'Kategorie', menge: d => d.kategorien, name: (_d, k) => k.name },
  { art: 'Standort', menge: d => d.standorte, name: (_d, s) => s.name },
  { art: 'Material', menge: d => d.material, name: (_d, m) => m.name, ohne: ['buchungen'] },
  { art: 'Reservierung', menge: d => d.reservierungen, name: (d, r) => `${d.standorte.find(s => s.id === r.standortId)?.name ?? 'Fahrzeug'}, ${r.zweck}` },
  { art: 'Gruppe', menge: d => d.gruppen, name: (_d, g) => g.name },
  { art: 'Benachrichtigung', menge: d => d.benachrichtigungen, name: (_d, b) => b.name, ohne: ['zuletzt'] },
  { art: 'Rolle', menge: d => d.rechte.rollen, name: (_d, r) => r.name },
  { art: 'Befähigung', menge: d => d.rechte.befaehigungen, name: (_d, b) => `${b.name}, ${b.qualifikation}` },
  { art: 'Person', menge: d => d.rechte.personen, schluessel: 'schluessel', name: (_d, p) => p.name },
];

/** Nicht enthalten: der Verlauf, denn er beschreibt nur, was hier ohnehin steht. */
export function vergleiche(vorher: Daten, nachher: Daten): Aenderung[] {
  const ergebnis: Aenderung[] = [];
  for (const s of SAMMLUNGEN) {
    const k = s.schluessel ?? 'id';
    const alt = new Map((s.menge(vorher) as Eintrag[]).map(x => [x[k], x]));
    const neu = new Map((s.menge(nachher) as Eintrag[]).map(x => [x[k], x]));
    for (const id of new Set([...alt.keys(), ...neu.keys()])) {
      const [a, n] = [alt.get(id), neu.get(id)];
      if (JSON.stringify(a) === JSON.stringify(n)) continue;
      const f = felder(vorher, nachher, a, n, s.ohne ?? []);
      if (s.art === 'Material' && n) {
        const buchungen = (x: Eintrag | undefined) => (x?.buchungen ?? []) as object[];
        const juengste = JSON.stringify(buchungen(a)[0]);
        const bis = buchungen(n).findIndex(b => JSON.stringify(b) === juengste);
        for (const b of buchungen(n).slice(0, bis < 0 ? undefined : bis)) f.push({ feld: NAMEN.buchung, alt: null, neu: b });
      }
      if (f.length === 0) continue;
      const d = n ? nachher : vorher;
      ergebnis.push({ art: s.art, id: id as number | string, artikelId: s.artikel?.(n ?? a) ?? null, bezeichnung: s.name(d, n ?? a), felder: f });
    }
  }
  const einzeln: [string, (d: Daten) => Eintrag][] = [
    ['Anzeige', d => ({ nummernZeigen: d.nummernZeigen, ausgabeZeigen: d.ausgabeZeigen })],
    ['Aufbewahrung', ({ aufbewahrung: { zuletzt, ...jahre } }) => jahre],
    ['Rechtesystem', d => ({ aktiv: d.rechte.aktiv, ohneRolle: d.rechte.ohneRolle })],
  ];
  for (const [bezeichnung, lies] of einzeln) {
    const f = felder(vorher, nachher, lies(vorher), lies(nachher), []);
    if (f.length > 0) ergebnis.push({ art: 'Einstellung', id: null, artikelId: null, bezeichnung, felder: f });
  }
  return ergebnis;
}
