import { HA_API, SUPERVISOR_TOKEN } from './config';

/**
 * Wer hat in Home Assistant ein Konto? Zum Zuteilen der Rollen und um dessen Administratoren zu erkennen.
 * Der Kopf "X-Remote-User-Groups" taugt dafür nicht: Supervisor bis 2026.10 reichen ihn ungeprüft vom Browser durch.
 */

export interface HaBenutzer { id: string; name: string; admin: boolean }
interface Roh { id: string; name: string | null; is_owner: boolean; is_active: boolean; system_generated: boolean; group_ids: string[] }

const HALTBAR_MS = 60 * 1000;
let gemerkt: { bis: number; liste: Promise<HaBenutzer[] | null> } | null = null;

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
export function ladeHaBenutzer(): Promise<HaBenutzer[] | null> {
  if (!SUPERVISOR_TOKEN) return Promise.resolve(null);
  if (!gemerkt || gemerkt.bis < Date.now()) {
    gemerkt = {
      bis: Date.now() + HALTBAR_MS,
      liste: frage().then(l => l.filter(u => u.is_active && !u.system_generated).map(u => ({
        id: u.id, name: u.name ?? 'Unbekannt', admin: u.is_owner || u.group_ids.includes('system-admin'),
      })), (err: Error) => {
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
