/**
 * Routes a signed-out visitor may open. Kept in one place so the shell's redirect
 * effect and its loading gate cannot drift apart (they once did, which sent
 * visitors from /about, /solutions and /forgot-password to /login).
 */

const MARKETING_EXACT = [
  '/',
  '/about',
  '/faqs',
  '/careers',
  '/contact',
  '/privacy',
  '/terms',
  '/cookie-policy',
  '/acceptable-use',
] as const;

/**
 * SEO landing pages (these are also listed in sitemap.ts). Listed one by one
 * rather than as an "/ai-" prefix, which also opened the signed-in
 * /ai-toolkit app to signed-out visitors and stripped its app chrome.
 */
const MARKETING_PREFIXES = [
  '/solutions',
  '/ai-exam-paper-generator',
  '/ai-question-paper-generator',
  '/ai-question-generator',
  '/ai-question-bank-generator',
  '/ai-assessment-generator',
  '/question-paper-generator-from-pdf',
  '/bloom-taxonomy-question-generator',
] as const;

const AUTH_FLOW_EXACT = ['/login', '/register', '/accept-invite', '/forgot-password', '/reset-password'] as const;

/** Matches the segment itself and anything beneath it, never lookalikes such as "/solutionsX". */
const underPrefix = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

/** Throwaway component previews (src/app/zz-preview/*). Never reachable in production builds. */
const isDevPreview = (pathname: string) =>
  process.env.NODE_ENV !== 'production' && (pathname === '/zz-preview' || pathname.startsWith('/zz-preview/'));

/** Public content: visible to everyone, signed in or not, and never redirected away from. */
export function isMarketingRoute(pathname: string): boolean {
  return (
    (MARKETING_EXACT as readonly string[]).includes(pathname) ||
    MARKETING_PREFIXES.some((prefix) => underPrefix(pathname, prefix)) ||
    isDevPreview(pathname)
  );
}

/** Sign-in, sign-up, invite and password-recovery screens, plus the OAuth callback. */
export function isAuthFlowRoute(pathname: string): boolean {
  return (AUTH_FLOW_EXACT as readonly string[]).includes(pathname) || pathname === '/auth' || pathname.startsWith('/auth/');
}

export function isOpenRoute(pathname: string): boolean {
  return isMarketingRoute(pathname) || isAuthFlowRoute(pathname);
}
