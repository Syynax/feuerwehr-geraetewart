import type { Artikel, ArtikelAnsicht, ArtikelArt, Daten, Dringlichkeit, Faelligkeit, Kategorie, Kennzahlen, Material, Pruefart, Pruefung, Status } from '../typen';

/** Namen, die mehr als einmal vorkommen. Schläuche heißen fast alle gleich. */
function mehrfacheNamen(d: Daten): Set<string> {
  const gesehen = new Set<string>();
  const mehrfach = new Set<string>();
  for (const a of d.artikel) (gesehen.has(a.bezeichnung) ? mehrfach : gesehen).add(a.bezeichnung);
  return mehrfach;
}

const kennung = (d: Daten, a: Artikel, mehrfach: Set<string>): string =>
  (d.nummernZeigen ? a.nummer : mehrfach.has(a.bezeichnung) ? a.barcode : '');

/** Name zuerst, Kennung dahinter – in Meldungen und Nachrichten überall gleich. */
export function artikelName(d: Daten, a: Artikel): string {
  const k = kennung(d, a, mehrfacheNamen(d));
  return k ? `${a.bezeichnung} (${k})` : a.bezeichnung;
}

/** Ab so vielen Tagen vor Ablauf gilt eine Prüfung als "bald fällig". */
export const VORLAUF_TAGE = 30;

/** Heutiges Datum in der Zeitzone des Add-ons (nicht UTC – sonst stimmt es nachts nicht). */
export function heute(jetzt = new Date()): string {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${jetzt.getFullYear()}-${z(jetzt.getMonth() + 1)}-${z(jetzt.getDate())}`;
}

export function istDatum(wert: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(wert)) return false;
  const d = new Date(`${wert}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === wert;
}

/** Monate addieren; der 31. rutscht auf den letzten Tag des Zielmonats. */
export function plusMonate(datum: string, monate: number): string {
  const [j, m, t] = datum.split('-').map(Number);
  const letzterTag = new Date(Date.UTC(j, m - 1 + monate + 1, 0)).getUTCDate();
  return new Date(Date.UTC(j, m - 1 + monate, Math.min(t, letzterTag))).toISOString().slice(0, 10);
}

export function plusTage(datum: string, tage: number): string {
  const d = new Date(`${datum}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

export function dringlichkeit(faelligAm: string | null, stichtag: string): Dringlichkeit {
  if (faelligAm === null || faelligAm < stichtag) return 'ueberfaellig';
  return faelligAm <= plusTage(stichtag, VORLAUF_TAGE) ? 'bald' : 'ok';
}

/** Was bei diesem Artikel zu prüfen ist: die Prüfungen der Kategorie mit seinen Abständen, dann seine eigenen. */
export function pruefartenVon(a: Pick<Artikel, 'eigenePruefarten' | 'fristen'>, kategorie: Kategorie): Pruefart[] {
  return [...kategorie.pruefarten.map(p => ({ ...p, intervallMonate: a.fristen[p.id]?.intervallMonate ?? p.intervallMonate })), ...a.eigenePruefarten];
}

/** Gehört zu jeder Wäsche eine Prüfung? */
export const pruefungBeimWaschen = (a: Pick<Artikel, 'eigenePruefarten' | 'fristen'>, kategorie: Kategorie): boolean =>
  pruefartenVon(a, kategorie).some(p => p.intervallMonate === 0);

/** Ohne Prüfdruck ist eine bestandene Druckprüfung nicht nachvollziehbar. */
export const brauchtDruck = (art: ArtikelArt, p: Pick<Pruefart, 'name'>): boolean => art === 'schlauch' && /druck/i.test(p.name);

/** Älteres gilt als nachgetragen und braucht einen Grund. */
export const NACHTRAG_TAGE = 14;
export const istNachtrag = (tag: string, stichtag: string): boolean => tag < plusTage(stichtag, -NACHTRAG_TAGE);

/** Datum der letzten bestandenen Prüfung. Nur eine bestandene setzt die Frist zurück. */
export function letztePruefung(a: Pick<Artikel, 'id' | 'startPruefungen'>, pruefartId: number, pruefungen: Pruefung[]): string | null {
  let letzte: string | null = a.startPruefungen[pruefartId] ?? null;
  for (const e of pruefungen) {
    if (e.artikelId === a.id && e.pruefartId === pruefartId && e.bestanden && !e.storniert && (letzte === null || e.datum > letzte)) letzte = e.datum;
  }
  return letzte;
}

/** Datum, an dem diese Prüfung zuletzt nicht bestanden wurde, solange seitdem keine bestanden ist. */
export function durchgefallenAm(a: Pick<Artikel, 'id' | 'startPruefungen'>, pruefartId: number, pruefungen: Pruefung[]): string | null {
  let letzte: Pruefung | null = null;
  for (const e of pruefungen) {
    if (e.artikelId !== a.id || e.pruefartId !== pruefartId || e.storniert) continue;
    if (letzte === null || e.datum > letzte.datum || (e.datum === letzte.datum && e.id > letzte.id)) letzte = e;
  }
  return letzte && !letzte.bestanden && !((a.startPruefungen[pruefartId] ?? '') > letzte.datum) ? letzte.datum : null;
}

/** Wohin ein Artikel ohne offene Mängel gehört: erst nach bestandener Nachprüfung und Pflege wieder in Dienst. */
export function dienstStatus(a: Artikel, kategorie: Kategorie, pruefungen: Pruefung[]): Exclude<Status, 'ausgemustert'> {
  const offen = pruefartenVon(a, kategorie).filter(p => durchgefallenAm(a, p.id, pruefungen) !== null);
  if (kategorie.art === 'geraet') return offen.length > 0 ? 'defekt' : 'einsatzbereit';
  if (offen.some(p => p.intervallMonate > 0)) return 'defekt';
  // Die Druckprüfung ohne feste Frist gehört zur Wäsche, dort wird sie nachgeholt.
  return offen.length > 0 ? 'schmutzig' : a.pflegeOffen ?? 'einsatzbereit';
}

/**
 * Fälligkeiten werden immer frisch aus den Prüfungen berechnet und nirgends
 * gespeichert. Ändert jemand das Intervall oder storniert eine versehentliche
 * Prüfung, stimmt die Anzeige sofort.
 */
export function faelligkeiten(
  artikel: Artikel,
  kategorie: Kategorie,
  pruefungen: Pruefung[],
  stichtag: string,
): Faelligkeit[] {
  return pruefartenVon(artikel, kategorie).map(p => {
    const letzte = letztePruefung(artikel, p.id, pruefungen);
    const termin = artikel.fristen[p.id]?.termin;
    // Wird eine versehentliche Prüfung storniert, gilt der gesetzte Termin von selbst wieder.
    const vonHand = Boolean(termin && (letzte === null || (termin.letzte !== null && letzte <= termin.letzte)));
    const ergebnis = { pruefartId: p.id, name: p.name, letzte, intervallMonate: p.intervallMonate, vonHand, nachpruefung: false };
    const durchgefallen = durchgefallenAm(artikel, p.id, pruefungen);
    if (durchgefallen) return { ...ergebnis, naechste: durchgefallen, dringlichkeit: 'ueberfaellig', nachpruefung: true };
    if (!vonHand && p.intervallMonate === 0) return { ...ergebnis, naechste: null, dringlichkeit: 'ok' };
    const naechste = vonHand ? termin!.am : letzte === null ? null : plusMonate(letzte, p.intervallMonate);
    return { ...ergebnis, naechste, dringlichkeit: dringlichkeit(naechste, stichtag) };
  });
}

export function artikelAnsichten(daten: Daten, stichtag: string): ArtikelAnsicht[] {
  const kategorien = new Map(daten.kategorien.map(k => [k.id, k]));
  const pruefungen = new Map<number, Pruefung[]>();
  for (const p of daten.pruefungen) {
    const liste = pruefungen.get(p.artikelId);
    if (liste) liste.push(p);
    else pruefungen.set(p.artikelId, [p]);
  }
  const maengel = new Map<number, number>();
  for (const m of daten.maengel) {
    if (m.behobenAm === null) maengel.set(m.artikelId, (maengel.get(m.artikelId) ?? 0) + 1);
  }

  const mehrfach = mehrfacheNamen(daten);
  return daten.artikel.map(a => {
    const k = kategorien.get(a.kategorieId)!;
    const aktiv = a.status !== 'ausgemustert';
    const altersende = k.maxAlterJahre && a.baujahr ? `${a.baujahr + k.maxAlterJahre}-12-31` : null;
    const ende = aktiv ? a.ausmusternAm ?? altersende : null;
    return {
      ...a,
      art: k.art,
      kennung: kennung(daten, a, mehrfach),
      // Ausgemustertes muss niemand mehr prüfen.
      faelligkeiten: aktiv ? faelligkeiten(a, k, pruefungen.get(a.id) ?? [], stichtag) : [],
      ausmustern: ende ? { datum: ende, dringlichkeit: dringlichkeit(ende, stichtag) } : null,
      offeneMaengel: maengel.get(a.id) ?? 0,
      statusNachMangel: dienstStatus(a, k, pruefungen.get(a.id) ?? []),
    };
  });
}

export const nachbestellen = (m: Material): boolean => m.bestand < m.mindestbestand;

/** Zählt Artikel, nicht einzelne Prüfarten: ein Gerät mit zwei Fristen ist ein Gang zum Regal. */
export function kennzahlen(ansichten: ArtikelAnsicht[], material: Material[], stichtag: string): Kennzahlen {
  const z: Kennzahlen = {
    ueberfaellig: 0, bald: 0, maengel: 0, schlaeucheInPflege: 0, material: material.filter(nachbestellen).length, rueckgabe: 0,
  };
  for (const a of ansichten) {
    const stufen = [...a.faelligkeiten.map(f => f.dringlichkeit), a.ausmustern?.dringlichkeit];
    if (stufen.includes('ueberfaellig')) z.ueberfaellig++;
    else if (stufen.includes('bald')) z.bald++;
    if (a.status !== 'ausgemustert') z.maengel += a.offeneMaengel;
    if (a.status === 'schmutzig' || a.status === 'trocknet') z.schlaeucheInPflege++;
    if (a.ausgabe?.rueckgabeBis && a.ausgabe.rueckgabeBis < stichtag) z.rueckgabe++;
  }
  return z;
}
