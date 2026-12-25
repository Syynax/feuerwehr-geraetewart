/** Nummern der Artikel, z.B. C-001. Auch die Oberfläche benutzt das hier. */

export const mitPraefix = (praefix: string, n: number): string => `${praefix}${praefix ? '-' : ''}${String(n).padStart(3, '0')}`;

/** Nächste freie Nummer zu einem Kürzel, z.B. "C" → 27, wenn C-026 die höchste ist. */
export function naechsteNummer(artikel: { nummer: string }[], praefix: string): number {
  const start = praefix ? `${praefix.toLowerCase()}-` : '';
  let max = 0;
  for (const a of artikel) {
    const n = a.nummer.toLowerCase();
    if (n.startsWith(start) && /^\d+$/.test(n.slice(start.length))) max = Math.max(max, Number(n.slice(start.length)));
  }
  return max + 1;
}
