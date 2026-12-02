'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, type ComponentProps } from 'react';

type Router = ReturnType<typeof useRouter>;
const done = new Map<string, number>();

/** Fetch a page's full data (not just its shell) so tapping it shows content at once. Throttled per URL. */
export function prefetchFull(router: Router, href: string) {
  const now = Date.now();
  if ((done.get(href) ?? 0) > now - 30_000) return;
  done.set(href, now);
  // 'full' = PrefetchKind.FULL: the whole server-rendered page goes into the client router cache.
  router.prefetch(href, { kind: 'full' } as unknown as Parameters<Router['prefetch']>[1]);
}

/** A Link that prefetches the full page as soon as the pointer or finger lands on it. */
export function FastLink(props: ComponentProps<typeof Link> & { href: string }) {
  const router = useRouter();
  const go = () => prefetchFull(router, props.href);
  return (
    <Link
      {...props}
      prefetch={false}
      onMouseEnter={(e) => {
        go();
        props.onMouseEnter?.(e);
      }}
      onTouchStart={(e) => {
        go();
        props.onTouchStart?.(e);
      }}
      onFocus={(e) => {
        go();
        props.onFocus?.(e);
      }}
    />
  );
}

/** Warm the most-used pages once the browser is idle (bottom tabs on phones). */
export function useWarmPages(hrefs: string[]) {
  const router = useRouter();
  const key = hrefs.join('|');
  useEffect(() => {
    const run = () => hrefs.forEach((h) => prefetchFull(router, h));
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
    };
    if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 3000 });
    else setTimeout(run, 1200);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, router]);
}
