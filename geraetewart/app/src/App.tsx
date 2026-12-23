import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ABGEMELDET, ruf, setzeToken, type Methode } from './api';
import { Akte } from './dialoge/Akte';
import { findeCode, nachNummer, ort, passt } from './hilfen';
import { Kontext, useApp, type AppKontext } from './kontext';
import { Scanner } from './Scanner';
import { Einstellungen, wendeSchemaAn } from './seiten/Einstellungen';
import { Inventar } from './seiten/Inventar';
import { Kalender } from './seiten/Kalender';
import { Maengel } from './seiten/Maengel';
import { Material } from './seiten/Material';
import { Pruefungen } from './seiten/Pruefungen';
import { Schlauchpflege } from './seiten/Schlauchpflege';
import { Standorte } from './seiten/Standorte';
import { Uebersicht } from './seiten/Uebersicht';
import type { Sitzung, Stand } from './typen';
import { Feld, Icon, Knopf, StatusMarke } from './ui';

wendeSchemaAn();

export function App() {
  const [sitzung, setSitzung] = useState<Sitzung | null>(null);
  const [fehler, setFehler] = useState('');
  const pruefe = useCallback(() => {
    ruf<Sitzung>('GET', '/sitzung').then(s => { setSitzung(s); setFehler(''); document.title = `Gerätewart – ${s.feuerwehr}`; },
      (e: Error) => setFehler(e.message));
  }, []);
  useEffect(() => {
    pruefe();
    window.addEventListener(ABGEMELDET, pruefe);
    return () => window.removeEventListener(ABGEMELDET, pruefe);
  }, [pruefe]);

  if (fehler) return <Stoerung text={fehler} nochmal={pruefe} />;
  if (!sitzung) return null;
  return sitzung.angemeldet ? <Verwaltung sitzung={sitzung} /> : <Anmeldung sitzung={sitzung} fertig={pruefe} />;
}

function Stoerung({ text, nochmal }: { text: string; nochmal: () => void }) {
  return <main className="mitte"><div className="karte"><p className="hinweis rot"><Icon name="plug-circle-xmark" /> {text}</p><Knopf art="haupt" onClick={nochmal}>Noch einmal versuchen</Knopf></div></main>;
}

function Anmeldung({ sitzung, fertig }: { sitzung: Sitzung; fertig: () => void }) {
  const [name, setName] = useState('');
  const [passwort, setPasswort] = useState('');
  const [fehler, setFehler] = useState('');
  return (
    <main className="mitte">
      <form className="karte" onSubmit={async e => {
        e.preventDefault();
        try {
          setzeToken((await ruf<{ token: string }>('POST', '/login', { name, passwort })).token);
          fertig();
        } catch (err) {
          setFehler(err instanceof Error ? err.message : String(err));
        }
      }}>
        <h1><Icon name="fire-extinguisher" /> Gerätewart</h1>
        <p>{sitzung.feuerwehr}</p>
        {sitzung.benutzerFehlen && <p className="hinweis gelb">Es ist noch kein Benutzer angelegt. Das geht in Home Assistant in der Konfiguration des Add-ons.</p>}
        <Feld label="Benutzername" required autoComplete="username" autoFocus wert={name} setze={setName} />
        <Feld label="Passwort" type="password" required autoComplete="current-password" wert={passwort} setze={setPasswort} />
        {fehler && <p className="hinweis rot" role="alert">{fehler}</p>}
        <Knopf type="submit" art="haupt">Anmelden</Knopf>
      </form>
    </main>
  );
}

// --- Navigation --------------------------------------------------------

const MENUE: [ziel: string, name: string, icon: string][] = [
  ['', 'Übersicht', 'gauge-high'],
  ['schlaeuche', 'Schläuche', 'bullseye'],
  ['pflege', 'Schlauchpflege', 'droplet'],
  ['geraete', 'Geräte', 'toolbox'],
  ['pruefungen', 'Prüfungen', 'clipboard-check'],
  ['maengel', 'Mängel', 'wrench'],
  ['standorte', 'Fahrzeuge & Lager', 'truck'],
  ['material', 'Material', 'boxes-stacked'],
  ['kalender', 'Kalender', 'calendar-days'],
  ['einstellungen', 'Einstellungen', 'gear'],
];
/** Auf dem Handy unten sichtbar, der Rest steckt hinter "Mehr". */
const UNTEN = ['', 'schlaeuche', 'geraete', 'pruefungen'];

const liesZiel = () => location.hash.replace(/^#\/?/, '').split('/');

function seite([bereich, zusatz]: string[]): ReactNode {
  switch (bereich) {
    case 'schlaeuche': return <Inventar key="s" art="schlauch" />;
    case 'geraete': return <Inventar key="g" art="geraet" />;
    case 'pflege': return <Schlauchpflege />;
    case 'pruefungen': return <Pruefungen start={zusatz} />;
    case 'maengel': return <Maengel />;
    case 'standorte': return <Standorte gewaehlt={zusatz} />;
    case 'material': return <Material />;
    case 'kalender': return <Kalender />;
    case 'einstellungen': return <Einstellungen />;
    default: return <Uebersicht />;
  }
}

function Verwaltung({ sitzung }: { sitzung: Sitzung }) {
  const [stand, setStand] = useState<Stand | null>(null);
  const [fehler, setFehler] = useState('');
  const [ziel, setZiel] = useState(liesZiel);
  const [dialoge, setDialoge] = useState<{ id: number; inhalt: ReactNode }[]>([]);
  const [mehr, setMehr] = useState(false);
  const [hinweis, setHinweis] = useState<{ text: string; fehler: boolean; nr: number } | null>(null);
  const naechste = useRef(0);

  const lade = useCallback(async () => {
    const nr = ++naechste.current;
    const neu = await ruf<Stand>('GET', '/stand');
    // Eine ältere Antwort darf eine neuere nicht überschreiben.
    if (nr === naechste.current) setStand(neu);
  }, []);
  const versuche = useCallback(() => {
    lade().then(() => setFehler(''), (e: Error) => setFehler(e.message));
  }, [lade]);

  useEffect(() => {
    versuche();
    const beiHash = () => { setZiel(liesZiel()); setMehr(false); window.scrollTo(0, 0); };
    // Arbeiten mehrere gleichzeitig, sieht man beim Zurückkommen den neuen Stand.
    const beiSicht = () => { if (document.visibilityState === 'visible') lade().catch(() => {}); };
    window.addEventListener('hashchange', beiHash);
    document.addEventListener('visibilitychange', beiSicht);
    return () => {
      window.removeEventListener('hashchange', beiHash);
      document.removeEventListener('visibilitychange', beiSicht);
    };
  }, [lade, versuche]);

  const kontext = useMemo<AppKontext | null>(() => {
    if (!stand) return null;
    const meldung: AppKontext['meldung'] = (text, istFehler = false) => setHinweis({ text, fehler: istFehler, nr: Date.now() });
    const oeffne: AppKontext['oeffne'] = inhalt => setDialoge(alt => [...alt, { id: (alt.at(-1)?.id ?? 0) + 1, inhalt }]);
    const sende = async (methode: Methode, pfad: string, body?: unknown, erfolg?: string) => {
      await ruf(methode, pfad, body);
      if (erfolg) meldung(erfolg);
      // Gespeichert ist es – scheitert nur das Neuladen, darf das nicht wie ein Fehler beim Speichern aussehen.
      await lade().catch(() => meldung('Gespeichert, aber die Anzeige ist nicht aktuell. Bitte neu laden.', true));
    };
    return {
      stand, sitzung, meldung, oeffne, sende,
      tue: (...args) => sende(...args).then(() => true, (e: Error) => { meldung(e.message, true); return false; }),
      schliesse: () => setDialoge(alt => alt.slice(0, -1)),
      oeffneAkte: id => oeffne(<Akte artikelId={id} />),
      gehe: z => { location.hash = `/${z}`; },
    };
  }, [stand, sitzung, lade]);

  if (fehler && !stand) return <Stoerung text={fehler} nochmal={versuche} />;
  if (!kontext) return null;

  const z = kontext.stand.kennzahlen;
  const zaehler: Record<string, number> = { pflege: z.schlaeucheInPflege, pruefungen: z.ueberfaellig, maengel: z.maengel, material: z.material };
  const eintrag = ([pfad, name, icon]: typeof MENUE[number]) => (
    <a key={pfad} href={`#/${pfad}`} aria-current={ziel[0] === pfad ? 'page' : undefined} onClick={() => setMehr(false)}>
      <Icon name={icon} /><span>{name}</span>{zaehler[pfad] > 0 && <b>{zaehler[pfad]}</b>}
    </a>
  );

  return (
    <Kontext.Provider value={kontext}>
      <header className="kopf">
        <a className="marke-kopf" href="#/"><Icon name="fire-extinguisher" /><span>Gerätewart<small>{sitzung.feuerwehr}</small></span></a>
        <Schnellsuche />
      </header>
      <nav className="seitenleiste" aria-label="Hauptmenü">{MENUE.map(eintrag)}</nav>
      <main>{seite(ziel)}</main>
      <nav className="fussleiste" aria-label="Menü">
        {MENUE.filter(([p]) => UNTEN.includes(p)).map(eintrag)}
        <button type="button" aria-expanded={mehr} onClick={() => setMehr(m => !m)}><Icon name="bars" /><span>Mehr</span></button>
      </nav>
      {mehr && <nav className="mehr" aria-label="Weitere Bereiche">{MENUE.filter(([p]) => !UNTEN.includes(p)).map(eintrag)}</nav>}
      {dialoge.map(d => <Fragment key={d.id}>{d.inhalt}</Fragment>)}
      {hinweis && <Hinweis key={hinweis.nr} {...hinweis} weg={() => setHinweis(null)} />}
    </Kontext.Provider>
  );
}

/** Kurze Rückmeldung. Als Popover, damit sie auch über offenen Dialogen liegt. */
function Hinweis({ text, fehler, weg }: { text: string; fehler: boolean; weg: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const beenden = useRef(weg);
  useEffect(() => {
    ref.current?.showPopover?.();
    const timer = setTimeout(() => beenden.current(), fehler ? 7000 : 3000);
    return () => clearTimeout(timer);
  }, [fehler]);
  return (
    <div ref={ref} popover="manual" className={`meldung ${fehler ? 'rot' : ''}`} role={fehler ? 'alert' : 'status'}>
      <Icon name={fehler ? 'triangle-exclamation' : 'check'} /> {text}
    </div>
  );
}

/** Immer sichtbar: Nummer tippen oder scannen, Akte öffnen. */
function Schnellsuche() {
  const { stand, oeffne, oeffneAkte, meldung } = useApp();
  const [text, setText] = useState('');
  const treffer = text.trim().length > 1
    ? stand.artikel.filter(a => passt(stand, a, text.trim())).sort((a, b) => Number(a.status === 'ausgemustert') - Number(b.status === 'ausgemustert') || nachNummer(a, b)).slice(0, 8)
    : [];
  const oeffneCode = (code: string) => {
    const a = findeCode(stand, code) ?? (treffer.length === 1 ? treffer[0] : undefined);
    if (a) {
      setText('');
      oeffneAkte(a.id);
    } else if (treffer.length === 0) {
      meldung(`„${code.trim()}“ ist nicht bekannt.`, true);
    }
  };
  return (
    <form className="schnellsuche" role="search" onSubmit={e => { e.preventDefault(); if (text.trim()) oeffneCode(text); }}>
      <Icon name="magnifying-glass" />
      <input value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setText(''); }}
        placeholder="Nummer, Name oder Barcode" aria-label="Suchen oder scannen" autoComplete="off" />
      <button type="button" className="knopf flach" aria-label="Mit der Kamera scannen" onClick={() => oeffne(<Scanner treffer={oeffneCode} />)}><Icon name="qrcode" /></button>
      {treffer.length > 0 && (
        <ul className="liste klickbar">
          {treffer.map(a => (
            <li key={a.id}><button type="button" onClick={() => { setText(''); oeffneAkte(a.id); }}>
              <div><strong>{a.nummer} · {a.bezeichnung}</strong><small>{ort(stand, a)}</small></div><StatusMarke a={a} />
            </button></li>
          ))}
        </ul>
      )}
    </form>
  );
}
