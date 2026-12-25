import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { Druck } from '../druck';
import { useApp } from '../kontext';
import { barcodesVon } from '../../../server/src/domain/nummern';
import type { ArtikelAnsicht } from '../typen';
import { Dialog, Knopf } from '../ui';

/** QR-Etiketten zum Ausdrucken und Aufkleben. Im Code steht der Barcode, sonst die Nummer. Mehrere Barcodes: für jeden eins. */
export function Etiketten({ artikel }: { artikel: ArtikelAnsicht[] }) {
  const { stand, sitzung, schliesse } = useApp();
  const etiketten = artikel.flatMap(a => (a.barcode ? barcodesVon(a) : [a.nummer]).map(code => ({ a, code, text: stand.nummernZeigen ? a.nummer : a.barcode && code })));
  const inhalt = etiketten.map(e => e.code).join('\n');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [drucken, setDrucken] = useState(false);
  useEffect(() => {
    let aktiv = true;
    void Promise.all(inhalt.split('\n').map(c => QRCode.toDataURL(c, { margin: 0, width: 240 })))
      .then(c => { if (aktiv) setCodes(c); });
    return () => { aktiv = false; };
  }, [inhalt]);

  const bogen = codes && (
    <div className="etiketten">
      {etiketten.map(({ a, code, text }, i) => (
        <div key={code}>
          <img src={codes[i]} alt="" />
          <div><strong>{a.bezeichnung}</strong>{text && <b>{text}</b>}{a.laenge && <span>{String(a.laenge).replace('.', ',')} m</span>}<small>{sitzung.feuerwehr}</small></div>
        </div>
      ))}
    </div>
  );
  return (
    <Dialog titel={`${etiketten.length} ${etiketten.length === 1 ? 'Etikett' : 'Etiketten'}`} breit>
      <div className="inhalt">{bogen ?? 'Einen Moment …'}</div>
      <footer>
        <Knopf onClick={schliesse}>Schließen</Knopf>
        <Knopf icon="print" art="haupt" disabled={!codes} onClick={() => setDrucken(true)}>Drucken</Knopf>
      </footer>
      {drucken && <Druck fertig={() => setDrucken(false)}>{bogen}</Druck>}
    </Dialog>
  );
}
