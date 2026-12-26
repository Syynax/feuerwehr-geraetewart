import {
  STATUS,
  type Artikel, type ArtikelArt, type Daten, type Fassung, type Kategorie, type Konto, type Mangel, type Material, type Pruefart, type Pruefbericht, type Pruefung,
  type Reservierung, type Standort, type Status,
} from '../typen';
import {
  Eingabefehler, auswahl, datum, ganzzahl, id, idListe, janein, liste, objekt, oderNull, text, zahl, zeitpunkt, type Roh,
} from './eingabe';
import { benachrichtigungFelder, gruppeFelder } from './benachrichtigung';
import { IMPORTIERT, NACHTRAG_TAGE, artikelName, brauchtDruck, dienstStatus, durchgefallenAm, heute, importierte, istNachtrag, letztePruefung, pruefartenVon } from './fristen';
import { AUFBEWAHRUNG, aufbewahrungFelder } from './aufbewahrung';
import { befaehigungenVon, standAm, wartetAuf } from './befaehigung';
import { BERICHTE_JE_PRUEFUNG, BILDER_JE_EINTRAG, BILD_ID } from './bildregeln';
import { barcodesVon, mitPraefix, naechsteNummer } from './nummern';
import { pruefeRechte } from './rollen';

/**
 * Alle Änderungen am Bestand. Die Funktionen verändern `daten` direkt und
 * werfen `Eingabefehler`, wenn etwas nicht passt – gespeichert wird erst, wenn
 * die ganze Aktion durchgelaufen ist. Eine Sammelaktion klappt also ganz oder
 * gar nicht.
 */

const neueId = (d: Daten): number => d.naechsteId++;
const jetzt = (): string => new Date().toISOString();

function finde<T extends { id: number }>(menge: T[], gesucht: number, name: string): T {
  const treffer = menge.find(e => e.id === gesucht);
  if (!treffer) throw new Eingabefehler(`${name} gibt es nicht (mehr).`, 404);
  return treffer;
}

const findeArtikel = (d: Daten, aid: number) => finde(d.artikel, aid, 'Diesen Artikel');
const kategorieVon = (d: Daten, a: Artikel) => finde(d.kategorien, a.kategorieId, 'Diese Kategorie');

function protokolliere(d: Daten, artikelId: number, wer: string, was: string): void {
  d.verlauf.push({ id: neueId(d), artikelId, zeit: new Date().toISOString(), wer, text: was });
}

export const STATUS_TEXT: Record<Status, string> = {
  einsatzbereit: 'Einsatzbereit',
  schmutzig: 'Schmutzig',
  trocknet: 'Trocknet',
  defekt: 'Defekt',
  ausgemustert: 'Ausgemustert',
};

const standortName = (d: Daten, sid: number | null): string =>
  sid === null ? 'ohne Standort' : finde(d.standorte, sid, 'Diesen Standort').name;

function pruefeStandort(d: Daten, wert: unknown): number | null {
  const sid = oderNull(wert, w => id(w, 'Standort'));
  if (sid !== null) finde(d.standorte, sid, 'Diesen Standort');
  return sid;
}

function nichtInZukunft(tag: string, name: string): string {
  if (tag > heute()) throw new Eingabefehler(`${name} liegt in der Zukunft.`);
  return tag;
}

/**
 * Haben zwei Personen dasselbe zugleich offen, darf das Speichern der einen die Änderung der anderen nicht zurückdrehen.
 * `vorher` ist der Stand beim Öffnen: Was dort gleich geblieben ist, behält den jetzigen Wert. Haben beide dasselbe
 * geändert, wird abgelehnt. `gruppen` nennt Felder, die nur zusammen Sinn ergeben.
 */
function fuehreZusammen<T extends object>(jetzt: T, neu: T, vorher: unknown, namen: Partial<Record<keyof T, string>>, gruppen: (keyof T)[][] = []): T {
  if (vorher === undefined || vorher === null) return neu;
  const alt = objekt(vorher) as Partial<T>;
  const anders = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
  const einzeln = (Object.keys(neu) as (keyof T)[]).filter(f => !gruppen.some(g => g.includes(f))).map(f => [f]);
  const ergebnis = { ...neu };
  for (const alle of [...gruppen, ...einzeln]) {
    const felder = alle.filter(f => f in alt);
    const fremd = felder.filter(f => anders(jetzt[f], alt[f]));
    if (!felder.some(f => anders(neu[f], alt[f]))) for (const f of felder) ergebnis[f] = jetzt[f];
    else if (fremd.length > 0 && felder.some(f => anders(neu[f], jetzt[f]))) {
      throw new Eingabefehler(`${namen[fremd[0]] ?? 'Etwas'} wurde inzwischen von jemand anderem geändert. Bitte schließen und neu öffnen.`, 409);
    }
  }
  return ergebnis;
}

// --- Artikel -----------------------------------------------------------

const code = (s: string) => s.trim().toLowerCase();

/** Nummer und Barcode teilen sich einen Namensraum: ein Scan muss eindeutig sein. */
function pruefeCodes(d: Daten, nummer: string, barcodes: string[], eigeneId: number | null): void {
  for (const a of d.artikel) {
    if (a.id === eigeneId) continue;
    const vergeben = [a.nummer, ...barcodesVon(a)].map(code);
    if (vergeben.includes(code(nummer))) throw new Eingabefehler(`Die Nummer ${nummer} ist schon vergeben.`, 409);
    // Ohne zu sagen, bei wem: Den Artikel darf vielleicht nicht jeder sehen.
    const doppelt = barcodes.find(b => vergeben.includes(code(b)));
    if (doppelt) throw new Eingabefehler(`Der Barcode ${doppelt} ist schon vergeben.`, 409);
  }
}

const MAX_BARCODES = 20;

/** Ohne Lücken und Doppelte, der erste ist der, der auch in Listen steht. */
function barcodeFelder(alle: string[]): Pick<Artikel, 'barcode' | 'weitereBarcodes'> {
  const [barcode = '', ...weitereBarcodes] = alle.filter((b, i) => b && alle.findIndex(x => code(x) === code(b)) === i);
  if (weitereBarcodes.length >= MAX_BARCODES) throw new Eingabefehler(`Höchstens ${MAX_BARCODES} Barcodes je Artikel.`);
  return { barcode, weitereBarcodes };
}
const liesBarcodes = (roh: Roh) => barcodeFelder([roh.barcode, ...liste(roh.weitereBarcodes ?? [], 'Barcodes')].map(b => text(b, 'Barcode', { max: 100 })));

/** Prüfart, wie sie in der Kategorie oder nur bei einem Artikel steht. `bekannt`: IDs, die es dort schon gibt. */
function pruefartFelder(d: Daten, p: Roh, bekannt: Pruefart[]): Pruefart {
  const pid = oderNull(p.id, x => id(x));
  if (pid !== null && !bekannt.some(b => b.id === pid)) throw new Eingabefehler('Diese Prüfung gibt es hier nicht (mehr). Bitte neu öffnen.', 409);
  return {
    // Die ID muss beim Umbenennen gleich bleiben, sonst fängt die Frist neu an.
    id: pid ?? neueId(d),
    name: text(p.name, 'Name der Prüfung', { pflicht: true, max: 80 }),
    intervallMonate: ganzzahl(p.intervallMonate, 'Prüfabstand (Monate)', 0, 240),
    checkliste: liste(p.checkliste ?? [], 'Checkliste').map(x => text(x, 'Prüfpunkt', { max: 200 })).filter(Boolean),
    // Eine Seite von vor dem Update schickt das nicht mit.
    grundlage: p.grundlage === undefined ? bekannt.find(b => b.id === pid)?.grundlage ?? '' : text(p.grundlage, 'Prüfgrundlage', { max: 120 }),
  };
}

const ARTIKEL_NAMEN: Partial<Record<keyof Artikel, string>> = {
  kategorieId: 'Kategorie', nummer: 'Nummer', bezeichnung: 'Name', barcode: 'Barcode', weitereBarcodes: 'Weitere Barcodes', barcodeMoeglich: 'Kann einen Barcode haben', hersteller: 'Hersteller',
  seriennummer: 'Seriennummer', baujahr: 'Baujahr', laenge: 'Länge', standortId: 'Standort', fach: 'Fach',
  bemerkung: 'Bemerkung', ausmusternAm: 'Ausmustern am', startPruefungen: 'Fristen', eigenePruefarten: 'Fristen', fristen: 'Fristen',
};
const PLAN = ['startPruefungen', 'eigenePruefarten', 'fristen'] as const satisfies (keyof Artikel)[];

type Pruefplan = Pick<Artikel, 'startPruefungen' | 'eigenePruefarten' | 'fristen'>;

/**
 * Ein Eintrag je Prüfung. Die der Kategorie nennen nur ihre ID und was hier anders ist, alle übrigen gehören dem
 * Artikel selbst. Eigene, die fehlen, sind damit gelöscht; ihre Einträge im Prüfbuch bleiben.
 */
function liesPruefplan(d: Daten, eingabe: unknown, kategorie: Kategorie, bisher: Artikel | null): Pruefplan {
  const plan: Pruefplan = { startPruefungen: {}, eigenePruefarten: [], fristen: {} };
  const gesehen = new Set<number>();
  for (const w of liste(eingabe, 'Prüfungen')) {
    const p = objekt(w, 'Prüfung');
    const vorgabe = kategorie.pruefarten.find(k => k.id === p.id);
    const art = vorgabe ?? pruefartFelder(d, p, bisher?.eigenePruefarten ?? []);
    if (gesehen.has(art.id)) throw new Eingabefehler('Prüfung ist doppelt.');
    gesehen.add(art.id);
    if (!vorgabe) plan.eigenePruefarten.push(art);
    const zuletzt = oderNull(p.zuletzt, x => nichtInZukunft(datum(x, `${art.name}: zuletzt geprüft`), art.name));
    if (zuletzt) plan.startPruefungen[art.id] = zuletzt;
    const intervallMonate = vorgabe ? oderNull(p.intervallMonate, x => ganzzahl(x, 'Prüfabstand (Monate)', 0, 240)) : null;
    const am = oderNull(p.termin, x => datum(x, `${art.name}: nächster Termin`));
    const termin = am === null ? null : { am, letzte: letztePruefung({ id: bisher?.id ?? 0, startPruefungen: plan.startPruefungen }, art.id, d.pruefungen) };
    // Der Rest bleibt daneben stehen, dann stimmt alles wieder, wenn die Prüfung zurückkommt.
    const entfaellt = vorgabe !== undefined && janein(p.entfaellt ?? false, 'Prüfung entfällt');
    if (intervallMonate !== null || termin || entfaellt) plan.fristen[art.id] = { intervallMonate, termin, ...(entfaellt && { entfaellt }) };
  }
  if (plan.eigenePruefarten.length > 20) throw new Eingabefehler('Höchstens 20 zusätzliche Prüfungen je Artikel.');
  return plan;
}

const abstand = (monate: number) => (monate === 0 ? 'ohne feste Frist' : monate === 1 ? 'jeden Monat' : `alle ${monate} Monate`);
const tagDe = (tag: string | null | undefined) => (tag ? tag.split('-').reverse().join('.') : 'keins');

/** Für den Verlauf im Klartext, denn an den Fristen hängt die Sicherheit. */
function planAenderungen(vorher: Pruefplan, nachher: Pruefplan, kategorie: Kategorie): string[] {
  const alt = new Map(pruefartenVon(vorher, kategorie).map(p => [p.id, p]));
  const neu = pruefartenVon(nachher, kategorie);
  return [
    ...neu.flatMap(p => {
      const a = alt.get(p.id);
      if (!a) return [`${p.name} hinzugefügt (${abstand(p.intervallMonate)})`];
      const termin = nachher.fristen[p.id]?.termin?.am;
      return [
        a.name !== p.name && `${a.name} heißt jetzt ${p.name}`,
        a.intervallMonate !== p.intervallMonate && `${p.name} ${abstand(p.intervallMonate)} statt ${abstand(a.intervallMonate)}`,
        a.checkliste.join('\n') !== p.checkliste.join('\n') && `${p.name}: Checkliste`,
        a.grundlage !== p.grundlage && `${p.name}: Grundlage ${p.grundlage || 'leer'} statt ${a.grundlage || 'leer'}`,
        vorher.startPruefungen[p.id] !== nachher.startPruefungen[p.id] && `${p.name}: zuletzt geprüft ${tagDe(nachher.startPruefungen[p.id])}`,
        vorher.fristen[p.id]?.termin?.am !== termin && `${p.name}: ${termin ? `nächster Termin ${tagDe(termin)}` : 'Termin wieder berechnet'}`,
      ].filter(x => x !== false);
    }),
    ...[...alt.values()].filter(a => !neu.some(p => p.id === a.id)).map(a => `${a.name} entfernt`),
  ];
}

export function aendereFristen(d: Daten, artikelId: number, eingabe: unknown, wer: string): void {
  const a = aktiv(d, findeArtikel(d, artikelId));
  const kategorie = kategorieVon(d, a);
  const roh = objekt(eingabe);
  const { startPruefungen, eigenePruefarten, fristen } = a;
  const plan = fuehreZusammen({ startPruefungen, eigenePruefarten, fristen }, liesPruefplan(d, roh.pruefplan, kategorie, a), roh.vorher, ARTIKEL_NAMEN, [PLAN]);
  const geaendert = planAenderungen(a, plan, kategorie);
  mitFreigabe(d, [a], () => Object.assign(a, plan));
  if (geaendert.length > 0) protokolliere(d, a.id, wer, `Fristen geändert: ${geaendert.join('; ')}`);
}

function artikelFelder(d: Daten, roh: Roh, bisher: Artikel | null) {
  const kategorie = finde(d.kategorien, id(roh.kategorieId, 'Kategorie'), 'Diese Kategorie');
  const barcodeMoeglich = janein(roh.barcodeMoeglich ?? bisher?.barcodeMoeglich ?? true, 'Kann einen Barcode haben');
  const startRoh = objekt(roh.startPruefungen ?? bisher?.startPruefungen ?? {}, 'Letzte Prüfungen');
  // Ohne Prüfplan (Beispieldaten, noch offene Seite von vor dem Update) bleiben Abweichungen unberührt.
  const plan: Pruefplan = roh.pruefplan !== undefined ? liesPruefplan(d, roh.pruefplan, kategorie, bisher) : {
    startPruefungen: Object.fromEntries([...kategorie.pruefarten, ...(bisher?.eigenePruefarten ?? [])].flatMap(p => {
      const wert = oderNull(startRoh[p.id], w => nichtInZukunft(datum(w, p.name), p.name));
      return wert ? [[p.id, wert]] : [];
    })),
    eigenePruefarten: bisher?.eigenePruefarten ?? [],
    fristen: bisher?.fristen ?? {},
  };
  return {
    kategorieId: kategorie.id,
    nummer: text(roh.nummer, 'Nummer', { pflicht: true, max: 40 }),
    bezeichnung: text(roh.bezeichnung, 'Name') || kategorie.name,
    barcodeMoeglich,
    ...(barcodeMoeglich ? liesBarcodes(roh) : barcodeFelder([])),
    hersteller: text(roh.hersteller, 'Hersteller'),
    seriennummer: text(roh.seriennummer, 'Seriennummer'),
    baujahr: oderNull(roh.baujahr, w => ganzzahl(w, 'Baujahr', 1900, new Date().getFullYear() + 1)),
    laenge: oderNull(roh.laenge ?? null, w => zahl(w, 'Länge', 0.5, 200)),
    standortId: pruefeStandort(d, roh.standortId),
    fach: text(roh.fach, 'Fach', { max: 60 }),
    bemerkung: text(roh.bemerkung, 'Bemerkung', { max: 2000 }),
    ausmusternAm: oderNull(roh.ausmusternAm, w => datum(w, 'Ausmustern am')),
    ...plan,
  };
}

/** Sind die Nummern ausgeblendet, fragt niemand danach – dann vergibt sie das Programm. */
function freieNummer(d: Daten, kategorieId: number): string {
  const k = finde(d.kategorien, kategorieId, 'Diese Kategorie');
  // Nie nur Ziffern: Die stehen oft auf Aufklebern, und dann wäre deren Code schon vergeben.
  const praefix = k.praefix || k.name.slice(0, 3).toUpperCase();
  const vergeben = new Set(d.artikel.flatMap(a => [a.nummer, ...barcodesVon(a)].map(code)));
  let n = naechsteNummer(d.artikel, praefix);
  while (vergeben.has(code(mitPraefix(praefix, n)))) n++;
  return mitPraefix(praefix, n);
}

/** Ohne Nummer bekommt der Artikel die nächste freie. */
export function legeArtikelAn(d: Daten, eingabe: unknown, wer: string): Artikel {
  const roh = objekt(eingabe);
  const nummer = text(roh.nummer, 'Nummer', { max: 40 }) || freieNummer(d, id(roh.kategorieId, 'Kategorie'));
  const felder = artikelFelder(d, { ...roh, nummer }, null);
  pruefeCodes(d, felder.nummer, barcodesVon(felder), null);
  const artikel: Artikel = { id: neueId(d), ...felder, status: 'einsatzbereit', pflegeOffen: null, ausgabe: null, sperre: null };
  d.artikel.push(artikel);
  protokolliere(d, artikel.id, wer, `Angelegt (${standortName(d, artikel.standortId)})`);
  return artikel;
}

/** Mehrere gleiche Artikel mit fortlaufender Nummer, z.B. C-001 bis C-020. Ohne `von` geht es bei der nächsten freien los. */
export function legeSerieAn(d: Daten, eingabe: unknown, wer: string): Artikel[] {
  const roh = objekt(eingabe);
  const praefix = text(roh.praefix, 'Nummernkürzel', { max: 20 });
  const von = oderNull(roh.von, w => ganzzahl(w, 'Erste Nummer', 0, 999999));
  const anzahl = ganzzahl(roh.anzahl, 'Anzahl', 1, 300);
  return Array.from({ length: anzahl }, (_, i) => legeArtikelAn(d, {
    ...roh,
    nummer: von === null ? '' : mitPraefix(praefix, von + i),
    // Eindeutig je Stück – das lässt sich nicht für alle auf einmal angeben.
    barcode: '',
    weitereBarcodes: [],
    seriennummer: '',
  }, wer));
}

export function aendereArtikel(d: Daten, artikelId: number, eingabe: unknown, wer: string): Artikel {
  const artikel = findeArtikel(d, artikelId);
  const roh = objekt(eingabe);
  const neu = artikelFelder(d, { weitereBarcodes: artikel.weitereBarcodes, ...roh }, artikel);
  const jetzt = Object.fromEntries(Object.keys(neu).map(f => [f, artikel[f as keyof Artikel]])) as typeof neu;
  const felder = fuehreZusammen(jetzt, neu, roh.vorher, ARTIKEL_NAMEN, [['standortId', 'fach'], ['barcode', 'weitereBarcodes', 'barcodeMoeglich'], ['kategorieId', ...PLAN]]);
  pruefeCodes(d, felder.nummer, barcodesVon(felder), artikel.id);

  const fristen = planAenderungen(artikel, felder, finde(d.kategorien, felder.kategorieId, 'Diese Kategorie'));
  const zeige = (f: keyof typeof felder, w: unknown): string => {
    if (f === 'standortId') return standortName(d, w as number | null);
    if (f === 'kategorieId') return finde(d.kategorien, w as number, 'Diese Kategorie').name;
    if (typeof w === 'boolean') return w ? 'ja' : 'nein';
    const t = Array.isArray(w) ? w.join(', ') : f === 'ausmusternAm' && w ? tagDe(w as string) : String(w ?? '');
    return t === '' ? 'leer' : `„${t}“`;
  };
  const geaendert = (Object.keys(ARTIKEL_NAMEN) as (keyof typeof felder)[])
    .filter(f => !(PLAN as readonly string[]).includes(f) && JSON.stringify(felder[f]) !== JSON.stringify(artikel[f]))
    .map(f => `${ARTIKEL_NAMEN[f]} ${zeige(f, felder[f])} statt ${zeige(f, artikel[f])}`);
  mitFreigabe(d, [artikel], () => Object.assign(artikel, felder));
  if (geaendert.length > 0) protokolliere(d, artikel.id, wer, `Geändert: ${geaendert.join('; ')}`);
  if (fristen.length > 0) protokolliere(d, artikel.id, wer, `Fristen geändert: ${fristen.join('; ')}`);
  return artikel;
}

/** Vorhandenen Aufkleber zuordnen. Er kommt immer dazu, ersetzt wird nie etwas. */
export function lerneBarcodeAn(d: Daten, artikelId: number, eingabe: unknown, wer: string): void {
  const a = aktiv(d, findeArtikel(d, artikelId));
  if (!a.barcodeMoeglich) throw new Eingabefehler(`${artikelName(d, a)} kann keinen Barcode haben. Das lässt sich in der Akte unter „Bearbeiten“ ändern.`, 409);
  const barcode = text(objekt(eingabe).barcode, 'Barcode', { pflicht: true, max: 100 });
  const bisher = barcodesVon(a);
  if (bisher.some(b => code(b) === code(barcode))) return;
  pruefeCodes(d, a.nummer, [barcode], a.id);
  Object.assign(a, barcodeFelder([...bisher, barcode]));
  protokolliere(d, a.id, wer, `Barcode angelernt: ${barcode}`);
}

export function entferneBarcode(d: Daten, artikelId: number, eingabe: unknown, wer: string): void {
  const a = findeArtikel(d, artikelId);
  const barcode = text(objekt(eingabe).barcode, 'Barcode', { pflicht: true, max: 100 });
  const bleibt = barcodesVon(a).filter(b => code(b) !== code(barcode));
  if (bleibt.length === barcodesVon(a).length) throw new Eingabefehler(`Den Barcode ${barcode} hat ${artikelName(d, a)} nicht (mehr).`, 409);
  Object.assign(a, barcodeFelder(bleibt));
  protokolliere(d, a.id, wer, `Barcode entfernt: ${barcode}`);
}

/** Nur für Tippfehler: Sobald es Nachweise gibt, bleibt der Artikel und lässt sich nur ausmustern. */
/** Nach einem Unfall: Nichts zu diesem Gerät verschwindet, auch nicht nach Ablauf der Fristen. */
export function setzeSperre(d: Daten, artikelId: number, eingabe: unknown, wer: string, konto = ''): void {
  const roh = objekt(eingabe);
  const a = findeArtikel(d, artikelId);
  const sperren = janein(roh.sperren, 'Sperre');
  const grund = pflichtgrund(roh);
  if (sperren === (a.sperre !== null)) throw new Eingabefehler(sperren ? 'Das ist schon gesperrt.' : 'Das ist nicht gesperrt.', 409);
  a.sperre = sperren ? { am: jetzt(), von: { konto, name: wer }, grund } : null;
  // Ohne Grund: Den Verlauf lesen mehr Leute, als den Unfall etwas angeht. Er steht im Protokoll.
  protokolliere(d, a.id, wer, sperren ? 'Nach Unfall gesperrt' : 'Sperre aufgehoben');
}

function ohneSperre(d: Daten, ...artikelIds: number[]): void {
  const a = d.artikel.find(x => x.sperre && artikelIds.includes(x.id));
  if (a) throw new Eingabefehler(`${artikelName(d, a)} ist nach einem Unfall gesperrt. Bis die Sperre aufgehoben ist, lässt sich dazu nichts löschen.`, 409);
}

/** Was zu einem Artikel nachweisbar bleiben muss. */
export const nachweise = (d: Daten, a: Artikel): string | null =>
  (d.pruefungen.some(p => p.artikelId === a.id) ? 'Prüfungen' : d.maengel.some(m => m.artikelId === a.id) ? 'Mängel'
    : a.ausgabe || d.verlauf.some(v => v.artikelId === a.id && v.text.startsWith('Ausgegeben an ')) ? 'eine Ausgabe' : null);

export function loescheArtikel(d: Daten, artikelId: number): void {
  const a = findeArtikel(d, artikelId);
  ohneSperre(d, artikelId);
  const grund = nachweise(d, a);
  if (grund) throw new Eingabefehler(`Zu ${artikelName(d, a)} gibt es ${grund}. Das muss nachweisbar bleiben, deshalb geht hier nur „Ausmustern“.`, 409);
  d.artikel = d.artikel.filter(a => a.id !== artikelId);
  d.verlauf = d.verlauf.filter(v => v.artikelId !== artikelId);
}

export function lagereUm(d: Daten, eingabe: unknown, wer: string): void {
  const roh = objekt(eingabe);
  const standortId = pruefeStandort(d, roh.standortId);
  const fach = text(roh.fach, 'Fach', { max: 60 });
  for (const aid of idListe(roh.ids)) {
    const a = findeArtikel(d, aid);
    const von = `${standortName(d, a.standortId)}${a.fach ? `, ${a.fach}` : ''}`;
    a.standortId = standortId;
    a.fach = fach;
    protokolliere(d, a.id, wer, `Umgelagert: ${von} → ${standortName(d, standortId)}${fach ? `, ${fach}` : ''}`);
  }
}

export function mustereAus(d: Daten, eingabe: unknown, wer: string): void {
  const roh = objekt(eingabe);
  const grund = text(roh.grund, 'Grund', { max: 500 });
  for (const aid of idListe(roh.ids)) {
    const a = findeArtikel(d, aid);
    if (a.status === 'ausgemustert') continue;
    merkePflege(a);
    a.status = 'ausgemustert';
    protokolliere(d, a.id, wer, `Ausgemustert${grund ? `: ${grund}` : ''}${a.ausgabe ? ` (war ausgegeben an ${a.ausgabe.an})` : ''}`);
    a.ausgabe = null;
  }
}

/** Ausmusterung zurücknehmen. Offene Mängel gelten weiter. */
export function reaktiviere(d: Daten, artikelId: number, wer: string): void {
  const a = findeArtikel(d, artikelId);
  if (a.status !== 'ausgemustert') throw new Eingabefehler(`${artikelName(d, a)} ist nicht ausgemustert.`, 409);
  a.status = 'defekt';
  gebeFrei(d, a);
  protokolliere(d, a.id, wer, 'Ausmusterung zurückgenommen');
}

// --- Ausgabe an Personen -----------------------------------------------

export function gebeAus(d: Daten, eingabe: unknown, wer: string): void {
  if (!d.ausgabeZeigen) throw new Eingabefehler('Das Ausgeben ist in den Einstellungen abgeschaltet.', 409);
  const roh = objekt(eingabe);
  const an = text(roh.an, 'Ausgegeben an', { pflicht: true, max: 80 });
  const rueckgabeBis = oderNull(roh.rueckgabeBis, w => datum(w, 'Rückgabe bis'));
  if (rueckgabeBis && rueckgabeBis < heute()) throw new Eingabefehler('Der Rückgabetermin liegt in der Vergangenheit.');
  for (const aid of idListe(roh.ids)) {
    const a = aktiv(d, findeArtikel(d, aid));
    if (a.ausgabe) throw new Eingabefehler(`${artikelName(d, a)} ist schon an ${a.ausgabe.an} ausgegeben.`, 409);
    if (a.status !== 'einsatzbereit') throw new Eingabefehler(`${artikelName(d, a)} ist nicht einsatzbereit.`, 409);
    a.ausgabe = { an, seit: heute(), rueckgabeBis };
    protokolliere(d, a.id, wer, `Ausgegeben an ${an}${rueckgabeBis ? ` bis ${rueckgabeBis}` : ''}`);
  }
}

export function nimmZurueck(d: Daten, eingabe: unknown, wer: string): void {
  for (const aid of idListe(objekt(eingabe).ids)) {
    const a = findeArtikel(d, aid);
    if (!a.ausgabe) throw new Eingabefehler(`${artikelName(d, a)} ist nicht ausgegeben.`, 409);
    protokolliere(d, a.id, wer, `Zurück von ${a.ausgabe.an}`);
    a.ausgabe = null;
  }
}

// --- Prüfungen ---------------------------------------------------------

function aktiv(d: Daten, a: Artikel): Artikel {
  if (a.status === 'ausgemustert') throw new Eingabefehler(`${artikelName(d, a)} ist ausgemustert.`, 409);
  return a;
}

interface Pruefangaben {
  datum: string;
  bestanden: boolean;
  pruefer: string;
  druck: number | null;
  bemerkung: string;
  prueferKonto: string;
  prueferFirma: string;
  nachtragGrund: string;
}

/** Wer sich selbst als Prüfer einträgt, bestätigt damit. Sonst muss der Prüfer es mit eigenem Konto nachholen. */
function nachweisAngaben(d: Daten, a: Artikel, p: Pick<Pruefangaben, 'pruefer' | 'prueferKonto' | 'prueferFirma' | 'datum'>, von: Konto): Pick<Pruefung, 'befaehigung' | 'bestaetigt'> {
  return {
    befaehigung: p.prueferFirma ? { art: 'extern', text: '' } : standAm(befaehigungenVon(d.rechte.befaehigungen, p.prueferKonto, p.pruefer), kategorieVon(d, a), p.datum),
    bestaetigt: p.prueferKonto && p.prueferKonto === von.konto ? { am: jetzt(), von } : null,
  };
}

function trageEin(
  d: Daten, a: Artikel, pruefart: Pruefart, p: Pruefangaben, { konto, name: wer }: Konto, checkliste: Pruefung['checkliste'] = [], berichte: Pruefbericht[] = [],
): Pruefung {
  if (p.bestanden && p.druck === null && brauchtDruck(kategorieVon(d, a), pruefart)) throw new Eingabefehler(`Bei „${pruefart.name}“ bitte den Prüfdruck angeben.`);
  const eintrag: Pruefung = {
    id: neueId(d), artikelId: a.id, pruefartId: pruefart.id, pruefart: pruefart.name, ...p, checkliste, grundlage: pruefart.grundlage,
    eingetragenAm: jetzt(), eingetragenVon: { konto, name: wer }, storniert: null, fassungen: [], berichte,
    ...nachweisAngaben(d, a, p, { konto, name: wer }),
  };
  d.pruefungen.push(eintrag);
  protokolliere(d, a.id, wer, `${pruefart.name}: ${p.bestanden ? 'bestanden' : 'NICHT bestanden'} (Prüfer: ${p.pruefer}${p.prueferFirma ? `, ${p.prueferFirma}` : ''})${p.nachtragGrund ? ` – nachgetragen: ${p.nachtragGrund}` : ''}`);
  if (!p.bestanden) {
    const gruende = [...checkliste.filter(c => !c.ok).map(c => c.punkt), p.bemerkung].filter(Boolean).join('; ');
    meldeMangelAn(d, a, `${pruefart.name} nicht bestanden${gruende ? `: ${gruende}` : ''}`, p.pruefer, p.datum, { konto, name: wer }, eintrag.id);
  } else {
    gebeFrei(d, a);
  }
  return eintrag;
}

/** `alt`: Beim Berichtigen braucht nur ein neues, altes Datum den Grund für den Nachtrag; dort nennt ihn die Berichtigung. */
function pruefangaben(roh: Roh, wer: string, alt?: Pruefung): Pruefangaben {
  const tag = nichtInZukunft(datum(roh.datum, 'Prüfdatum'), 'Das Prüfdatum');
  const nachtragGrund = alt ? alt.nachtragGrund : istNachtrag(tag, heute()) ? text(roh.nachtragGrund, 'Grund', { max: 300 }) : '';
  if (!alt && istNachtrag(tag, heute()) && !nachtragGrund) {
    throw new Eingabefehler(`Das Prüfdatum liegt mehr als ${NACHTRAG_TAGE} Tage zurück. Bitte angeben, warum erst jetzt eingetragen wird, z. B. „von Papier übertragen“.`);
  }
  // Daran erkennt das Programm, was sich löschen lässt.
  if (!alt && nachtragGrund === IMPORTIERT) throw new Eingabefehler('Bitte mit eigenen Worten sagen, warum erst jetzt eingetragen wird.');
  const prueferFirma = text(roh.prueferFirma ?? alt?.prueferFirma, 'Firma', { max: 120 });
  return {
    datum: tag,
    nachtragGrund,
    prueferFirma,
    prueferKonto: prueferFirma ? '' : text(roh.prueferKonto || (alt && alt.pruefer === roh.pruefer ? alt.prueferKonto : ''), 'Konto', { max: 200 }),
    bestanden: janein(roh.bestanden, 'Ergebnis'),
    pruefer: text(roh.pruefer, 'Prüfer', { max: 80 }) || wer,
    druck: oderNull(roh.druck, w => zahl(w, 'Prüfdruck', 0, 100)),
    bemerkung: text(roh.bemerkung, 'Bemerkung', { max: 2000 }),
  };
}

/** Abgehakte Punkte je Prüfart; Reihenfolge wie in der Kategorie hinterlegt. */
function pruefeCheckliste(p: Pruefart, roh: Roh, bestanden: boolean): Pruefung['checkliste'] {
  if (p.checkliste.length === 0) return [];
  const haken = liste(roh[p.id], `Checkliste „${p.name}"`).map(w => janein(w, 'Checkliste'));
  if (haken.length !== p.checkliste.length) {
    throw new Eingabefehler(`Die Checkliste „${p.name}" wurde inzwischen geändert. Bitte neu öffnen.`, 409);
  }
  if (bestanden && haken.includes(false)) {
    throw new Eingabefehler('Mit offenen Punkten in der Checkliste kann die Prüfung nicht bestanden sein.');
  }
  return p.checkliste.map((punkt, i) => ({ punkt, ok: haken[i] }));
}

/**
 * Trägt eine Prüfung mit gemeinsamen Angaben für mehrere Artikel ein.
 * `auftraege` nennt genau, welcher Artikel nach welcher Prüfart geprüft wurde.
 */
export function pruefe(d: Daten, eingabe: unknown, wer: string, konto = '', berichte: NeuerBericht[] = []): Pruefung[] {
  const roh = objekt(eingabe);
  const angaben = pruefangaben(roh, wer);
  const checklisten = objekt(roh.checklisten ?? {}, 'Checklisten');
  const auftraege = liste(roh.auftraege, 'Auswahl').map(w => objekt(w, 'Auswahl'));
  if (auftraege.length === 0) throw new Eingabefehler('Es ist nichts ausgewählt.');
  return auftraege.map(auftrag => {
    const a = aktiv(d, findeArtikel(d, id(auftrag.artikelId, 'Artikel')));
    const p = finde(pruefartenVon(a, kategorieVon(d, a)), id(auftrag.pruefartId, 'Prüfart'), 'Diese Prüfart');
    return trageEin(d, a, p, angaben, { konto, name: wer }, pruefeCheckliste(p, checklisten, angaben.bestanden), berichte.map(b => abgelegt(b, { konto, name: wer })));
  });
}

/** Der Mangel, den eine nicht bestandene Prüfung angelegt hat. Bis Version 1.11.1 ist er nur am Text zu erkennen. */
const mangelAus = (d: Daten, p: Pruefung): Mangel | undefined => (p.bestanden ? undefined : d.maengel.find(m => m.behobenAm === null
  && m.artikelId === p.artikelId && (m.pruefungId === p.id
    || (m.pruefungId === null && m.gemeldetAm === p.datum && m.gemeldetVon === p.pruefer && m.beschreibung.startsWith(`${p.pruefart} nicht bestanden`)))));

/** Fällt durch eine Korrektur die bestandene Nachprüfung weg, muss der Artikel wieder heraus. */
function mitKorrektur(d: Daten, a: Artikel, aktion: () => void): void {
  const vorher = wartetAufPruefung(d, a);
  mitFreigabe(d, [a], aktion);
  if (!vorher && wartetAufPruefung(d, a) && a.status !== 'ausgemustert' && a.status !== 'defekt') {
    merkePflege(a);
    a.status = 'defekt';
    gebeFrei(d, a);
  }
}

function nichtStorniert(p: Pruefung): Pruefung {
  if (p.storniert) throw new Eingabefehler('Diese Prüfung ist schon storniert.', 409);
  return p;
}
const pflichtgrund = (roh: Roh): string => text(roh.grund, 'Grund', { pflicht: true, max: 500 });

/** Falsch eingetragen: Die Prüfung bleibt lesbar, zählt aber nicht mehr. Der Mangel daraus schließt sich, die Frist rechnet sich neu. */
export function stornierePruefung(d: Daten, pruefungId: number, eingabe: unknown, wer: string, konto = ''): void {
  const p = nichtStorniert(finde(d.pruefungen, pruefungId, 'Diese Prüfung'));
  const roh = objekt(eingabe);
  const grund = pflichtgrund(roh);
  const a = findeArtikel(d, p.artikelId);
  // Steht der Tag auch unter „Zuletzt geprüft“, gälte das Gerät sonst weiter als geprüft.
  const angabe = (oderNull(roh.angabeEntfernen, w => janein(w, 'Zuletzt geprüft')) ?? false) && a.startPruefungen[p.pruefartId] === p.datum;
  const mangel = mangelAus(d, p);
  mitKorrektur(d, a, () => {
    p.storniert = { am: jetzt(), von: { konto, name: wer }, grund };
    if (angabe) delete a.startPruefungen[p.pruefartId];
  });
  protokolliere(d, a.id, wer, `Storniert: ${p.pruefart} vom ${tagDe(p.datum)}${angabe ? ', auch unter „Zuletzt geprüft“ entfernt' : ''}, Grund: ${grund}`);
  if (mangel) schliesseMangel(d, mangel, wer, `Die Prüfung war falsch eingetragen: ${grund}`, '', konto);
}

/**
 * Nur was aus einem Import stammt: Das hat hier niemand als Prüfung eingetragen, das Original steht woanders.
 * Alles andere lässt sich nur stornieren. Was gelöscht wurde, steht mit Grund im Protokoll.
 */
export function loescheImportierte(d: Daten, eingabe: unknown, wer: string, konto = ''): void {
  const roh = objekt(eingabe);
  const grund = pflichtgrund(roh);
  const auchAngabe = oderNull(roh.angabeEntfernen, w => janein(w, 'Zuletzt geprüft')) ?? false;
  const erlaubt = importierte(d);
  for (const pid of idListe(roh.ids)) {
    const p = finde(d.pruefungen, pid, 'Diese Prüfung');
    if (!erlaubt.has(pid)) throw new Eingabefehler(`${p.pruefart} vom ${tagDe(p.datum)} wurde hier eingetragen und lässt sich nur stornieren.`, 409);
    ohneSperre(d, p.artikelId);
    const a = findeArtikel(d, p.artikelId);
    const angabe = auchAngabe && p.bestanden && a.startPruefungen[p.pruefartId] === p.datum;
    const mangel = p.storniert ? undefined : mangelAus(d, p);
    mitKorrektur(d, a, () => {
      d.pruefungen = d.pruefungen.filter(x => x.id !== pid);
      if (angabe) delete a.startPruefungen[p.pruefartId];
    });
    for (const m of d.maengel) if (m.pruefungId === pid) m.pruefungId = null;
    protokolliere(d, a.id, wer, `Importierte Prüfung gelöscht: ${p.pruefart} vom ${tagDe(p.datum)}${angabe ? ', auch unter „Zuletzt geprüft“ entfernt' : ''}, Grund: ${grund}`);
    if (mangel) schliesseMangel(d, mangel, wer, `Die importierte Prüfung dazu wurde gelöscht: ${grund}`, '', konto);
  }
}

/** Legt die bisherigen Angaben als Fassung ab, bevor `neu` gilt. */
function berichtige<T extends { fassungen: Fassung[] }>(x: T, neu: Partial<T>, von: Konto, grund: string): void {
  const alt = Object.fromEntries((Object.keys(neu) as (keyof T & string)[]).filter(f => x[f] !== neu[f]).map(f => [f, x[f]])) as Fassung['alt'];
  x.fassungen.push({ bis: jetzt(), von, grund, alt });
  Object.assign(x, neu);
}

/** Tippfehler berichtigen. Das Ergebnis bleibt: Daran hängen Mangel und Status, dafür storniert man den Eintrag. */
export function aenderePruefung(d: Daten, pruefungId: number, eingabe: unknown, wer: string, konto = ''): void {
  const p = nichtStorniert(finde(d.pruefungen, pruefungId, 'Diese Prüfung'));
  const roh = objekt(eingabe);
  const { datum: tag, pruefer, prueferKonto, prueferFirma, druck, bemerkung } = pruefangaben({ ...roh, bestanden: p.bestanden }, wer, p);
  if (druck === null && p.druck !== null) throw new Eingabefehler('Der Prüfdruck lässt sich berichtigen, aber nicht entfernen.');
  const geaendert = [
    tag !== p.datum && `Datum ${tagDe(tag)} statt ${tagDe(p.datum)}`,
    pruefer !== p.pruefer && `Prüfer ${pruefer} statt ${p.pruefer || 'leer'}`,
    prueferFirma !== p.prueferFirma && `Firma ${prueferFirma || 'leer'} statt ${p.prueferFirma || 'leer'}`,
    druck !== p.druck && `Druck ${druck ?? 'leer'} statt ${p.druck ?? 'leer'}`,
    bemerkung !== p.bemerkung && `Bemerkung „${bemerkung}“ statt „${p.bemerkung}“`,
  ].filter(x => x !== false);
  if (geaendert.length === 0) return;
  const grund = pflichtgrund(roh);
  const a = findeArtikel(d, p.artikelId);
  const von = { konto, name: wer };
  mitKorrektur(d, a, () => berichtige(p, { datum: tag, pruefer, prueferKonto, prueferFirma, druck, bemerkung }, von, grund));
  // Bestätigt waren die alten Angaben. Für die neuen gilt es nur, wenn der Prüfer selbst berichtigt.
  if (p.bestaetigt) p.fassungen.at(-1)!.alt.bestaetigt = p.bestaetigt.am;
  if (p.befaehigung) Object.assign(p, nachweisAngaben(d, a, p, von));
  protokolliere(d, p.artikelId, wer, `Eintrag berichtigt, ${p.pruefart}: ${geaendert.join('; ')}. Grund: ${grund}`);
}

/** „Ich habe diese Prüfungen durchgeführt.“ Nur für die eigenen. */
export function bestaetige(d: Daten, eingabe: unknown, wer: string, konto = ''): void {
  for (const p of idListe(objekt(eingabe).ids).map(i => finde(d.pruefungen, i, 'Diese Prüfung'))) {
    if (!wartetAuf(p, konto)) throw new Eingabefehler('Eine dieser Prüfungen ist schon bestätigt oder wurde inzwischen geändert. Bitte neu öffnen.', 409);
    p.bestaetigt = { am: jetzt(), von: { konto, name: wer } };
    protokolliere(d, p.artikelId, wer, `Bestätigt: ${p.pruefart} vom ${tagDe(p.datum)} selbst durchgeführt`);
  }
}

export type NeuerBericht = Pick<Pruefbericht, 'datei' | 'art' | 'foto' | 'name' | 'summe'>;
const abgelegt = (b: NeuerBericht, von: Konto): Pruefbericht => ({ ...b, am: jetzt(), von, entfernt: null });

export function haengeBerichteAn(d: Daten, pruefungId: number, berichte: NeuerBericht[], wer: string, konto = ''): void {
  const p = nichtStorniert(finde(d.pruefungen, pruefungId, 'Diese Prüfung'));
  if (berichte.length === 0) throw new Eingabefehler('Es ist keine Datei ausgewählt.');
  // Endgültig Entfernte zählen nicht mit, sonst ließe sich nichts ersetzen.
  const da = [...p.berichte.filter(b => !b.entfernt), ...berichte];
  if (da.filter(b => !b.foto).length > BERICHTE_JE_PRUEFUNG) throw new Eingabefehler(`Höchstens ${BERICHTE_JE_PRUEFUNG} Prüfberichte je Prüfung.`, 409);
  if (da.filter(b => b.foto).length > BILDER_JE_EINTRAG) throw new Eingabefehler(`Höchstens ${BILDER_JE_EINTRAG} Bilder je Prüfung.`, 409);
  p.berichte.push(...berichte.map(b => abgelegt(b, { konto, name: wer })));
  const namen = berichte.filter(b => !b.foto).map(b => b.name);
  const fotos = berichte.length - namen.length;
  if (namen.length > 0) protokolliere(d, p.artikelId, wer, `Prüfbericht angehängt, ${p.pruefart} vom ${tagDe(p.datum)}: ${namen.join(', ')}`);
  if (fotos > 0) protokolliere(d, p.artikelId, wer, `${bilderText(fotos)} angehängt, ${p.pruefart} vom ${tagDe(p.datum)}`);
}

/** Falsche Datei. Der Vermerk mit der Prüfsumme bleibt an jeder Prüfung, die Datei löscht der Aufrufer. */
export function entferneBericht(d: Daten, datei: string, eingabe: unknown, wer: string, konto = ''): void {
  const betroffen = d.pruefungen.filter(p => p.berichte.some(b => b.datei === datei && !b.entfernt));
  if (betroffen.length === 0) throw new Eingabefehler('Diese Datei gibt es nicht (mehr).', 404);
  ohneSperre(d, ...betroffen.map(p => p.artikelId));
  const grund = pflichtgrund(objekt(eingabe));
  for (const p of betroffen) {
    const was = p.berichte.find(b => b.datei === datei)!.foto ? 'Bild' : 'Prüfbericht';
    p.berichte = p.berichte.map(b => (b.datei === datei ? { ...b, entfernt: { am: jetzt(), von: { konto, name: wer }, grund } } : b));
    protokolliere(d, p.artikelId, wer, `${was} entfernt, ${p.pruefart} vom ${tagDe(p.datum)}: ${grund}`);
  }
}

// --- Rest der Schlauchpflege -------------------------------------------

/**
 * Bis Version 1.20.0 gab es hier die Schlauchpflege. Was damals noch „Schmutzig“ oder „Trocknet“ war, gibt jemand frei,
 * der den Schlauch kennt. Von selbst wird keiner einsatzbereit.
 */
export function gebeSchlaeucheFrei(d: Daten, eingabe: unknown, wer: string): void {
  for (const aid of idListe(objekt(eingabe).ids)) {
    const a = findeArtikel(d, aid);
    if (a.status !== 'schmutzig' && a.status !== 'trocknet') throw new Eingabefehler(`${artikelName(d, a)} ist gerade „${STATUS_TEXT[a.status]}“ und muss nicht freigegeben werden.`, 409);
    if (wartetAufPruefung(d, a)) throw new Eingabefehler(`${artikelName(d, a)} hat die letzte Prüfung nicht bestanden. Bitte erst neu prüfen.`, 409);
    protokolliere(d, a.id, wer, `Einsatzbereit gemeldet (war „${STATUS_TEXT[a.status]}“)`);
    a.status = 'einsatzbereit';
  }
}

// --- Mängel ------------------------------------------------------------

const offeneMaengel = (d: Daten, artikelId: number) =>
  d.maengel.filter(m => m.artikelId === artikelId && m.behobenAm === null);

/** Merkt sich, dass ein Schlauch noch freigegeben werden muss. */
function merkePflege(a: Artikel): void {
  if (a.status === 'schmutzig' || a.status === 'trocknet') a.pflegeOffen = a.status;
}

const wartetAufPruefung = (d: Daten, a: Artikel): boolean =>
  pruefartenVon(a, kategorieVon(d, a)).some(p => durchgefallenAm(a, p.id, d.pruefungen) !== null);

/** Ist kein Mangel mehr offen, geht es zurück in Dienst – oder erst noch zur Nachprüfung. */
function gebeFrei(d: Daten, a: Artikel): void {
  if (a.status !== 'defekt' || offeneMaengel(d, a.id).length > 0) return;
  a.status = dienstStatus(a, kategorieVon(d, a), d.pruefungen);
  if (a.status !== 'defekt') a.pflegeOffen = null;
}

/** Fällt durch `aktion` die Prüfung weg, auf die ein Artikel noch gewartet hat, darf er nicht für immer „Defekt“ bleiben. */
function mitFreigabe(d: Daten, artikel: Artikel[], aktion: () => void): void {
  const wartend = artikel.filter(a => a.status === 'defekt' && wartetAufPruefung(d, a));
  aktion();
  for (const a of wartend) gebeFrei(d, a);
}

function meldeMangelAn(d: Daten, a: Artikel, beschreibung: string, von: string, am: string, eingetragenVon: Konto, pruefungId: number | null = null): Mangel {
  const mangel: Mangel = {
    id: neueId(d), artikelId: a.id, beschreibung, gemeldetVon: von, gemeldetAm: am,
    behobenAm: null, behobenVon: '', massnahme: '', bilder: [], bildSummen: {}, ausgeblendet: [], pruefungId,
    eingetragenAm: jetzt(), eingetragenVon, behobenEingetragenVon: null, fassungen: [],
  };
  d.maengel.push(mangel);
  merkePflege(a);
  a.status = 'defekt';
  return mangel;
}

const bilderText = (n: number) => (n === 1 ? 'Ein Bild' : `${n} Bilder`);

/** Bild-ID → Prüfsumme der schon gespeicherten Datei. */
export type NeueBilder = Record<string, string>;

export function meldeMangel(d: Daten, eingabe: unknown, wer: string, bildSummen: NeueBilder = {}, konto = ''): Mangel {
  const roh = objekt(eingabe);
  const a = aktiv(d, findeArtikel(d, id(roh.artikelId, 'Artikel')));
  const beschreibung = text(roh.beschreibung, 'Beschreibung', { pflicht: true, max: 2000 });
  const von = text(roh.gemeldetVon, 'Gemeldet von', { max: 80 }) || wer;
  const einsatzbereitBleiben = oderNull(roh.einsatzbereit, w => janein(w, 'Einsatzbereit')) ?? false;
  const { status, pflegeOffen } = a;
  const mangel = meldeMangelAn(d, a, beschreibung, von, heute(), { konto, name: wer });
  const bilder = Object.keys(bildSummen);
  // Kleiner Schönheitsfehler: Mangel notieren, Gerät bleibt im Dienst.
  if (einsatzbereitBleiben) Object.assign(a, { status, pflegeOffen });
  Object.assign(mangel, { bilder, bildSummen });
  protokolliere(d, a.id, wer, `Mangel gemeldet: ${beschreibung}${bilder.length > 0 ? ` (${bilderText(bilder.length)})` : ''}`);
  return mangel;
}

export function haengeBilderAn(d: Daten, mangelId: number, bildSummen: NeueBilder, wer: string): void {
  const bilder = Object.keys(bildSummen);
  const m = finde(d.maengel, mangelId, 'Diesen Mangel');
  if (bilder.length === 0) throw new Eingabefehler('Es ist kein Bild ausgewählt.');
  if (m.bilder.length + bilder.length > BILDER_JE_EINTRAG) throw new Eingabefehler(`Höchstens ${BILDER_JE_EINTRAG} Bilder je Mangel.`, 409);
  m.bilder.push(...bilder);
  Object.assign(m.bildSummen, bildSummen);
  protokolliere(d, m.artikelId, wer, `${bilderText(bilder.length)} zum Mangel: ${m.beschreibung}`);
}

/** Falsches oder unscharfes Bild. Die Datei bleibt, wer beheben darf, kann es noch ansehen. */
export function blendeBildAus(d: Daten, bild: string, eingabe: unknown, wer: string, konto = ''): void {
  const m = d.maengel.find(x => x.bilder.includes(bild));
  if (!m) throw new Eingabefehler('Dieses Bild gibt es nicht (mehr).', 404);
  const grund = pflichtgrund(objekt(eingabe));
  m.bilder = m.bilder.filter(b => b !== bild);
  m.ausgeblendet.push({ bild, am: jetzt(), von: { konto, name: wer }, grund, entfernt: false });
  protokolliere(d, m.artikelId, wer, `Bild ausgeblendet: ${grund}. Mangel: ${m.beschreibung}`);
}

/** Etwa weil eine Person darauf ist. Der Vermerk mit der Prüfsumme bleibt, die Datei löscht der Aufrufer. */
export function entferneBild(d: Daten, bild: string, eingabe: unknown, wer: string, konto = ''): void {
  ohneSperre(d, ...d.maengel.filter(x => [...x.bilder, ...x.ausgeblendet.map(b => b.bild)].includes(bild)).map(x => x.artikelId));
  if (d.maengel.some(x => x.bilder.includes(bild))) blendeBildAus(d, bild, eingabe, wer, konto);
  const m = d.maengel.find(x => x.ausgeblendet.some(b => b.bild === bild && !b.entfernt));
  if (!m) throw new Eingabefehler('Dieses Bild gibt es nicht (mehr).', 404);
  const grund = pflichtgrund(objekt(eingabe));
  m.ausgeblendet = m.ausgeblendet.map(b => (b.bild === bild ? { bild, am: jetzt(), von: { konto, name: wer }, grund, entfernt: true } : b));
  protokolliere(d, m.artikelId, wer, `Bild endgültig entfernt: ${grund}. Mangel: ${m.beschreibung}`);
}

export function behebeMangel(d: Daten, mangelId: number, eingabe: unknown, wer: string, konto = ''): void {
  const roh = objekt(eingabe);
  const m = finde(d.maengel, mangelId, 'Diesen Mangel');
  if (m.behobenAm !== null) throw new Eingabefehler('Dieser Mangel ist schon behoben.', 409);
  schliesseMangel(d, m, wer, text(roh.massnahme, 'Maßnahme', { max: 2000 }), text(roh.behobenVon, 'Behoben von', { max: 80 }), konto);
}

function schliesseMangel(d: Daten, m: Mangel, wer: string, massnahme: string, behobenVon: string, konto: string): void {
  Object.assign(m, { behobenAm: heute(), behobenVon: behobenVon || wer, massnahme, behobenEingetragenVon: { konto, name: wer } });
  const a = findeArtikel(d, m.artikelId);
  protokolliere(d, a.id, wer, `Mangel behoben: ${m.beschreibung}${massnahme ? ` – ${massnahme}` : ''}`);
  gebeFrei(d, a);
}

/** Beschreibung berichtigen, bei behobenen auch die Maßnahme. */
export function aendereMangel(d: Daten, mangelId: number, eingabe: unknown, wer: string, konto = ''): void {
  const roh = objekt(eingabe);
  const m = finde(d.maengel, mangelId, 'Diesen Mangel');
  const beschreibung = text(roh.beschreibung, 'Beschreibung', { pflicht: true, max: 2000 });
  const massnahme = m.behobenAm === null ? m.massnahme : text(roh.massnahme, 'Maßnahme', { max: 2000 });
  if (beschreibung === m.beschreibung && massnahme === m.massnahme) return;
  const grund = pflichtgrund(roh);
  if (beschreibung !== m.beschreibung) protokolliere(d, m.artikelId, wer, `Mangel berichtigt: ${beschreibung} (vorher: ${m.beschreibung}). Grund: ${grund}`);
  if (massnahme !== m.massnahme) protokolliere(d, m.artikelId, wer, `Maßnahme berichtigt: ${massnahme || 'leer'} (vorher: ${m.massnahme || 'leer'}). Grund: ${grund}`);
  berichtige(m, { beschreibung, massnahme }, { konto, name: wer }, grund);
}

// --- Stammdaten --------------------------------------------------------

function pruefeName(menge: { id: number; name: string }[], name: string, eigeneId: number | null): void {
  if (menge.some(e => e.id !== eigeneId && code(e.name) === code(name))) {
    throw new Eingabefehler(`„${name}" gibt es schon.`, 409);
  }
}

const ohneId = <T extends { id: number }>({ id: _id, ...rest }: T): Omit<T, 'id'> => rest;

export function speichereStandort(d: Daten, standortId: number | null, eingabe: unknown): Standort {
  const roh = objekt(eingabe);
  const bisher = standortId === null ? null : finde(d.standorte, standortId, 'Diesen Standort');
  const neueFelder = {
    name: text(roh.name, 'Name', { pflicht: true, max: 60 }),
    art: auswahl(roh.art, 'Art', ['fahrzeug', 'lager'] as const),
    info: text(roh.info, 'Zusatz', { max: 120 }),
    kennzeichen: text(roh.kennzeichen, 'Kennzeichen', { max: 20 }),
  };
  const felder = bisher ? fuehreZusammen(ohneId(bisher), neueFelder, roh.vorher, { name: 'Name', art: 'Art', info: 'Zusatz', kennzeichen: 'Kennzeichen' }) : neueFelder;
  pruefeName(d.standorte, felder.name, standortId);
  if (bisher) return Object.assign(bisher, felder);
  const neu: Standort = { id: neueId(d), ...felder };
  d.standorte.push(neu);
  return neu;
}

export function loescheStandort(d: Daten, standortId: number): void {
  finde(d.standorte, standortId, 'Diesen Standort');
  const belegt = d.artikel.filter(a => a.standortId === standortId);
  if (belegt.some(a => a.status !== 'ausgemustert')) {
    throw new Eingabefehler('Hier liegt noch etwas. Bitte zuerst umlagern.', 409);
  }
  if (d.material.some(m => m.standortId === standortId)) {
    throw new Eingabefehler('Hier liegt noch Verbrauchsmaterial. Bitte zuerst umlagern.', 409);
  }
  for (const a of belegt) a.standortId = null;
  d.reservierungen = d.reservierungen.filter(r => r.standortId !== standortId);
  d.standorte = d.standorte.filter(s => s.id !== standortId);
}

function kategorieFelder(d: Daten, roh: Roh, bisher: Kategorie | null) {
  const pruefarten = liste(roh.pruefarten ?? [], 'Prüfungen').map(w => pruefartFelder(d, objekt(w, 'Prüfung'), bisher?.pruefarten ?? []));
  if (new Set(pruefarten.map(p => p.id)).size !== pruefarten.length) throw new Eingabefehler('Prüfung ist doppelt.');
  return {
    name: text(roh.name, 'Name', { pflicht: true, max: 60 }),
    art: bisher?.art ?? 'geraet',
    praefix: text(roh.praefix, 'Nummernkürzel', { max: 20 }),
    maxAlterJahre: oderNull(roh.maxAlterJahre, w => ganzzahl(w, 'Höchstalter', 1, 100)),
    pruefungGeraetewart: false,
    pruefarten,
  };
}

export function speichereKategorie(d: Daten, kategorieId: number | null, eingabe: unknown, wer: string): Kategorie {
  const bisher = kategorieId === null ? null : finde(d.kategorien, kategorieId, 'Diese Kategorie');
  const roh = objekt(eingabe);
  let felder = kategorieFelder(d, roh, bisher);
  if (bisher) felder = fuehreZusammen(ohneId(bisher), felder, roh.vorher, { name: 'Name', praefix: 'Nummernkürzel', maxAlterJahre: 'Höchstalter', pruefarten: 'Prüfungen' });
  pruefeName(d.kategorien, felder.name, kategorieId);
  if (bisher) {
    const betroffen = d.artikel.filter(a => a.kategorieId === bisher.id);
    const vorher = new Map(betroffen.map(a => [a.id, a.status]));
    mitFreigabe(d, betroffen, () => Object.assign(bisher, felder));
    for (const a of betroffen.filter(x => x.status !== vorher.get(x.id))) {
      protokolliere(d, a.id, wer, `Jetzt ${STATUS_TEXT[a.status]} statt ${STATUS_TEXT[vorher.get(a.id)!]}: In der Kategorie ${bisher.name} ist die Prüfung entfallen, auf die gewartet wurde`);
    }
    return bisher;
  }
  const neu: Kategorie = { id: neueId(d), ...felder };
  d.kategorien.push(neu);
  return neu;
}

export function loescheKategorie(d: Daten, kategorieId: number): void {
  finde(d.kategorien, kategorieId, 'Diese Kategorie');
  const anzahl = d.artikel.filter(a => a.kategorieId === kategorieId).length;
  if (anzahl > 0) throw new Eingabefehler(`Zu dieser Kategorie gibt es noch ${anzahl} Artikel.`, 409);
  d.kategorien = d.kategorien.filter(k => k.id !== kategorieId);
}

// --- Verbrauchsmaterial -------------------------------------------------

export function speichereMaterial(d: Daten, materialId: number | null, eingabe: unknown): Material {
  const roh = objekt(eingabe);
  const bisher = materialId === null ? null : finde(d.material, materialId, 'Dieses Material');
  const neueFelder = {
    name: text(roh.name, 'Name', { pflicht: true, max: 80 }),
    einheit: text(roh.einheit, 'Einheit', { max: 20 }) || 'Stück',
    mindestbestand: zahl(roh.mindestbestand, 'Mindestbestand', 0, 1e6),
    standortId: pruefeStandort(d, roh.standortId),
  };
  const felder = bisher ? fuehreZusammen({ name: bisher.name, einheit: bisher.einheit, mindestbestand: bisher.mindestbestand, standortId: bisher.standortId },
    neueFelder, roh.vorher, { name: 'Name', einheit: 'Einheit', mindestbestand: 'Mindestbestand', standortId: 'Standort' }) : neueFelder;
  pruefeName(d.material, felder.name, materialId);
  if (bisher) return Object.assign(bisher, felder);
  const neu: Material = { id: neueId(d), ...felder, bestand: zahl(roh.bestand, 'Bestand', 0, 1e6), buchungen: [] };
  d.material.push(neu);
  return neu;
}

export function loescheMaterial(d: Daten, materialId: number): void {
  finde(d.material, materialId, 'Dieses Material');
  d.material = d.material.filter(m => m.id !== materialId);
}

const BUCHUNGEN_BEHALTEN = 100;

/** Zugang (positiv) oder Entnahme (negativ). */
export function bucheMaterial(d: Daten, materialId: number, eingabe: unknown, wer: string): Material {
  const roh = objekt(eingabe);
  const m = finde(d.material, materialId, 'Dieses Material');
  const menge = zahl(roh.menge, 'Menge', -1e6, 1e6);
  if (menge === 0) throw new Eingabefehler('Menge fehlt.');
  // Auf Tausendstel runden, sonst wird aus 0,3 − 0,1 irgendwann 0,19999.
  const neu = Math.round((m.bestand + menge) * 1000) / 1000;
  if (neu < 0) throw new Eingabefehler(`Es sind nur noch ${m.bestand} ${m.einheit} da.`, 409);
  m.bestand = neu;
  m.buchungen.unshift({ zeit: new Date().toISOString(), wer, menge, grund: text(roh.grund, 'Grund') });
  m.buchungen.length = Math.min(m.buchungen.length, BUCHUNGEN_BEHALTEN);
  return m;
}

// --- Fahrzeugkalender ---------------------------------------------------

function reservierungFelder(d: Daten, eingabe: unknown, wer: string, eigeneId: number | null): Omit<Reservierung, 'id' | 'angelegtVon'> {
  const roh = objekt(eingabe);
  const fahrzeug = finde(d.standorte, id(roh.standortId, 'Fahrzeug'), 'Dieses Fahrzeug');
  if (fahrzeug.art !== 'fahrzeug') throw new Eingabefehler('Reservieren lassen sich nur Fahrzeuge.');
  const von = zeitpunkt(roh.von, 'Von');
  const bis = zeitpunkt(roh.bis, 'Bis');
  if (bis <= von) throw new Eingabefehler('Das Ende muss nach dem Beginn liegen.');
  const konflikt = d.reservierungen.find(r => r.id !== eigeneId && r.standortId === fahrzeug.id && r.von < bis && von < r.bis);
  if (konflikt) throw new Eingabefehler(`${fahrzeug.name} ist da schon reserviert: ${konflikt.zweck} (${konflikt.wer}).`, 409);
  return {
    standortId: fahrzeug.id, von, bis,
    zweck: text(roh.zweck, 'Zweck', { pflicht: true, max: 200 }),
    wer: text(roh.wer, 'Wer', { max: 80 }) || wer,
  };
}

export function reserviere(d: Daten, eingabe: unknown, wer: string, angelegtVon = ''): Reservierung {
  const neu: Reservierung = { ...reservierungFelder(d, eingabe, wer, null), id: neueId(d), angelegtVon };
  d.reservierungen.push(neu);
  return neu;
}

export function aendereReservierung(d: Daten, reservierungId: number, eingabe: unknown, wer: string): void {
  Object.assign(finde(d.reservierungen, reservierungId, 'Diese Reservierung'), reservierungFelder(d, eingabe, wer, reservierungId));
}

export function loescheReservierung(d: Daten, reservierungId: number): void {
  finde(d.reservierungen, reservierungId, 'Diese Reservierung');
  d.reservierungen = d.reservierungen.filter(r => r.id !== reservierungId);
}

// --- Laden und Einspielen ----------------------------------------------

/**
 * Prüft einen kompletten Datenbestand (Import oder Datei auf der Platte) und
 * baut ihn Feld für Feld neu auf. Unbekannte Felder fallen weg, kaputte
 * Verweise lehnen die ganze Datei ab.
 */
const GRUNDLAGE = 'DGUV Grundsatz 305-002';
/** Namen aus der Startausstattung, deren Abstände dem Grundsatz folgen. Elektrik, Feuerlöscher und Fahrzeuge haben eigene Regeln. */
const MITGELIEFERT = new Set(['Druckprüfung', 'Sicht-, Druck- und Saugprüfung', 'Sicht- und Funktionsprüfung', 'Sicht-, Funktions- und Belastungsprüfung',
  'Sicht- und Belastungsprüfung', 'Sichtprüfung', 'Funktions- und Belastungsprüfung', 'Prüfung alle 5 Jahre']);
export const uebernimmGrundlage = (name: string): string => (MITGELIEFERT.has(name) ? GRUNDLAGE : '');

export function pruefeDaten(eingabe: unknown): Daten {
  const roh = objekt(eingabe, 'Datei');
  if (roh.version !== 1) throw new Eingabefehler('Das ist keine Sicherung aus dem Gerätewart.');

  const ids = new Set<number>();
  const eindeutig = (wert: unknown): number => {
    const n = id(wert);
    if (ids.has(n)) throw new Eingabefehler(`Die ID ${n} kommt doppelt vor.`);
    ids.add(n);
    return n;
  };
  const lang = { max: 5000 };
  const konto = (wert: unknown): Konto => { const k = objekt(wert, 'Konto'); return { konto: text(k.konto, 'Konto'), name: text(k.name, 'Name') }; };
  const zeitstempel = (wert: unknown): string => {
    const zeit = text(wert, 'Zeitpunkt', { pflicht: true });
    if (Number.isNaN(Date.parse(zeit))) throw new Eingabefehler('Ungültiger Zeitpunkt.');
    return zeit;
  };

  const pruefart = (x: unknown): Pruefart => {
    const p = objekt(x, 'Prüfung');
    return {
      // Fehlt bis Version 1.13.0. Nur bei den mitgelieferten Prüfungen ist klar, wonach sie gehen.
      grundlage: p.grundlage === undefined ? uebernimmGrundlage(text(p.name, 'Prüfung')) : text(p.grundlage, 'Prüfgrundlage'),
      id: eindeutig(p.id),
      name: text(p.name, 'Prüfung', { pflicht: true }),
      intervallMonate: ganzzahl(p.intervallMonate, 'Prüfabstand', 0, 240),
      checkliste: liste(p.checkliste ?? [], 'Checkliste').map(y => text(y, 'Prüfpunkt', { pflicht: true })),
    };
  };
  const kategorien: Kategorie[] = liste(roh.kategorien, 'Kategorien').map(w => {
    const k = objekt(w, 'Kategorie');
    const name = text(k.name, 'Kategorie', { pflicht: true });
    const art = auswahl(k.art, 'Art', ['schlauch', 'geraet'] as const);
    return {
      id: eindeutig(k.id),
      name,
      art,
      praefix: text(k.praefix, 'Nummernkürzel'),
      maxAlterJahre: oderNull(k.maxAlterJahre, x => ganzzahl(x, 'Höchstalter', 1, 100)),
      pruefungGeraetewart: janein(k.pruefungGeraetewart ?? false, 'Prüfung durch den Gerätewart'),
      pruefarten: liste(k.pruefarten, 'Prüfungen').map(pruefart),
    };
  });
  const standorte: Standort[] = liste(roh.standorte, 'Standorte').map(w => {
    const s = objekt(w, 'Standort');
    return {
      id: eindeutig(s.id),
      name: text(s.name, 'Standort', { pflicht: true }),
      art: auswahl(s.art, 'Art', ['fahrzeug', 'lager'] as const),
      info: text(s.info, 'Zusatz'),
      kennzeichen: text(s.kennzeichen, 'Kennzeichen'),
    };
  });
  const kategorieIds = new Set(kategorien.map(k => k.id));
  const standortIds = new Set(standorte.map(s => s.id));
  const codes = new Set<string>();

  const artikel: Artikel[] = liste(roh.artikel, 'Artikel').map(w => {
    const a = objekt(w, 'Artikel');
    const nummer = text(a.nummer, 'Nummer', { pflicht: true });
    const kategorieId = id(a.kategorieId, 'Kategorie');
    const standortId = oderNull(a.standortId, x => id(x, 'Standort'));
    if (!kategorieIds.has(kategorieId)) throw new Eingabefehler(`${nummer}: Kategorie fehlt in der Datei.`);
    if (standortId !== null && !standortIds.has(standortId)) throw new Eingabefehler(`${nummer}: Standort fehlt in der Datei.`);
    const barcodes = liesBarcodes(a);
    for (const c of new Set([nummer, ...barcodesVon(barcodes)].map(code))) {
      if (codes.has(c)) throw new Eingabefehler(`${nummer}: Nummer oder Barcode kommt doppelt vor.`);
      codes.add(c);
    }
    const startPruefungen: Record<string, string> = {};
    for (const [k, v] of Object.entries(objekt(a.startPruefungen ?? {}, 'Letzte Prüfungen'))) {
      startPruefungen[String(id(Number(k)))] = datum(v, `${nummer}: letzte Prüfung`);
    }
    const fristen: Artikel['fristen'] = {};
    for (const [k, v] of Object.entries(objekt(a.fristen ?? {}, 'Fristen'))) {
      const f = objekt(v, 'Frist');
      fristen[String(id(Number(k)))] = {
        intervallMonate: oderNull(f.intervallMonate, x => ganzzahl(x, 'Prüfabstand', 0, 240)),
        termin: oderNull(f.termin, x => {
          const t = objekt(x, 'Termin');
          return { am: datum(t.am, `${nummer}: nächster Termin`), letzte: oderNull(t.letzte, y => datum(y, `${nummer}: letzte Prüfung`)) };
        }),
        ...(f.entfaellt === true && { entfaellt: true as const }),
      };
    }
    return {
      eigenePruefarten: liste(a.eigenePruefarten ?? [], 'Prüfungen').map(pruefart), fristen,
      id: eindeutig(a.id), kategorieId, nummer, ...barcodes, standortId, startPruefungen,
      bezeichnung: text(a.bezeichnung, 'Name'),
      // Fehlt bis Version 1.11.3.
      barcodeMoeglich: a.barcodeMoeglich !== false,
      // Fehlt bis Version 1.16.0.
      sperre: oderNull(a.sperre, x => { const s = objekt(x, 'Sperre'); return { am: zeitstempel(s.am), von: konto(s.von), grund: text(s.grund, 'Grund', { max: 500 }) }; }),
      hersteller: text(a.hersteller, 'Hersteller'),
      seriennummer: text(a.seriennummer, 'Seriennummer'),
      baujahr: oderNull(a.baujahr, x => ganzzahl(x, 'Baujahr', 1900, 2200)),
      laenge: oderNull(a.laenge, x => zahl(x, 'Länge', 0, 1000)),
      fach: text(a.fach, 'Fach'),
      status: auswahl(a.status, `${nummer}: Status`, STATUS),
      // Fehlt bis Version 1.11.1.
      pflegeOffen: oderNull(a.pflegeOffen, x => auswahl(x, `${nummer}: Pflege`, ['schmutzig', 'trocknet'] as const)),
      ausmusternAm: oderNull(a.ausmusternAm, x => datum(x, `${nummer}: Ausmustern am`)),
      ausgabe: oderNull(a.ausgabe, x => {
        const g = objekt(x, 'Ausgabe');
        return {
          an: text(g.an, 'Ausgegeben an', { pflicht: true }),
          seit: datum(g.seit, 'Ausgegeben am'),
          rueckgabeBis: oderNull(g.rueckgabeBis, y => datum(y, 'Rückgabe bis')),
        };
      }),
      bemerkung: text(a.bemerkung, 'Bemerkung', lang),
    };
  });
  const artikelIds = new Set(artikel.map(a => a.id));
  const artikelRef = (wert: unknown): number => {
    const n = id(wert, 'Artikel');
    if (!artikelIds.has(n)) throw new Eingabefehler(`Ein Eintrag verweist auf den fehlenden Artikel ${n}.`);
    return n;
  };

  // Alles Folgende fehlt bis Version 1.13.0.
  const fassungen = (wert: unknown): Fassung[] => liste(wert ?? [], 'Fassungen').map(x => {
    const f = objekt(x, 'Fassung');
    const alt: Fassung['alt'] = {};
    for (const [k, v] of Object.entries(objekt(f.alt, 'Fassung'))) alt[text(k, 'Feld')] = typeof v === 'number' || v === null ? v : text(v, 'Fassung', lang);
    return { bis: zeitstempel(f.bis), von: konto(f.von), grund: text(f.grund, 'Grund', { max: 500 }), alt };
  });

  const pruefungen: Pruefung[] = liste(roh.pruefungen, 'Prüfungen').map(w => {
    const p = objekt(w, 'Prüfung');
    return {
      id: eindeutig(p.id), artikelId: artikelRef(p.artikelId), pruefartId: id(p.pruefartId, 'Prüfart'),
      pruefart: text(p.pruefart, 'Prüfart'), datum: datum(p.datum, 'Prüfdatum'),
      bestanden: janein(p.bestanden, 'Ergebnis'), pruefer: text(p.pruefer, 'Prüfer'),
      druck: oderNull(p.druck, x => zahl(x, 'Prüfdruck', 0, 1000)), bemerkung: text(p.bemerkung, 'Bemerkung', lang),
      checkliste: liste(p.checkliste ?? [], 'Checkliste').map(x => {
        const c = objekt(x, 'Prüfpunkt');
        return { punkt: text(c.punkt, 'Prüfpunkt'), ok: janein(c.ok, 'Prüfpunkt') };
      }),
      prueferKonto: text(p.prueferKonto, 'Konto'), prueferFirma: text(p.prueferFirma, 'Firma'), grundlage: text(p.grundlage, 'Prüfgrundlage'),
      eingetragenAm: oderNull(p.eingetragenAm, zeitstempel), eingetragenVon: oderNull(p.eingetragenVon, konto), nachtragGrund: text(p.nachtragGrund, 'Grund', { max: 500 }),
      storniert: oderNull(p.storniert, x => {
        const s = objekt(x, 'Storno');
        return { am: zeitstempel(s.am), von: konto(s.von), grund: text(s.grund, 'Grund', { max: 500 }) };
      }),
      fassungen: fassungen(p.fassungen),
      // Alles Folgende fehlt bis Version 1.15.0.
      befaehigung: oderNull(p.befaehigung, x => {
        const b = objekt(x, 'Befähigung');
        return { art: auswahl(b.art, 'Befähigung', ['gueltig', 'ungueltig', 'fehlt', 'extern'] as const), text: text(b.text, 'Befähigung', lang) };
      }),
      bestaetigt: oderNull(p.bestaetigt, x => { const b = objekt(x, 'Bestätigung'); return { am: zeitstempel(b.am), von: konto(b.von) }; }),
      berichte: liste(p.berichte ?? [], 'Prüfberichte').map(x => {
        const b = objekt(x, 'Prüfbericht');
        const [datei, summe] = [text(b.datei, 'Prüfbericht'), text(b.summe, 'Prüfsumme')];
        if (!BILD_ID.test(datei) || !/^[0-9a-f]{64}$/.test(summe)) throw new Eingabefehler('Ein Prüfbericht ist falsch eingetragen.');
        return {
          datei, summe, art: auswahl(b.art, 'Prüfbericht', ['pdf', 'jpg'] as const), ...(b.foto === true && { foto: true as const }), name: text(b.name, 'Prüfbericht'), am: zeitstempel(b.am), von: konto(b.von),
          entfernt: oderNull(b.entfernt, y => { const e = objekt(y, 'Prüfbericht'); return { am: zeitstempel(e.am), von: konto(e.von), grund: text(e.grund, 'Grund', { max: 500 }) }; }),
        };
      }),
    };
  });
  const pruefungIds = new Set(pruefungen.map(p => p.id));
  const bildIds = new Set<string>();
  const bildRef = (wert: unknown): string => {
    const b = text(wert, 'Bild');
    // Ein Bild gehört zu genau einem Mangel – daran hängt, wer es sehen darf.
    if (!BILD_ID.test(b) || bildIds.has(b)) throw new Eingabefehler('Ein Bild ist falsch oder doppelt eingetragen.');
    bildIds.add(b);
    return b;
  };
  const maengel: Mangel[] = liste(roh.maengel, 'Mängel').map(w => {
    const m = objekt(w, 'Mangel');
    return {
      id: eindeutig(m.id), artikelId: artikelRef(m.artikelId),
      beschreibung: text(m.beschreibung, 'Beschreibung', lang), gemeldetVon: text(m.gemeldetVon, 'Gemeldet von'),
      gemeldetAm: datum(m.gemeldetAm, 'Gemeldet am'), behobenAm: oderNull(m.behobenAm, x => datum(x, 'Behoben am')),
      behobenVon: text(m.behobenVon, 'Behoben von'), massnahme: text(m.massnahme, 'Maßnahme', lang),
      bilder: liste(m.bilder ?? [], 'Bilder').map(bildRef),
      bildSummen: Object.fromEntries(Object.entries(objekt(m.bildSummen ?? {}, 'Bilder')).map(([b, s]) => {
        if (!BILD_ID.test(b) || !/^[0-9a-f]{64}$/.test(String(s))) throw new Eingabefehler('Die Prüfsumme eines Bildes ist ungültig.');
        return [b, String(s)];
      })),
      ausgeblendet: liste(m.ausgeblendet ?? [], 'Bilder').map(x => {
        const b = objekt(x, 'Bild');
        return { bild: bildRef(b.bild), am: zeitstempel(b.am), von: konto(b.von), grund: text(b.grund, 'Grund', { max: 500 }), entfernt: janein(b.entfernt, 'Bild') };
      }),
      eingetragenAm: oderNull(m.eingetragenAm, zeitstempel), eingetragenVon: oderNull(m.eingetragenVon, konto),
      behobenEingetragenVon: oderNull(m.behobenEingetragenVon, konto), fassungen: fassungen(m.fassungen),
      // Fehlt bis Version 1.11.1. Die Prüfung kann inzwischen gelöscht sein.
      pruefungId: oderNull(m.pruefungId, x => (pruefungIds.has(Number(x)) ? id(x) : null)),
    };
  });
  const standortRef = (wert: unknown): number => {
    const n = id(wert, 'Standort');
    if (!standortIds.has(n)) throw new Eingabefehler(`Ein Eintrag verweist auf den fehlenden Standort ${n}.`);
    return n;
  };
  const material: Material[] = liste(roh.material ?? [], 'Material').map(w => {
    const m = objekt(w, 'Material');
    return {
      id: eindeutig(m.id), name: text(m.name, 'Material', { pflicht: true }), einheit: text(m.einheit, 'Einheit'),
      bestand: zahl(m.bestand, 'Bestand', 0, 1e9), mindestbestand: zahl(m.mindestbestand, 'Mindestbestand', 0, 1e9),
      standortId: oderNull(m.standortId, standortRef),
      buchungen: liste(m.buchungen ?? [], 'Materialbuchungen').map(x => {
        const b = objekt(x, 'Materialbuchung');
        return {
          zeit: zeitstempel(b.zeit), wer: text(b.wer, 'Benutzer'), menge: zahl(b.menge, 'Menge', -1e9, 1e9), grund: text(b.grund, 'Grund'),
        };
      }),
    };
  });
  const reservierungen: Reservierung[] = liste(roh.reservierungen ?? [], 'Reservierungen').map(w => {
    const r = objekt(w, 'Reservierung');
    return {
      id: eindeutig(r.id), standortId: standortRef(r.standortId), von: zeitpunkt(r.von, 'Von'), bis: zeitpunkt(r.bis, 'Bis'),
      zweck: text(r.zweck, 'Zweck'), wer: text(r.wer, 'Benutzer'), angelegtVon: text(r.angelegtVon ?? '', 'Benutzer'),
    };
  });
  const verlauf = liste(roh.verlauf, 'Verlauf').map(w => {
    const v = objekt(w, 'Verlauf');
    return {
      id: eindeutig(v.id), artikelId: artikelRef(v.artikelId), zeit: zeitstempel(v.zeit), wer: text(v.wer, 'Benutzer'),
      text: text(v.text, 'Verlauf', { max: 10000 }),
    };
  });

  // Fehlt in Sicherungen bis Version 1.2.0.
  const gruppen = liste(roh.gruppen ?? [], 'Gruppen').map(w => ({ id: eindeutig(objekt(w, 'Gruppe').id), ...gruppeFelder(w) }));
  // Fehlt in Sicherungen aus Version 1.0.
  const benachrichtigungen = liste(roh.benachrichtigungen ?? [], 'Benachrichtigungen').map(w => ({
    id: eindeutig(objekt(w, 'Benachrichtigung').id), ...benachrichtigungFelder(w, gruppen),
  }));

  // Auch über die gemerkte Zahl, damit gelöschte IDs nicht wiederverwendet werden.
  let naechsteId = ganzzahl(roh.naechsteId, 'Nächste ID', 1, Number.MAX_SAFE_INTEGER);
  for (const n of ids) if (n >= naechsteId) naechsteId = n + 1;

  return { version: 1, naechsteId, kategorien, standorte, artikel, pruefungen, maengel, material, reservierungen, verlauf, gruppen, benachrichtigungen, nummernZeigen: roh.nummernZeigen === true, ausgabeZeigen: roh.ausgabeZeigen !== false, rechte: pruefeRechte(roh.rechte, kategorien),
    // Fehlt bis Version 1.16.0.
    aufbewahrung: roh.aufbewahrung === undefined ? AUFBEWAHRUNG() : { ...aufbewahrungFelder(roh.aufbewahrung), zuletzt: oderNull(objekt(roh.aufbewahrung).zuletzt, x => { const z = objekt(x, 'Aufbewahrung'); return { am: zeitstempel(z.am), von: konto(z.von) }; }) } };
}
