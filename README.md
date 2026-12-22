# Ludhiana Park & Green Belt Adoption Portal

Official park & green-belt adoption portal of **Municipal Corporation Ludhiana** (Estate & Horticulture Wing).

Publishes MCL's register of **1,045 municipal parks**, enabling **statutory CSR corporate partners** (Section 135) as well as **MSMEs, local businesses, industrial units, trade chambers, trusts, and RWAs** to browse sites by zone, constituency, ward, Focal Point phase, condition, and adoption status, inspect site dossiers on an interactive GIS map, review the official guidelines PDF, and submit **Expression of Interest (EOI / Form CSR-1)** proposals online.

Static site — plain HTML5, CSS3, and ES6. No build step, no framework, no npm dependencies.

---

## 1 · Project Structure

| File / Folder | Purpose |
| --- | --- |
| `index.html` | Page structure, semantic markup, inline SVG icon sprite, SEO metadata, EOI modal & receipt card |
| `style.css` | Civic design system, responsive layout, GIS/split view, modal/receipt, Focal Point filter, animations, print styles |
| `script.js` | Application engine — filtering, search, sort, progressive rendering, Leaflet GIS map, dossier modal, Street View/Satellite switcher, EOI submission & PDF upload |
| `motion.js` | Optional presentation-only motion layer — scroll reveals, stat count-ups, meter bar fills, hero parallax, masthead scroll progress hairline |
| `config.js` | **Deployment configuration** — `GOOGLE_MAPS_API_KEY` (empty for keyless Leaflet), `CONTACT_EMAIL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` |
| `supabase-schema.sql` | PostgreSQL schema, indexes, RLS policies (`eoi_submissions`, legacy `park_complaints`), and `adoption-documents` Storage bucket SQL |
| `admin.html` | Officer EOI review dashboard (blocked from public web access via `_redirects`) |
| `404.html` | Custom 404 page used for missing routes and blocked internal files |
| `parks_data.json` | Live dataset: **1,045** normalized park records consumed by `script.js` |
| `MCL_Park_Adoption_Guidelines_final.pdf` | Official Park Adoption Guidelines PDF (335 KB), linked for View/Download inside the EOI form |
| `Park_list_11-12-2026.xlsx` | Current source spreadsheet `parks_data.json` is built from (blocked from HTTP serving via `_redirects`) |
| `_MCL_PARKS_DATA.xlsx` | Legacy source spreadsheet (blocked from HTTP serving via `_redirects`) |
| `tools/` | Python utilities: `build_parks_data.py` (XLSX → JSON converter), `build-hero.py`, `optimize-images.py` |
| `assets/` | MCL seal (`logo.jpg`), hero backdrop (`assets/hero/`), Fast-Track theme photography (`assets/park-themes/` + `opt/`; `assets/themes/` is legacy/unreferenced) |
| `_headers` | Netlify HTTP security headers & Content Security Policy (CSP) |
| `_redirects` | Netlify forced `404!` blocks for `/admin.html`, `/supabase-schema.sql`, `/tools/*`, and both `.xlsx` files |

Current asset cache-busting query versions in `index.html`:
- `style.css?v=6.4` · `config.js?v=6.0` · `motion.js?v=4.8` · `script.js?v=6.4`

`motion.js` is deliberately separate and optional. **Deleting it leaves the portal fully functional** — every statistic shows its final value, every section stays visible, and nothing becomes unreachable.

---

## 2 · Configuration (`config.js`)

```javascript
const GOOGLE_MAPS_API_KEY = ""; // Keyless mode (Leaflet + OSM + Esri World Imagery)
const CONTACT_EMAIL = "commissionermcl@gmail.com";
const SUPABASE_URL = "https://<project-ref>.supabase.co";
const SUPABASE_ANON_KEY = "<public-anon-key>";
```

- **Mapping is 100% keyless.** The interactive GIS map uses **Leaflet + MarkerCluster** with OpenStreetMap tiles, and the dossier aerial preview uses **Esri World Imagery**. Google Street View is loaded only via embed URL (`output=svembed`) for sites flagged `has_streetview: true`.
- **Supabase credentials are client-side public keys.** Security relies strictly on PostgreSQL **Row Level Security (RLS)** and Storage bucket policies defined in `supabase-schema.sql`.
- **Contact email:** `commissionermcl@gmail.com` is currently configured in both `config.js` and the footer of `index.html` (recommended to replace with an official Horticulture Cell mailbox before wider rollout).

---

## 3 · Backend & Storage (Supabase)

- **Project ref:** `jkcwxixqwtxrlbfhtntn` (`https://jkcwxixqwtxrlbfhtntn.supabase.co`)
- **Primary table:** `public.eoi_submissions`
  - Public (`anon`, `authenticated`) can `INSERT` new proposals (basic non-empty + 10-digit phone check).
  - Authenticated officers can `SELECT` and `UPDATE` workflow status/notes.
  - Note: review the optional `anon SELECT` policy in `supabase-schema.sql` before official public launch (see §8).
- **PDF proposal uploads:** Storage bucket **`adoption-documents`**
  - Configured as public, `5 MB` limit (`5242880` bytes), `application/pdf` only.
  - Allows `INSERT` by `anon, authenticated` (`.pdf` extension check) and `SELECT` listing by `authenticated`.
  - Uploaded with `Content-Type: application/pdf` and `x-upsert: false`.
  - If an upload fails, the EOI is still saved with `document_url: null`, and the applicant sees both a warning toast and an alert box on their confirmation receipt instructing them to email the PDF quoting their application reference.
- **Redundancy & fallback:** On Netlify production hosts, submissions also fire a backup `POST` to Netlify Forms (`mcl-csr-form-1`). If Supabase is unconfigured or unreachable, the portal falls back to a pre-filled `mailto:` draft to `CONTACT_EMAIL`.

> **Do not rename EOI form fields without checking Supabase & Netlify Forms.** Submitted names are: `form-name`, `bot-field` (honeypot), `organization`, `org_type`, `contact_person`, `contact_role`, `email`, `phone`, `site_of_interest`, `theme_concept`, `custom_theme_name`, `scope[]`, `budget_range`, `adoption_tenure`, `message`, plus `application_reference`, `is_priority_theme`, and `document_url` appended at submit time.

---

## 4 · Local Development & Deployment

`parks_data.json` is loaded via `fetch()`, so serve the folder over HTTP rather than opening `index.html` directly as a `file://` URL:

```bash
python -m http.server 8000
# open http://127.0.0.1:8000
```

After changing `style.css`, `script.js`, `motion.js`, or `config.js`, bump the matching `?v=` revision string in `index.html`.

Deploy by pushing to GitHub (`main` branch on `https://github.com/fcragendaldh-star/Parks.git`) connected to Netlify, or dragging the folder to Netlify Drop. No build command is required.

---

## 5 · The Register (1,045 Sites)

| Metric | Value |
| --- | --- |
| **Total sites** | **1,045** municipal parks |
| **Total numeric green cover** | **509.9 acres** (≈ `2,063,508.9 m²`) |
| **Wards / Constituencies** | **76** wards · **7** constituencies |
| **Status: Available** | **319** (`MCL`: 297 · `Unattended`: 21 · `Under Construction`: 1) |
| **Status: PMC Managed** | **708** (Park Management Committee) |
| **Status: Adopted** | **18** (`FOC` — Free of Cost partners) |
| **Zones** | A: 71 · B: 219 · C: 50 · D: 705 |
| **Constituencies** | West: 497 · Atam Nagar: 196 · East: 127 · North: 74 · Sahnewal: 68 · Central: 62 · South: 21 |
| **Condition** | Good: 809 · Better: 10 · Average: 214 · Bad: 11 · Not Recorded: 1 |
| **Focal Point Industrial Belt** | **104** parks across wards 21, 25–28 (Ph. 1–3 W26: 34 · Ph. 4 & 4A W27–28: 13 · Ph. 5, 8 & 8 Res. W21: 32 · Ph. 6 & 7 W25: 25) |
| **Street View coverage flag** | **593** sites (`has_streetview: true`) |
| **Known data caveats** | `5` sites flagged `coords_valid: false` (`MCL_0364`, `MCL_0417`, `MCL_0528`, `MCL_0531`, `MCL_0962`); `1` raw non-numeric area (`MCL_0488`: `"2500U"`); `2` zero-area records; `1` missing address |

All headline statistics, dropdown counts, map layer counts, and impact meters are **computed live from `parks_data.json`** at runtime.

### Record Schema

```json
{
  "id": "MCL_0001",
  "sr_no": 1,
  "name": "Silver Kunj Colony Park Bahura",
  "address": "Silver Kunj colony",
  "zone": "A",
  "constituency": "North",
  "ward": 1,
  "area_sqm": 1339.0,
  "area_raw": null,
  "lat": 30.99438,
  "lng": 75.837541,
  "coords_valid": true,
  "maintained_by": "MCL",
  "agency": "MCL",
  "status": "Available",
  "condition": "Good",
  "has_streetview": false
}
```

### Regenerating `parks_data.json`

```bash
python tools/build_parks_data.py
```

Zero external dependencies (uses Python stdlib `zipfile` + `xml.etree.ElementTree`). Reads `Park_list_11-12-2026.xlsx`, normalizes constituencies (including `Atam Park` → `Atam Nagar`), agencies, and conditions, fixes missing-decimal longitudes, flags coordinates outside Ludhiana's bounding box (`coords_valid: false`), preserves non-numeric areas as `area_raw`, and carries over `has_streetview` from the previous `parks_data.json` within 50 m.

---

## 6 · Key Portal Features

- **4 registry views:** Cards, Split / Map, Full Map, and Data Table — with progressive rendering (48 records per batch + scroll auto-load).
- **Rich filtering:** Keyword search, adoption status radiogroup, **Focal Point Industrial Belt** priority chips & dropdown (Wards 21, 25–28), zone, constituency, ward, condition, and sorting.
- **Interactive Leaflet GIS:** Clustered markers with quick map-view filters (`All`, `MCL`, `PMC Managed`, `Unattended`, `Adopted (FOC)`, `Under Construction`) and pin color modes (**By Zone**, **By Management**, **By Condition**).
- **Fast-Track theme programme (`#themes`):** Six priority concepts (Butterfly & Bird Sanctuary, E-Waste & Recycled Eco-Park, Open-Air Reading Park, Urban Miyawaki Micro-Forest, Senior Sensory & Wellness, Children Eco-Science & Play) plus custom theme input in the EOI form.
- **Official Guidelines PDF:** `MCL_Park_Adoption_Guidelines_final.pdf` is linked inside the EOI form as both a **View** / **Download** callout box and a direct link in the Declaration checkbox.
- **EOI form & confirmation receipt:** Strict 10-digit Indian mobile validation, honeypot spam trap, optional PDF upload (`≤ 5 MB`), printable/copyable acknowledgment receipt with unique reference (`MCL/CSR/<year>/<site>-<suffix>`), and visible upload-failure warning if a PDF cannot be stored.
- **Scrutiny Committee wording:** Process step 3 and the mutual civic dividend card reflect the Scrutiny Committee / dedicated committee review workflow.
- **Image tooling:**
  ```bash
  python tools/optimize-images.py   # theme derivatives -> assets/park-themes/opt/
  python tools/build-hero.py        # hero backdrop -> assets/hero/
  ```

---

## 7 · Accessibility, Motion & Performance

- **WCAG 2.1 AA:** Contrast-validated tokens (`--line-field` ≥ 3:1 for input borders), color + dot + text status badges, `radiogroup` with roving tabindex and arrow-key navigation, modal Tab focus trap + Escape close + focus restoration, ≥ 44 px mobile touch targets, and inline SVG icons paired with text.
- **Compositor-only motion:** Respects `prefers-reduced-motion: reduce` (and live OS preference toggles) plus the `html.disable-fall` escape hatch. Includes hero staggered entrance, subtle scroll-hint bob, masthead scroll progress hairline, scroll reveals with eyebrow rule draw-in, stat count-ups, meter bar fills, hover zoom/arrow nudges, and smooth modal/toast enter & exit transitions.
- **Hero compositing guardrails:** No `backdrop-filter` in or above the hero, no negative `z-index` decorative layers, and `will-change` is applied only while hero parallax is active (`style.css` §07).
- **Security headers (`_headers`):** `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, restricted `Permissions-Policy`, and strict CSP. Because `X-Frame-Options: DENY` is enabled, PDFs open via new-tab/download links rather than `<iframe>`.

---

## 8 · Progress Snapshot & Remaining Pre-Launch Items

### Recently Completed
- Updated register to **1,045 parks** across 76 wards & 7 constituencies (`Atam Nagar` normalized) with agency labels, condition badges, and dedicated map layer/color views.
- Added **Focal Point Industrial Belt** priority filter (Wards 21, 25–28).
- Updated **Scrutiny Committee** / dedicated committee wording in the adoption roadmap and civic dividend section.
- Added `MCL_Park_Adoption_Guidelines_final.pdf` with **View / Download** banner and declaration link inside the EOI form.
- Added subtle civic animations (hero stagger, masthead scroll progress bar, eyebrow rule draw-in, hover arrow nudges, smooth modal/toast exits).
- Fixed PDF upload bucket mismatch: added `adoption-documents` Storage bucket SQL + policies (executed in Supabase), switched `script.js` to upload PDFs exclusively to `adoption-documents` with `application/pdf`, and added toast + receipt warnings on upload failure.

### Recommended Before Official Public Launch
- **Tighten `eoi_submissions` RLS:** Remove/replace the open `anon SELECT ... using (true)` policy in `supabase-schema.sql` so public visitors cannot read other applicants' submissions.
- **Review `admin.html` auth flow:** Currently hidden via `_redirects` (`404!`), lacks Supabase Auth login, does not render `document_url`, misses the `"On Hold"` status option, and loads older cache-busting tags (`style.css?v=4.6`, `config.js?v=5.6`).
- **Define `.btn--secondary` in `style.css`:** Used on the receipt *Close & Return to Portal* button, GIS popup *Dossier* button, and `admin.html` buttons.
- **Replace personal email:** Swap `commissionermcl@gmail.com` in `config.js` and `index.html` footer with an official municipal email mailbox when ready.
- **Fix ward search regex edge case** in `script.js` (`/(?:ward|w)\s*([0-9]{1,2})/` lacks `\b` and short-circuits with `return true`).
- **End-to-end live test:** Submit one test EOI with a small PDF on the deployed domain to confirm row + `document_url` creation in Supabase (then delete the test record/file).
- **Optional cleanup:** Use an absolute `og:image` URL (`https://parksldh.in/assets/logo.jpg`) for social previews, remove legacy `complaint-*` CSS / unused JS vars / `assets/themes/` / `_MCL_PARKS_DATA.xlsx`, and verify the 5 `coords_valid: false` parks + `MCL_0488` raw area with MCL staff.
