import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { merker } from './api';
import { STATUS_NAME, datumDe, nichtBereit, ort, termine, ueberfaellig } from './hilfen';
import { useHandscanner } from './handscanner';
import { useApp } from './kontext';
import type { ArtikelAnsicht, Dringlichkeit } from './typen';

export const Icon = ({ name }: { name: string }) => <i className={`fa-solid fa-${name}`} aria-hidden="true" />;

export function Knopf({ icon, art = '', children, ...rest }: {
  icon?: string; art?: '' | 'haupt' | 'gefahr' | 'flach'; children?: ReactNode;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`knopf ${art}`} {...rest}>{icon && <Icon name={icon} />}{children && <span>{children}</span>}</button>;
}

// --- Dialog und Formular -----------------------------------------------

export function Dialog({ titel, breit, children }: { titel: ReactNode; breit?: boolean; children: ReactNode }) {
  const { schliesse } = useApp();
  const ref = useRef<HTMLDialogElement>(null);
  const titelId = useId();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} className={breit ? 'breit' : ''} aria-labelledby={titelId} onCancel={e => { e.preventDefault(); schliesse(); }}>
      <header>
        <h2 id={titelId}>{titel}</h2>
        <Knopf icon="xmark" art="flach" aria-label="Schließen" onClick={schliesse} />
      </header>
      {children}
    </dialog>
  );
}

/** Dialog mit Speichern-Knopf. Wirft `absenden`, erscheint der Fehler im Dialog. */
export function Formular({ titel, knopf, art = 'haupt', breit, absenden, gesperrt, children }: {
  titel: ReactNode; knopf: string; art?: 'haupt' | 'gefahr'; breit?: boolean;
  absenden: () => Promise<void>; gesperrt?: boolean; children?: ReactNode;
}) {
  const { schliesse } = useApp();
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  useHandscanner(null);
  const abschicken = async (e: FormEvent) => {
    e.preventDefault();
    setLaeuft(true);
    setFehler('');
    try {
      await absenden();
      schliesse();
    } catch (err) {
      setFehler(err instanceof Error ? err.message : String(err));
      setLaeuft(false);
    }
  };
  return (
    <Dialog titel={titel} breit={breit}>
      <form onSubmit={e => void abschicken(e)}>
        <div className="inhalt">{children}</div>
        {fehler && <p className="hinweis rot" role="alert"><Icon name="triangle-exclamation" /> {fehler}</p>}
        <footer>
          <Knopf onClick={schliesse}>Abbrechen</Knopf>
          <Knopf type="submit" art={art} disabled={laeuft || gesperrt}>{knopf}</Knopf>
        </footer>
      </form>
    </Dialog>
  );
}

// --- Felder ------------------------------------------------------------

interface FeldProps { label: string; wert: string; setze: (w: string) => void; hilfe?: string }

export function Feld({ label, wert, setze, hilfe, ...rest }: FeldProps & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value'>) {
  return (
    <label className="feld">
      <span>{label}{rest.required && ' *'}</span>
      <input autoComplete="off" {...rest} value={wert} onChange={e => setze(e.target.value)} />
      {hilfe && <small>{hilfe}</small>}
    </label>
  );
}

export function Textfeld({ label, wert, setze, hilfe, ...rest }: FeldProps & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value'>) {
  return (
    <label className="feld ganz">
      <span>{label}{rest.required && ' *'}</span>
      <textarea rows={3} {...rest} value={wert} onChange={e => setze(e.target.value)} />
      {hilfe && <small>{hilfe}</small>}
    </label>
  );
}

export function Wahl({ label, wert, setze, hilfe, optionen, ...rest }: FeldProps & {
  optionen: [wert: string | number, text: string][];
} & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'value'>) {
  return (
    <label className="feld">
      <span>{label}{rest.required && ' *'}</span>
      <select {...rest} value={wert} onChange={e => setze(e.target.value)}>
        {optionen.map(([w, t]) => <option key={w} value={w}>{t}</option>)}
      </select>
      {hilfe && <small>{hilfe}</small>}
    </label>
  );
}

/**
 * Auswahl aus einer Liste, die sich beim Tippen verkürzt. Ohne Auswahl bleibt es beim bisherigen Wert.
 * `frei`: Die Liste sind nur Vorschläge, es gilt, was im Feld steht.
 */
export function SuchWahl({ label, wert, setze, optionen, frei, placeholder, ...rest }: {
  label: string; wert: string; setze: (w: string) => void; optionen: [wert: string | number, text: string][]; frei?: boolean;
  placeholder?: string; required?: boolean; maxLength?: number;
}) {
  const feldId = useId();
  const [suche, setSuche] = useState<string | null>(null);
  const [offen, setOffen] = useState(false);
  const [markiert, setMarkiert] = useState(0);
  const liste = useRef<HTMLUListElement>(null);
  const name = frei ? wert : optionen.find(([w]) => String(w) === wert)?.[1] ?? '';
  const worte = (suche ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const treffer = optionen.filter(([, t]) => worte.every(x => t.toLowerCase().includes(x)));
  const sichtbar = offen && (!frei || treffer.length > 0);
  const oeffne = () => {
    if (offen) return;
    setOffen(true);
    // Bei freier Eingabe ist nichts vorgewählt, sonst nähme Enter einen Vorschlag statt des Getippten.
    setMarkiert(Math.max(frei ? -1 : 0, treffer.findIndex(([w]) => String(w) === wert)));
  };
  const schliesse = () => { setOffen(false); setSuche(null); };
  const nimm = (w: string | number) => { setze(String(w)); schliesse(); };
  useEffect(() => {
    if (offen) liste.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [offen, markiert]);
  const beiTaste = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!offen) return oeffne();
      const n = treffer.length;
      if (n > 0) setMarkiert(e.key === 'ArrowDown' ? (markiert + 1) % n : (markiert <= 0 ? n : markiert) - 1);
    } else if (sichtbar && e.key === 'Enter' && !(frei && markiert < 0)) {
      // Wählt nur aus und schickt nicht gleich das Formular ab.
      e.preventDefault();
      if (treffer[markiert]) nimm(treffer[markiert][0]);
    } else if (sichtbar && e.key === 'Escape') {
      // Schließt nur die Liste, nicht das Formular.
      e.preventDefault();
      e.stopPropagation();
      schliesse();
    }
  };
  return (
    <div className="feld suchwahl">
      <label htmlFor={feldId}>{label}{rest.required && ' *'}</label>
      <div>
        <input {...rest} id={feldId} role="combobox" autoComplete="off" aria-expanded={sichtbar} aria-controls={`${feldId}-l`} aria-autocomplete="list" data-scan={frei ? undefined : true}
          aria-activedescendant={sichtbar && treffer[markiert] ? `${feldId}-${markiert}` : undefined} placeholder={placeholder}
          value={suche ?? name} onClick={e => { if (!offen) e.currentTarget.select(); oeffne(); }} onKeyDown={beiTaste} onBlur={schliesse}
          onChange={e => {
            const text = e.target.value;
            // Nach einem Scan steht wieder da, was vorher da stand.
            if (!frei && text === name) return schliesse();
            if (frei) setze(text);
            setSuche(text);
            setOffen(true);
            setMarkiert(frei ? -1 : 0);
          }} />
        {optionen.length > 0 && <Icon name="chevron-down" />}
        {sichtbar && (
          // Ohne das verlöre das Feld beim Antippen den Fokus und die Liste wäre weg, bevor die Auswahl zählt.
          <ul ref={liste} id={`${feldId}-l`} role="listbox" aria-label={label} onMouseDown={e => e.preventDefault()}>
            {treffer.map(([w, t], i) => (
              <li key={w} id={`${feldId}-${i}`} role="option" aria-selected={i === markiert} onClick={() => nimm(w)}>
                {t}{String(w) === wert && <Icon name="check" />}
              </li>
            ))}
            {treffer.length === 0 && <li className="blass" role="presentation">Nichts gefunden</li>}
          </ul>
        )}
      </div>
    </div>
  );
}

export function Haken({ label, wert, setze }: { label: ReactNode; wert: boolean; setze: (w: boolean) => void }) {
  return <label className="haken"><input type="checkbox" checked={wert} onChange={e => setze(e.target.checked)} /><span>{label}</span></label>;
}

/** Auswahlkästchen in Tabellen: Die ganze Zelle ist antippbar. `text` steht nur am Handy daneben. */
export function WahlFeld({ label, wert, setze, text }: { label: string; wert: boolean; setze: () => void; text?: string }) {
  return (
    <label className="wahlfeld">
      <input type="checkbox" aria-label={label} checked={wert} onChange={setze} />
      {text && <span className="nur-schmal">{text}</span>}
    </label>
  );
}

/** Umschalter mit zwei bis vier Möglichkeiten. */
export function Schalter<T extends string>({ label, wert, setze, optionen }: {
  label: string; wert: T | null; setze: (w: T) => void; optionen: { wert: T; text: ReactNode; farbe?: 'gruen' | 'rot' }[];
}) {
  return (
    <div className="schalter" role="group" aria-label={label}>
      {optionen.map(o => (
        <button key={o.wert} type="button" aria-pressed={wert === o.wert} className={o.farbe ?? ''} onClick={() => setze(o.wert)}>{o.text}</button>
      ))}
    </div>
  );
}

const PRUEFER = 'geraetewart.pruefer';

/** Merkt sich den Prüfer auf diesem Gerät – der steht meist fest. */
export function usePruefer(): [string, (n: string) => void] {
  const { sitzung } = useApp();
  const [name, setName] = useState(() => merker.lies(PRUEFER) ?? sitzung.benutzer);
  return [name, n => { setName(n); merker.setze(PRUEFER, n || null); }];
}

// --- Anzeigen ----------------------------------------------------------

const FARBE: Record<Dringlichkeit, string> = { ueberfaellig: 'rot', bald: 'gelb', ok: 'gruen' };

export function Frist({ datum, dringlichkeit, nachpruefung }: { datum: string | null; dringlichkeit: Dringlichkeit; nachpruefung?: boolean }) {
  const text = nachpruefung ? 'Nachprüfung fehlt' : datum === null ? 'Nie geprüft' : datumDe(datum);
  const icon = { ueberfaellig: 'circle-exclamation', bald: 'clock', ok: 'circle-check' }[dringlichkeit];
  return <span className={`marke ${FARBE[dringlichkeit]}`}><Icon name={icon} /> {text}{dringlichkeit === 'ueberfaellig' && datum && !nachpruefung && ' überfällig'}</span>;
}

/** Schläuche heissen fast alle gleich, erst die Nummer unterscheidet sie – dort ist sie so kräftig wie der Name. */
export const nummerKlasse = (a: Pick<ArtikelAnsicht, 'art'>): string => (a.art === 'schlauch' ? 'nr kraeftig' : 'nr');

/** Name fett, Kennung dahinter. */
export function ArtikelName({ a }: { a: Pick<ArtikelAnsicht, 'bezeichnung' | 'kennung' | 'art'> }) {
  return <span className="artikelname"><strong>{a.bezeichnung}</strong>{a.kennung && <> <span className={nummerKlasse(a)}>{a.kennung}</span></>}</span>;
}

/** Kennung in Tabellen, neben dem Namen. Gibt es eine Spalte „Nummer“, dann nur am Handy – dort fehlt die Spalte. */
export function TabellenKennung({ a }: { a: ArtikelAnsicht }) {
  const { stand } = useApp();
  return a.kennung ? <span className={`${stand.nummernZeigen ? 'nur-schmal ' : ''}${nummerKlasse(a)}`}>{a.kennung}</span> : null;
}

/** Zeile in Formularen, damit man sieht, ob es das richtige Gerät ist. */
export function Welches({ a }: { a: ArtikelAnsicht }) {
  const { stand } = useApp();
  return <p>{stand.nummernZeigen ? `Nummer ${a.nummer}` : [a.barcode && `Barcode ${a.barcode}`, ort(stand, a)].filter(Boolean).join(' · ')}</p>;
}

export function NaechsterTermin({ a }: { a: ArtikelAnsicht }) {
  const [t] = termine(a);
  return t ? <Frist {...t} /> : <span className="blass">–</span>;
}

const STATUS_FARBE = { einsatzbereit: 'gruen', schmutzig: 'gelb', trocknet: 'blau', defekt: 'rot', ausgemustert: 'grau' };

export function StatusMarke({ a }: { a: ArtikelAnsicht }) {
  if (a.ausgabe && a.status === 'einsatzbereit') return <span className="marke blau"><Icon name="user" /> {a.ausgabe.an || 'Ausgegeben'}</span>;
  return <span className={`marke ${STATUS_FARBE[a.status]}`}>{STATUS_NAME[a.status]}</span>;
}

/** Ampel für Fahrzeug oder Lager. „Einsatzbereit“ steht dort nur, wenn wirklich alles bekannt und nichts überfällig ist. */
export function BereitMarken({ artikel, fahrzeug }: { artikel: ArtikelAnsicht[]; fahrzeug: boolean }) {
  const { darf } = useApp();
  const fehlt = artikel.filter(nichtBereit).length;
  const zuSpaet = artikel.filter(a => !nichtBereit(a) && ueberfaellig(a)).length;
  const allesBekannt = darf.siehtAlles && artikel.every(a => darf('pruefungen', 1, a));
  return <span className="marken">
    {fehlt > 0 && <span className="marke gelb">{fehlt} von {artikel.length} nicht bereit</span>}
    {zuSpaet > 0 && <span className="marke rot">{zuSpaet} überfällig</span>}
    {fehlt + zuSpaet === 0 && <span className="marke gruen">{fahrzeug && allesBekannt ? 'Einsatzbereit' : `${artikel.length} Artikel`}</span>}
  </span>;
}

export function Leer({ icon = 'circle-check', children }: { icon?: string; children: ReactNode }) {
  return <div className="leer"><Icon name={icon} /><div>{children}</div></div>;
}

export function Seite({ titel, aktionen, children }: { titel: ReactNode; aktionen?: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className="seitenkopf"><h1>{titel}</h1><div className="aktionen">{aktionen}</div></div>
      {children}
    </>
  );
}

/** Auswahl mehrerer Einträge; verschwundene fallen automatisch heraus. */
export function useAuswahl<T>(sichtbar: T[]) {
  const [roh, setRoh] = useState<ReadonlySet<T>>(new Set());
  const gewaehlt = sichtbar.filter(x => roh.has(x));
  const alle = sichtbar.length > 0 && gewaehlt.length === sichtbar.length;
  return {
    gewaehlt,
    alle,
    hat: (x: T) => roh.has(x),
    schalte: (x: T) => setRoh(alt => {
      const neu = new Set(alt);
      if (!neu.delete(x)) neu.add(x);
      return neu;
    }),
    waehle: (x: T) => setRoh(alt => new Set(alt).add(x)),
    schalteAlle: () => setRoh(alle ? new Set() : new Set(sichtbar)),
    leere: () => setRoh(new Set()),
  };
}
