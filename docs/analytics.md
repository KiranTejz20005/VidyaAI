# Visitor analytics (self-hosted Umami)

VidyaAI uses [Umami](https://github.com/umami-software/umami) for website and
product analytics: visitors, page views, referrers, countries, devices, and
custom events. It is self-hosted, so the data stays in your own database.

```
Browser (vedaai-ed.vercel.app) --script.js / POST /api/send--> Umami (Render web service)
                                                                   |
                                                                   v
                                                        Render Postgres (umami-db)
```

Umami has its **own database**, separate from the app's Supabase database. Keep it
that way: analytics volume and the app's student data should not share a schema.

## Files

| File | Purpose |
|---|---|
| `analytics/umami/render.yaml` | Render Blueprint: Umami web service + Postgres. Separate from the root `render.yaml`. |
| `analytics/umami/docker-compose.yml` | Local test stack (same pinned image). |
| `apps/frontend/src/components/analytics/UmamiAnalytics.tsx` | Loads the tracker, only when configured. |
| `apps/frontend/src/lib/analytics.ts` | `trackEvent()` for custom events. |
| `apps/frontend/next.config.ts` | Adds the Umami origin to the CSP `script-src`. |

## Deploy on Render

1. Render Dashboard, **New**, **Blueprint**, pick this repo.
2. Set **Blueprint file path** to `analytics/umami/render.yaml`, then apply.
   The blueprint creates paid resources (a `starter` web service and a
   `basic-256mb` Postgres). Render needs a payment method on the workspace.
   Free plans are not recommended: a sleeping service can drop visits and free
   Postgres instances expire.
3. When prompted, set `TWO_FACTOR_ENCRYPTION_KEY` to the output of
   `openssl rand -hex 32` (or `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
4. Wait for the deploy, then open the service URL, for example `https://umami-xxxx.onrender.com`.
5. **Sign in as `admin` / `umami` and change the password immediately**
   (Profile, Password). Enable two-factor authentication there too.

## Connect the website

1. In Umami: **Settings, Websites, Add website**. Name it, set the domain to your
   production hostname (for example `vedaai-ed.vercel.app`). Copy the **Website ID**.
2. In **Vercel, frontend project, Environment Variables** (Production), add:

   | Variable | Value |
   |---|---|
   | `NEXT_PUBLIC_UMAMI_SCRIPT_URL` | `https://<your-umami-host>/script.js` |
   | `NEXT_PUBLIC_UMAMI_WEBSITE_ID` | the Website ID |
   | `NEXT_PUBLIC_UMAMI_DOMAINS` | `vedaai-ed.vercel.app` (keeps previews and localhost out) |

3. **Redeploy the frontend.** `NEXT_PUBLIC_*` values are baked in at build time.
4. Verify: open the site, check DevTools, Network for `script.js` and `api/send`
   (both 200), and see yourself in Umami, **Realtime**.

Tracking stays off whenever the first two variables are unset (local dev, CI).

## Custom events

```ts
import { trackEvent } from '@/lib/analytics';

trackEvent('quiz_started', { subject: 'math', questions: 10 });
```

Events show up under the website's **Events** tab. The helper is a safe no-op if
the tracker is blocked or not loaded.

## Privacy

- Umami is cookie-free and stores no IP addresses or personal data; the tracker
  honours the browser's Do-Not-Track setting (`data-do-not-track`).
- VidyaAI has student users, some of them minors. **Never put names, emails or
  user ids in event data.** Aggregate product events only.
- Mention analytics in the privacy policy (`LegalPage` content).

## Operations

- **Upgrade:** bump the image tag in `analytics/umami/render.yaml`, after reading
  the Umami release notes, and let Render redeploy. Umami migrates its own schema.
- **Backups:** use Render Postgres backups on `umami-db`.
- **Ad blockers** may block `script.js`. Umami supports renaming it with the
  `TRACKER_SCRIPT_NAME` environment variable if you need that.
- **Local test:**
  `APP_SECRET=$(openssl rand -hex 32) docker compose -f analytics/umami/docker-compose.yml up -d`,
  then http://localhost:3002 (`admin` / `umami`). Remove with
  `docker compose -f analytics/umami/docker-compose.yml down -v`.
