<p align="center"><b>English</b> · <a href="README.de.md">Deutsch</a></p>

<p align="center">
  <img src="public/logo.svg" alt="Kiepe logo" width="96" height="96">
</p>

<h1 align="center">Kiepe</h1>

<p align="center"><b>Shared shopping list with cookbook and meal plan, self-hosted on Cloudflare.</b></p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/EinfachRuwen/kiepe?style=flat-square" alt="License"></a>
  <img src="https://img.shields.io/github/languages/top/EinfachRuwen/kiepe?style=flat-square" alt="Top language">
  <a href="https://github.com/EinfachRuwen/kiepe/commits"><img src="https://img.shields.io/github/last-commit/EinfachRuwen/kiepe?style=flat-square" alt="Last commit"></a>
  <a href="https://github.com/EinfachRuwen/kiepe/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/EinfachRuwen/kiepe/ci.yml?style=flat-square&label=build" alt="Build status"></a>
</p>

<p align="center">
  <a href="DEPLOY.md"><b>Self-hosting guide</b></a> · <a href="docs/APP.md"><b>Apps</b></a>
</p>

| List (light) | List (dark) | Suggestions while typing |
|---|---|---|
| ![Shopping list on a phone, light theme](docs/screenshots/mobil-liste.png) | ![Shopping list on a phone, dark theme](docs/screenshots/mobil-liste-dunkel.png) | ![Quantity suggestions](docs/screenshots/mobil-vorschlaege.png) |

| Share via QR code | Settings | Desktop |
|---|---|---|
| ![Share for a shopping trip](docs/screenshots/mobil-teilen.png) | ![Settings](docs/screenshots/mobil-einstellungen.png) | ![Desktop layout](docs/screenshots/desktop-liste.png) |

## Why Kiepe

You plan the meals, Kiepe adds up the ingredients. If two recipes need 400 g and 800 g of potatoes, the shopping list says **1.2 kg potatoes**. Whatever is already in your pantry is left out when you move ingredients to the list. Whoever is at the store can open the list with a QR code and tick items off without an account, and everyone else sees the changes instantly.

*A “Kiepe” is a woven basket carried on the back.*

> [!NOTE]
> The app interface is available in German and English. Some detailed guides ([DEPLOY.md](DEPLOY.md), [docs/APP.md](docs/APP.md), [docs/KURZBEFEHLE.md](docs/KURZBEFEHLE.md)) are written in German.

## Features

| Feature | Details |
|---|---|
| 🛒 **Shared lists** | Roles (owner, edit, read-only), invites by link or email, real-time sync over WebSockets (Durable Objects) with polling fallback |
| 🔗 **Share for a shopping trip** | One tap creates a 24-hour guest link with QR code. Guests tick off, or tick off and add, without an account. Revocable at any time |
| ✍️ **Smart input** | “2 kg apples, 3x low-fat milk and two packs of pasta” becomes three items with quantities. Tolerates typos, singular/plural and compound words, and learns from corrections per account |
| 📦 **Catalog** | 1578 items in 26 sections with almost 2000 synonyms and regional names, plus quantity suggestions for every item |
| 🔁 **Needed again soon** | Learns your repurchase rhythm from your own history and suggests items after a learning phase (at least 3 weeks and 3 purchases per item) |
| 🍲 **Recipes & cookbooks** | Import from links (schema.org, microdata or page text), Instagram, TikTok, YouTube, Pinterest and more, pasted text, other apps' exports and Osta PDFs. Shared cookbooks with roles, folders and smart folders |
| ⚖️ **Scaling** | By servings, by factor or by one ingredient (“I only have 300 g flour”), fractions, sensible rounding, metric ↔ US |
| 👩‍🍳 **Cooking mode** | One step per screen, screen stays on, tap-to-start timers that keep running across the app, read-aloud and voice control |
| 📅 **Meal plan** | Weekly plan with suggestions, the week's ingredients on the list, calendar subscription (ICS) and a reminder the day before when something needs time (soaking, thawing, marinating) |
| 🤖 **Optional AI** | Workers AI transcribes recipes from photos and PDFs, estimates nutrition, translates recipes and creates images and icons, with automatic daily limits |
| 🧩 **Integrations** | REST API with personal tokens and OpenAPI, MCP server for AI assistants, Apple Shortcuts, Home Assistant, extensions with their own permissions and signed webhooks |
| 📱 **Apps & PWA** | Installable PWA that works offline, plus native apps for iPhone, iPad and Android with widgets and kitchen timers |
| 🎨 **Make it yours** | Four designs (Kiepe, Apple, Klar, Markt), dark mode, font size and high contrast per device, your own item icons |
| 🛡️ **Admin & privacy** | Sign-up closed by default, admin area, GDPR data export, account deletion, your own imprint and privacy pages |

## Quick start

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/EinfachRuwen/kiepe)

1. Click **Deploy to Cloudflare**. You need your own Cloudflare account; the free Workers plan is enough for a family or shared flat.
2. Open your Worker's address right after the deployment and create the first account. **The first account becomes the admin.**
3. Create a list. Invite your household permanently, or use **Share for a shopping trip** for a 24-hour guest link.

The web app and the API run in one Cloudflare Worker. D1 stores the data and Durable Objects keep the lists in sync. The full guide with all fields, the command-line route and automatic updates is in [DEPLOY.md](DEPLOY.md) (German).

<details>
<summary><b>Configuration</b></summary>

| Name | Type | Meaning |
|---|---|---|
| `RESEND_API_KEY` | Secret, optional | resend.com API key for invites, password links and the daily email summary. Enter `none` to run without email; invite links are then shown for copying |
| `EMAIL_FROM` | Variable, optional | Sender, e.g. `Kiepe <kiepe@example.org>`. Can also be set later in the admin area |
| `PUBLIC_URL` | Variable, recommended | Your public address, used for links in the daily email summary |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | optional | Only to reuse existing Web Push keys. Otherwise Kiepe creates its own on first start |

</details>

## Apps for iPhone, iPad and Android

Native clients for your own Kiepe, with widgets, share sheet, kitchen timers and the shopping list on the lock screen, even offline.

| Device | Download | Install |
|---|---|---|
| iPhone, iPad (iOS 17+) | [Kiepe.ipa](https://github.com/EinfachRuwen/kiepe/releases/download/app/Kiepe.ipa) | open with SideStore or AltStore |
| Android (7+) | [Kiepe.apk](https://github.com/EinfachRuwen/kiepe/releases/download/app/Kiepe.apk) | download, open, allow installing from this source |

SideStore updates: add `https://github.com/EinfachRuwen/kiepe/releases/download/app/sidestore.json` under **Sources**. The apps need Kiepe 1.2.0 or newer. More in [docs/APP.md](docs/APP.md).

## AI assistants (MCP)

Create a token in Kiepe under **Settings → Integrations → API & MCP**. Endpoint: `https://YOUR-HOST/mcp` (Streamable HTTP), header `Authorization: Bearer kp_…`.

Tools cover lists and items, receipts and prices, meal plans, recipes and cookbooks, and icons. A read-only token only sees the read-only tools. Ready-made prompts (`wocheneinkauf`, `woche_planen`, `rezept_erfassen`, `was_koche_ich`, `einkauf_abschliessen`) and resources such as `kiepe://today` are included.

<details>
<summary><b>Connect Claude</b></summary>

Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "kiepe": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://YOUR-HOST/mcp", "--header", "Authorization:${KIEPE_TOKEN}"],
      "env": { "KIEPE_TOKEN": "Bearer kp_YOUR_TOKEN" }
    }
  }
}
```

Claude Code:

```bash
claude mcp add --transport http kiepe https://YOUR-HOST/mcp --header "Authorization: Bearer kp_…"
```

</details>

## Siri & Shortcuts

Kiepe ships six signed, ready-made shortcuts for iPhone, iPad and Mac. Open `/kurzbefehle` in Kiepe, copy the Kiepe code, add the **Kiepe** shortcut and paste the code. There is no address or token to type. Details: [docs/KURZBEFEHLE.md](docs/KURZBEFEHLE.md) (German).

<details>
<summary><b>Build your own shortcut</b></summary>

Open a link while signed in:

```
https://YOUR-HOST/add?list=Groceries&item=Milk
```

Or add items in the background with a token that may change lists:

```bash
curl -X POST "https://YOUR-HOST/api/add?format=text" \
  -H "Authorization: Bearer kp_…" -H "Content-Type: application/json" \
  -d '{"list":"Groceries","text":"2 kg apples, milk and bread"}'
```

Without `format=text` the answer is JSON. An optional `Idempotency-Key` header prevents duplicates on retries.

</details>

## Home Assistant

A custom integration lives in [`custom_components/kiepe`](custom_components/kiepe) and can be installed with HACS as a custom repository (`https://github.com/EinfachRuwen/kiepe`, type **Integration**) or by copying the folder to `config/custom_components/kiepe`.

Every Kiepe list becomes a **to-do list** in Home Assistant, plus an “open items” sensor per list and the `kiepe.notify` action:

```yaml
action: kiepe.notify
data:
  entity_id: todo.einkauf
  type: going          # going | done | add_request | changed | message
```

## Development

```bash
npm ci
npm run db:migrate:local
npm run preview      # builds the front end and starts Wrangler on localhost:8787
npm run dev          # in a second terminal: Vite with hot reload
npm test             # tests
npm run check        # types, tests and build
```

Workers AI needs `npx wrangler login`. To work without signing in to Cloudflare, comment out the `ai` block in `wrangler.jsonc` for the time being.

## Tech stack

Cloudflare Workers · D1 · Durable Objects · Workers AI (optional) · Hono · Preact · Vite · TypeScript · Expo / React Native for the mobile apps

## License

[MIT](LICENSE). Icons, fonts and libraries: [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

---

<p align="center"><sub>Like it? You can <a href="https://ko-fi.com/ruwig">support me on Ko-fi</a> ☕</sub></p>
