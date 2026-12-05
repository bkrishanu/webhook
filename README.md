# HookNest — Webhook Inspector

HookNest gives every visitor a **permanent webhook URL** and shows each HTTP request sent to it, live, in a dark, cyan-and-violet dashboard. It's a self-hosted alternative to webhook.site, built with **Next.js (React + Node.js API routes)**, **Tailwind CSS** and **Upstash Redis**, and it runs on **Vercel**.

![HookNest dashboard: live request stream, request detail with a pretty-printed JSON body](docs/screenshots/dashboard.png)

## Screenshots

| Dynamic response editor | Response sent to the caller |
|---|---|
| ![Response editor with {{placeholder}} chips, starter templates and a live preview](docs/screenshots/response-editor.png) | ![Response sent panel showing the rendered JSON body and response headers](docs/screenshots/response-sent.png) |

<details>
<summary>Light theme</summary>

![HookNest dashboard in the light theme](docs/screenshots/light-mode.png)

</details>

## Live app

**https://webhook-olive-chi.vercel.app**

| What | URL |
|---|---|
| Homepage (share this) | `https://webhook-olive-chi.vercel.app` |
| Your webhook URL (paste into the system that sends webhooks) | `https://webhook-olive-chi.vercel.app/h/<id>` |
| Your dashboard (bookmark this) | `https://webhook-olive-chi.vercel.app/inbox/<id>` |

### How to use it

1. Open the homepage. You're given your own webhook URL and taken to your dashboard.
2. Copy the **webhook URL** from the Endpoint panel and paste it into the service that sends webhooks (Stripe, GitHub, your own app and so on).
3. Bookmark the **dashboard link** so you can return to your requests from any device.

Each person who opens the homepage gets a different `<id>`, so everyone sees only their own requests.

Quick test (replace `<id>` with your own):

```bash
curl -X POST https://webhook-olive-chi.vercel.app/h/<id> \
  -H 'Content-Type: application/json' \
  -d '{"event":"order.created","id":1234}'
```

## Features

- **Permanent URL per user:** `https://webhook-olive-chi.vercel.app/h/<id>`. Every user gets their own ID, so user 1 and user 2 only see their own requests. The URL never changes.
- Accepts **any method** (GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS) and **any sub-path** (`/h/<id>/orders/42`).
- Shows the method, path, query parameters, headers, body, IP, user agent, size and time of every request.
- Pretty-printed, collapsible **JSON viewer**, a form-field table and base64 display for binary bodies.
- **Custom response:** set the status code, content type, body and extra headers your URL replies with.
- **Dynamic responses:** use `{{placeholders}}` in the response body and header values to send back attributes from each incoming request (see below). A live preview, click-to-insert placeholders and a **Response sent** panel on every request show what callers received.
- **Search and method filter**, **copy as cURL**, **delete** one request or **clear all**.
- **Live updates** every 3 seconds (paused while the tab is hidden). Dark theme by default, with a light theme toggle.
- No login. The user's ID is kept in the browser, and the dashboard link (`/inbox/<id>`) can be bookmarked to open it on any device.

Retention: requests are kept for **7 days**, with up to **500 per URL**. Request bodies are stored up to 100 KB.

> **Privacy note:** anyone who knows a webhook ID can view its requests. This is the same model webhook.site uses. Don't send production secrets to it.

## Dynamic responses (templates)

Open **Response** in the dashboard and write placeholders into the body or header values. They are filled from each incoming request:

| Placeholder | Value |
|---|---|
| `{{body.order.id}}`, `{{body.items[0].sku}}` | Field from a JSON or form-encoded body |
| `{{body}}` | The raw body text |
| `{{json body.order}}` | The value encoded as JSON (objects, arrays, quoted strings). Writing it inside quotes, `"{{json body.name}}"`, also works and doesn't double the quotes |
| `{{query.page}}` | Query string parameter |
| `{{headers.x-request-id}}` | Request header (case-insensitive) |
| `{{method}}`, `{{path}}`, `{{url}}`, `{{ip}}`, `{{contentType}}`, `{{userAgent}}`, `{{size}}` | Request details |
| `{{request.id}}` | The HookNest request ID |
| `{{timestamp}}`, `{{timestamp.iso}}`, `{{timestamp.unix}}` | Time received (ms, ISO 8601, seconds) |
| `{{uuid}}` | A random UUID |
| `{{body.status \| pending}}` | Fallback text if the value is missing or empty |

Missing values become an empty string. When the content type contains `json`, string values are escaped, so `"{{body.note}}"` stays valid JSON even if the note contains quotes. Example:

```json
{
  "received": true,
  "orderId": {{body.order.id}},
  "event": "{{body.event}}",
  "customer": {{json body.customer}},
  "trace": "{{headers.x-trace-id}}"
}
```

Tip: in a request's detail view, click a body key, query name or header name to copy its placeholder.

## Deploying to Vercel

1. Go to [vercel.com/new](https://vercel.com/new) and **import** the GitHub repo `bkrishanu/webhook`. Keep the default settings (Framework: Next.js) and click **Deploy**.
2. Open the project → **Storage** tab → **Create Database** → choose **Upstash for Redis** from the Marketplace (the free plan is fine) → **Connect** it to this project for all environments.
   This adds the `KV_REST_API_URL` and `KV_REST_API_TOKEN` environment variables automatically.
3. Go to **Deployments** → open the menu (⋯) on the latest deployment → **Redeploy**, so the new variables are picked up.
4. Open your app URL (currently https://webhook-olive-chi.vercel.app). You'll be taken to your own inbox with a permanent webhook URL.

If you'd rather create the Upstash database at [console.upstash.com](https://console.upstash.com), add `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` as environment variables in Vercel instead.

If storage isn't connected, the app shows a "Storage is not configured" warning.

## Running locally

```bash
npm install
npm run dev
```

Open http://localhost:3000. Without Redis credentials, local development stores requests **in memory**, and they disappear when the server restarts. To use Redis locally, copy `.env.example` to `.env.local` and fill it in.

Try it:

```bash
curl -X POST http://localhost:3000/h/<your-id> \
  -H 'Content-Type: application/json' \
  -d '{"event":"order.created","id":1234}'
```

## API reference

| Endpoint | Purpose |
|---|---|
| `ANY /h/:id/*` | The webhook. It records the request and replies with the configured response |
| `GET /api/hooks/:id/requests[?since=<ms>]` | List recorded requests, newest first |
| `DELETE /api/hooks/:id/requests` | Delete all requests |
| `DELETE /api/hooks/:id/requests/:reqId` | Delete one request |
| `GET / PUT /api/hooks/:id/config` | Read or update the custom response |

## Project structure

```
app/
  page.tsx                     # redirects to the visitor's inbox
  inbox/[id]/page.tsx          # dashboard
  h/[id]/[[...path]]/route.ts  # webhook capture endpoint
  api/hooks/[id]/...           # dashboard API
components/                    # UI (Inbox, RequestList, RequestDetail, JsonView, ResponseSettings…)
lib/template.ts                # {{placeholder}} rendering for dynamic responses
lib/store.ts                   # Upstash Redis storage (in-memory fallback for local dev)
```
