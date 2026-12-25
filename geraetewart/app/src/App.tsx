import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ABGEMELDET, merker, ruf, setzeToken, type Methode } from './api';
import { Akte } from './dialoge/Akte';
import { Einfuehrung, EinfuehrungsAngebot } from './Einfuehrung';
import { findeCode, nachName, ort, passt, zeitDe } from './hilfen';
import { starteHandscanner, useHandscanner } from './handscanner';
import { Kontext, erzeugeDarf, useApp, type AppKontext, type Darf } from './kontext';
import { Scanner } from './Scanner';
import { Anlernen } from './seiten/Anlernen';
import { Aufbewahrung } from './seiten/Aufbewahrung';
import { Einstellungen, wendeSchemaAn } from './seiten/Einstellungen';
import { Inventar } from './seiten/Inventar';
import { Kalender } from './seiten/Kalender';
import { Maengel } from './seiten/Maengel';
import { Material } from './seiten/Material';
import { Protokoll } from './seiten/Protokoll';
import { Pruefungen } from './seiten/Pruefungen';
import { Rechte } from './seiten/Rechte';
import { Schlauchpflege } from './seiten/Schlauchpflege';
import { Standorte } from './seiten/Standorte';
import { Uebersicht } from './seiten/Uebersicht';
import type { Sitzung, Stand } from './typen';
import { ArtikelName, Feld, Formular, Icon, Knopf, Leer, Seite, StatusMarke } from './ui';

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
  const [laeuft, setLaeuft] = useState(false);
  const offen = location.protocol === 'http:' && location.hostname !== 'localhost';
  return (
    <main className="mitte">
      <form className="karte" onSubmit={async e => {
        e.preventDefault();
        setLaeuft(true);
        setFehler('');
        try {
          setzeToken((await ruf<{ token: string }>('POST', '/login', { name, passwort })).token);
          fertig();
        } catch (err) {
          setFehler(err instanceof Error ? err.message : String(err));
        } finally {
          setLaeuft(false);
        }
      }}>
        <h1><Icon name="fire-extinguisher" /> Gerätewart</h1>
        <p>{sitzung.feuerwehr}</p>
        {sitzung.benutzerFehlen && <p className="hinweis gelb">Es ist noch kein Benutzer angelegt. Das geht in Home Assistant in der Konfiguration des Add-ons.</p>}
        {sitzung.haAnmeldung && <p className="blass">Mit Benutzername und Passwort von Home Assistant anmelden.</p>}
        {sitzung.doppelt && <p className="hinweis blau"><Icon name="circle-info" /> <span>Das geht auch ohne: In Home Assistant in der Konfiguration des Add-ons „anmeldung“ auf <strong>nur_direktzugriff</strong> stellen und das Add-on neu starten. Dann reicht die Anmeldung bei Home Assistant.</span></p>}
        {!sitzung.doppelt && sitzung.haAnmeldung && !location.pathname.includes('/hassio_ingress/') && <p className="hinweis blau"><Icon name="circle-info" /> <span>Du hast das Programm direkt geöffnet. Über den Punkt „Gerätewart“ in der Seitenleiste von Home Assistant geht es ohne Anmeldung.</span></p>}
        <Feld label="Benutzername" required autoComplete="username" autoFocus wert={name} setze={setName} />
        <Feld label="Passwort" type="password" required autoComplete="current-password" wert={passwort} setze={setPasswort} />
        {fehler && <p className="hinweis rot" role="alert">{fehler}</p>}
        {sitzung.haAnmeldung && offen && <p className="hinweis gelb">Diese Verbindung ist nicht verschlüsselt. Das Passwort nur im eigenen Netz eingeben.</p>}
        <Knopf type="submit" art="haupt" disabled={laeuft}>{laeuft ? 'Einen Moment …' : 'Anmelden'}</Knopf>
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
  ['anlernen', 'Barcodes anlernen', 'barcode'],
  ['protokoll', 'Protokoll', 'clock-rotate-left'],
  ['rechte', 'Personen & Rechte', 'user-shield'],
  ['einstellungen', 'Einstellungen', 'gear'],
];
/** Was hier fehlt, sieht jeder. Unter „Einstellungen“ bleibt dann nur die Darstellung. */
const SICHTBAR: Record<string, (darf: Darf, admin: boolean) => boolean> = {
  schlaeuche: darf => darf.irgendwo('bestand', 1, 'schlauch'),
  pflege: darf => darf.irgendwo('pflege', 1, 'schlauch'),
  geraete: darf => darf.irgendwo('bestand', 1, 'geraet'),
  pruefungen: darf => darf.irgendwo('pruefungen', 1),
  maengel: darf => darf.irgendwo('maengel', 1),
  standorte: darf => darf('standorte', 1),
  material: darf => darf('material', 1),
  kalender: darf => darf('kalender', 1),
  anlernen: darf => darf.irgendwo('bestand', 3),
  protokoll: darf => darf('protokoll', 1),
  rechte: (_darf, admin) => admin,
  aufbewahrung: (_darf, admin) => admin,
};
/** Auf dem Handy unten sichtbar, in dieser Reihenfolge; der Rest steht im Menü. */
const UNTEN: Record<string, string> = { '': 'Übersicht', schlaeuche: 'Schläuche', pflege: 'Pflege', standorte: 'Fahrzeuge', pruefungen: 'Prüfungen' };

const MENUE_ZU = 'geraetewart.menueZu';
/** Handy und Tablet, auch quer: Das Menü liegt über dem Inhalt. Gleiche Grenze wie in index.css. */
const SCHMAL = matchMedia('(max-width: 960px)');

/** Am PC wird gemerkt, ob das Menü eingeklappt ist; auf dem Handy startet es immer zu. `auf`: gerade in jedem Fall offen. */
function useMenue(auf: boolean) {
  const [schmal, setSchmal] = useState(SCHMAL.matches);
  const [zu, setZu] = useState(() => merker.lies(MENUE_ZU) !== null);
  const [ueber, setUeber] = useState(false);
  useEffect(() => {
    const beiWechsel = () => { setSchmal(SCHMAL.matches); setUeber(false); };
    const beiTaste = (e: KeyboardEvent) => { if (e.key === 'Escape') setUeber(false); };
    SCHMAL.addEventListener('change', beiWechsel);
    document.addEventListener('keydown', beiTaste);
    return () => {
      SCHMAL.removeEventListener('change', beiWechsel);
      document.removeEventListener('keydown', beiTaste);
    };
  }, []);
  return {
    offen: auf || (schmal ? ueber : !zu),
    ueber: schmal && (auf || ueber),
    schalte: () => {
      if (schmal) return setUeber(!ueber);
      merker.setze(MENUE_ZU, zu ? null : '1');
      setZu(!zu);
    },
    schliesse: useCallback(() => setUeber(false), []),
  };
}

/** So oft holt eine offene Seite den Stand neu, etwa der Bildschirm im Gerätehaus. */
const TAKT_MS = 60_000;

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
    case 'anlernen': return <Anlernen key={zusatz} start={zusatz} />;
    case 'protokoll': return <Protokoll key={zusatz} artikelId={Number(zusatz) || null} />;
    case 'rechte': return <Rechte />;
    case 'aufbewahrung': return <Aufbewahrung />;
    case 'einstellungen': return <Einstellungen />;
    default: return <Uebersicht />;
  }
}

function Verwaltung({ sitzung }: { sitzung: Sitzung }) {
  const [stand, setStand] = useState<Stand | null>(null);
  const [fehler, setFehler] = useState('');
  const [ziel, setZiel] = useState(liesZiel);
  const [dialoge, setDialoge] = useState<{ id: number; inhalt: ReactNode }[]>([]);
  const [einfuehrung, setEinfuehrung] = useState(false);
  const [menueAuf, setMenueAuf] = useState(false);
  const { offen, ueber, schalte, schliesse: menueZu } = useMenue(menueAuf);
  const [hinweis, setHinweis] = useState<{ text: string; fehler: boolean; nr: number } | null>(null);
  const naechste = useRef(0);
  const letzter = useRef('');
  /** Seit wann die Anzeige nicht mehr aktuell ist. */
  const [getrenntSeit, setGetrenntSeit] = useState<string | null>(null);

  const lade = useCallback(async () => {
    const nr = ++naechste.current;
    const neu = await ruf<Stand>('GET', '/stand');
    // Eine ältere Antwort darf eine neuere nicht überschreiben.
    if (nr !== naechste.current) return;
    setGetrenntSeit(null);
    // Hat sich nichts getan, bleibt alles, wie es ist – auch ein halb gewählter Eintrag.
    const text = JSON.stringify(neu);
    if (text !== letzter.current) setStand(neu);
    letzter.current = text;
  }, []);
  const versuche = useCallback(() => {
    lade().then(() => setFehler(''), (e: Error) => setFehler(e.message));
  }, [lade]);

  useEffect(starteHandscanner, []);
  useEffect(() => {
    versuche();
    const beiHash = () => { setZiel(liesZiel()); menueZu(); window.scrollTo(0, 0); };
    const still = () => { lade().catch(() => setGetrenntSeit(alt => alt ?? new Date().toISOString())); };
    // Arbeiten mehrere gleichzeitig, sieht man beim Zurückkommen den neuen Stand.
    const beiSicht = () => { if (document.visibilityState === 'visible') still(); };
    const takt = setInterval(beiSicht, TAKT_MS);
    window.addEventListener('hashchange', beiHash);
    document.addEventListener('visibilitychange', beiSicht);
    return () => {
      clearInterval(takt);
      window.removeEventListener('hashchange', beiHash);
      document.removeEventListener('visibilitychange', beiSicht);
    };
  }, [lade, versuche, menueZu]);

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
      stand, sitzung, meldung, oeffne, sende, darf: erzeugeDarf(stand.ich, stand.kategorien),
      tue: (...args) => sende(...args).then(() => true, (e: Error) => { meldung(e.message, true); return false; }),
      schliesse: () => setDialoge(alt => alt.slice(0, -1)),
      oeffneAkte: id => oeffne(<Akte artikelId={id} />),
      gehe: z => { location.hash = `/${z}`; },
    };
  }, [stand, sitzung, lade]);

  if (fehler && !stand) return <Stoerung text={fehler} nochmal={versuche} />;
  if (!kontext) return null;

  const sichtbar = (pfad: string) => SICHTBAR[pfad]?.(kontext.darf, kontext.stand.ich.admin) ?? true;
  const menue = MENUE.filter(([p]) => sichtbar(p));
  const { admin, rollen } = kontext.stand.ich;
  const hatRolle = admin || rollen.length > 0;
  const starteEinfuehrung = () => { menueZu(); setEinfuehrung(true); };
  const z = kontext.stand.kennzahlen;
  const zaehler: Record<string, number> = { pflege: z.schlaeucheInPflege, pruefungen: z.ueberfaellig, maengel: z.maengel, material: z.material };
  const eintrag = ([pfad, name, icon]: typeof MENUE[number]) => (
    <a key={pfad} href={`#/${pfad}`} aria-current={ziel[0] === pfad ? 'page' : undefined} onClick={menueZu}>
      <Icon name={icon} /><span>{name}</span>{zaehler[pfad] > 0 && <b>{zaehler[pfad]}</b>}
    </a>
  );
  // Im eingeklappten Menü sieht man die Zähler nicht, deshalb ein Punkt am Knopf.
  const offenes = offen ? [] : menue.filter(([p]) => zaehler[p] > 0);
  const punkt = offenes.length > 0 && <b className={offenes.some(([p]) => !(p in UNTEN)) ? '' : 'nur-breit'} />;

  return (
    <Kontext.Provider value={kontext}>
      <header className="kopf">
        <button type="button" className="menueknopf" aria-label={offen ? 'Menü einklappen' : ['Menü ausklappen', ...offenes.map(([p, name]) => `${name}: ${zaehler[p]}`)].join(', ')} aria-expanded={offen}
          aria-controls="hauptmenue" onClick={schalte}><Icon name={ueber ? 'xmark' : 'bars'} />{punkt}</button>
        <a className="marke-kopf" href="#/" aria-label="Gerätewart, zur Übersicht"><Icon name="fire-extinguisher" /><span>Gerätewart<small>{sitzung.feuerwehr}</small></span></a>
        {kontext.darf.irgendwo('bestand', 1) && <Schnellsuche />}
      </header>
      {ueber && <div className="abdunkeln" onClick={menueZu} />}
      <nav id="hauptmenue" className={`seitenleiste ${offen ? '' : 'zu'}`} aria-label="Hauptmenü">
        {menue.map(eintrag)}
        {hatRolle && <button type="button" onClick={starteEinfuehrung}><Icon name="circle-question" /><span>Kurze Einführung</span></button>}
      </nav>
      <main>{getrenntSeit && <p className="hinweis gelb" role="status"><Icon name="triangle-exclamation" /> Keine Verbindung seit {zeitDe(getrenntSeit)}. Die Anzeige ist nicht aktuell.</p>}
        {hatRolle && !einfuehrung && ziel[0] === '' && <EinfuehrungsAngebot starte={starteEinfuehrung} />}
        {sichtbar(ziel[0]) ? seite(ziel) : <Seite titel="Kein Zugriff"><Leer icon="lock">Dafür fehlt dir das Recht. Zuständig ist, wer bei euch den Gerätewart verwaltet.</Leer></Seite>}</main>
      <nav className="fussleiste" aria-label="Schnellzugriff">
        {Object.entries(UNTEN).flatMap(([p, kurz]) => menue.filter(m => m[0] === p).map(([, , icon]) => eintrag([p, kurz, icon])))}
      </nav>
      {dialoge.map(d => <Fragment key={d.id}>{d.inhalt}</Fragment>)}
      {einfuehrung && <Einfuehrung setzeDialoge={setDialoge} setzeMenue={setMenueAuf} beenden={() => setEinfuehrung(false)} />}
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

/** Immer sichtbar: Code tippen oder scannen, Akte öffnen. */
function Schnellsuche() {
  const { stand, darf, oeffne, oeffneAkte, meldung, gehe } = useApp();
  const [text, setText] = useState('');
  const treffer = text.trim().length > 1
    ? stand.artikel.filter(a => passt(stand, a, text.trim())).sort((a, b) => Number(a.status === 'ausgemustert') - Number(b.status === 'ausgemustert') || nachName(a, b)).slice(0, 8)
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
  // Von Kamera und Scanner kommt nie ein Tippfehler – ein unbekannter Code ist dann ein neuer Aufkleber.
  const gescannt = (code: string) => {
    if (findeCode(stand, code) || !darf.irgendwo('bestand', 3)) return oeffneCode(code);
    oeffne(
      <Formular titel="Neuer Aufkleber" knopf="Anlernen" absenden={async () => gehe(`anlernen/${encodeURIComponent(code.trim())}`)}>
        <p>„{code.trim()}“ gehört noch zu keinem Gerät. Jetzt eines zuordnen?</p>
      </Formular>);
  };
  useHandscanner(gescannt);
  return (
    <form className="schnellsuche" role="search" onSubmit={e => { e.preventDefault(); if (text.trim()) oeffneCode(text); }}>
      <Icon name="magnifying-glass" />
      <input data-scan value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setText(''); }}
        placeholder="Suchen oder scannen" aria-label="Suchen oder scannen" autoComplete="off" />
      <button type="button" className="knopf flach" aria-label="Mit der Kamera scannen" onClick={() => oeffne(<Scanner treffer={gescannt} />)}><Icon name="qrcode" /></button>
      {treffer.length > 0 && (
        <ul className="liste klickbar">
          {treffer.map(a => (
            <li key={a.id}><button type="button" onClick={() => { setText(''); oeffneAkte(a.id); }}>
              <div><ArtikelName a={a} /><small>{ort(stand, a)}</small></div><StatusMarke a={a} />
            </button></li>
          ))}
        </ul>
      )}
    </form>
  );
}
