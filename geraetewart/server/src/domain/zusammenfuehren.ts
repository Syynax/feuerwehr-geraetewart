import type { Artikel, Daten, Einspielvorschau, Mangel, Pruefart, Pruefung } from '../typen';
import { artikelName } from './fristen';
import { barcodesVon } from './nummern';

/**
 * Eine eingespielte Sicherung darf keine Nachweise verschwinden lassen. Stammdaten kommen aus der Sicherung; Prüfungen,
 * Mängel und Verlauf bleiben, auch wenn sie dort fehlen. Kennen beide denselben Eintrag, gilt der jetzige: Er ist neuer.
 */

const code = (s: string) => s.trim().toLowerCase();

export function fuehreSicherungZusammen(jetzt: Daten, sicherung: Daten): { daten: Daten; vorschau: Einspielvorschau } {
  const neu = structuredClone(sicherung);
  neu.naechsteId = Math.max(jetzt.naechsteId, neu.naechsteId);
  const vorschau: Einspielvorschau = { artikel: neu.artikel.length, fremd: false, pruefungen: 0, maengel: 0, geraete: [] };
  const kategorie = (d: Daten, a: Artikel) => code(d.kategorien.find(k => k.id === a.kategorieId)?.name ?? '');
  const partner = (a: Artikel): Artikel | undefined => {
    const b = neu.artikel.find(x => x.id === a.id);
    if (b && (code(b.nummer) === code(a.nummer) || (code(b.bezeichnung) === code(a.bezeichnung) && kategorie(neu, b) === kategorie(jetzt, a)))) return b;
    return undefined;
  };
  const ziel = new Map(jetzt.artikel.map(a => [a.id, partner(a)?.id]));
  // Kein einziges gemeinsames Gerät: eine andere Installation oder die Beispieldaten.
  if (jetzt.artikel.length > 0 && [...ziel.values()].every(z => z === undefined)) return { daten: neu, vorschau: { ...vorschau, fremd: true } };

  const vergeben = new Set<number>([
    ...neu.kategorien.flatMap(k => [k.id, ...k.pruefarten.map(p => p.id)]), ...neu.standorte.map(s => s.id),
    ...neu.artikel.flatMap(a => [a.id, ...a.eigenePruefarten.map(p => p.id)]), ...neu.pruefungen.map(p => p.id), ...neu.maengel.map(m => m.id),
    ...neu.material.map(m => m.id), ...neu.reservierungen.map(r => r.id), ...neu.verlauf.map(v => v.id), ...neu.gruppen.map(g => g.id), ...neu.benachrichtigungen.map(b => b.id),
  ]);
  const freie = (id: number): number => {
    const n = vergeben.has(id) ? neu.naechsteId++ : id;
    vergeben.add(n);
    return n;
  };
  const arten = (liste: Pruefart[]) => liste.map(p => ({ ...p, id: freie(p.id) }));

  // --- Geräte mit Nachweisen, die in der Sicherung fehlen ---
  const mitNachweis = new Set([...[...jetzt.pruefungen, ...jetzt.maengel].map(e => e.artikelId), ...jetzt.artikel.filter(a => a.sperre).map(a => a.id)]);
  const codes = new Set(neu.artikel.flatMap(a => [a.nummer, ...barcodesVon(a)].map(code)));
  for (const a of jetzt.artikel.filter(x => ziel.get(x.id) === undefined && mitNachweis.has(x.id))) {
    const alteKategorie = jetzt.kategorien.find(k => k.id === a.kategorieId)!;
    let k = neu.kategorien.find(x => code(x.name) === code(alteKategorie.name) && x.art === alteKategorie.art);
    if (!k) {
      const doppelt = neu.kategorien.some(x => code(x.name) === code(alteKategorie.name));
      k = { ...alteKategorie, name: doppelt ? `${alteKategorie.name} (alt)` : alteKategorie.name, id: freie(alteKategorie.id), pruefarten: arten(alteKategorie.pruefarten) };
      neu.kategorien.push(k);
    }
    let nummer = a.nummer;
    for (let n = 2; codes.has(code(nummer)); n++) nummer = `${a.nummer} (${n})`;
    const [barcode = '', ...weitereBarcodes] = barcodesVon(a).filter(b => !codes.has(code(b)));
    for (const c of [nummer, barcode, ...weitereBarcodes]) if (c) codes.add(code(c));
    const id = freie(a.id);
    ziel.set(a.id, id);
    neu.artikel.push({
      ...a, id, kategorieId: k.id, nummer, barcode, weitereBarcodes, standortId: null, ausgabe: null, status: 'ausgemustert',
      eigenePruefarten: arten(a.eigenePruefarten),
    });
    vorschau.geraete.push(artikelName(jetzt, a));
  }

  // --- Prüfungen und Mängel: alles aus beiden ---
  const betroffen = new Set<number>();
  const vereine = <T extends { id: number; artikelId: number }>(dort: T[], hier: T[], gleich: (a: T, b: T) => boolean): { liste: T[]; ids: Map<number, number>; fehlten: number } => {
    const liste = [...dort];
    const platz = new Map(liste.map((x, i) => [x.id, i]));
    const ids = new Map<number, number>();
    let fehlten = 0;
    for (const e of hier) {
      const artikelId = ziel.get(e.artikelId);
      if (artikelId === undefined) continue;
      const i = platz.get(e.id);
      if (i !== undefined && liste[i].artikelId === artikelId && gleich(liste[i], e)) {
        if (JSON.stringify(liste[i]) !== JSON.stringify({ ...e, artikelId })) betroffen.add(artikelId);
        liste[i] = { ...e, artikelId };
        ids.set(e.id, e.id);
      } else {
        const id = freie(e.id);
        liste.push({ ...e, id, artikelId });
        ids.set(e.id, id);
        betroffen.add(artikelId);
        fehlten++;
      }
    }
    return { liste, ids, fehlten };
  };
  const pruefungen = vereine<Pruefung>(neu.pruefungen, jetzt.pruefungen, (a, b) => a.pruefartId === b.pruefartId);
  neu.pruefungen = pruefungen.liste;
  vorschau.pruefungen = pruefungen.fehlten;
  // Der Tag der Meldung ändert sich nie.
  const maengel = vereine<Mangel>(neu.maengel, jetzt.maengel, (a, b) => a.gemeldetAm === b.gemeldetAm);
  const eigene = new Set(maengel.ids.values());
  const bilder = new Set<string>();
  neu.maengel = maengel.liste.map(m => ({
    ...m, pruefungId: eigene.has(m.id) && m.pruefungId !== null ? pruefungen.ids.get(m.pruefungId) ?? null : m.pruefungId,
    bilder: m.bilder.filter(b => !bilder.has(b) && bilder.add(b)), ausgeblendet: m.ausgeblendet.filter(b => !bilder.has(b.bild) && bilder.add(b.bild)),
  }));
  vorschau.maengel = maengel.fehlten;
  const bekannt = new Set(neu.verlauf.map(v => `${v.artikelId}|${v.zeit}|${v.text}`));
  for (const v of jetzt.verlauf) {
    const artikelId = ziel.get(v.artikelId);
    if (artikelId !== undefined && !bekannt.has(`${artikelId}|${v.zeit}|${v.text}`)) neu.verlauf.push({ ...v, id: freie(v.id), artikelId });
  }
  neu.verlauf.sort((a, b) => a.zeit.localeCompare(b.zeit));

  // Eine Sperre nach einem Unfall und die Fristen gelten weiter, auch wenn die Sicherung älter ist.
  neu.aufbewahrung = jetzt.aufbewahrung;
  for (const a of jetzt.artikel) {
    const b = a.sperre && neu.artikel.find(x => x.id === ziel.get(a.id));
    if (b) b.sperre = a.sperre;
  }

  // Der Zustand folgt aus Prüfungen und Mängeln. Kommen die von jetzt, muss auch er von jetzt sein.
  for (const a of jetzt.artikel) {
    const b = neu.artikel.find(x => x.id === ziel.get(a.id));
    if (b && betroffen.has(b.id) && b.status !== 'ausgemustert') Object.assign(b, { status: a.status, pflegeOffen: a.pflegeOffen });
  }
  return { daten: neu, vorschau };
}
