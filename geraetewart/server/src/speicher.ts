import fs from 'fs/promises';
import path from 'path';
import { DATA_FILE } from './config';
import type { Kopie } from './domain/aufbewahrung';
import { pruefeDaten } from './domain/bestand';
import { Eingabefehler } from './domain/eingabe';
import { vergleiche } from './domain/vergleich';
import { NICHT_HEIL, PROGRAMM, VERMERK, protokoll, sha256, vermerk, type Entwurf } from './protokoll';
import type { Daten, ProtokollEintrag, Urheber } from './typen';
import {
  DatenDefektError, alsText, dateiStempel, legeDefekteDateiBeiseite, loadJsonFile, saveJsonFile, schreibeText, withFileLock,
} from './utils/fileStore';
import { leererBestand } from './vorlagen';

/**
 * Jede Änderung geht hier durch: erst ins Protokoll, dann in die Datendatei. Klappt das Protokoll nicht, wird auch nichts geändert.
 */

let nachAenderung: (d: Daten) => void = () => {};
export function beiAenderung(fn: (d: Daten) => void): void {
  nachAenderung = fn;
}

/**
 * Merkzettel neben dem Protokoll: die Prüfsumme der Datendatei und bis wohin das Protokoll dazu gehört. Er wird vor der
 * Datendatei geschrieben und kennt deshalb auch den Stand davor.
 */
interface Merkzettel { datei: string | null; dateiVorher: string | null; nr: number; nrVorher: number }
const MERKZETTEL = path.join(protokoll.ordner, 'stand.json');
let merkzettel: Merkzettel | null = null;
let bereit = false;
let fremdVerdacht = false;

async function merke(m: Merkzettel): Promise<void> {
  await fs.mkdir(protokoll.ordner, { recursive: true });
  await saveJsonFile(MERKZETTEL, m);
  merkzettel = m;
}

async function dateiSumme(): Promise<string | null> {
  try {
    return sha256(await fs.readFile(DATA_FILE, 'utf-8'));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/** Passt die Datendatei zum Protokoll? Nur unter der Sperre aufrufen. */
async function gleicheAb(): Promise<void> {
  if (bereit && !fremdVerdacht) return;
  merkzettel ??= await loadJsonFile<Merkzettel | null>(MERKZETTEL, null).catch(() => null);
  const datei = await dateiSumme();
  const stand = await protokoll.stand();
  const eintraege: Entwurf[] = [];
  if (stand.nr === 0) {
    eintraege.push(vermerk('Beginn der Protokollierung', [{ feld: 'Prüfsumme des Bestands', alt: null, neu: datei ?? 'noch leer' }]));
    if (datei !== null) {
      await fs.mkdir(protokoll.ordner, { recursive: true });
      await fs.copyFile(DATA_FILE, path.join(protokoll.ordner, 'anfang.json'));
    }
  } else if (!merkzettel) {
    eintraege.push(vermerk('Merkzettel fehlt: Bestand nicht mit dem Protokoll abgeglichen', [{ feld: 'Prüfsumme des Bestands', alt: null, neu: datei }]));
  } else if (datei !== merkzettel.datei && datei !== merkzettel.dateiVorher) {
    eintraege.push(vermerk('Bestand außerhalb des Programms geändert', [{ feld: 'Prüfsumme des Bestands', alt: merkzettel.datei, neu: datei ?? 'Datei fehlt' }]));
  } else {
    if (stand.nr < merkzettel.nr) eintraege.push(vermerk(`Protokoll unvollständig: Nr. ${stand.nr + 1} bis ${merkzettel.nr} fehlen`));
    // Abgestürzt, bevor die Datendatei geschrieben war.
    const bis = datei === merkzettel.datei ? merkzettel.nr : merkzettel.nrVorher;
    const ohneWirkung = stand.nr > bis ? (await protokoll.seit(bis)).filter(e => e.art !== VERMERK) : [];
    if (ohneWirkung.length > 0) eintraege.push(vermerk(`Nicht wirksam geworden: Nr. ${ohneWirkung[0].nr} bis ${ohneWirkung.at(-1)!.nr}`));
  }
  for (const e of eintraege) if (stand.nr > 0) console.warn(`Protokoll: ${e.aktion}`);
  const { nr } = eintraege.length > 0 ? await protokoll.haengeAn(eintraege, PROGRAMM, false) : stand;
  await merke({ datei, dateiVorher: datei, nr, nrVorher: nr });
  bereit = true;
  fremdVerdacht = false;
}

export const starteProtokoll = (): Promise<void> => withFileLock(DATA_FILE, gleicheAb);

export async function lade(): Promise<Daten> {
  const roh = await loadJsonFile<unknown>(DATA_FILE, null, text => {
    if (!bereit || fremdVerdacht) return;
    const summe = sha256(text);
    if (summe === merkzettel?.datei || summe === merkzettel?.dateiVorher) return;
    // Vielleicht wird nur gerade gespeichert. Genau weiß es der Abgleich unter der Sperre.
    fremdVerdacht = true;
    setImmediate(() => void starteProtokoll().catch(err => console.warn('Protokoll:', err instanceof Error ? err.message : err)));
  });
  if (roh === null) return leererBestand();
  try {
    return pruefeDaten(roh);
  } catch (err) {
    // Gültiges JSON in falscher Form ist ebenso ein Defekt.
    throw new DatenDefektError(DATA_FILE, err);
  }
}

export interface Vorgang { aktion: string; wer: Urheber; grund?: string; vermerke?: Entwurf[] }

async function speichere(vorher: Daten | null, daten: Daten, { aktion, wer, grund, vermerke = [] }: Vorgang): Promise<void> {
  const aenderungen: Entwurf[] = vorher ? vergleiche(vorher, daten).map(a => ({ ...a, aktion, grund })) : [];
  const alt = merkzettel!;
  const { nr } = await protokoll.haengeAn([...vermerke, ...aenderungen], wer, (vorher ?? daten).rechte.aktiv);
  const text = alsText(daten);
  try {
    await merke({ datei: sha256(text), dateiVorher: alt.datei, nr, nrVorher: alt.nr });
    await schreibeText(DATA_FILE, text);
  } catch (err) {
    // Im Protokoll steht es schon. Der Abgleich vermerkt, dass nichts daraus wurde.
    bereit = false;
    await gleicheAb().catch(() => {});
    throw err;
  }
  nachAenderung(daten);
}

/**
 * Lesen, ändern, speichern – unter Sperre. Wirft `aktion`, bleibt alles unberührt.
 * Vor grossen Änderungen legt `vorherSichern` den alten Stand daneben.
 */
export function aendere<T>(aktion: (d: Daten) => T, vorgang: Vorgang | ((ergebnis: T) => Vorgang), vorherSichern = false): Promise<T> {
  return withFileLock(DATA_FILE, async () => {
    await gleicheAb();
    const daten = await lade();
    const vorher = structuredClone(daten);
    if (vorherSichern) await saveJsonFile(`${DATA_FILE}.backup-${dateiStempel()}`, daten);
    const ergebnis = aktion(daten);
    await speichere(vorher, daten, typeof vorgang === 'function' ? vorgang(ergebnis) : vorgang);
    return ergebnis;
  });
}

/** Hält fest, was den Bestand nicht ändert. */
export async function vermerke(wer: Urheber, ...eintraege: Entwurf[]): Promise<void> {
  await withFileLock(DATA_FILE, async () => {
    await gleicheAb();
    const { rechte } = await lade().catch(() => ({ rechte: { aktiv: false } }));
    await protokoll.haengeAn(eintraege, wer, rechte.aktiv);
  });
}

const PROTOKOLL = path.basename(protokoll.ordner);
/**
 * Kopien mit Namen darin, die sonst für immer liegen blieben: der Bestand vom Beginn des Protokolls, abgelöste Protokolle, halbe
 * Zeilen und beschädigte Dateien. Die übrigen Sicherungen verschwinden nach und nach von selbst.
 */
export async function alteKopien(): Promise<Kopie[]> {
  const daneben = path.dirname(DATA_FILE);
  const kopien: Kopie[] = [];
  const stempel = (n: string) => n.match(/\d{4}-\d{2}-\d{2}(?=T\d{2}-\d{2}-\d{2}-\d{3}Z$)/)?.[0];
  for (const n of await fs.readdir(protokoll.ordner).catch(() => [] as string[])) {
    if (n === 'anfang.json') {
      // Ein übernommenes Protokoll beginnt früher, als diese Datei alt ist.
      const [beginn, geschrieben] = [await protokoll.beginn() ?? '9999', (await fs.stat(path.join(protokoll.ordner, n))).mtime.toISOString()];
      kopien.push({ datei: `${PROTOKOLL}/${n}`, am: beginn > geschrieben ? beginn : geschrieben });
    } else if (/^abgeloest-|\.rest-/.test(n) && stempel(n)) kopien.push({ datei: `${PROTOKOLL}/${n}`, am: stempel(n)! });
  }
  for (const n of await fs.readdir(daneben)) if (n.startsWith(`${path.basename(DATA_FILE)}.defekt-`) && stempel(n)) kopien.push({ datei: n, am: stempel(n)! });
  return kopien.sort((a, b) => a.datei.localeCompare(b.datei));
}

/**
 * Löscht nach Ablauf der Aufbewahrung. Hier steht nur `vermerk` im Protokoll, kein Vergleich mit vorher: Der trüge alles,
 * was gerade gelöscht wird, gleich wieder ein. Scheitert der zweite Schritt, findet der nächste Lauf den Rest.
 */
export function loescheAbgelaufenes(plane: (d: Daten, eintraege: ProtokollEintrag[], kopien: Kopie[]) => { nummern: Set<number>; dateien: string[]; vermerk: Entwurf }, wer: Urheber): Promise<void> {
  return withFileLock(DATA_FILE, async () => {
    await gleicheAb();
    if ((await protokoll.pruefe()).fehler) throw new Eingabefehler(NICHT_HEIL, 409);
    const daten = await lade();
    const { nummern, dateien, vermerk: eintrag } = plane(daten, await protokoll.seit(0), await alteKopien());
    await speichere(null, daten, { aktion: eintrag.aktion, wer, vermerke: [eintrag] });
    await protokoll.leere(nummern);
    // Nur was `alteKopien` selbst gefunden hat.
    for (const k of await alteKopien()) if (dateien.includes(k.datei)) await fs.rm(path.join(path.dirname(DATA_FILE), k.datei), { recursive: true });
  });
}

/** Setzt die Einträge aus einer Sicherung an den Anfang und geht danach hier weiter. */
export function uebernimmProtokoll(text: string, wer: Urheber): Promise<{ eintraege: number }> {
  return withFileLock(DATA_FILE, async () => {
    await gleicheAb();
    const { eintraege, abgeloest, letzter, ordner } = await protokoll.uebernimm(text);
    const { rechte } = await lade();
    const { nr } = await protokoll.haengeAn([vermerk('Protokoll aus Sicherung übernommen', [
      { feld: 'Übernommene Einträge', alt: null, neu: eintraege }, { feld: 'Abgelöste Einträge', alt: null, neu: abgeloest },
      { feld: 'Letzte Prüfsumme davor', alt: null, neu: letzter }, { feld: 'Aufbewahrt in', alt: null, neu: ordner },
      { feld: 'Prüfsumme des Bestands', alt: null, neu: merkzettel!.datei }])], wer, rechte.aktiv);
    await merke({ ...merkzettel!, nr, nrVorher: nr });
    return { eintraege };
  });
}

/** Tauscht den Bestand aus; der alte bleibt als Sicherung daneben liegen. `baue` bekommt null, wenn er beschädigt ist. */
export function ersetze(baue: (alt: Daten | null) => Daten, vorgang: Vorgang): Promise<Daten> {
  return withFileLock(DATA_FILE, async () => {
    await gleicheAb();
    let alt: Daten | null = null;
    try {
      alt = await lade();
      await saveJsonFile(`${DATA_FILE}.backup-${dateiStempel()}`, alt);
    } catch (err) {
      if (!(err instanceof DatenDefektError)) throw err;
      const ziel = await legeDefekteDateiBeiseite(DATA_FILE);
      console.warn(`Bisheriger Bestand war beschädigt, liegt jetzt unter ${path.basename(ziel)}.`);
    }
    const neu = baue(alt);
    await speichere(alt, neu, vorgang);
    return neu;
  });
}
