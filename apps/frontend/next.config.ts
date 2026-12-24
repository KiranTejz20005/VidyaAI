import type { NextConfig } from "next";
import path from "path";

const DEFAULT_BACKEND = "https://vidyaai-test.onrender.com";

const isDev = process.env.NODE_ENV !== "production";

// 'unsafe-eval' and plain-http/localhost sources are only needed by the Next dev
// server (React Refresh, local backend); production builds never get them.
const devOnly = (sources: string) => (isDev ? ` ${sources}` : "");

// Origin of the self-hosted Umami tracker script (empty when analytics is off),
// so the CSP allows exactly that host and nothing broader.
const umamiOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_UMAMI_SCRIPT_URL ?? "").origin;
  } catch {
    return "";
  }
})();
const umamiScriptSrc = umamiOrigin ? ` ${umamiOrigin}` : "";

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
      `script-src 'self' 'unsafe-inline'${devOnly("'unsafe-eval'")} https://accounts.google.com https://apis.google.com${umamiScriptSrc}`,
      "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style https://fonts.googleapis.com https://api.fontshare.com",
      `img-src 'self' data: https: blob:${devOnly("http: http://localhost:* http://127.0.0.1:*")}`,
      "font-src 'self' data: https://fonts.gstatic.com https://fonts.googleapis.com https://cdn.fontshare.com",
      `connect-src 'self' https: wss:${devOnly("http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:*")}`,
      "worker-src 'self' blob:",
      "frame-src 'self' blob: https://accounts.google.com",
      "frame-ancestors 'none'",
      ...(isDev ? [] : ["upgrade-insecure-requests"]),
    ].join("; "),
  },
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.resolve(__dirname, "../.."),
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? DEFAULT_BACKEND,
    NEXT_PUBLIC_SOCKET_URL:
      process.env.NEXT_PUBLIC_SOCKET_URL ?? process.env.NEXT_PUBLIC_API_URL ?? DEFAULT_BACKEND,
  },
  async rewrites() {
    const backendOrigin = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
    const cleanOrigin = backendOrigin.replace(/\/api(?:\/v\d+)?\/?$/, "").replace(/\/+$/, "");
    return [
      {
        source: "/uploads/:path*",
        destination: `${cleanOrigin}/uploads/:path*`,
      },
      {
        source: "/api/uploads/:path*",
        destination: `${cleanOrigin}/uploads/:path*`,
      },
      {
        source: "/api/v1/uploads/:path*",
        destination: `${cleanOrigin}/uploads/:path*`,
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/teachers",
        destination: "/teacher",
        permanent: true,
      },
      // Legacy duplicate trees: every page under these prefixes exists at the
      // canonical target (verified), and the legacy index pages already redirect.
      { source: "/dashboard/teacher", destination: "/teacher", permanent: false },
      { source: "/dashboard/teacher/:path*", destination: "/teacher/:path*", permanent: false },
      { source: "/dashboard/student", destination: "/student", permanent: false },
      { source: "/dashboard/student/:path*", destination: "/student/:path*", permanent: false },
      { source: "/dashboard/admin", destination: "/admin", permanent: false },
      { source: "/dashboard/admin/:path*", destination: "/admin/:path*", permanent: false },
      { source: "/dashboard/super-admin", destination: "/super-admin", permanent: false },
      { source: "/dashboard/super-admin/:path*", destination: "/super-admin/:path*", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
