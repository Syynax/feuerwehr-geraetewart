import { useState } from 'react';
import { Druck } from '../druck';
import { scannerAmerikanisch, setzeAmerikanisch, umgerechnet, useHandscanner } from '../handscanner';
import { Knopf } from '../ui';

/** Enthält, was sich je nach Tastatursprache unterscheidet. Bewusst nicht „Y“ und „Z“ allein, damit Vertauschtes auffällt. */
const TESTCODE = 'ZY-12';
/** Code 39 für genau diese Zeichen: neun Striche und Lücken im Wechsel, 1 = breit. */
const CODE39: Record<string, string> = {
  '*': '010010100', Z: '011010000', Y: '110010000', '-': '010000101', 1: '100100001', 2: '001100001',
};

function Testbild() {
  const balken: [x: number, breite: number][] = [];
  let x = 10;
  for (const zeichen of `*${TESTCODE}*`) {
    [...CODE39[zeichen]].forEach((b, i) => {
      const breite = b === '1' ? 3 : 1;
      if (i % 2 === 0) balken.push([x, breite]);
      x += breite;
    });
    x += 1;
  }
  return (
    <svg className="testcode" viewBox={`0 0 ${x + 9} 40`} role="img" aria-label={`Strichcode ${TESTCODE}`}>
      <rect width="100%" height="100%" fill="#fff" />
      {balken.map(([links, breite]) => <rect key={links} x={links} y={5} width={breite} height={30} fill="#000" />)}
    </svg>
  );
}

/** Für Scanner am PC. Die Einstellung gilt nur für dieses Gerät. */
export function ScannerTest() {
  const [ergebnis, setErgebnis] = useState<{ text: string; farbe: 'gruen' | 'gelb' } | null>(null);
  const [drucken, setDrucken] = useState(false);
  useHandscanner((_code, roh) => {
    if (roh.toUpperCase() === TESTCODE) {
      setzeAmerikanisch(false);
      setErgebnis({ text: 'Alles in Ordnung, der Scanner liest richtig.', farbe: 'gruen' });
    } else if (umgerechnet(roh).toUpperCase() === TESTCODE) {
      setzeAmerikanisch(true);
      setErgebnis({ text: 'Der Scanner ist auf eine amerikanische Tastatur eingestellt. Das wird an diesem PC ab jetzt automatisch umgerechnet.', farbe: 'gruen' });
    } else {
      setErgebnis({ text: `Gelesen wurde „${roh}“. Bitte den Testcode hier scannen.`, farbe: 'gelb' });
    }
  });
  return (
    <section className="karte">
      <h2>Scanner am PC</h2>
      <details>
        <summary>Anschließen und testen</summary>
        <p>Scanner mit USB oder Funk anstecken, mehr ist meist nicht nötig. Danach auf jeder Seite einfach scannen, der Cursor muss nirgends stehen. Zum Testen diesen Code scannen:</p>
        <Testbild />
        {ergebnis && <p className={`hinweis ${ergebnis.farbe}`} role="status">{ergebnis.text}</p>}
        {!ergebnis && scannerAmerikanisch() && <p className="blass">An diesem PC wird eine amerikanische Tastatureinstellung umgerechnet.</p>}
        <p className="blass">Es passiert nichts? Manche Scanner lesen nicht vom Bildschirm, dann den Code ausdrucken. Sonst muss der Scanner als Tastatur arbeiten („USB-HID“ oder „Keyboard“, steht in seiner Anleitung), am besten mit Enter nach jedem Code.</p>
        <Knopf icon="print" onClick={() => setDrucken(true)}>Testcode drucken</Knopf>
      </details>
      {drucken && <Druck fertig={() => setDrucken(false)}><h1>Testcode für den Scanner</h1><Testbild /></Druck>}
    </section>
  );
}
