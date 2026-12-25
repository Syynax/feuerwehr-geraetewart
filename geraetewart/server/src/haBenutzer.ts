import { HA_API, SUPERVISOR_API, SUPERVISOR_TOKEN } from './config';
import { Eingabefehler } from './domain/eingabe';

/**
 * Wer hat in Home Assistant ein Konto? Zum Zuteilen der Rollen und um dessen Administratoren zu erkennen.
 * Der Kopf "X-Remote-User-Groups" taugt dafür nicht: Supervisor bis 2026.10 reichen ihn ungeprüft vom Browser durch.
 */

export interface HaBenutzer {
  id: string;
  name: string;
  admin: boolean;
  /** Womit man sich anmeldet; leer, wenn das Konto kein Passwort hat. */
  anmeldename: string;
  /** In Home Assistant: „Kann sich nur aus dem lokalen Netzwerk anmelden“. */
  nurLokal: boolean;
}
interface Roh {
  id: string; name: string | null; username?: string | null; local_only?: boolean;
  is_owner: boolean; is_active: boolean; system_generated: boolean; group_ids: string[];
}

const HALTBAR_MS = 60 * 1000;
let gemerkt: { bis: number; liste: Promise<HaBenutzer[] | null> } | null = null;
let letzteGute: HaBenutzer[] | null = null;

/** So vergleicht auch Home Assistant die Namen. */
const normal = (name: string): string => name.trim().toLowerCase();

function frage(): Promise<Roh[]> {
  return new Promise((ok, fehler) => {
    const ws = new WebSocket(`${HA_API.replace(/^http/, 'ws').replace(/\/api$/, '')}/websocket`);
    const ende = (err: Error | null, liste: Roh[] = []) => {
      clearTimeout(zeit);
      ws.close();
      if (err) fehler(err);
      else ok(liste);
    };
    const zeit = setTimeout(() => ende(new Error('Zeitüberschreitung')), 5000);
    ws.onerror = () => ende(new Error('keine Verbindung'));
    ws.onclose = () => ende(new Error('Verbindung beendet'));
    ws.onmessage = e => {
      const m = JSON.parse(String(e.data)) as { type: string; success?: boolean; result?: Roh[] };
      if (m.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: SUPERVISOR_TOKEN }));
      else if (m.type === 'auth_ok') ws.send(JSON.stringify({ id: 1, type: 'config/auth/list' }));
      else if (m.type === 'result' && m.success && Array.isArray(m.result)) ende(null, m.result);
      else ende(new Error(`abgelehnt (${m.type})`));
    };
  });
}

/** null = nicht zu erfahren. Wird eine Minute lang gemerkt. */
export function ladeHaBenutzer(frisch = false): Promise<HaBenutzer[] | null> {
  if (!SUPERVISOR_TOKEN) return Promise.resolve(null);
  if (frisch || !gemerkt || gemerkt.bis < Date.now()) {
    gemerkt = {
      bis: Date.now() + HALTBAR_MS,
      liste: frage().then(l => {
        letzteGute = l.filter(u => u.is_active && !u.system_generated).map(u => ({
          id: u.id, name: u.name ?? 'Unbekannt', admin: u.is_owner || u.group_ids.includes('system-admin'),
          anmeldename: normal(u.username ?? ''), nurLokal: u.local_only === true,
        }));
        return letzteGute;
      }, (err: Error) => {
        console.warn('Benutzer von Home Assistant nicht lesbar:', err.message);
        return null;
      }),
    };
  }
  return gemerkt.liste;
}

/** Administratoren von Home Assistant kommen ohnehin an Add-on und Daten. Sie sind der Weg zurück, falls sich jemand aussperrt. */
export async function istHaAdmin(schluessel: string): Promise<boolean> {
  if (!schluessel.startsWith('ha:')) return false;
  return (await ladeHaBenutzer())?.some(u => u.admin && `ha:${u.id}` === schluessel) ?? false;
}

// --- Anmelden mit den Zugangsdaten von Home Assistant ------------------

const nichtErreichbar = () => new Eingabefehler('Home Assistant antwortet gerade nicht. Bitte gleich noch einmal versuchen.', 503);

/** Lässt Home Assistant das Passwort prüfen (`auth_api`). Es wird weder gespeichert noch protokolliert. */
async function passwortStimmt(name: string, passwort: string): Promise<boolean> {
  const antwort = await fetch(`${SUPERVISOR_API}/auth`, {
    method: 'POST',
    // Nicht als "Authorization": Ältere Supervisor läsen das als Name und Passwort.
    headers: { 'Content-Type': 'application/json', 'X-Supervisor-Token': SUPERVISOR_TOKEN },
    body: JSON.stringify({ username: name, password: passwort }),
    signal: AbortSignal.timeout(15_000),
  }).catch((err: Error) => {
    console.warn('Anmeldung über Home Assistant nicht möglich:', err.message);
    throw nichtErreichbar();
  });
  const ergebnis = (await antwort.json().catch(() => null)) as { result?: string } | null;
  if (antwort.ok) return ergebnis?.result === 'ok';
  // 400 kommt bei falschem Passwort von älteren Supervisorn.
  if (antwort.status === 401 || antwort.status === 400) return false;
  console.warn(`Anmeldung über Home Assistant nicht möglich: Supervisor antwortet mit ${antwort.status}`);
  throw nichtErreichbar();
}

/** Das Konto zu diesen Zugangsdaten, oder null. Gesperrte Konten fehlen in der Liste und kommen nicht herein. */
export async function pruefeHaAnmeldung(name: string, passwort: string): Promise<HaBenutzer | null> {
  if (!normal(name) || !passwort || !(await passwortStimmt(name.trim(), passwort))) return null;
  const liste = await ladeHaBenutzer(true);
  if (!liste) throw nichtErreichbar();
  return liste.find(u => u.anmeldename === normal(name)) ?? null;
}

/** Für laufende Sitzungen. Startet Home Assistant gerade neu, zählt die letzte bekannte Liste. */
export async function haKonto(id: string): Promise<HaBenutzer | null> {
  const liste = (await ladeHaBenutzer()) ?? letzteGute;
  if (!liste) throw nichtErreichbar();
  return liste.find(u => u.id === id) ?? null;
}
