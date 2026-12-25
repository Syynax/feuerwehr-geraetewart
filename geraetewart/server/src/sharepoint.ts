import path from 'path';
import { liesBild } from './bilder';
import { DATA_FILE, GRAPH_API, LOGIN_API, SHAREPOINT, type SharepointAngaben } from './config';
import { alleBilder } from './domain/bildregeln';
import { Eingabefehler } from './domain/eingabe';
import { heute } from './domain/fristen';
import { meldeUploadFehler } from './haNachrichten';
import { protokoll } from './protokoll';
import { lade } from './speicher';
import type { Daten, SharepointStatus } from './typen';
import { loadJsonFile, saveJsonFile } from './utils/fileStore';

/**
 * Lädt die Sicherung täglich nach SharePoint, angemeldet als App-Registrierung (Sites.Selected).
 *
 * Dort liegen immer zwei Sicherungen: die aktuelle und die vom letzten Tag davor. Eine alte wird erst gelöscht, wenn die neue
 * vollständig angekommen ist – sie wird dafür zurückgelesen und verglichen. Zu jeder gehört das Protokoll als zweite Datei.
 */

const TAKT_MS = 60 * 60 * 1000;
/** Erst dann eine Nachricht, damit ein kurzer Ausfall des Internets niemanden stört. */
const MELDEN_AB = 3;

interface Ablauf {
  zuletzt: SharepointStatus['zuletzt'];
  fehler: SharepointStatus['fehler'];
  /** Automatische Versuche in Folge, die nicht geklappt haben. */
  fehlversuche: number;
  gemeldetAm: string | null;
  /** Bilder, die schon dort liegen, und wo „dort“ war. Jedes wird nur einmal hochgeladen. */
  bilder: string[];
  bilderZiel: string;
  dateien: string[];
  aufraeumen: string | null;
}
const ANFANG: Ablauf = { zuletzt: null, fehler: null, fehlversuche: 0, gemeldetAm: null, bilder: [], bilderZiel: '', dateien: [], aufraeumen: null };

const NAMEN: [feld: keyof SharepointAngaben, name: string][] = [
  ['website', 'Website'], ['mandant', 'Mandanten-ID'], ['anwendung', 'Anwendungs-ID'], ['schluessel', 'Schlüssel'],
];

/** Adresse aus dem Browser oder fertige Site-ID → so, wie Graph die Website anspricht. */
export function websitePfad(website: string): string {
  if (/^[\w.-]+,[0-9a-f-]{36},[0-9a-f-]{36}$/i.test(website)) return website;
  const falsch = new Eingabefehler('Die Adresse der Website stimmt nicht. Beispiel: https://firma.sharepoint.com/sites/Sicherungen', 409);
  let host: string;
  let teile: string[];
  try {
    const url = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`);
    host = url.hostname;
    teile = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    throw falsch;
  }
  if (teile.length === 0) return host;
  // Alles hinter dem Namen gehört zu einer Seite oder Bibliothek, nicht zur Website.
  if (!/^(sites|teams)$/i.test(teile[0]) || !teile[1]) throw falsch;
  return `${host}:/${teile[0]}/${encodeURIComponent(teile[1])}`;
}

export function ordnerTeile(ordner: string): string[] {
  const teile = ordner.split('/').map(t => t.trim()).filter(Boolean);
  if (teile.some(t => /["*:<>?\\|]/.test(t) || /^\.+$/.test(t))) {
    throw new Eingabefehler('Der Ordnername enthält Zeichen, die SharePoint nicht erlaubt.', 409);
  }
  return teile;
}

async function hole(url: string, init: RequestInit, sekunden: number): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(sekunden * 1000) });
  } catch {
    throw new Eingabefehler('Microsoft ist gerade nicht erreichbar. Besteht eine Internetverbindung?', 502);
  }
}

async function meldeAn(a: SharepointAngaben): Promise<string> {
  const r = await hole(`${LOGIN_API}/${encodeURIComponent(a.mandant)}/oauth2/v2.0/token`, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: a.anwendung, client_secret: a.schluessel, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials',
    }),
  }, 30);
  const antwort = await r.json().catch(() => null) as { access_token?: string; error_codes?: number[] } | null;
  if (r.ok && antwort?.access_token) return antwort.access_token;
  const code = antwort?.error_codes?.[0];
  const bekannt: Record<number, string> = {
    7000222: 'Der Schlüssel der App-Registrierung ist abgelaufen. Bitte in Entra ID einen neuen anlegen und in der Konfiguration des Add-ons eintragen.',
    7000215: 'Der Schlüssel stimmt nicht. Gebraucht wird der „Wert“ des Schlüssels, nicht die „Geheime ID“.',
    700016: 'Die Anwendungs-ID ist in diesem Mandanten nicht bekannt.',
    90002: 'Die Mandanten-ID stimmt nicht.',
    900023: 'Die Mandanten-ID stimmt nicht.',
  };
  throw new Eingabefehler((code && bekannt[code]) || `Microsoft hat die Anmeldung abgelehnt (${code ? `AADSTS${code}` : r.status}).`, 502);
}

function graphFehler(status: number): Eingabefehler {
  const text = status === 401 || status === 403 ? 'Die App darf auf dieser Website nicht schreiben. Bitte die Berechtigung Sites.Selected und das Schreibrecht für die Website prüfen.'
    : status === 404 ? 'Die Website wurde nicht gefunden. Bitte die Adresse prüfen.'
      : status === 507 ? 'Auf der Website ist kein Speicherplatz mehr frei.'
        : status === 429 || status >= 500 ? `SharePoint nimmt gerade nichts an (${status}). Es wird später noch einmal versucht.`
          : `SharePoint hat die Datei abgelehnt (${status}).`;
  return new Eingabefehler(text, 502);
}

interface Datei { id: string; name: string }
type Inhalt = string | Buffer;

/** Meldet sich an und liefert, was es zum Hochladen und Aufräumen braucht. */
async function verbinde(a: SharepointAngaben) {
  const basis = ordnerTeile(a.ordner);
  const pfad = websitePfad(a.website);
  const kopf = { Authorization: `Bearer ${await meldeAn(a)}` };

  const site = await hole(`${GRAPH_API}/sites/${pfad}`, { headers: kopf }, 30);
  if (!site.ok) throw graphFehler(site.status);
  const laufwerk = `${GRAPH_API}/sites/${((await site.json()) as { id: string }).id}/drive`;
  const adresse = (teile: string[]) => (teile.length > 0 ? `${laufwerk}/root:/${teile.map(encodeURIComponent).join('/')}:` : `${laufwerk}/root`);
  const art = (inhalt: Inhalt) => (typeof inhalt === 'string' ? 'text/plain' : 'image/jpeg');

  const ladeHoch = async (unterordner: string[], name: string, inhalt: Inhalt): Promise<Datei & { link: string }> => {
    const ordner = [...basis, ...unterordner];
    const sende = () => hole(`${adresse([...ordner, name])}/content`, {
      method: 'PUT', headers: { ...kopf, 'Content-Type': art(inhalt) }, body: typeof inhalt === 'string' ? inhalt : new Uint8Array(inhalt),
    }, 300);
    let r = await sende();
    if (r.status === 404 && ordner.length > 0) {
      // Den Ordner gibt es noch nicht.
      for (let i = 0; i < ordner.length; i++) {
        const neu = await hole(`${adresse(ordner.slice(0, i))}/children`, {
          method: 'POST', headers: { ...kopf, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: ordner[i], folder: {}, '@microsoft.graph.conflictBehavior': 'fail' }),
        }, 30);
        if (!neu.ok && neu.status !== 409) throw graphFehler(neu.status);
      }
      r = await sende();
    }
    if (!r.ok) throw graphFehler(r.status);
    const datei = (await r.json().catch(() => null)) as { id?: string; webUrl?: string } | null;
    return { id: datei?.id ?? '', name, link: datei?.webUrl ?? '' };
  };

  return {
    ladeHoch,
    /** Liest die Datei zurück. Nur wenn sie Zeichen für Zeichen stimmt, ist sie sicher angekommen. */
    async istAngekommen(unterordner: string[], name: string, inhalt: Inhalt): Promise<boolean> {
      const r = await hole(`${adresse([...basis, ...unterordner, name])}/content`, { headers: kopf }, 300);
      if (!r.ok) throw graphFehler(r.status);
      return Buffer.from(await r.arrayBuffer()).equals(Buffer.from(inhalt as string));
    },
    async liste(unterordner: string[] = []): Promise<Datei[]> {
      const alle: Datei[] = [];
      let url: string | undefined = `${adresse([...basis, ...unterordner])}/children?$select=id,name,file&$top=200`;
      while (url) {
        const r: Response = await hole(url, { headers: kopf }, 60);
        if (!r.ok) throw graphFehler(r.status);
        const seite = await r.json() as { value: (Datei & { file?: object })[]; '@odata.nextLink'?: string };
        alle.push(...seite.value.filter(d => d.file).map(({ id, name }) => ({ id, name })));
        url = seite['@odata.nextLink'];
      }
      return alle;
    },
    /** Landet im Papierkorb der Website. */
    async loesche(id: string): Promise<void> {
      const r = await hole(`${laufwerk}/items/${encodeURIComponent(id)}`, { method: 'DELETE', headers: kopf }, 60);
      if (!r.ok && r.status !== 404) throw graphFehler(r.status);
    },
  };
}
type Verbindung = Awaited<ReturnType<typeof verbinde>>;

/** Nur Dateien, die dieses Programm so angelegt hat. Alles andere im Ordner bleibt unberührt. */
const SICHERUNG = /^(geraetewart-(\d{4}-\d{2}-\d{2})-\d{4})(\.json|-protokoll\.jsonl)$/;

/** Welche Sicherungen bleiben: die eben hochgeladene und die jüngste von einem anderen Tag. Von heute gibt es also nur eine. */
export function teileAuf(namen: string[], neu: string): { bleibt: string[]; weg: string[] } {
  const teile = namen.flatMap(name => { const t = SICHERUNG.exec(name); return t ? [{ name, stamm: t[1], tag: t[2], bestand: t[3] === '.json' }] : []; });
  const tag = teile.find(t => t.stamm === neu)?.tag;
  const vorige = teile.filter(t => t.bestand && t.tag !== tag).map(t => t.stamm).sort().at(-1);
  const bleibt = (stamm: string) => stamm === neu || stamm === vorige;
  return { bleibt: teile.filter(t => t.bestand && bleibt(t.stamm)).map(t => t.name).sort().reverse(), weg: teile.filter(t => !bleibt(t.stamm)).map(t => t.name) };
}

async function raeumeAuf(v: Verbindung, neu: string): Promise<string[]> {
  const dateien = await v.liste();
  const { bleibt, weg } = teileAuf(dateien.map(d => d.name), neu);
  // Fehlt die neue in der Liste, stimmt etwas nicht. Dann lieber alles liegen lassen.
  if (!bleibt.includes(`${neu}.json`)) throw new Error('Die neue Sicherung steht noch nicht in der Liste.');
  for (const d of dateien.filter(x => weg.includes(x.name))) await v.loesche(d.id);
  if (weg.length > 0) console.log(`SharePoint: ${weg.length} alte Dateien gelöscht`);
  return bleibt;
}

const zwei = (n: number) => String(n).padStart(2, '0');

interface Umgebung {
  angaben: SharepointAngaben;
  statusDatei: string;
  lade: () => Promise<Daten>;
  /** Liefert, ob die Nachricht angekommen ist. */
  melde: (d: Daten, text: string) => Promise<boolean>;
  bild: (id: string) => Promise<Buffer | null>;
  protokoll: () => Promise<string>;
}

export function erzeugeSharepoint({ angaben, statusDatei, lade: ladeDaten, melde, bild, protokoll: liesProtokoll }: Umgebung) {
  const fehlt = NAMEN.filter(([feld]) => !angaben[feld]).map(([, name]) => name);
  let laeuft = false;

  const lies = async (): Promise<Ablauf> => {
    try {
      return { ...ANFANG, ...await loadJsonFile<Partial<Ablauf>>(statusDatei, {}) };
    } catch {
      return { ...ANFANG }; // nur der Merkzettel, die Sicherungen selbst liegen in SharePoint
    }
  };

  const versuche = async (d: Daten, jetzt: Date, automatisch: boolean): Promise<Ablauf> => {
    const alt = await lies();
    const bilderZiel = `${angaben.website}|${angaben.ordner}`;
    const bilder = alt.bilderZiel === bilderZiel ? [...alt.bilder] : [];
    let neu: Ablauf;
    let v: Verbindung | null = null;
    const hochgeladen: Datei[] = [];
    try {
      const stamm = `geraetewart-${heute(jetzt)}-${zwei(jetzt.getHours())}${zwei(jetzt.getMinutes())}`;
      const datei = `${stamm}.json`;
      v = await verbinde(angaben);
      // Zuerst die Bilder: Liegt die Sicherung dort, sind auch alle da, die sie nennt.
      for (const id of d.maengel.flatMap(alleBilder)) {
        const inhalt = bilder.includes(id) ? null : await bild(id);
        if (!inhalt) continue;
        await v.ladeHoch(['Bilder'], `${id}.jpg`, inhalt);
        bilder.push(id);
      }
      let link = '';
      for (const [name, inhalt] of [[`${stamm}-protokoll.jsonl`, await liesProtokoll()], [datei, JSON.stringify(d, null, 2)]] as const) {
        if (inhalt === '') continue;
        const abgelegt = await v.ladeHoch([], name, inhalt);
        // Zweimal in derselben Minute trifft es dieselbe Datei. Die gehört dann nicht zu den missglückten.
        if (!alt.dateien.includes(datei)) hochgeladen.push(abgelegt);
        if (!await v.istAngekommen([], name, inhalt)) throw new Eingabefehler('Die Sicherung ist nicht vollständig in SharePoint angekommen. Die vorigen liegen dort noch.', 502);
        link = abgelegt.link;
      }
      neu = { ...ANFANG, zuletzt: { zeit: jetzt.toISOString(), datei, link } };
      console.log(`Sicherung nach SharePoint hochgeladen: ${datei}`);
      try {
        neu.dateien = await raeumeAuf(v, stamm);
      } catch (err) {
        console.warn('SharePoint: Alte Sicherungen nicht gelöscht:', err instanceof Error ? err.message : err);
        neu.dateien = [datei, ...alt.dateien.filter(n => n !== datei)];
        neu.aufraeumen = 'Die Sicherung ist angekommen, aber alte ließen sich nicht löschen. Beim nächsten Mal wird es wieder versucht.';
      }
    } catch (err) {
      const text = err instanceof Eingabefehler ? err.message : 'Unerwarteter Fehler beim Hochladen.';
      console.warn('Sicherung nicht nach SharePoint hochgeladen:', err instanceof Error ? err.message : err);
      // Halb Angekommenes wieder weg, sonst läge mit jedem Versuch eine weitere Datei dort.
      for (const h of hochgeladen) if (h.id) await v?.loesche(h.id).catch(() => {});
      neu = { ...alt, fehler: { zeit: jetzt.toISOString(), text }, fehlversuche: alt.fehlversuche + (automatisch ? 1 : 0) };
    }
    neu = { ...neu, bilder, bilderZiel };
    await saveJsonFile(statusDatei, neu);
    return neu;
  };

  const status = async (): Promise<SharepointStatus> => {
    const { zuletzt, fehler, dateien, aufraeumen } = await lies();
    return { eingerichtet: fehlt.length === 0, fehlt: fehlt.length === NAMEN.length ? [] : fehlt, ordner: angaben.ordner, zuletzt, fehler, dateien, aufraeumen };
  };

  return {
    eingerichtet: fehlt.length === 0,
    status,

    /** Auf Knopfdruck. Wirft, wenn es nicht klappt. */
    async jetzt(zeit = new Date()): Promise<SharepointStatus> {
      if (fehlt.length > 0) throw new Eingabefehler(`Es fehlt noch: ${fehlt.join(', ')}.`, 409);
      if (laeuft) throw new Eingabefehler('Es wird gerade schon hochgeladen.', 409);
      laeuft = true;
      try {
        const { fehler } = await versuche(await ladeDaten(), zeit, false);
        if (fehler) throw new Eingabefehler(fehler.text, 502);
        return await status();
      } finally {
        laeuft = false;
      }
    },

    /** Stündlich: einmal am Tag hochladen, nach einem Fehlschlag beim nächsten Mal wieder versuchen. */
    async takt(zeit = new Date()): Promise<void> {
      if (fehlt.length > 0 || laeuft) return;
      laeuft = true;
      try {
        const { zuletzt } = await lies();
        if (zuletzt && heute(new Date(zuletzt.zeit)) === heute(zeit)) return;
        const d = await ladeDaten();
        // Frisch installiert: ein leerer Bestand ist keine Sicherung.
        if (d.artikel.length === 0 && d.material.length === 0) return;
        const neu = await versuche(d, zeit, true);
        const tagsueber = zeit.getHours() >= 8 && zeit.getHours() < 20;
        if (!neu.fehler || neu.fehlversuche < MELDEN_AB || neu.gemeldetAm === heute(zeit) || !tagsueber) return;
        const stand = neu.zuletzt ? `Letzte Sicherung dort: ${heute(new Date(neu.zuletzt.zeit)).split('-').reverse().join('.')}.` : 'Dort liegt noch keine Sicherung.';
        if (await melde(d, `Die Sicherung kommt nicht nach SharePoint.\n${neu.fehler.text}\n${stand}`)) {
          await saveJsonFile(statusDatei, { ...neu, gemeldetAm: heute(zeit) });
        }
      } finally {
        laeuft = false;
      }
    },
  };
}

export const sharepoint = erzeugeSharepoint({
  angaben: SHAREPOINT, statusDatei: path.join(path.dirname(DATA_FILE), 'sharepoint.json'), lade, melde: meldeUploadFehler, bild: liesBild, protokoll: protokoll.text,
});

export function starteSharepoint(): void {
  if (!sharepoint.eingerichtet) return;
  const lauf = () => void sharepoint.takt().catch(err => console.warn('SharePoint-Upload:', err instanceof Error ? err.message : err));
  lauf();
  setInterval(lauf, TAKT_MS).unref();
}
