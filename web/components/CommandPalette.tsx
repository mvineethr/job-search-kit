'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { commands, type SearchData } from '@/lib/command-search';

/** Ctrl K / Cmd K: jump to any page, job or résumé, or search openings. */
export default function CommandPalette() {
  const router = useRouter();
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [data, setData] = useState<SearchData | null>(null);

  const open = () => {
    setQuery('');
    setActive(0);
    dialog.current?.showModal();
    // Fresh on each open, so a job added a minute ago is there.
    fetch('/api/search')
      .then((r) => r.json())
      .then((d) => d?.ok === true && setData(d))
      .catch(() => {});
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey) && !e.altKey) {
        e.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        else open();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => dialog.current?.close(), [pathname]);

  const list = commands(data, query);
  const go = (href: string) => {
    dialog.current?.close();
    router.push(href);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + step + list.length) % Math.max(list.length, 1));
    } else if (e.key === 'Enter' && list[active]) {
      e.preventDefault();
      go(list[active].href);
    }
  };

  return (
    <>
      <button type="button" className="cmdk-open" onClick={open} aria-keyshortcuts="Control+K Meta+K">
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <span className="cmdk-open-label">Search</span>
        <kbd className="cmdk-kbd">Ctrl K</kbd>
      </button>
      <dialog
        ref={dialog}
        className="cmdk"
        aria-label="Search and jump"
        onClick={(e) => e.target === dialog.current && dialog.current.close()}
      >
        <input
          className="cmdk-input"
          type="search"
          placeholder="Search jobs, résumés and pages"
          aria-label="Search jobs, résumés and pages"
          role="combobox"
          aria-expanded="true"
          aria-controls="cmdk-list"
          aria-activedescendant={list[active] ? `cmdk-${active}` : undefined}
          value={query}
          autoFocus
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
        <ul id="cmdk-list" role="listbox" className="cmdk-list">
          {list.map((c, i) => (
            <li key={c.href + c.label} role="presentation">
              {(i === 0 || list[i - 1].group !== c.group) && <div className="cmdk-group">{c.group}</div>}
              <a
                id={`cmdk-${i}`}
                role="option"
                aria-selected={i === active}
                href={c.href}
                className="cmdk-item"
                onMouseEnter={() => setActive(i)}
                onClick={(e) => {
                  e.preventDefault();
                  go(c.href);
                }}
              >
                <span>{c.label}</span>
                {c.hint && <span className="cmdk-hint">{c.hint}</span>}
              </a>
            </li>
          ))}
        </ul>
      </dialog>
    </>
  );
}
