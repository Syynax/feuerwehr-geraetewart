import type { Befaehigung, Daten, Kategorie, Person, Rechte } from '../typen';
import { Eingabefehler, datum, ganzzahl, id, janein, liste, objekt, oderNull, text } from './eingabe';
import { BEREICHE, BEREICH_NAMEN, type Geltung, type Ich, type Rolle, type Stufen } from './rechte';

/** Rollen und Personen verwalten. Rollen haben eigene Nummern, damit sie das Einspielen einer Sicherung überstehen. */

export const OHNE_RECHTE = (): Rechte => ({ aktiv: false, rollen: [], personen: [], ohneRolle: null, befaehigungen: [] });

const st = (bestand: number, ausgabe: number, pruefungen: number, maengel: number, standorte: number, material: number, kalender: number, einstellungen: number): Stufen =>
  ({ bestand, ausgabe, pruefungen, maengel, standorte, material, kalender, einstellungen, protokoll: 0 });

/**
 * Wer in einer Feuerwehr warum an das Programm muss. Endgültig löschen kann nur der Administrator:
 * Damit verschwänden auch die Prüfnachweise.
 */
export function standardRollen(kategorien: Kategorie[]): Rolle[] {
  const atemschutz = kategorien.filter(k => /atem|luftatmer/i.test(k.name)).map(k => k.id);
  const vorlagen: Omit<Rolle, 'id'>[] = [
    { name: 'Kamerad', beschreibung: 'Sieht, was wo liegt und ob es einsatzbereit ist, meldet Mängel und bucht Material. Keine Namen aus Ausgabe und Prüfbuch.', fuer: 'alle', stufen: st(1, 0, 1, 2, 1, 2, 1, 0) },
    { name: 'Gruppenführer', beschreibung: 'Wie Kamerad, sieht außerdem, wer etwas ausgeliehen hat, und reserviert Fahrzeuge.', fuer: 'alle', stufen: st(1, 1, 1, 2, 1, 2, 2, 0) },
    { name: 'Wehrführung', beschreibung: 'Trägt die Verantwortung: sieht alles samt Prüfbuch und verwaltet den Fahrzeugkalender, ändert aber nichts am Bestand.', fuer: 'alle', stufen: st(1, 1, 2, 2, 1, 1, 3, 0) },
    { name: 'Prüfer', beschreibung: 'Befähigte Person: trägt Prüfungen ein und behebt Mängel, ändert sonst nichts am Bestand.', fuer: 'alle', stufen: st(1, 0, 3, 3, 1, 0, 0, 0) },
    ...(atemschutz.length > 0 ? [{ name: 'Atemschutzgerätewart', beschreibung: 'Betreut nur die Kategorien des Atemschutzes.', fuer: atemschutz, stufen: st(3, 2, 3, 3, 1, 0, 0, 0) }] : []),
    { name: 'Gerätewart', beschreibung: 'Betreut den ganzen Bestand samt Material, Prüffristen und Benachrichtigungen.', fuer: 'alle', stufen: st(3, 2, 4, 3, 2, 3, 2, 1) },
  ];
  return vorlagen.map((v, i) => ({ id: i + 1, ...v }));
}

/** Mitgelieferte Beschreibung bis Version 1.20.0, die noch von der Schlauchpflege spricht. */
const ohnePflege = (beschreibung: string): string =>
  beschreibung.replace('meldet Mängel und gebrauchte Schläuche, bucht Material.', 'meldet Mängel und bucht Material.');

function rolleFelder(eingabe: unknown, kategorien: Kategorie[]): Omit<Rolle, 'id'> {
  const roh = objekt(eingabe, 'Rolle');
  const rohStufen = objekt(roh.stufen, 'Rechte');
  // Fehlt ein Bereich (etwa aus einer älteren Version), gilt er als nicht erlaubt.
  const stufen = Object.fromEntries(BEREICH_NAMEN.map(b =>
    [b, ganzzahl(rohStufen[b] ?? 0, BEREICHE[b].name, 0, BEREICHE[b].stufen.length - 1)])) as Stufen;
  // Prüfen oder Melden geht nicht, ohne den Artikel zu sehen.
  if (BEREICH_NAMEN.some(b => BEREICHE[b].jeArtikel && stufen[b] > 0)) stufen.bestand = Math.max(1, stufen.bestand);
  return {
    name: text(roh.name, 'Name', { pflicht: true, max: 60 }), beschreibung: ohnePflege(text(roh.beschreibung, 'Beschreibung', { max: 300 })),
    fuer: geltung(roh.fuer, kategorien, 'die Rolle'), stufen,
  };
}

function geltung(wert: unknown, kategorien: Kategorie[], was: string): Geltung {
  if (Array.isArray(wert)) {
    const ids = wert.map(w => id(w, 'Kategorie'));
    // Gelöschte Kategorien fallen heraus. Bleibt keine übrig, gilt es für nichts – nie für alles.
    return kategorien.filter(k => ids.includes(k.id)).map(k => k.id);
  }
  if (wert === 'alle' || wert === 'schlauch' || wert === 'geraet') return wert;
  throw new Eingabefehler(`Bitte wählen, wofür ${was} gilt.`);
}

function befaehigungFelder(eingabe: unknown, kategorien: Kategorie[]): Omit<Befaehigung, 'id'> {
  const roh = objekt(eingabe, 'Befähigung');
  const seit = datum(roh.seit, 'Gültig ab');
  const bis = oderNull(roh.bis, w => datum(w, 'Gültig bis'));
  if (bis !== null && bis < seit) throw new Eingabefehler('„Gültig bis“ liegt vor „Gültig ab“.');
  return {
    konto: text(roh.konto, 'Konto', { max: 200 }), name: text(roh.name, 'Person', { pflicht: true, max: 80 }),
    qualifikation: text(roh.qualifikation, 'Qualifikation', { pflicht: true, max: 200 }), fuer: geltung(roh.fuer, kategorien, 'die Befähigung'),
    seit, bis, beauftragtVon: text(roh.beauftragtVon, 'Beauftragt durch', { max: 120 }), urkunde: janein(roh.urkunde, 'Urkunde'),
  };
}

const personFelder = (eingabe: unknown): Person => {
  const roh = objekt(eingabe, 'Person');
  return {
    schluessel: text(roh.schluessel, 'Person', { pflicht: true, max: 200 }), name: text(roh.name, 'Name', { max: 80 }) || 'Unbekannt',
    admin: janein(roh.admin, 'Administrator'), rollenIds: [...new Set(liste(roh.rollenIds, 'Rollen').map(w => id(w, 'Rolle')))],
  };
};

/** Für Datei und Sicherung. Fehlt bis Version 1.4.0. */
export function pruefeRechte(eingabe: unknown, kategorien: Kategorie[]): Rechte {
  if (eingabe === undefined) return OHNE_RECHTE();
  const roh = objekt(eingabe, 'Rechte');
  const rollen = liste(roh.rollen, 'Rollen').map(w => ({ id: id(objekt(w, 'Rolle').id, 'Rolle'), ...rolleFelder(w, kategorien) }));
  const personen = liste(roh.personen, 'Personen').map(personFelder);
  const ohneRolle = oderNull(roh.ohneRolle, w => id(w, 'Rolle'));
  // Fehlt bis Version 1.15.0.
  const befaehigungen = liste(roh.befaehigungen ?? [], 'Befähigungen').map(w => ({ id: id(objekt(w, 'Befähigung').id, 'Befähigung'), ...befaehigungFelder(w, kategorien) }));
  const ids = new Set(rollen.map(r => r.id));
  if (ids.size !== rollen.length || new Set(befaehigungen.map(b => b.id)).size !== befaehigungen.length || new Set(personen.map(p => p.schluessel)).size !== personen.length) throw new Eingabefehler('Rechte: ein Eintrag kommt doppelt vor.');
  if ([...personen.flatMap(p => p.rollenIds), ...(ohneRolle === null ? [] : [ohneRolle])].some(r => !ids.has(r))) throw new Eingabefehler('Rechte: eine Rolle fehlt in der Datei.');
  return { aktiv: janein(roh.aktiv, 'Rechtesystem'), rollen, personen, ohneRolle, befaehigungen };
}

export function richteEin(d: Daten): void {
  if (d.rechte.rollen.length === 0) d.rechte.rollen = standardRollen(d.kategorien);
}

export function speichereRolle(d: Daten, rid: number | null, eingabe: unknown): Rolle {
  const felder = rolleFelder(eingabe, d.kategorien);
  if (Array.isArray(felder.fuer) && felder.fuer.length === 0) throw new Eingabefehler('Bitte mindestens eine Kategorie ankreuzen.');
  if (d.rechte.rollen.some(r => r.id !== rid && r.name.toLowerCase() === felder.name.toLowerCase())) throw new Eingabefehler(`Die Rolle ${felder.name} gibt es schon.`, 409);
  if (rid !== null) return Object.assign(findeRolle(d, rid), felder);
  const neu = { id: Math.max(0, ...d.rechte.rollen.map(r => r.id)) + 1, ...felder };
  d.rechte.rollen.push(neu);
  return neu;
}

export function findeRolle(d: Daten, rid: number): Rolle {
  const r = d.rechte.rollen.find(x => x.id === rid);
  if (!r) throw new Eingabefehler('Diese Rolle gibt es nicht (mehr).', 404);
  return r;
}

export function loescheRolle(d: Daten, rid: number): void {
  findeRolle(d, rid);
  const benutzt = [...d.rechte.personen.filter(p => p.rollenIds.includes(rid)).map(p => p.name), ...(d.rechte.ohneRolle === rid ? ['alle ohne Rolle'] : [])];
  if (benutzt.length > 0) throw new Eingabefehler(`Die Rolle haben noch: ${benutzt.join(', ')}.`, 409);
  d.rechte.rollen = d.rechte.rollen.filter(r => r.id !== rid);
}

export function speichereBefaehigung(d: Daten, bid: number | null, eingabe: unknown): Befaehigung {
  const felder = befaehigungFelder(eingabe, d.kategorien);
  if (Array.isArray(felder.fuer) && felder.fuer.length === 0) throw new Eingabefehler('Bitte mindestens eine Kategorie ankreuzen.');
  if (bid !== null) return Object.assign(findeBefaehigung(d, bid), felder);
  const neu = { id: Math.max(0, ...d.rechte.befaehigungen.map(b => b.id)) + 1, ...felder };
  d.rechte.befaehigungen.push(neu);
  return neu;
}

function findeBefaehigung(d: Daten, bid: number): Befaehigung {
  const b = d.rechte.befaehigungen.find(x => x.id === bid);
  if (!b) throw new Eingabefehler('Diese Befähigung gibt es nicht (mehr).', 404);
  return b;
}

/** An den Prüfungen bleibt der Stand von damals. */
export function loescheBefaehigung(d: Daten, bid: number): void {
  findeBefaehigung(d, bid);
  d.rechte.befaehigungen = d.rechte.befaehigungen.filter(b => b.id !== bid);
}

export function speicherePerson(d: Daten, eingabe: unknown): void {
  const neu = personFelder(eingabe);
  neu.rollenIds.forEach(r => findeRolle(d, r));
  const andere = d.rechte.personen.filter(p => p.schluessel !== neu.schluessel);
  if (d.rechte.aktiv && !neu.admin && !andere.some(p => p.admin)) throw new Eingabefehler('Mindestens eine Person muss Administrator bleiben.', 409);
  // Ohne Rolle braucht es keinen Eintrag.
  d.rechte.personen = neu.admin || neu.rollenIds.length > 0 ? [...andere, neu] : andere;
}

/** Wer einschaltet, wird Administrator – so sperrt sich niemand aus. */
export function schalteRechte(d: Daten, eingabe: unknown, wer: { schluessel: string; name: string }): void {
  const roh = objekt(eingabe);
  const aktiv = janein(roh.aktiv, 'Rechtesystem');
  const ohneRolle = oderNull(roh.ohneRolle, w => findeRolle(d, id(w, 'Rolle')).id);
  if (aktiv && !d.rechte.aktiv) {
    if (!wer.schluessel) throw new Eingabefehler('Dafür musst du angemeldet sein, sonst kämst du selbst nicht mehr hinein. Bitte den Gerätewart über Home Assistant öffnen.', 409);
    richteEin(d);
    macheAdmin(d.rechte, wer);
  }
  d.rechte.aktiv = aktiv;
  d.rechte.ohneRolle = ohneRolle;
}

export function macheAdmin(r: Rechte, wer: { schluessel: string; name: string }): void {
  if (!wer.schluessel) return;
  const alt = r.personen.find(p => p.schluessel === wer.schluessel);
  if (alt) alt.admin = true;
  else r.personen.push({ schluessel: wer.schluessel, name: wer.name, admin: true, rollenIds: [] });
}

/**
 * Behält beim Austausch des Bestands die jetzigen Rechte. Eine alte Sicherung ohne Rechte würde sonst alles
 * für jeden öffnen. Kategorien werden über ihren Namen wiedergefunden, ihre Nummern können andere sein.
 */
export function uebernimmRechte(alt: Daten, neu: Daten): void {
  const { rollen, befaehigungen } = mitNeuenKategorien(alt, neu);
  neu.rechte = { ...alt.rechte, rollen, befaehigungen };
}

function mitNeuenKategorien(alt: Daten, neu: Daten): Pick<Rechte, 'rollen' | 'befaehigungen'> {
  const nummer = (kid: number) => {
    const name = alt.kategorien.find(k => k.id === kid)?.name.toLowerCase();
    return neu.kategorien.find(k => k.name.toLowerCase() === name)?.id;
  };
  const uebertrage = <T extends { fuer: Geltung }>(x: T): T => ({ ...x, fuer: Array.isArray(x.fuer) ? x.fuer.map(nummer).filter(n => n !== undefined) : x.fuer });
  return { rollen: alt.rechte.rollen.map(uebertrage), befaehigungen: alt.rechte.befaehigungen.map(uebertrage) };
}

/** Gilt das Rechtesystem schon, bleibt es, wie es ist. Sonst kommt es aus der Sicherung, und wer sie einspielt, wird Administrator. */
export function rechteNachEinspielen(alt: Daten | null, neu: Daten, wer: { schluessel: string; name: string }): void {
  if (alt && (alt.rechte.aktiv || neu.rechte.rollen.length === 0)) return uebernimmRechte(alt, neu);
  // Die jetzigen Befähigungen sind neuer als die aus der Sicherung.
  if (alt && alt.rechte.befaehigungen.length > 0) neu.rechte.befaehigungen = mitNeuenKategorien(alt, neu).befaehigungen;
  if (!neu.rechte.aktiv) return;
  if (wer.schluessel) macheAdmin(neu.rechte, wer);
  else neu.rechte.aktiv = false;
}

export function ichVon(rechte: Rechte, schluessel: string, immerAdmin: boolean): Ich {
  if (!rechte.aktiv) return { admin: true, rollen: [] };
  const person = schluessel ? rechte.personen.find(p => p.schluessel === schluessel) : undefined;
  if (immerAdmin || person?.admin) return { admin: true, rollen: [] };
  const ids = person?.rollenIds.length ? person.rollenIds : [rechte.ohneRolle];
  return { admin: false, rollen: rechte.rollen.filter(r => ids.includes(r.id)).map(({ name, fuer, stufen }) => ({ name, fuer, stufen })) };
}
