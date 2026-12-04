'use client';
import { useEffect } from 'react';

const KEY = 'st-just-signed-in';

/** Called by the sign-in forms just before they submit. */
export function markSigningIn() {
  try {
    sessionStorage.setItem(KEY, '1');
  } catch {
    // Storage blocked (private mode): the page just keeps the browser's scroll position.
  }
}

/**
 * After sign-in the browser kept the login page's scroll position, so Home opened about 110 px down with
 * the greeting hidden (QA-06). The app shell scrolls to the top once, only right after a sign-in, so
 * back/forward and reload keep their normal scroll restoration.
 */
export function ScrollTopAfterSignIn() {
  useEffect(() => {
    try {
      if (sessionStorage.getItem(KEY) !== '1') return;
      sessionStorage.removeItem(KEY);
    } catch {
      return;
    }
    window.scrollTo(0, 0);
  }, []);
  return null;
}
