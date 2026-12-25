import { HA_API, SUPERVISOR_TOKEN } from './config';
import { bericht, geraete, istDran, mangelText } from './domain/benachrichtigung';
import { Eingabefehler } from './domain/eingabe';
import { heute } from './domain/fristen';
import { PROGRAMM } from './protokoll';
import type { Vorgang } from './speicher';
import type { Daten, Nachrichtenziel } from './typen';

/** Verschickt Nachrichten über die notify-Dienste von Home Assistant, etwa an die Handy-App. */

const TITEL = 'Gerätewart';
const TEST = 'Testnachricht: Benachrichtigungen kommen hier an.';
const TAKT_MS = 60 * 1000;
/** Nach einem Fehlschlag nicht jede Minute neu versuchen. */
const PAUSE_MS = 10 * 60 * 1000;

export const nachrichtenMoeglich = (): boolean => SUPERVISOR_TOKEN !== '';

async function rufeHa(pfad: string, body?: unknown): Promise<unknown> {
  if (!nachrichtenMoeglich()) throw new Eingabefehler('Nachrichten gehen nur, wenn das Add-on in Home Assistant läuft.', 409);
  let antwort: Response;
  try {
    antwort = await fetch(HA_API + pfad, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: `Bearer ${SUPERVISOR_TOKEN}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Eingabefehler('Home Assistant ist gerade nicht erreichbar.', 502);
  }
  if (!antwort.ok) throw new Eingabefehler(`Home Assistant hat die Anfrage abgelehnt (${antwort.status}).`, 502);
  return antwort.json();
}

function zielName(dienst: string, person?: string): string {
  if (dienst === 'persistent_notification') return 'Nur in Home Assistant (Glocke)';
  if (dienst === 'notify') return 'Standardziel von Home Assistant';
  const lesbar = dienst.replace(/^mobile_app_/, '').replace(/_/g, ' ');
  if (person) return `${person} (Handy ${lesbar})`;
  return dienst.startsWith('mobile_app_') ? `Handy: ${lesbar}` : lesbar;
}

/**
 * Wem gehört welches Handy? Home Assistant kennt je Person ihre Ortungsgeräte, und die App benennt
 * Ortungsgerät und Nachrichtendienst gleich. Passt es nicht, bleibt es beim Gerätenamen.
 */
async function ladePersonen(): Promise<Map<string, string>> {
  const besitzer = new Map<string, string>();
  try {
    const zustaende = await rufeHa('/states') as { entity_id: string; attributes?: Record<string, unknown> }[];
    for (const { entity_id, attributes: a = {} } of zustaende) {
      if (!entity_id.startsWith('person.') || typeof a.friendly_name !== 'string') continue;
      for (const geraet of [a.source, ...(Array.isArray(a.device_trackers) ? a.device_trackers : [])]) {
        if (typeof geraet === 'string' && geraet.startsWith('device_tracker.')) {
          besitzer.set(geraet.replace('device_tracker.', 'mobile_app_'), a.friendly_name);
        }
      }
    }
  } catch {
    /* nur für die Anzeige */
  }
  return besitzer;
}

export async function ladeZiele(): Promise<Nachrichtenziel[]> {
  const [bereiche, personen] = await Promise.all([
    rufeHa('/services') as Promise<{ domain: string; services: Record<string, unknown> }[]>, ladePersonen(),
  ]);
  return Object.keys(bereiche.find(b => b.domain === 'notify')?.services ?? {})
    // Braucht zusätzlich eine Entität und lässt sich deshalb nicht direkt ansprechen.
    .filter(dienst => dienst !== 'send_message')
    .map(dienst => ({ dienst, name: zielName(dienst, personen.get(dienst)) }))
    .sort((a, b) => Number(b.dienst.startsWith('mobile_app_')) - Number(a.dienst.startsWith('mobile_app_')) || a.name.localeCompare(b.name, 'de'));
}

export async function sendeNachricht(dienst: string, message: string): Promise<void> {
  await rufeHa(`/services/notify/${dienst}`, { title: TITEL, message });
}

type Aendere = (aktion: (d: Daten) => void, vorgang: Vorgang) => Promise<void>;

/** Schickt an alle zugleich und nennt die Geräte, bei denen es nicht geklappt hat. */
async function sendeAnAlle(dienste: string[], message: string): Promise<string[]> {
  const ergebnisse = await Promise.allSettled(dienste.map(dienst => sendeNachricht(dienst, message)));
  return dienste.filter((dienst, i) => {
    const e = ergebnisse[i];
    if (e.status === 'rejected') console.warn(`Nachricht an ${dienst} nicht gesendet:`, e.reason instanceof Error ? e.reason.message : e.reason);
    return e.status === 'rejected';
  });
}

export async function sendeTest(dienste: string[]): Promise<void> {
  if (dienste.length === 0) throw new Eingabefehler('Bitte mindestens ein Gerät ankreuzen.');
  if (dienste.length === 1) return sendeNachricht(dienste[0], TEST);
  const fehlt = await sendeAnAlle(dienste, TEST);
  if (fehlt.length > 0) throw new Eingabefehler(`Nicht verschickt an: ${fehlt.map(f => zielName(f)).join(', ')}.`, 502);
}

/** Ein Durchlauf: alles verschicken, was jetzt an der Reihe ist. */
export function erzeugeVersand(lade: () => Promise<Daten>, aendere: Aendere): (jetzt?: Date) => Promise<void> {
  const pause = new Map<number, number>();
  /** Geräte, die heute noch fehlen, obwohl andere die Nachricht schon haben. */
  const offen = new Map<number, string[]>();
  let laeuft = false;
  return async (jetzt = new Date()) => {
    if (laeuft) return;
    laeuft = true;
    try {
      const d = await lade();
      const tag = heute(jetzt);
      for (const n of d.benachrichtigungen) {
        const dran = istDran(n, jetzt);
        if (!dran && !(n.aktiv && n.zuletzt === tag)) offen.delete(n.id);
        const ziele = dran ? geraete(d, n) : geraete(d, n).filter(g => offen.get(n.id)?.includes(g));
        if (ziele.length === 0 || (pause.get(n.id) ?? 0) > jetzt.getTime()) continue;
        try {
          const text = bericht(d, n, tag);
          const fehlt = text ? await sendeAnAlle(ziele, text) : [];
          if (fehlt.length > 0) {
            pause.set(n.id, jetzt.getTime() + PAUSE_MS);
            offen.set(n.id, fehlt);
          } else {
            pause.delete(n.id);
            offen.delete(n.id);
          }
          // Hat sie schon jemand, gilt sie als verschickt – sonst bekäme er sie nach einem Neustart doppelt.
          if (dran && fehlt.length < ziele.length) {
            await aendere(x => {
              const eintrag = x.benachrichtigungen.find(b => b.id === n.id);
              if (eintrag) eintrag.zuletzt = tag;
            }, { aktion: 'Nachricht verschickt', wer: PROGRAMM });
          }
        } catch (err) {
          pause.set(n.id, jetzt.getTime() + PAUSE_MS);
          console.warn(`Nachricht „${n.name}“ nicht verschickt:`, err instanceof Error ? err.message : err);
        }
      }
    } finally {
      laeuft = false;
    }
  };
}

/** Meldet neue Mängel sofort. Aufzurufen nach jeder Änderung am Bestand. */
export function erzeugeMangelMelder(start: Daten): (d: Daten) => Promise<void> {
  const hoechste = (d: Daten) => d.maengel.reduce((max, m) => Math.max(max, m.id), 0);
  let bekannt = hoechste(start);
  return async d => {
    const neue = d.maengel.filter(m => m.id > bekannt && m.behobenAm === null);
    bekannt = Math.max(bekannt, hoechste(d));
    if (neue.length === 0) return;
    const text = mangelText(d, neue);
    // Steht ein Gerät in mehreren Benachrichtigungen, kommt die Meldung trotzdem nur einmal.
    await sendeAnAlle([...new Set(d.benachrichtigungen.filter(b => b.aktiv && b.mangelSofort).flatMap(n => geraete(d, n)))], text);
  };
}

/** An alle, die das angekreuzt haben, sonst an die Glocke. Liefert, ob es wenigstens einer bekommen hat. */
export async function meldeUploadFehler(d: Daten, text: string): Promise<boolean> {
  if (!nachrichtenMoeglich()) return false;
  const ziele = [...new Set(d.benachrichtigungen.filter(b => b.aktiv && b.uploadFehler).flatMap(n => geraete(d, n)))];
  if (ziele.length === 0) ziele.push('persistent_notification');
  return (await sendeAnAlle(ziele, text)).length < ziele.length;
}

export function starteNachrichten(start: Daten, lade: () => Promise<Daten>, aendere: Aendere): (d: Daten) => void {
  if (!nachrichtenMoeglich()) return () => {};
  const versand = erzeugeVersand(lade, aendere);
  const takt = () => void versand().catch(err => console.warn('Nachrichten nicht verschickt:', err instanceof Error ? err.message : err));
  takt();
  setInterval(takt, TAKT_MS).unref();
  const melde = erzeugeMangelMelder(start);
  return d => void melde(d);
}
