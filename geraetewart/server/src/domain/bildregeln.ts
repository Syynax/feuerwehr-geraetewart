/** Regeln für Bilder an Mängeln. Auch die Oberfläche benutzt das hier. */

export const BILD_ID = /^[0-9a-f]{32}$/;
export const BILDER_JE_MANGEL = 5;

/** Alle, deren Datei noch da ist, auch ausgeblendete. */
export const alleBilder = (m: { bilder: string[]; ausgeblendet?: { bild: string; entfernt: boolean }[] }): string[] =>
  [...m.bilder, ...(m.ausgeblendet ?? []).filter(a => !a.entfernt).map(a => a.bild)];
