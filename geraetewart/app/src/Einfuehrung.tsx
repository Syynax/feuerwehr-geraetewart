import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { merker } from './api';
import { Akte } from './dialoge/Akte';
import { MangelFormular } from './dialoge/pruefen';
import { PruefBeispiel, StornoBeispiel } from './dialoge/uebung';
import { sperreHandscanner } from './handscanner';
import { useApp, type AppKontext } from './kontext';
import { Knopf } from './ui';

/** Je Person ein Eintrag, damit auf einem gemeinsamen Gerät jeder einmal gefragt wird. */
const merkerFuer = (person: string) => `geraetewart.einfuehrung.${person || 'alle'}`;

/** Steht beim ersten Öffnen über der Übersicht. Bewusst kein Fenster, damit es nichts verdeckt. */
export function EinfuehrungsAngebot({ starte }: { starte: () => void }) {
  const { sitzung, darf } = useApp();
  const name = merkerFuer(sitzung.benutzer);
  const [offen, setOffen] = useState(() => {
    if (merker.lies(name) === null) merker.setze(name, 'neu');
    // Kann der Browser sich nichts merken, käme die Frage bei jedem Laden. Dann bleibt der Punkt im Menü.
    return merker.lies(name) === 'neu';
  });
  if (!offen) return null;
  const gesehen = () => { merker.setze(name, 'gesehen'); setOffen(false); };
  return (
    <section className="karte" aria-label="Einführung">
      <h2>Zum ersten Mal hier?</h2>
      <p>{darf.irgendwo('pruefungen', 3)
        ? 'Zuerst siehst du an einem Beispiel, wie eine Prüfung geht. Danach zeige ich dir, wo alles liegt. Das dauert etwa drei Minuten, und gespeichert wird dabei nichts.'
        : 'Der Gerätewart zeigt dir, wo alles liegt und was zu tun ist. In etwa einer Minute lernst du die wichtigsten Knöpfe kennen. Dabei wird nichts verändert.'}</p>
      <div className="knoepfe">
        <Knopf art="haupt" onClick={() => { gesehen(); starte(); }}>Los geht’s</Knopf>
        <Knopf onClick={gesehen}>Überspringen</Knopf>
      </div>
    </section>
  );
}

interface Schritt {
  titel: string;
  text: string;
  /** Worauf gezeigt wird. Gibt es das Erste gerade nicht, gilt das Nächste. */
  ziel: string[];
  /** Das Gezeigte antippen führt weiter. */
  tippen?: boolean;
  /** Bereich, der dabei offen ist; leer ist die Übersicht. */
  seite?: string;
  dialoge?: ReactNode[];
  /** Das Ziel steht im Menü. Fehlt die Leiste unten, wird es dafür aufgeklappt. */
  imMenue?: boolean;
}

/** Eine ganze Prüfung an einem ausgedachten Gerät, für alle, die prüfen dürfen. */
function pruefBeispiel({ darf }: AppKontext): Schritt[] {
  const art = darf.irgendwo('pruefungen', 3, 'geraet') ? 'geraet' : 'schlauch';
  const dieses = art === 'geraet' ? 'das Gerät' : 'der Schlauch';
  const berichtigen = darf.irgendwo('pruefungen', 4);
  return [
    {
      titel: 'Beispiel: So prüfst du', dialoge: [<PruefBeispiel key="leer" art={art} />], ziel: ['.inhalt > p'],
      text: `Das siehst du, wenn du in der Akte auf „Prüfen“ tippst. ${art === 'geraet' ? 'Das Strahlrohr' : 'Der Schlauch'} hier ist ausgedacht, gespeichert wird nichts. Vergleiche immer zuerst: Hast du wirklich ${art === 'geraet' ? 'dieses Gerät' : 'diesen Schlauch'} in der Hand?`,
    },
    {
      titel: '1. Erst ansehen, dann antippen', dialoge: [<PruefBeispiel key="leer" art={art} />], ziel: ['.checkliste'], tippen: true,
      text: 'Sieh dir jeden Punkt wirklich an und tippe dann „OK“ oder „Mangel“. „Alles OK“ nur, wenn du alles geprüft hast. Was genau dazugehört, steht in der Anleitung des Herstellers.',
    },
    {
      titel: '2. Das Ergebnis', dialoge: [<PruefBeispiel key="punkte" art={art} bis="punkte" />], ziel: ['.ergebnis'], tippen: true,
      text: `Alles in Ordnung? Dann „Bestanden“. Im Zweifel „Nicht bestanden“: Dann gilt ${dieses} als defekt, bis alles repariert und neu geprüft ist.`,
    },
    {
      titel: '3. Wer hat geprüft, und wann?', dialoge: [<PruefBeispiel key="ergebnis" art={art} bis="ergebnis" />], ziel: ['.feld:has(input[type=date])'],
      text: 'Trag den Tag ein, an dem wirklich geprüft wurde, und bei „Geprüft von“ die Person, die es gemacht hat. Auch wenn du es nur für jemanden einträgst.',
    },
    {
      titel: 'Zu spät eingetragen?', dialoge: [<PruefBeispiel key="spaet" art={art} bis="ergebnis" spaet />], ziel: ['.feld:has(input[placeholder*="Papier"])'],
      text: 'Das geht. Nach mehr als 14 Tagen fragt das Programm aber nach dem Grund. Sonst könnte es später aussehen, als wäre die Prüfung erfunden.',
    },
    {
      titel: '4. Speichern', dialoge: [<PruefBeispiel key="ergebnis" art={art} bis="ergebnis" />], ziel: ['footer .knopf[type=submit]'], tippen: true,
      text: 'Erst jetzt zählt die Prüfung. Das Programm rechnet den nächsten Termin aus und merkt sich, wer wann gespeichert hat.',
    },
    {
      titel: 'Vertippt?', dialoge: [<StornoBeispiel art={art} />], ziel: ['.inhalt > p'],
      text: `Kein Problem. ${berichtigen ? 'In der Akte kannst du eine Prüfung berichtigen oder stornieren.' : 'Sag jemandem Bescheid, der Prüfungen berichtigen und stornieren darf.'} Gelöscht wird sie nie, das Alte bleibt lesbar.`,
    },
    {
      titel: 'Warum ein Grund?', dialoge: [<StornoBeispiel art={art} />], ziel: ['.feld:has(input)'],
      text: 'Nach einem Unfall muss die Feuerwehr zeigen, was geprüft und warum etwas geändert wurde. Ein kurzer Satz reicht, zum Beispiel „falsches Gerät gewählt“.',
    },
  ];
}

function schritteFuer(app: AppKontext): Schritt[] {
  const { stand, darf } = app;
  const pruefen = darf.irgendwo('pruefungen', 3);
  const leer = stand.artikel.length === 0;
  const aktiv = stand.artikel.filter(a => a.status !== 'ausgemustert');
  const beispiel = aktiv.find(a => darf('maengel', 2, a)) ?? aktiv[0];
  const melden = beispiel && darf('maengel', 2, beispiel);
  const geraete = darf.irgendwo('bestand', 1, 'geraet');
  const schlauch = beispiel?.art === 'schlauch';
  const gebraucht = darf.irgendwo('pflege', 2, 'schlauch');

  const alle: (Schritt | false)[] = [
    ...(pruefen ? pruefBeispiel(app) : []),
    {
      ziel: ['.kacheln:not(:empty)', '.start li', 'main .leer', '.seitenkopf'],
      ...(!leer ? { titel: 'Das steht an', text: 'Auf der Übersicht siehst du, was zu tun ist. Tippst du später auf eine Kachel, kommt die Liste dazu.' }
        : darf.irgendwo('bestand', 3) ? { titel: 'Noch ist alles leer', text: 'Hier trägst du ein, was ihr habt. Fang einfach oben an. Später steht hier, was zu tun ist.' }
          : { titel: 'Noch ist alles leer', text: 'Sobald jemand etwas einträgt, siehst du hier, was zu tun ist.' }),
    },
    darf.irgendwo('bestand', 1) && {
      titel: 'Schnell finden', ziel: ['.schnellsuche'], tippen: Boolean(beispiel),
      text: `So findest du ${geraete ? 'jedes Gerät' : 'jeden Schlauch'}: Namen eintippen oder den Aufkleber scannen, auch mit der Kamera.${beispiel ? ' Tippe auf das Feld, dann siehst du ein Beispiel.' : ''}`,
    },
    beispiel && {
      titel: 'Die Akte', dialoge: [<Akte artikelId={beispiel.id} />], tippen: melden, ziel: melden ? ['.akte .knopf:has(.fa-triangle-exclamation)'] : ['.akte dl'],
      text: `Hier steht alles zu ${schlauch ? 'einem Schlauch' : 'einem Gerät'}.${darf('pruefungen', 3, beispiel) ? ' Mit „Prüfen“ beginnt, was du eben gesehen hast.' : ''}${melden ? ' Ist etwas kaputt? Dann tippe auf „Mangel melden“.' : ''}`,
    },
    beispiel && melden && {
      titel: 'Mangel melden', dialoge: [<Akte artikelId={beispiel.id} />, <MangelFormular artikel={beispiel} />], ziel: ['.feld:has(textarea)'],
      text: 'Hier schreibst du kurz auf, was kaputt ist. Ein Foto geht auch. Jetzt beim Üben wird nichts gemeldet.',
    },
    darf.irgendwo('pflege', 1, 'schlauch') && {
      titel: 'Schlauchpflege', tippen: true, imMenue: true, ziel: ['.fussleiste a[href="#/pflege"]', '#hauptmenue a[href="#/pflege"]'],
      text: `${gebraucht ? 'Hier meldest du gebrauchte Schläuche.' : 'Hier siehst du, wo gebrauchte Schläuche gerade sind.'} Tippe darauf.`,
    },
    darf.irgendwo('pflege', 1, 'schlauch') && {
      titel: gebraucht ? 'Schlauch gebraucht?' : 'Der Weg eines Schlauchs', seite: 'pflege', ziel: ['.schritte .karte'],
      text: gebraucht ? 'Nach Einsatz oder Übung wählst du ihn hier aus. Danach wird er gewaschen, geprüft und getrocknet.'
        : 'Erst waschen und prüfen, dann trocknen. Danach ist er wieder einsatzbereit.',
    },
    {
      titel: 'Das Menü', ziel: ['.menueknopf'], tippen: true,
      text: 'Alles andere findest du im Menü, ganz unten auch diese Einführung. Viel Erfolg!',
    },
  ];
  return alle.filter(s => s !== false && s !== undefined);
}

const sichtbar = (e: Element) => e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible';
const RAND = 12;
/** So viel ist um das Gezeigte herum noch hell. */
const LUFT = 5;

/**
 * Zeigt Schritt für Schritt auf die echten Bedienelemente. Seite, Menü und Dialoge stellt sie selbst ein; ein Tippen auf
 * das Gezeigte führt nur zum nächsten Schritt. Alles andere ist so lange gesperrt, deshalb kann nichts gespeichert werden.
 */
export function Einfuehrung({ setzeDialoge, setzeMenue, beenden }: {
  setzeDialoge: (d: { id: number; inhalt: ReactNode }[]) => void; setzeMenue: (offen: boolean) => void; beenden: () => void;
}) {
  const app = useApp();
  // Bleibt gleich, auch wenn inzwischen jemand anderes etwas ändert.
  const [schritte] = useState(() => schritteFuer(app));
  const [nr, setNr] = useState(0);
  /** Neben einem offenen Dialog ist alles gesperrt, der Hinweis muss deshalb in ihm stehen. */
  const [behaelter, setBehaelter] = useState<Element>(document.body);
  const ebene = useRef<HTMLDivElement>(null);
  const titelId = useId();
  const s = schritte[nr];
  const letzter = nr === schritte.length - 1;
  const weiter = () => (letzter ? beenden() : setNr(nr + 1));
  const tasten = useRef({ weiter, beenden });
  useEffect(() => { tasten.current = { weiter, beenden }; });

  useEffect(() => {
    const frei = sperreHandscanner();
    return () => {
      frei();
      setzeDialoge([]);
      setzeMenue(false);
      // Erst wenn die Dialoge zu sind, vorher lässt sich nichts daneben ansprechen.
      setTimeout(() => document.querySelector<HTMLElement>('.menueknopf')?.focus(), 50);
    };
  }, [setzeDialoge, setzeMenue]);

  useEffect(() => { setzeDialoge((s.dialoge ?? []).map((inhalt, i) => ({ id: i + 1, inhalt }))); }, [s, setzeDialoge]);

  useEffect(() => {
    ebene.current?.showPopover?.();
    ebene.current?.querySelector<HTMLElement>('.haupt')?.focus({ preventScroll: true });
  }, [nr, behaelter]);

  useEffect(() => {
    let ziel: HTMLElement | undefined;
    let gerollt = NaN;

    // In jedem Bild neu, dann stimmt es auch nach Drehen, Rollen, Aufklappen und Nachladen.
    const lege = () => {
      if (location.hash.replace(/^#\/?/, '') !== (s.seite ?? '')) location.replace(`#/${s.seite ?? ''}`);
      setzeMenue(Boolean(s.imMenue) && ![...document.querySelectorAll('.fussleiste')].some(sichtbar));
      const dialog = [...document.querySelectorAll('dialog[open]')].at(-1);
      setBehaelter(dialog ?? document.body);
      const ring = ebene.current?.querySelector<HTMLElement>('.ring');
      const blase = ebene.current?.querySelector<HTMLElement>('.blase');
      // Nach einem Wechsel erst messen, wenn der Hinweis am neuen Ort steht.
      if (!ring || !blase || ebene.current?.parentElement !== (dialog ?? document.body)) return;

      ziel = s.ziel.flatMap(z => [...(dialog ?? document).querySelectorAll<HTMLElement>(z)]).find(sichtbar);
      const { clientWidth: breite, clientHeight: hoehe } = ebene.current;
      const { offsetWidth: b, offsetHeight: h } = blase;
      const r = ziel?.getBoundingClientRect();
      const k = r ? { l: r.left - LUFT, r: r.right + LUFT, o: r.top - LUFT, u: r.bottom + LUFT } : { l: breite / 2, r: breite / 2, o: hoehe / 2, u: hoehe / 2 };
      const platz = h + 2 * RAND;
      const mitte = (von: number, bis: number, eigen: number, ganz: number) => Math.max(RAND, Math.min((von + bis - eigen) / 2, ganz - eigen - RAND));
      let x = mitte(k.l, k.r, b, breite);
      let y = hoehe - h - RAND;
      let passt = true;
      if (hoehe - k.u >= platz) y = k.u + RAND;
      else if (k.o >= platz) y = k.o - RAND - h;
      else if (breite - k.r >= b + 2 * RAND) { x = k.r + RAND; y = mitte(k.o, k.u, h, hoehe); }
      else if (k.l >= b + 2 * RAND) { x = k.l - RAND - b; y = mitte(k.o, k.u, h, hoehe); }
      else { passt = false; k.u = Math.max(k.o, y - RAND); }

      // Liegt es unter der Kopfzeile oder ist daneben kein Platz, an den oberen Rand rollen. Hilft das nicht, nicht noch einmal.
      const rollbar = ziel?.closest('main, dialog .inhalt');
      const oben = (dialog ? dialog.querySelector('header') : document.querySelector('.kopf'))?.getBoundingClientRect().bottom ?? 0;
      // Die Fußzeile mit „Speichern“ klebt unten und verdeckt, was darunter liegt.
      const fuss = ziel?.closest('.inhalt') ? dialog?.querySelector('footer') : null;
      const unten = dialog ? fuss?.getBoundingClientRect().top ?? dialog.getBoundingClientRect().bottom : document.querySelector('.fussleiste')?.getBoundingClientRect().top || hoehe;
      if (r && rollbar && r.top !== gerollt && (!passt || r.top < oben || r.bottom > unten)) {
        ziel!.scrollIntoView({ block: 'start', behavior: 'instant' });
        gerollt = ziel!.getBoundingClientRect().top;
        return lege();
      }
      Object.assign(ring.style, { left: `${k.l}px`, top: `${k.o}px`, width: `${k.r - k.l}px`, height: `${k.u - k.o}px` });
      Object.assign(blase.style, { left: `${x}px`, top: `${y}px`, opacity: '1' });
    };
    let bild = requestAnimationFrame(function takt() { bild = requestAnimationFrame(takt); lege(); });

    const inBlase = (e: Event) => ebene.current?.contains(e.target as Node) ?? false;
    const stopp = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
    const beiZeiger = (e: Event) => {
      if (inBlase(e)) return;
      if (e.type === 'click' && s.tippen && ziel?.contains(e.target as Node)) {
        tasten.current.weiter();
        // Zum Schluss darf das Menü wirklich aufgehen.
        if (ziel.getAttribute('aria-expanded') === 'false') return;
      }
      stopp(e);
    };
    const beiRollen = (e: Event) => { if (!inBlase(e) && !(e instanceof WheelEvent && e.ctrlKey) && !('touches' in e && (e as TouchEvent).touches.length > 1)) stopp(e); };
    const beiTaste = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopp(e);
        tasten.current.beenden();
      } else if (e.key === 'Tab') {
        stopp(e);
        const knoepfe = [...ebene.current!.querySelectorAll<HTMLElement>('button')];
        const i = knoepfe.indexOf(document.activeElement as HTMLElement);
        knoepfe.at((i + (e.shiftKey ? -1 : 1)) % knoepfe.length)?.focus();
      } else if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
        if (!inBlase(e)) stopp(e);
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !/^F\d/.test(e.key)) {
        stopp(e);
      }
    };
    // Zurück-Geste am Handy: schließt sonst nur den Dialog darunter.
    const beiAbbruch = (e: Event) => { stopp(e); tasten.current.beenden(); };

    const zeiger = ['pointerdown', 'mousedown', 'click', 'submit'];
    const rollen = ['wheel', 'touchmove'];
    const abbruch = ['cancel', 'close'];
    zeiger.forEach(t => document.addEventListener(t, beiZeiger, true));
    rollen.forEach(t => document.addEventListener(t, beiRollen, { capture: true, passive: false }));
    abbruch.forEach(t => document.addEventListener(t, beiAbbruch, true));
    document.addEventListener('keydown', beiTaste, true);
    return () => {
      cancelAnimationFrame(bild);
      zeiger.forEach(t => document.removeEventListener(t, beiZeiger, true));
      rollen.forEach(t => document.removeEventListener(t, beiRollen, true));
      abbruch.forEach(t => document.removeEventListener(t, beiAbbruch, true));
      document.removeEventListener('keydown', beiTaste, true);
    };
  }, [s, setzeMenue]);

  return createPortal(
    <div key={nr} ref={ebene} popover="manual" className="einfuehrung">
      <div className={`ring ${s.tippen ? 'tippen' : ''}`} />
      <div className="blase" role="dialog" aria-modal="true" aria-labelledby={titelId} aria-describedby={`${titelId}-t`}>
        <div className="ueberschrift"><h2 id={titelId}>{s.titel}</h2><small>{nr + 1} von {schritte.length}</small></div>
        <p id={`${titelId}-t`}>{s.text}</p>
        <div className="knoepfe">
          {!letzter && <Knopf art="flach" onClick={beenden}>Beenden</Knopf>}
          {nr > 0 && <Knopf onClick={() => setNr(nr - 1)}>Zurück</Knopf>}
          <Knopf art="haupt" onClick={weiter}>{letzter ? 'Fertig' : 'Weiter'}</Knopf>
        </div>
      </div>
    </div>, behaelter);
}
