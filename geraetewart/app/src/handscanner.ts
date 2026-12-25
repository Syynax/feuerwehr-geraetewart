import { useEffect, useRef } from 'react';
import { merker } from './api';

/**
 * Scanner am PC melden sich als Tastatur: Sie tippen den Code sehr schnell und drücken meist Enter. Daran werden sie
 * erkannt, egal wo der Cursor steht. Den Code bekommt, wer sich zuletzt angemeldet hat – also der oberste Dialog,
 * sonst die Seite, sonst die Suche in der Kopfzeile.
 */
type Empfaenger = (code: string, roh: string) => void;
const empfaenger: { current: Empfaenger | null }[] = [];

/** null: Hier soll ein Scan nichts auslösen, außer im Feld mit dem Cursor. */
export function useHandscanner(fn: Empfaenger | null): void {
  const neueste = useRef(fn);
  useEffect(() => { neueste.current = fn; });
  useEffect(() => {
    empfaenger.push(neueste);
    return () => { empfaenger.splice(empfaenger.indexOf(neueste), 1); };
  }, []);
}

let gesperrt = false;
/** Während der Einführung löst kein Scan etwas aus. Liefert die Funktion zum Freigeben. */
export function sperreHandscanner(): () => void {
  gesperrt = true;
  return () => { gesperrt = false; };
}

/** Höchstens so viele Millisekunden liegen zwischen zwei Zeichen. So schnell tippt niemand mehrere Tasten hintereinander. */
const TAKT = 50;
/** Scanner ohne Enter am Ende: ab dieser Länge genügt die Pause danach. */
const OHNE_ENTER = 6;

// --- Tastatursprache ---------------------------------------------------

const AMERIKANISCH = 'geraetewart.scannerAmerikanisch';
/** Der Scanner tippt wie auf einer amerikanischen Tastatur, der PC versteht Deutsch: links, was ankommt, rechts, was gemeint ist. */
const VON = 'yzYZß-_?/\'"§&()=;:üÜöÖäÄ#+*';
const NACH = 'zyZY-/?_&|@#^*()<>[{;:\'"\\]}';
export const umgerechnet = (s: string): string => [...s].map(z => NACH[VON.indexOf(z)] ?? z).join('');
export const scannerAmerikanisch = (): boolean => merker.lies(AMERIKANISCH) !== null;
export const setzeAmerikanisch = (an: boolean): void => merker.setze(AMERIKANISCH, an ? '1' : null);

// --- Erkennen ----------------------------------------------------------

type Feld = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const istFeld = (e: Element | null): e is Feld => e instanceof HTMLTextAreaElement || e instanceof HTMLSelectElement
  || (e instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'file', 'range'].includes(e.type));
/** Suchfelder und Auswahllisten sind nie das Ziel eines Scans, auch wenn der Cursor zufällig dort steht. */
const istNebensache = (f: Feld) => f instanceof HTMLSelectElement || f.type === 'search' || 'scan' in f.dataset;

/** Wert so setzen, dass React es mitbekommt. */
function setzeWert(f: Feld, wert: string): void {
  if (f.value === wert) return;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(f), 'value')!.set!.call(f, wert);
  f.dispatchEvent(new Event(f instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

/** Einmal für die ganze Anwendung. Liefert die Funktion zum Aufräumen. */
export function starteHandscanner(): () => void {
  let puffer = '';
  let letzte = 0;
  let feld: Feld | null = null;
  let vorher = '';
  let geliefert = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const liefere = () => {
    const roh = puffer.trim();
    const code = scannerAmerikanisch() ? umgerechnet(roh) : roh;
    puffer = '';
    geliefert = performance.now();
    if (gesperrt) return;
    if (feld?.isConnected && !istNebensache(feld)) {
      // Der Cursor steht in einem richtigen Eingabefeld, etwa „Seriennummer“: Da gehört der Code hin.
      if (code !== roh) {
        const i = feld.value.lastIndexOf(roh);
        if (i >= 0) setzeWert(feld, feld.value.slice(0, i) + code + feld.value.slice(i + roh.length));
      }
      return;
    }
    if (feld?.isConnected) setzeWert(feld, vorher);
    empfaenger.at(-1)?.current?.(code, roh);
  };

  const beiTaste = (e: KeyboardEvent) => {
    if (e.isComposing || ['Shift', 'AltGraph', 'CapsLock'].includes(e.key)) return;
    const schnell = e.timeStamp - letzte <= TAKT;
    if (e.key === 'Enter' || e.key === 'Tab') {
      clearTimeout(timer);
      const fertig = puffer.trim().length >= 3 && e.timeStamp - letzte <= 2 * TAKT;
      // Das Enter soll weder ein Formular abschicken noch den Knopf drücken, auf dem gerade der Fokus liegt.
      if (fertig || performance.now() - geliefert < 300) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (fertig) liefere();
      puffer = '';
      return;
    }
    // Festgehaltene Tasten wiederholen sich ebenso schnell.
    if (e.key.length !== 1 || e.repeat || e.ctrlKey !== e.altKey || e.metaKey) {
      puffer = '';
      clearTimeout(timer);
      return;
    }
    if (!schnell || puffer === '') {
      puffer = '';
      feld = istFeld(document.activeElement) ? document.activeElement : null;
      vorher = feld?.value ?? '';
    } else if (e.key === ' ' && !feld) {
      e.preventDefault();
    }
    puffer += e.key;
    letzte = e.timeStamp;
    clearTimeout(timer);
    if (puffer.length >= OHNE_ENTER) timer = setTimeout(liefere, 3 * TAKT);
  };

  // Home Assistant zeigt uns in einem Rahmen. Ohne Fokus darin landeten die Zeichen dort und lösten Tastenkürzel aus.
  const holeFokus = () => { if (!document.hasFocus()) window.focus(); };
  holeFokus();
  document.documentElement.addEventListener('mouseenter', holeFokus);
  document.addEventListener('keydown', beiTaste, true);
  return () => {
    clearTimeout(timer);
    document.documentElement.removeEventListener('mouseenter', holeFokus);
    document.removeEventListener('keydown', beiTaste, true);
  };
}
