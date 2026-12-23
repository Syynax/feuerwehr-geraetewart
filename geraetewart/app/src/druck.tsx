import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Druckt nur `children`: Das Portal liegt ausserhalb der App, das Druck-CSS
 * blendet alles andere aus.
 */
export function Druck({ fertig, children }: { fertig: () => void; children: ReactNode }) {
  useEffect(() => {
    // Einen Moment warten, bis Bilder (QR-Codes) gezeichnet sind.
    const timer = setTimeout(() => {
      window.print();
      fertig();
    }, 150);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createPortal(children, document.getElementById('druck')!);
}
