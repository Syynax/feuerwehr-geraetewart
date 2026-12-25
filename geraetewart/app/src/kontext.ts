import { createContext, useContext, type ReactNode } from 'react';
import type { Methode } from './api';
import { darfFristen, stufe, type Bereich, type Ich } from '../../server/src/domain/rechte';
import type { ArtikelArt, Sitzung, Stand } from './typen';

/**
 * Blendet nur aus, was ohnehin nicht ginge – geprüft wird auf dem Server. Die Stufen stehen in rechte.ts.
 */
export interface Darf {
  /** Bereich ohne Artikelbezug, oder bei genau diesem Artikel bzw. (bei mehreren) bei jedem davon. */
  (bereich: Bereich, stufe: number, ...artikel: { kategorieId: number }[]): boolean;
  /** Bei mindestens einer Kategorie dieser Art. */
  irgendwo: (bereich: Bereich, stufe: number, art?: ArtikelArt) => boolean;
  /** Fristen dieses Artikels bzw. dieser Kategorie ändern. */
  fristen: (artikel: { kategorieId: number }) => boolean;
  /** Sieht den ganzen Bestand – nur dann stimmen Aussagen wie „alles einsatzbereit“. */
  siehtAlles: boolean;
}

export function erzeugeDarf(ich: Ich, kategorien: Stand['kategorien']): Darf {
  const mit = new Map(kategorien.map(k => [k.id, k]));
  const darf = (bereich: Bereich, n: number, ...artikel: { kategorieId: number }[]) =>
    (artikel.length === 0 ? stufe(ich, bereich) >= n : artikel.every(a => stufe(ich, bereich, mit.get(a.kategorieId)) >= n));
  const sieht = (fuer: string) => ich.rollen.some(r => r.fuer === fuer && r.stufen.bestand >= 1);
  return Object.assign(darf, {
    irgendwo: (bereich: Bereich, n: number, art?: ArtikelArt) =>
      ich.admin || kategorien.some(k => (!art || k.art === art) && stufe(ich, bereich, k) >= n),
    fristen: (a: { kategorieId: number }) => { const k = mit.get(a.kategorieId); return k !== undefined && darfFristen(ich, k); },
    siehtAlles: ich.admin || sieht('alle') || (sieht('schlauch') && sieht('geraet')),
  });
}

export interface AppKontext {
  stand: Stand;
  darf: Darf;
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
