'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { doneMessage, toast, TOAST_EVENT, type Toast } from '@/lib/toast';

const SEEN = 'jsk-unread-seen';

/** Bottom-right pop-ups: `?done=` after a redirect, new notifications, and `toast()` calls. */
export default function Toaster({ unread }: { unread: number }) {
  const pathname = usePathname();
  const [items, setItems] = useState<(Toast & { id: number })[]>([]);

  const push = (t: Toast) => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs.slice(-2), { ...t, id }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 6000);
  };

  useEffect(() => {
    const on = (e: Event) => push((e as CustomEvent<Toast>).detail);
    window.addEventListener(TOAST_EVENT, on);
    return () => window.removeEventListener(TOAST_EVENT, on);
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    const text = doneMessage(url.searchParams.get('done'));
    // Through the event, as these come from outside React (the URL, sessionStorage); the listener above is already on.
    if (text) {
      toast({ text });
      url.searchParams.delete('done');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    }
  }, [pathname]);

  useEffect(() => {
    // Once per new count in this tab, and never on the notifications page itself.
    const seen = Number(sessionStorage.getItem(SEEN) ?? 0);
    sessionStorage.setItem(SEEN, String(unread));
    if (unread > seen && pathname !== '/notifications') {
      toast({ text: `${unread} new ${unread === 1 ? 'notification' : 'notifications'}`, href: '/notifications' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread]);

  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className="toast">
          <span>{t.text}</span>
          {t.href && (
            <Link href={t.href} className="toast-link">
              Open
            </Link>
          )}
          <button type="button" className="toast-x" aria-label="Dismiss" onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))}>
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
