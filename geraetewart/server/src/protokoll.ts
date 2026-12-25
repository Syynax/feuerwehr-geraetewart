import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { DATA_FILE } from './config';
import { Eingabefehler } from './domain/eingabe';
import type { Aenderung } from './domain/vergleich';
import type { ProtokollEintrag, ProtokollInhalt, ProtokollPruefung, Urheber } from './typen';
import { dateiStempel, schreibeText, withFileLock } from './utils/fileStore';

/**
 * Lückenloses Protokoll als Nachweis. Je Jahr eine Datei mit einem Eintrag je Zeile, an die nur angehängt wird.
 *
 * Jeder Eintrag enthält die Prüfsumme des vorigen. Ändert, entfernt oder vertauscht jemand später etwas, passt die Kette ab
 * dort nicht mehr. Alles Persönliche steht in `inhalt`; nur dessen Prüfsumme geht in die Kette ein. Ist die
 * Aufbewahrungsfrist vorbei, lässt sich der Inhalt also löschen, ohne die Kette zu brechen.
 */

export const sha256 = (s: string): string => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

export const inhaltsSumme = (salz: string, inhalt: ProtokollInhalt): string => sha256(salz + JSON.stringify(inhalt));
export const summe = (e: Omit<ProtokollEintrag, 'inhalt' | 'salz' | 'hash'>): string =>
  sha256(JSON.stringify([e.nr, e.zeit, e.aktion, e.art, e.id, e.artikelId, e.vorgang, e.inhaltHash, e.vorgaenger]));

export type Entwurf = Omit<Aenderung, 'felder'> & { aktion: string; felder?: Aenderung['felder']; grund?: string };
/** Etwas, das den Bestand nicht ändert, etwa eine heruntergeladene Sicherung. */
export const VERMERK = 'Vermerk';
export const vermerk = (aktion: string, felder: Aenderung['felder'] = [], grund = ''): Entwurf =>
  ({ aktion, art: VERMERK, id: null, artikelId: null, bezeichnung: '', felder, grund });

export const NICHT_HEIL = 'Das Protokoll ist nicht unversehrt. Deshalb wird nichts gelöscht. Bitte zuerst unter „Protokoll prüfen“ nachsehen.';

const JAHR = /^\d{4}\.jsonl$/;

function zerlege(text: string): (ProtokollEintrag | null)[] {
  return text.split('\n').filter(z => z !== '').map(z => {
    try {
      const e = JSON.parse(z) as ProtokollEintrag;
      return e && Number.isInteger(e.nr) && typeof e.hash === 'string' ? e : null;
    } catch {
      return null;
    }
  });
}

/** Rechnet die Kette nach. `nr` nennt den ersten Eintrag, der nicht passt. */
export function pruefeKette(eintraege: (ProtokollEintrag | null)[], vorher: { nr: number; hash: string } = { nr: 0, hash: '' }): { nr: number; grund: string } | null {
  let { nr, hash } = vorher;
  for (const e of eintraege) {
    const soll = nr + 1;
    if (!e) return { nr: soll, grund: 'Der Eintrag ist nicht lesbar.' };
    if (e.nr !== soll) return { nr: soll, grund: e.nr > soll ? `Hier fehlt etwas, es folgt gleich Nr. ${e.nr}.` : `Hier steht noch einmal Nr. ${e.nr}.` };
    if (e.vorgaenger !== hash) return { nr: soll, grund: 'Der Eintrag passt nicht zu dem davor.' };
    if (e.hash !== summe(e)) return { nr: soll, grund: 'Der Eintrag wurde nachträglich geändert.' };
    if (e.inhalt !== null && (e.salz === null || e.inhaltHash !== inhaltsSumme(e.salz, e.inhalt))) return { nr: soll, grund: 'Der Inhalt wurde nachträglich geändert.' };
    ({ nr, hash } = e);
  }
  return null;
}

export interface Filter { vor?: number; artikelId?: number; von?: string; bis?: string; suche?: string; anzahl: number }

export function erzeugeProtokoll(ordner: string) {
  let letzter: { nr: number; hash: string } | null = null;
  let erster: string | null = null;

  const dateien = async (): Promise<string[]> => (await fs.readdir(ordner).catch(() => [] as string[])).filter(n => JAHR.test(n)).sort();
  const lies = (name: string) => fs.readFile(path.join(ordner, name), 'utf-8');

  /** Findet das Ende. Was ein Absturz halb geschrieben hat, kommt in eine eigene Datei. */
  async function finde(): Promise<{ nr: number; hash: string }> {
    if (letzter) return letzter;
    for (const name of (await dateien()).reverse()) {
      const text = await lies(name);
      const zeilen = text.split('\n');
      let ganz = zeilen.length - 1; // die letzte ist leer oder abgebrochen
      while (ganz > 0 && zerlege(zeilen[ganz - 1])[0] == null) ganz--;
      const gut = zeilen.slice(0, ganz).map(z => `${z}\n`).join('');
      if (gut.length < text.length) {
        await fs.writeFile(path.join(ordner, `${name}.rest-${dateiStempel()}`), text.slice(gut.length), { flag: 'wx' });
        await fs.truncate(path.join(ordner, name), Buffer.byteLength(gut));
        console.warn(`Protokoll: unvollständige Zeile in ${name} beiseitegelegt.`);
      }
      const e = ganz > 0 ? zerlege(zeilen[ganz - 1])[0] : null;
      if (e) return (letzter = { nr: e.nr, hash: e.hash });
    }
    return (letzter = { nr: 0, hash: '' });
  }

  /** Alles oder nichts, und erst fertig, wenn es wirklich auf der Platte liegt. */
  async function schreibe(entwuerfe: Entwurf[], wer: Urheber, rechteAktiv: boolean): Promise<void> {
    if (entwuerfe.length === 0) return;
    let { nr, hash } = await finde();
    const zeit = new Date().toISOString();
    const vorgang = nr + 1;
    const zeilen = entwuerfe.map(({ aktion, art, id, artikelId, bezeichnung, felder = [], grund = '' }) => {
      const inhalt: ProtokollInhalt = { ...wer, rechtesystem: rechteAktiv, bezeichnung, felder, grund };
      const salz = crypto.randomBytes(16).toString('hex');
      const kopf = { nr: ++nr, zeit, aktion, art, id, artikelId, vorgang, inhaltHash: inhaltsSumme(salz, inhalt), vorgaenger: hash };
      hash = summe(kopf);
      return `${JSON.stringify({ ...kopf, hash, salz, inhalt })}\n`;
    });
    await fs.mkdir(ordner, { recursive: true });
    const datei = await fs.open(path.join(ordner, `${zeit.slice(0, 4)}.jsonl`), 'a');
    const { size } = await datei.stat();
    try {
      await datei.writeFile(zeilen.join(''), 'utf-8');
      await datei.sync();
    } catch (err) {
      await datei.truncate(size).catch(() => {});
      letzter = null;
      throw err;
    } finally {
      await datei.close();
    }
    letzter = { nr, hash };
  }

  async function alle(): Promise<(ProtokollEintrag | null)[]> {
    const ergebnis: (ProtokollEintrag | null)[] = [];
    for (const name of await dateien()) for (const e of zerlege(await lies(name))) ergebnis.push(e);
    return ergebnis;
  }

  const unterSperre = <T>(fn: () => Promise<T>) => withFileLock(ordner, fn);

  return {
    ordner,
    stand: () => unterSperre(finde),
    haengeAn: (entwuerfe: Entwurf[], wer: Urheber, rechteAktiv: boolean) => unterSperre(async () => {
      try {
        await schreibe(entwuerfe, wer, rechteAktiv);
      } catch (err) {
        console.error('Protokoll nicht geschrieben:', err);
        throw new Eingabefehler('Das Protokoll lässt sich nicht schreiben, deshalb wurde nichts gespeichert. Ist der Speicher voll?', 507);
      }
      return finde();
    }),
    /** Zeit des ersten Eintrags. */
    beginn: async (): Promise<string | null> => (erster ??= await unterSperre(async () => {
      for (const name of await dateien()) for (const e of zerlege(await lies(name))) if (e) return e.zeit;
      return null;
    })),

    /**
     * Löscht den Inhalt dieser Einträge nach Ablauf der Aufbewahrung. Ihre Prüfsummen bleiben, die Kette stimmt weiter.
     * Jede Datei wird ganz neu geschrieben und erst dann ausgetauscht.
     */
    leere: (nummern: ReadonlySet<number>) => unterSperre(async () => {
      if (nummern.size === 0) return;
      const neu = new Map<string, string>();
      const kette: (ProtokollEintrag | null)[] = [];
      for (const name of await dateien()) {
        const alt = zerlege(await lies(name));
        const jetzt = alt.map(e => (e && nummern.has(e.nr) ? { ...e, salz: null, inhalt: null } : e));
        kette.push(...jetzt);
        if (alt.some(e => e && nummern.has(e.nr))) neu.set(name, jetzt.map(e => `${JSON.stringify(e)}\n`).join(''));
      }
      if (pruefeKette(kette)) throw new Eingabefehler(NICHT_HEIL, 409);
      for (const [name, text] of neu) await schreibeText(path.join(ordner, name), text);
    }),

    /** Einträge mit einer höheren Nummer. */
    seit: (nr: number) => unterSperre(async () => (await alle()).filter(e => e !== null && e.nr > nr) as ProtokollEintrag[]),

    /** Neueste zuerst. */
    async suche({ vor, artikelId, von, bis, suche = '', anzahl }: Filter): Promise<{ eintraege: ProtokollEintrag[]; mehr: boolean }> {
      const worte = suche.toLowerCase().split(/\s+/).filter(Boolean);
      const passt = (e: ProtokollEintrag) => (vor === undefined || e.nr < vor) && (artikelId === undefined || e.artikelId === artikelId)
        && (!von || e.zeit >= von) && (!bis || e.zeit < bis)
        && (worte.length === 0 || worte.every(w => `${e.nr} ${e.aktion} ${e.art} ${e.inhalt ? JSON.stringify([e.inhalt.name, e.inhalt.bezeichnung, e.inhalt.felder, e.inhalt.grund]) : ''}`.toLowerCase().includes(w)));
      const eintraege: ProtokollEintrag[] = [];
      for (const name of (await dateien()).reverse()) {
        for (const e of zerlege(await lies(name)).reverse()) {
          if (!e || !passt(e)) continue;
          if (eintraege.length === anzahl) return { eintraege, mehr: true };
          eintraege.push(e);
        }
      }
      return { eintraege, mehr: false };
    },

    /** Der neueste Eintrag, auf den es passt. */
    finde: (passt: (e: ProtokollEintrag) => boolean): Promise<ProtokollEintrag | null> => unterSperre(async () => (await alle()).findLast(e => e !== null && passt(e)) ?? null),
    /** Nummer → Prüfsumme, zum Vergleich mit der Kopie außer Haus. */
    summen: () => unterSperre(async () => new Map((await alle()).flatMap(e => (e ? [[e.nr, e.hash] as const] : [])))),

    pruefe: (): Promise<ProtokollPruefung> => unterSperre(async () => {
      const e = await alle();
      const fehler = pruefeKette(e);
      const reste = (await fs.readdir(ordner).catch(() => [] as string[])).filter(n => n.includes('.rest-')).length;
      return { eintraege: e.length, seit: e[0]?.zeit ?? null, letzter: e.at(-1) ? { nr: e.at(-1)!.nr, hash: e.at(-1)!.hash } : null, fehler, reste };
    }),

    /** Zum Herunterladen und Sichern. */
    text: () => unterSperre(async () => (await Promise.all((await dateien()).map(lies))).join('')),

    /**
     * Nach einem Totalausfall: das Protokoll aus einer Sicherung zurückholen. Das hiesige bleibt in einem eigenen Ordner liegen.
     */
    uebernimm: (text: string) => unterSperre(async () => {
      const neu = zerlege(text);
      if (neu.length === 0) throw new Eingabefehler('Das ist kein Protokoll aus dem Gerätewart.');
      const fehler = pruefeKette(neu);
      if (fehler) throw new Eingabefehler(`Dieses Protokoll ist nicht unversehrt. Nr. ${fehler.nr}: ${fehler.grund}`, 409);
      const hier = await alle();
      const letzterNeu = neu.at(-1)!;
      if (hier.some(e => e?.hash === letzterNeu.hash)) throw new Eingabefehler('Das alles steht hier schon im Protokoll.', 409);
      if ((neu as ProtokollEintrag[]).some(e => !JAHR.test(`${String(e.zeit).slice(0, 4)}.jsonl`))) throw new Eingabefehler('Das ist kein Protokoll aus dem Gerätewart.');
      const beiseite = `abgeloest-${dateiStempel()}`;
      const alteDateien = await dateien();
      const probe = path.join(ordner, `${beiseite}.neu`);
      await fs.mkdir(probe, { recursive: true });
      const jahre = new Map<string, ProtokollEintrag[]>();
      for (const e of neu as ProtokollEintrag[]) {
        const jahr = e.zeit.slice(0, 4);
        if (!jahre.has(jahr)) jahre.set(jahr, []);
        jahre.get(jahr)!.push(e);
      }
      for (const [jahr, e] of jahre) {
        await fs.writeFile(path.join(probe, `${jahr}.jsonl`), e.map(x => `${JSON.stringify(x)}\n`).join(''));
      }
      if (alteDateien.length > 0) await fs.mkdir(path.join(ordner, beiseite));
      for (const n of alteDateien) await fs.rename(path.join(ordner, n), path.join(ordner, beiseite, n));
      for (const jahr of jahre.keys()) await fs.rename(path.join(probe, `${jahr}.jsonl`), path.join(ordner, `${jahr}.jsonl`));
      await fs.rmdir(probe);
      letzter = null;
      erster = null;
      return { eintraege: neu.length, abgeloest: hier.length, letzter: hier.at(-1)?.hash ?? '', ordner: alteDateien.length > 0 ? beiseite : '' };
    }),
  };
}

export const protokoll = erzeugeProtokoll(path.join(path.dirname(DATA_FILE), 'protokoll'));
export const PROGRAMM: Urheber = { konto: '', name: 'Programm', weg: 'Automatisch' };
