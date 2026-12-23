import { createContext, useContext, type ReactNode } from 'react';
import type { Methode } from './api';
import type { Sitzung, Stand } from './typen';

export interface AppKontext {
  stand: Stand;
  sitzung: Sitzung;
  /** Schickt eine Änderung ab und lädt neu. Wirft bei Fehlern (für Formulare). */
  sende: (methode: Methode, pfad: string, body?: unknown, erfolg?: string) => Promise<void>;
  /** Wie `sende`, zeigt Fehler aber als Meldung (für einzelne Knöpfe). */
  tue: (methode: Methode, pfad: string, body?: unknown, erfolg?: string) => Promise<boolean>;
  meldung: (text: string, fehler?: boolean) => void;
  /** Öffnet einen Dialog über dem, was gerade offen ist. */
  oeffne: (dialog: ReactNode) => void;
  /** Schliesst den obersten Dialog. */
  schliesse: () => void;
  oeffneAkte: (artikelId: number) => void;
  gehe: (ziel: string) => void;
}

export const Kontext = createContext<AppKontext | null>(null);

export function useApp(): AppKontext {
  const k = useContext(Kontext);
  if (!k) throw new Error('Kontext fehlt');
  return k;
}
