/** Nummern und Barcodes der Artikel. Auch die Oberfläche benutzt das hier. */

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

/** Alle Barcodes eines Artikels, der erste zuerst. */
export const barcodesVon = (a: { barcode: string; weitereBarcodes: string[] }): string[] => [a.barcode, ...a.weitereBarcodes].filter(Boolean);

/** „2x Kupplungsschlüssel“ sind zwei Stücke und damit zwei Aufkleber, „2XL“ ist eine Größe. Bei sehr vielen klebt kaum auf jedem einer. */
export function stueckzahl(bezeichnung: string): number {
  const n = Number(/^\s*(\d{1,3})\s*[x×](?:\s+\S|(?!l\b)\p{L})/iu.exec(bezeichnung)?.[1] ?? 1);
  return n >= 2 && n <= 10 ? n : 1;
}
