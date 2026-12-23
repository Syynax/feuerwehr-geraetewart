import { HA_API, SUPERVISOR_TOKEN } from './config';
import { bericht, istDran, mangelText } from './domain/benachrichtigung';
import { Eingabefehler } from './domain/eingabe';
import { heute } from './domain/fristen';
import type { Daten, Nachrichtenziel } from './typen';

/** Verschickt Nachrichten über die notify-Dienste von Home Assistant, etwa an die Handy-App. */

const TITEL = 'Gerätewart';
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

function zielName(dienst: string): string {
  if (dienst === 'persistent_notification') return 'Nur in Home Assistant (Glocke)';
  if (dienst === 'notify') return 'Standardziel von Home Assistant';
  const lesbar = dienst.replace(/^mobile_app_/, '').replace(/_/g, ' ');
  return dienst.startsWith('mobile_app_') ? `Handy: ${lesbar}` : lesbar;
}

export async function ladeZiele(): Promise<Nachrichtenziel[]> {
  const bereiche = await rufeHa('/services') as { domain: string; services: Record<string, unknown> }[];
  return Object.keys(bereiche.find(b => b.domain === 'notify')?.services ?? {})
    // Braucht zusätzlich eine Entität und lässt sich deshalb nicht direkt ansprechen.
    .filter(dienst => dienst !== 'send_message')
    .map(dienst => ({ dienst, name: zielName(dienst) }))
    .sort((a, b) => Number(b.dienst.startsWith('mobile_app_')) - Number(a.dienst.startsWith('mobile_app_')) || a.name.localeCompare(b.name, 'de'));
}

export async function sendeNachricht(dienst: string, message: string): Promise<void> {
  await rufeHa(`/services/notify/${dienst}`, { title: TITEL, message });
}

type Aendere = (aktion: (d: Daten) => void) => Promise<void>;

/** Ein Durchlauf: alles verschicken, was jetzt an der Reihe ist. */
export function erzeugeVersand(lade: () => Promise<Daten>, aendere: Aendere): (jetzt?: Date) => Promise<void> {
  const pause = new Map<number, number>();
  let laeuft = false;
  return async (jetzt = new Date()) => {
    if (laeuft) return;
    laeuft = true;
    try {
      const d = await lade();
      const tag = heute(jetzt);
      for (const n of d.benachrichtigungen.filter(b => istDran(b, jetzt))) {
        if ((pause.get(n.id) ?? 0) > jetzt.getTime()) continue;
        try {
          const text = bericht(d, n, tag);
          if (text) await sendeNachricht(n.dienst, text);
          await aendere(x => {
            const eintrag = x.benachrichtigungen.find(b => b.id === n.id);
            if (eintrag) eintrag.zuletzt = tag;
          });
          pause.delete(n.id);
        } catch (err) {
          pause.set(n.id, jetzt.getTime() + PAUSE_MS);
          console.warn(`Nachricht an ${n.name} nicht gesendet:`, err instanceof Error ? err.message : err);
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
    for (const n of d.benachrichtigungen.filter(b => b.aktiv && b.mangelSofort)) {
      await sendeNachricht(n.dienst, text).catch((err: Error) => console.warn(`Mangel nicht an ${n.name} gemeldet:`, err.message));
    }
  };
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
