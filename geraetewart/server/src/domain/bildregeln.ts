/** Regeln für Bilder an Mängeln und Prüfungen und für Prüfberichte. Auch die Oberfläche benutzt das hier. */

export const BILD_ID = /^[0-9a-f]{32}$/;
/** Je Mangel und je Prüfung. */
export const BILDER_JE_EINTRAG = 5;
/** Zusammen je Vorgang. Mehr lässt Home Assistant in einer Anfrage nicht sicher durch. */
export const BERICHTE_BYTES = 10 * 1024 * 1024;
export const BERICHTE_JE_PRUEFUNG = 5;

/** Alle, deren Datei noch da ist, auch ausgeblendete. */
export const alleBilder = (m: { bilder: string[]; ausgeblendet?: { bild: string; entfernt: boolean }[] }): string[] =>
  [...m.bilder, ...(m.ausgeblendet ?? []).filter(a => !a.entfernt).map(a => a.bild)];

export interface Ablage { id: string; art: 'jpg' | 'pdf'; bereich: 'bilder' | 'berichte' }
/** Jede Datei neben dem Bestand genau einmal. */
export const alleDateien = (d: {
  maengel: Parameters<typeof alleBilder>[0][]; pruefungen: { berichte: { datei: string; art: 'jpg' | 'pdf'; entfernt: unknown }[] }[];
}): Ablage[] => [...new Map([
  ...d.maengel.flatMap(alleBilder).map((id): Ablage => ({ id, art: 'jpg', bereich: 'bilder' })),
  ...d.pruefungen.flatMap(p => p.berichte).filter(b => !b.entfernt).map((b): Ablage => ({ id: b.datei, art: b.art, bereich: 'berichte' })),
].map(a => [a.id, a])).values()];
