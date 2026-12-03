import Script from 'next/script';

/**
 * Loads the self-hosted Umami tracker (cookie-free, no personal data collected).
 *
 * Renders nothing unless both NEXT_PUBLIC_UMAMI_SCRIPT_URL and
 * NEXT_PUBLIC_UMAMI_WEBSITE_ID are set, so local dev and CI stay untracked.
 * Single-page navigations are picked up automatically via the History API.
 *
 * NEXT_PUBLIC_UMAMI_DOMAINS (comma separated, e.g. "vedaai-ed.vercel.app")
 * restricts tracking to those hostnames so previews/localhost never count.
 */
export function UmamiAnalytics() {
  const src = process.env.NEXT_PUBLIC_UMAMI_SCRIPT_URL;
  const websiteId = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID;
  const domains = process.env.NEXT_PUBLIC_UMAMI_DOMAINS;

  if (!src || !websiteId) return null;

  return (
    <Script
      id="umami-tracker"
      src={src}
      strategy="afterInteractive"
      data-website-id={websiteId}
      data-do-not-track="true"
      {...(domains ? { 'data-domains': domains } : {})}
    />
  );
}
