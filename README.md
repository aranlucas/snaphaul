# Snaphaul

[![CI](https://github.com/aranlucas/snaphaul/actions/workflows/ci.yml/badge.svg)](https://github.com/aranlucas/snaphaul/actions/workflows/ci.yml)

[Draft a listing](https://snaphaul.lucasarango.space/)

Snaphaul turns one to five item photos into an editable marketplace listing for
eBay, Etsy, Poshmark, or Mercari, with a suggested price range.

![Snaphaul preview](public/og.png)

Treat the generated copy, category, condition, and price as suggestions: the seller
remains responsible for accuracy and each marketplace's rules. The public beta's ten
free generations are counted in a cookie. That is advisory, not an enforceable quota or
abuse protection.

## Run locally

Use the Node version in [.node-version](.node-version) and the pnpm version in
[package.json](package.json).

```bash
pnpm install
pnpm dev
```

`pnpm dev` runs through [Portless](https://github.com/vercel-labs/portless). Open
the URL it prints: normally [https://snaphaul.localhost](https://snaphaul.localhost),
with a branch prefix in linked worktrees. The first run may ask for `sudo` to bind
port 443 and trust a local certificate.

The API route needs a server-side ZeroRouter key. `pnpm dev` checks the variables in
[.env.schema](.env.schema) with [Varlock](https://varlock.dev) and gets the key from
Infisical, using a login in the maintainer's macOS Keychain. Without that login,
supply the key yourself:

```bash
NO_INFISICAL=true ZEROROUTER_API_KEY=... pnpm dev
```

Supported settings:

| Variable                                | Required | Purpose                                                                                       |
| --------------------------------------- | -------- | --------------------------------------------------------------------------------------------- |
| `ZEROROUTER_API_KEY`                    | yes      | Vision model access for listing generation.                                                   |
| `ZEROROUTER_BASE_URL`                   | yes      | Gateway URL, `https://router.lucasarango.space/v1`. `pnpm dev` sets it; deployments must too. |
| `EBAY_CLIENT_ID` / `EBAY_CLIENT_SECRET` | no       | Enables live eBay Browse API asking-price comps.                                              |
| `APP_URL`                               | no       | Metadata base URL; defaults to the deployed app URL.                                          |

Without eBay credentials the UI still shows the model's estimate. When enabled,
comps are asking prices from live listings, not sold-price evidence.

## Photos and privacy

JPEG, PNG, WebP, and GIF are accepted, up to 1 MiB each after the browser compresses them.

Photos and typed details are sent to ZeroRouter, the maintainer's LLM gateway. The
application does not persist them. ZeroRouter keeps a trace of each request, including the
photos, details and draft, for about 14 days. It forwards the photos and details to
whichever AI provider it picks, and free-model providers may retain them or train on them.
See the [privacy policy](app/privacy/page.tsx) and [terms](app/terms/page.tsx).

## Test

Run `pnpm run check` for lint, formatting, types and unit tests, or `pnpm run check:ci` to
add the production build and browser journey. No API credentials are needed.
