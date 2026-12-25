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

/** Dateien brauchen die Anmeldung im Kopf, ein einfacher Link oder <img src> schickt sie nicht mit. */
export async function ladeDatei(pfad: string): Promise<Blob> {
  const antwort = await fetch(BASIS + pfad, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!antwort.ok) throw new Error((await antwort.json().catch(() => null) as { error?: string } | null)?.error ?? `Fehler ${antwort.status}`);
  return antwort.blob();
}
export const ladeBild = (id: string): Promise<Blob> => ladeDatei(`/bilder/${id}`);

/** Ein Blob geht unverändert mit seinem eigenen Typ hinaus, alles andere als JSON. */
export async function ruf<T = unknown>(methode: Methode, pfad: string, body?: unknown): Promise<T> {
  let antwort: Response;
  try {
    antwort = await fetch(BASIS + pfad, {
      method: methode,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': body instanceof Blob ? body.type : 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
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
