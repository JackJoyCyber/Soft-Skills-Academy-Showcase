// Security headers for every response. vercel.json carries the same list for production (a unit test keeps the two
// identical); the local runner sets them from here.

export const CSP =
  "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'";

/**
 * Turns off browser features the app never uses. Keeps full screen (the F key, `src/Shell.tsx`,
 * `src/audience/AudienceView.tsx`) and clipboard write (Copy timing, `src/facilitator/TimingCard.tsx`) for the app's
 * own pages only.
 */
export const PERMISSIONS_POLICY = [
  'camera=()',
  'microphone=()',
  'geolocation=()',
  'payment=()',
  'usb=()',
  'serial=()',
  'hid=()',
  'midi=()',
  'display-capture=()',
  'fullscreen=(self)',
  'clipboard-write=(self)',
].join(', ');

/** Two years; no `preload` (that would commit the domain to HTTPS in browsers' built-in lists). */
export const HSTS = 'max-age=63072000; includeSubDomains';

/** The headers on every response. HSTS only over HTTPS: browsers ignore it on plain HTTP, like the local runner's. */
export function securityHeaderList(secure: boolean): [string, string][] {
  const list: [string, string][] = [
    ['X-Frame-Options', 'DENY'],
    ['X-Content-Type-Options', 'nosniff'],
    ['Referrer-Policy', 'no-referrer'],
    ['Content-Security-Policy', CSP],
    ['Permissions-Policy', PERMISSIONS_POLICY],
  ];
  if (secure) list.push(['Strict-Transport-Security', HSTS]);
  return list;
}
