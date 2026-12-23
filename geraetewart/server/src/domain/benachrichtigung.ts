import { THEMEN, type Benachrichtigung, type Daten, type Mangel } from '../typen';
import { Eingabefehler, auswahl, ganzzahl, id, janein, liste, objekt, oderNull, datum, text } from './eingabe';
import { artikelAnsichten, artikelName, heute, nachbestellen, plusTage } from './fristen';

/** Wer wann worüber eine Nachricht aus Home Assistant bekommt – hier nur Regeln und Text, verschickt wird in haNachrichten. */

export const uhrzeit = (jetzt = new Date()): string =>
  `${String(jetzt.getHours()).padStart(2, '0')}:${String(jetzt.getMinutes()).padStart(2, '0')}`;

/** Landet in der Adresse des Aufrufs an Home Assistant, deshalb streng. */
export function dienstName(wert: unknown): string {
  const dienst = text(wert, 'Gerät', { pflicht: true, max: 100 });
  if (!/^[a-z0-9_]+$/.test(dienst)) throw new Eingabefehler('Gerät: ungültiger Name.');
  return dienst;
}

export const geraete = (n: Pick<Benachrichtigung, 'dienst' | 'weitereDienste'>): string[] => [n.dienst, ...n.weitereDienste];

/** Prüft die Angaben ohne ID; auch für Sicherungen benutzt. */
export function benachrichtigungFelder(eingabe: unknown): Omit<Benachrichtigung, 'id'> {
  const roh = objekt(eingabe, 'Benachrichtigung');
  const zeit = text(roh.uhrzeit, 'Uhrzeit', { pflicht: true });
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(zeit)) throw new Eingabefehler('Uhrzeit: gültige Zeit erwartet.');
  const dienst = dienstName(roh.dienst);
  return {
    name: text(roh.name, 'Name', { pflicht: true, max: 60 }),
    dienst,
    // Fehlt bis Version 1.1.2.
    weitereDienste: [...new Set(liste(roh.weitereDienste ?? [], 'Geräte').map(dienstName))].filter(w => w !== dienst),
    aktiv: janein(roh.aktiv, 'Eingeschaltet'),
    wochentage: [...new Set(liste(roh.wochentage, 'Wochentage').map(w => ganzzahl(w, 'Wochentag', 0, 6)))].sort(),
    uhrzeit: zeit,
    themen: [...new Set(liste(roh.themen, 'Themen').map(w => auswahl(w, 'Thema', THEMEN)))],
    vorlaufTage: ganzzahl(roh.vorlaufTage, 'Vorlauf (Tage)', 1, 365),
    mangelSofort: janein(roh.mangelSofort, 'Mangel sofort melden'),
    zuletzt: oderNull(roh.zuletzt, w => datum(w, 'Zuletzt gesendet')),
  };
}

export function speichereBenachrichtigung(d: Daten, nid: number | null, eingabe: unknown, jetzt = new Date()): Benachrichtigung {
  const felder = benachrichtigungFelder(eingabe);
  if (!felder.mangelSofort && (felder.themen.length === 0 || felder.wochentage.length === 0)) {
    throw new Eingabefehler('Bitte mindestens ein Thema und einen Wochentag wählen.');
  }
  // Ist die Uhrzeit heute schon vorbei, geht es erst beim nächsten Mal los.
  felder.zuletzt = felder.uhrzeit <= uhrzeit(jetzt) ? heute(jetzt) : null;
  if (nid !== null) {
    const alt = d.benachrichtigungen.find(n => n.id === nid);
    if (!alt) throw new Eingabefehler('Diese Benachrichtigung gibt es nicht (mehr).', 404);
    return Object.assign(alt, felder);
  }
  const neu: Benachrichtigung = { id: d.naechsteId++, ...felder };
  d.benachrichtigungen.push(neu);
  return neu;
}

export function loescheBenachrichtigung(d: Daten, nid: number): void {
  if (!d.benachrichtigungen.some(n => n.id === id(nid))) throw new Eingabefehler('Diese Benachrichtigung gibt es nicht (mehr).', 404);
  d.benachrichtigungen = d.benachrichtigungen.filter(n => n.id !== nid);
}

export const istDran = (n: Benachrichtigung, jetzt: Date): boolean =>
  n.aktiv && n.themen.length > 0 && n.wochentage.includes(jetzt.getDay()) && n.uhrzeit <= uhrzeit(jetzt) && n.zuletzt !== heute(jetzt);

const HOECHSTENS = 4;
const deutsch = (tag: string) => tag.split('-').reverse().join('.');

function abschnitt(titel: string, zeilen: string[]): string[] {
  if (zeilen.length === 0) return [];
  const rest = zeilen.length - HOECHSTENS;
  return [`${titel}: ${zeilen.length}`, ...zeilen.slice(0, HOECHSTENS).map(z => `• ${z}`), ...(rest > 0 ? [`… und ${rest} weitere`] : [])];
}

/** Text der Nachricht, oder null wenn es nichts zu melden gibt. */
export function bericht(d: Daten, n: Benachrichtigung, stichtag: string): string | null {
  const ansichten = artikelAnsichten(d, stichtag).filter(a => a.status !== 'ausgemustert');
  const bis = plusTage(stichtag, n.vorlaufTage);
  const ueberfaellig: [string, string][] = [];
  const bald: [string, string][] = [];
  for (const a of ansichten) {
    const name = artikelName(a);
    const termine = [
      ...a.faelligkeiten.filter(f => f.naechste !== null || f.dringlichkeit !== 'ok').map(f => ({ was: f.name, am: f.naechste })),
      ...(a.ausmustern ? [{ was: 'Ausmustern', am: a.ausmustern.datum as string | null }] : []),
    ];
    for (const { was, am } of termine) {
      if (am === null) ueberfaellig.push(['', `${name}: ${was}, nie geprüft`]);
      else if (am < stichtag) ueberfaellig.push([am, `${name}: ${was} seit ${deutsch(am)}`]);
      else if (am <= bis) bald.push([am, `${name}: ${was} am ${deutsch(am)}`]);
    }
  }
  const sortiert = (l: [string, string][]) => l.sort((a, b) => a[0].localeCompare(b[0])).map(e => e[1]);
  const nameZu = (aid: number) => artikelName(d.artikel.find(a => a.id === aid)!);

  const teile: Record<Benachrichtigung['themen'][number], () => string[]> = {
    ueberfaellig: () => abschnitt('Prüfungen überfällig', sortiert(ueberfaellig)),
    bald: () => abschnitt(`Fällig in den nächsten ${n.vorlaufTage} Tagen`, sortiert(bald)),
    maengel: () => abschnitt('Offene Mängel', d.maengel
      .filter(m => m.behobenAm === null && ansichten.some(a => a.id === m.artikelId))
      .map(m => `${nameZu(m.artikelId)}: ${m.beschreibung}`)),
    material: () => abschnitt('Material nachbestellen', d.material.filter(nachbestellen).map(m => `${m.name}: noch ${m.bestand} ${m.einheit}`)),
    rueckgabe: () => abschnitt('Rückgabe überfällig', ansichten
      .filter(a => a.ausgabe?.rueckgabeBis && a.ausgabe.rueckgabeBis < stichtag)
      .map(a => `${artikelName(a)}: ${a.ausgabe!.an}`)),
  };
  const zeilen = THEMEN.filter(t => n.themen.includes(t)).flatMap(t => teile[t]());
  return zeilen.length > 0 ? zeilen.join('\n') : null;
}

export function mangelText(d: Daten, neue: Mangel[]): string {
  return abschnitt(neue.length === 1 ? 'Neuer Mangel' : 'Neue Mängel', neue.map(m => {
    const a = d.artikel.find(x => x.id === m.artikelId);
    return `${a ? artikelName(a) : 'Unbekannt'}: ${m.beschreibung}${m.gemeldetVon ? ` – ${m.gemeldetVon}` : ''}`;
  })).join('\n');
}
