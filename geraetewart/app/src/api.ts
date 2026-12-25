/**
 * Der Ingress liefert das Add-on unter /api/hassio_ingress/<token>/ aus. Die
 * Adresse muss deshalb relativ zum Dokument sein, "/api" landete bei Home Assistant.
 */
const BASIS = `${location.pathname.replace(/[^/]*$/, '')}api`;
const TOKEN = 'geraetewart.token';

/** Wird gefeuert, wenn die Sitzung abgelaufen ist. */
export const ABGEMELDET = 'geraetewart:abgemeldet';

/** localStorage kann im privaten Modus gesperrt sein – dann eben ohne. */
export const merker = {
  lies(schluessel: string): string | null {
    try { return localStorage.getItem(schluessel); } catch { return null; }
  },
  setze(schluessel: string, wert: string | null): void {
    try {
      if (wert === null) localStorage.removeItem(schluessel);
      else localStorage.setItem(schluessel, wert);
    } catch { /* gesperrt */ }
  },
};

let token = merker.lies(TOKEN);
export function setzeToken(neu: string | null): void {
  token = neu;
  merker.setze(TOKEN, neu);
}

export type Methode = 'GET' | 'POST' | 'PUT' | 'DELETE';

/** Bilder brauchen die Anmeldung im Kopf, ein einfaches <img src> schickt sie nicht mit. */
export async function ladeBild(id: string): Promise<Blob> {
  const antwort = await fetch(`${BASIS}/bilder/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!antwort.ok) throw new Error(`Fehler ${antwort.status}`);
  return antwort.blob();
}

export async function ruf<T = unknown>(methode: Methode, pfad: string, body?: unknown): Promise<T> {
  let antwort: Response;
  try {
    antwort = await fetch(BASIS + pfad, {
      method: methode,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Keine Verbindung zum Add-on.');
  }
  const daten = await antwort.json().catch(() => null) as { error?: string } | null;
  if (!antwort.ok) {
    if (antwort.status === 401 && pfad !== '/login') {
      setzeToken(null);
      window.dispatchEvent(new Event(ABGEMELDET));
    }
    throw new Error(daten?.error ?? `Fehler ${antwort.status}`);
  }
  return daten as T;
}
