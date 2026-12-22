'use client';

import { useEffect } from 'react';

/**
 * Opens the browser's print dialog ("Save as PDF").
 *
 * `fileName` becomes the page title while printing, so the saved PDF is named after
 * the person rather than the site; it also covers Ctrl+P. `markers` is the number of
 * [METRIC NEEDED] holes left: printing them sends an employer a visible gap.
 */
export default function PrintButton({ fileName, markers = 0 }: { fileName?: string; markers?: number }) {
  useEffect(() => {
    if (!fileName) return;
    let saved = document.title;
    const before = () => {
      saved = document.title;
      document.title = fileName;
    };
    const after = () => {
      document.title = saved;
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, [fileName]);

  function print() {
    if (
      markers > 0 &&
      !window.confirm(
        `${markers} ${markers === 1 ? 'line still says' : 'lines still say'} [METRIC NEEDED]. ` +
          'It will print as written. Export anyway?',
      )
    ) {
      return;
    }
    window.print();
  }

  return (
    <button type="button" className="btn btn-primary" onClick={print}>
      Export PDF
    </button>
  );
}
