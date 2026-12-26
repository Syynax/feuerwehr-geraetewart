import type { Befaehigung, Kategorie, Pruefung, PruefungBefaehigung } from '../typen';
import { gilt } from './rechte';

/** War die Person, die geprüft hat, dafür befähigt? Auch die Oberfläche benutzt das hier, um vor dem Speichern zu warnen. */

const tagDe = (t: string) => t.split('-').reverse().join('.');

/** Mit Konto zählt nur das Konto, ohne der Name: Sonst reichte es, denselben Namen einzutippen. */
export const befaehigungenVon = <T extends Pick<Befaehigung, 'konto' | 'name'>>(alle: T[], konto: string, name: string): T[] =>
  alle.filter(b => (konto ? b.konto === konto : b.konto === '' && b.name.trim().toLowerCase() === name.trim().toLowerCase()));

/** `von` sind die Befähigungen der Person. Gesperrt wird nichts, sonst trüge aus Not jemand unter fremdem Namen ein. */
export function standAm(von: Befaehigung[], k: Pick<Kategorie, 'id' | 'art'>, tag: string): PruefungBefaehigung {
  const passend = von.filter(b => gilt(b.fuer, k)).sort((a, b) => b.seit.localeCompare(a.seit));
  const gueltig = passend.find(b => b.seit <= tag && (b.bis === null || b.bis >= tag));
  if (gueltig) {
    return { art: 'gueltig', text: [
      gueltig.qualifikation, `seit ${tagDe(gueltig.seit)}`, gueltig.bis && `gültig bis ${tagDe(gueltig.bis)}`,
      gueltig.beauftragtVon && `beauftragt durch ${gueltig.beauftragtVon}`, gueltig.urkunde ? 'Urkunde liegt vor' : 'Urkunde nicht vermerkt',
    ].filter(Boolean).join(', ') };
  }
  const b = passend[0];
  if (b) return { art: 'ungueltig', text: `${b.qualifikation}, ${b.seit > tag ? `gilt erst ab ${tagDe(b.seit)}` : `galt nur bis ${tagDe(b.bis!)}`}` };
  return { art: 'fehlt', text: '' };
}

/** Offen ist die Bestätigung nur bei Prüfungen ab Version 1.16.0. Für Externe steht stattdessen der Prüfbericht. */
export const unbestaetigt = (p: Pruefung): boolean => !p.storniert && !p.bestaetigt && p.befaehigung !== null && p.befaehigung.art !== 'extern';
export const wartetAuf = (p: Pruefung, konto: string): boolean => konto !== '' && p.prueferKonto === konto && unbestaetigt(p);
export const berichtFehlt = (p: Pruefung): boolean => !p.storniert && p.befaehigung?.art === 'extern' && p.berichte.every(b => b.entfernt || b.foto);
