# RSE Price List

A fast, mobile-first price list for personal use, in Nishad red. Search across all brands, browse by brand
and product line, switch the whole list between **Customer, Retailer, Distributor and Premium Distributor** rates,
build and save quotes, send them on WhatsApp, see what changed in each new price sheet, and edit prices and
discounts from your phone.

No build step. Running it yourself needs only Node 18 or later (no `npm install`). On Netlify, the one dependency
(`@netlify/blobs`) is installed automatically.

```bash
ADMIN_PIN=482913 npm start   # http://127.0.0.1:3000 (choose your own PIN, 4+ characters)
npm run dev                  # local only: same, with PIN 1234 (never use 1234 on Netlify)
npm start                    # read-only: no price editing (quotes still save on the device)
PORT=8080 npm start          # different port
npm run export               # catalog -> prices-YYYY-MM-DD.csv, to edit in Excel
npm run import -- sheet.csv   # merge an edited or supplier sheet back in (add --dry-run to preview)
npm test                     # checks the catalog loads and prices resolve
```

## Show landing prices

Open **Settings → Manage → Show DLP prices** and enter the 10-digit code in the local
`.dlp-pin.txt` file. The app checks it online through `POST /api/dlp` independently of
`ADMIN_PIN`. Manage shows a searchable list of items with recorded costs. DLP and markup also appear on their catalog rows. Use
**Settings → Manage → Hide DLP prices** to lock immediately. Reloading or waiting 15 minutes also locks the view.

To rotate the code, run `node scripts/set-dlp-pin.js` and restart the local server.
Deploy the generated `server/dlp-verifier.js` for the hosted app. Keep the PIN file private.
The server limits incorrect guesses per IP within each running instance. An instance restart
resets that limit. Catalog backups and the server data file contain costs and must stay private.

## Deploy on Netlify

The repo is ready for Netlify: `netlify.toml` serves `public/` and runs the API as a Function
(`netlify/functions/api.mjs`). Data lives in **Netlify Blobs** (store `price-list`): the first request copies
`data/catalog.json` in, and from then on Blobs is the single source of truth. Later deploys leave it alone, unless
`dataRevision` in `catalog.json` goes up (see Rates below).

1. **Environment variables** (Project configuration → Environment variables):
   - `ADMIN_PIN`: your PIN, 4 or more characters. This is the only one you need, and only for editing in the app.
     Make it 10+ characters and not a date, and tick only the **Functions** and **Runtime** scopes: Netlify's secret
     scan fails the build when a short value shows up in library files.
   - `SESSION_SECRET` is optional on Netlify. If you leave it out, the app creates a random one once and keeps it in Blobs.
2. **Deploy** in one of these ways:
   - **Drag and drop:** drag the whole `price-list` folder (with `package.json` and `netlify.toml` in it) onto the
     project's Deploys page. Netlify installs `@netlify/blobs` and bundles the Function.
   - **Netlify CLI:** run `npx netlify-cli deploy --prod` in the folder.
   - **Git:** connect the repo, and every push deploys.
3. Check `https://<your-site>.netlify.app/api/health`. It should show `{"ok":true}`.

To change data after that, use the app: edits, Manage → Upload sheet. For a backup, use Manage → Download sheet,
or `GET /api/admin/backup.json` (catalog + quotes). Keep the site set to **Private** (Netlify site protection) so only
you can see prices.

## Screens

| Screen | URL | What it does |
|---|---|---|
| Home | `#/` | Search, brands, quick find and recent products added to quotes |
| Brand | `#/brand/nishad` | Product-line chips, search inside the brand, list grouped by category, "+" adds to the quote |
| Quotes | `#/quotes`, `#/quotes/saved` | Build a quote at any rate; save it, reopen it later, and see which prices changed since |
| Updates | `#/updates` | One view per price sheet: what went up, down or is new, with changes of 40%+ flagged to check |
| Manage | `#/manage`, `#/edit/<id>` | PIN unlock; edit price, MRP, visibility; rate discounts (defaults and per product line); download/upload the spreadsheet |

The bottom bar switches between Home, Compare and Quotes. Open the top-left menu for Settings, including Updates and Manage. The last prices are kept on the phone, so the
list opens instantly and still works offline.

## Editing prices (PIN) and saved quotes (no PIN)

- Set `ADMIN_PIN` when you start the server. Without it the site is read-only, and Manage tells you how to turn editing on.
- Unlocking with the PIN keeps the phone logged in for 30 days (`SESSION_DAYS`). Set `SESSION_SECRET` to any long
  random string so a server restart doesn't log you out.
- Five wrong PINs from the same network lock it for 15 minutes.
- Edits are saved to `catalog.json`. A changed price is added to the history with the date you pick, so the old
  price still shows as "was".
- Saved quotes need no PIN and no server: they are kept in the browser on each device (localStorage key
  `pl.savedQuotes.v1`), with line prices snapshotted at save time. They don't sync between devices, and clearing the
  browser's data deletes them. The `/api/quotes` endpoints still exist but the app no longer uses them.

## Project layout

```
data/
  catalog.json          <- THE SINGLE SOURCE OF TRUTH: products, prices and price history
  schema.sql            <- the same structure as SQL tables, for when you move to a DB
scripts/
  export-csv.js         <- catalog.json -> spreadsheet (CSV)
  import-csv.js         <- spreadsheet (CSV) -> merged into catalog.json
  smoke-test.js
  quotes.json           <- saved quotes (created on first save)
server/
  index.js              <- HTTP server: routes, static files, security headers
  config.js             <- env-based settings
  auth.js               <- PIN login, signed tokens, rate limit
  lib/                  <- csv parse/write, atomic file writes
  services/
    catalogService.js   <- current customer price, the other rates from the line discounts, price history
    adminService.js     <- edits + rate discounts
    sheetService.js     <- spreadsheet export, and import with preview (merge rules)
    quoteService.js     <- saved quotes (prices snapshotted from the catalog)
  repositories/
    ProductRepository.js / QuoteRepository.js   <- the interfaces the app depends on
    JsonProductRepository.js / JsonQuoteRepository.js  <- JSON files (default)
    SqlProductRepository.example.js             <- PostgreSQL version, ready to adapt
    index.js                                    <- picks repositories from DATA_SOURCE
public/                 <- the frontend (plain HTML/CSS + ES modules, no build step)
  js/main.js            <- router + app shell
  js/store.js           <- catalog cache, search, quote draft, session
  js/updates.js         <- works out price sheets from price history
  js/views/*.js         <- one file per screen
  images/               <- product photos
```

The request flow is **routes → service → repository → data**. Only the repository knows where the data lives.

## What's loaded

`data/catalog.json` holds 602 active products from your price sheets (latest sheet date shown):

| Brand | Sub-brand | Items | Current sheet |
|---|---|---|---|
| Nishad | Distribution Boards and MCB Box | 9 | 15 Dec 2026 |
| Nishad | MCB & Isolators | 16 | 15 Dec 2026 |
| Nishad | Metal Boxes | 12 | 15 Dec 2026 |
| Nishad | Platinum Modular (switches, sockets, PC PM range, accessories, regulators, 5 sheet lines) | 93 | 15 Dec 2026 |
| Nishad | Surface Boxes | 9 | 15 Dec 2026 |
| Nishad | Insulation Tape | 2 | 15 Dec 2026 |
| Nishad | Aluminium 2 Core Cable (100 yard) | 5 | 15 Dec 2026 |
| Nishad | Heat Shield Wire (90 m, formerly "Multistand Wire") | 7 | 15 Dec 2026 |
| Nishad | UltraGuard Wire, ZHFRLS (90 m, GST paid, coupon) | 8 | 15 Dec 2026 |
| Nishad | Busbar with Indicator (GST paid) | 6 | 15 Dec 2026 |
| Nishad | Changeover Switches / Clover (GST paid) | 7 | 15 Dec 2026 |
| Nishad | Main & Reversible Switches (GST paid) | 7 | 15 Dec 2026 |
| Indrason | FRLSH Wire (90 m) | 7 | 15 Dec 2026 |
| Indrason | Aluminium 2 Core Cable (100 yard) | 7 | 1 Jan 2026 |
| Trailite (Atlantic) | Trailite Wire (90 m, net rate, one price for every rate) | 5 | 15 Dec 2026 |
| Arkaylite | Arkaylite Wire (90 m, net rate, one price for every rate) | 4 | 15 Dec 2026 |
| Havells | Lifeline Wire (90 m, net rate, one price for every rate) | 5 | 15 Dec 2026 |
| Hi-Tech | Cable Nail Clips (price per packet incl. GST) | 15 | no date on sheet |
| Halonix | Lighting (lamps, battens, downlighters, flood, decorative, torches…) | 234 | Nov 2026 |
| Halonix | Non-Lighting (exhaust fans, heaters, irons, cords, bells…) | 64 | Nov 2026 |
| Halonix | Switchgear (Sûre / Sûre Plus MCB, isolator, RCCB, changeover, DB) | 80 | Nov 2026 |

**Halonix:** customer price = RDP (distributor recommended price, tax paid), as one flat price; MRP and pack qty
are filled in. Landing prices are stored in the private catalog and omitted from public product responses. To refresh next month,
take the RDP column from the new PDFs. Leave the DLP columns out of the sheet you upload: extra columns are stored in the catalog.

The 15 Dec 2026 Nishad import uses the import date because the CSV has no effective date. The 181 Nishad rows replace the previous Nishad list and its historical prices. The CSV Category supplies the product name and Product supplies the group. The app displays Code and retains unique internal SKUs for imports. Seven Indrason FRLSH wires from the same file are updated under Indrason. Other products are unchanged. The Code attribute stores the supplier code, which can be shared by variants. Use SKU as the unique key.

The import uses Customer Price as the customer amount and stores Dealer and Distributor as fixed Retailer and Distributor rates on the dated customer row. Premium currently matches Distributor. The GST-paid rate is a separate attribute. Earlier Indrason FRLSH history used the GST-paid list rate, so comparisons across the import reflect a change in pricing basis.

Fixed rates take precedence over discounts. A new customer price without fixed rates uses the usual discounts. Export shows the resolved rates. The standard CSV importer ignores partner columns, so use the JSON backup to preserve fixed rates when moving the catalog.

## Rates: Customer, Retailer, Distributor, Premium Distributor

Every price on screen follows the **Rate** dropdown (on the brand list, search results, wire comparison; quotes have
their own). The choice is remembered on the phone.

| rate | price |
|---|---|
| Customer | the sheet price (flat) |
| Retailer | customer × (1 − retailer %) |
| Distributor | customer × (1 − distributor %) |
| Premium Distributor | customer × (1 − premium %) |

For prices without fixed rates, discounts start at **5% / 10% / 12%** for every product line. Any product line can have its own value for any
rate; a line without its own value uses the default. Prices are rounded to the paisa.

**Change them in the app** (needs `ADMIN_PIN`): Manage → **Rate discounts**. Change the defaults, or pick a brand and
product line and set its own values (leave a box empty to use the default, or tap **Use defaults**). From a product's
Edit page, "Change the rate discounts for …" jumps straight to its line.

**Change them in the file** (no PIN needed): edit `data/catalog.json` on GitHub:
- defaults: `"tierDiscounts": { "retailer": 5, "distributor": 10, "premium": 12 }` at the top
- one line: that sub-brand's `"tierDiscounts": { "retailer": 7 }` (only the rates that differ)

then **add 1 to `"dataRevision"`** at the top and commit. On Netlify the live catalog is kept in Blobs, so a file change
only reaches the site when `dataRevision` goes up. That *replaces* the live catalog with the file, so anything changed
in the app since (prices, discounts, uploaded sheets) is lost. If you also edit in the app, download a backup first
(Manage → Download sheet) and pick one place to make changes. Saved quotes are kept either way.

Everything, including price history, lives in `catalog.json`. **Back it up**: it is your data.

## One source of truth

`data/catalog.json` is the only place products and prices are stored. The app reads and writes it through the
repository layer. A spreadsheet is only a way in and out, generated fresh each time, so the two can never drift apart.

**Bulk edit in Excel**
1. Manage → **Download sheet** (or `npm run export`). You get every product, hidden ones too, at today's prices.
2. Edit it in Excel. Change prices and dates, add rows for new products. The `retailer_price`, `distributor_price` and
   `premium_price` columns are there to read; they're worked out from the discounts, so the upload ignores them.
3. Save as **CSV UTF-8 (Comma delimited)**.
4. Manage → **Upload sheet** (or `npm run import -- file.csv`). You see what will change (new, updated, price changes, or
   errors with line numbers) and confirm before anything is saved.

**A new supplier price list**: put just that supplier's rows in a sheet with the same columns and upload it.
Rows are matched by `sku`. Matching products are updated, new SKUs are added, and products **not** in the sheet are
left alone. A column you leave out of the sheet is left alone too, so a sheet without `note` keeps your notes.
A column that is there but empty clears the value. To hide a product, set `active` to `no`.

### Columns

| column | required | notes |
|---|---|---|
| brand | yes | Nishad |
| sub_brand | yes | Platinum Modular |
| name | yes | 10A Flatino Switch |
| customer_price | yes | the price from the company sheet |
| sku | | stable code; keep it the same across updates so price history lines up |
| category | | group inside a sub-brand (shown as a section heading) |
| spec | | C series 10kA, 2*+2, Polycarbonate… |
| unit | | 1 pc, Packet of 100, Box of 30 pcs |
| mrp | | shown when filled |
| effective_from | | `2026-01-01` or `01/01/2026`; blank = today |
| image_url | | `/images/<file>` (put the file in `public/images/`) or a full URL |
| tags | | extra search words, separated by `;` |
| note | | shown on the product view |
| active | | `no` hides the product |
| retailer_price, distributor_price, premium_price | | in the download only; ignored on upload |
| *any other column* | | shown on the product view under its header, e.g. **Points**, **Pkt per Master Bag**, **Basic Price (ex-GST)** |

**Price history is kept.** A new `customer_price` with its `effective_from` date is added to the history only when
the amount changes. The app shows ▲/▼ and "was ₹…", and a future date shows as "upcoming" until that day.
Re-uploading an unchanged sheet changes nothing (`npm test` checks this round trip).

## Data format (`data/catalog.json`)

Each top-level array is one future database table:

```jsonc
{
  "schemaVersion": 3,
  "dataRevision": 2,              // add 1 to push a file change to the live site (see Rates)
  "currency": "INR",
  "updatedAt": "2026-12-11",
  "tierDiscounts": { "retailer": 5, "distributor": 10, "premium": 12 },
  "brands":    [{ "id": "nishad", "name": "Nishad", ... }],
  "subBrands": [{ "id": "nishad--metal-boxes", "brandId": "nishad", "name": "Metal Boxes", "tierDiscounts": {}, ... }],
  "products":  [{
    "id": "nsh-mb-fbp", "sku": "NSH-MB-FBP", "subBrandId": "nishad--metal-boxes",
    "category": "Metal Boxes", "name": "Fan Box Premium", "spec": "FB 8\" - 18/40 PC DLX",
    "unit": "1 pc", "mrp": null, "imageUrl": "/images/nishad-fan-box.jpg",
    "note": "Tata Steel, powder coated, 5 years bond. All prices GST paid",
    "tags": [], "attributes": { "Points": "1" },
    "active": true,
    "prices": [{ "tier": "customer", "amount": 148, "effectiveFrom": "2026-01-25" }]
  }]
}
```

`brands` → `brands`, `subBrands` → `sub_brands` (with `tierDiscounts` as a JSONB column), `products` → `products`
(with `attributes` as a JSONB column), each `products[].prices[]` row → `product_prices`, and `tierDiscounts` →
`tier_discounts`. See `data/schema.sql`.

## Moving to a database later

1. Create the tables from `data/schema.sql`.
2. Load `catalog.json` into them. It's one INSERT per array item, and the field names map directly.
   After that, the database is the single source of truth, and the spreadsheet import and export work against it unchanged.
3. `npm install pg`, then rename `SqlProductRepository.example.js` to `SqlProductRepository.js`.
4. Uncomment the `sql` case in `server/repositories/index.js`.
5. Run with `DATA_SOURCE=sql DATABASE_URL=postgres://…`.

Nothing in the routes, service or frontend changes. `schema.sql` also has `quotes` and `quote_lines` tables;
write a `SqlQuoteRepository` with the four methods in `QuoteRepository.js` the same way.

## API

| endpoint | returns |
|---|---|
| `GET /api/catalog` | brands, sub-brands, and all products with resolved prices (ETag-cached) |
| `GET /api/products?brandId=&subBrandId=&q=&limit=&offset=` | filtered, paged products |
| `GET /api/products/:id` | one product |
| `GET /api/health` | `{ "ok": true }` |
| `GET /api/session` | `{ editingEnabled, authenticated }` |
| `POST /api/login` | `{ pin }` → `{ token, expiresAt }` |

With `Authorization: Bearer <token>`:

| endpoint | does |
|---|---|
| `GET /api/admin/products` | all products, hidden ones too |
| `PATCH /api/admin/products/:id` | any of `customerPrice` (+ `effectiveFrom`), `mrp`, `active` |
| `PUT /api/admin/tier-discounts` | `{ discounts: { retailer, distributor, premium } }` sets the defaults; add `subBrandId` to set one line (`null` = use the default) |
| `GET /api/admin/prices.csv` | every product as a spreadsheet, built from the catalog |
| `POST /api/admin/import` | `{ csv, dryRun }`: preview (default) or merge a sheet. Problems come back as `{ ok: false, errors }` |
| `GET/POST /api/quotes`, `PUT/DELETE /api/quotes/:id` | saved quotes: `{ name, tier, items: [{ productId, qty }] }`, tier = `customer` / `retailer` / `distributor` / `premium` |

`/api/catalog` also returns `tiers` (the four rates, in order) and `meta.tierDiscounts` (the defaults).
Each product comes back with `price: { customer, retailer, distributor, premium }`, `previousPrice` (same keys),
`discounts` (the % used for this product's line), `history` (customer prices, newest first) and `priceUpdatedOn`.

## Settings (environment variables)

| var | default | |
|---|---|---|
| `PORT` | `3000` | |
| `HOST` | `127.0.0.1` | localhost only; set this to whatever your hosting platform documents |
| `DATA_SOURCE` | `json` | `sql` once you add the SQL repository |
| `CATALOG_PATH` | `data/catalog.json` | |
| `QUOTES_PATH` | `data/quotes.json` | |
| `ADMIN_PIN` | *(none)* | turns on price editing |
| `SESSION_SECRET` | *(random per start)* | keeps logins valid across restarts |
| `SESSION_DAYS` | `30` | how long an unlock lasts |

## Things to know before you deploy

- **Viewing prices needs no login.** The PIN protects editing and saved quotes only. Anyone with the URL can
  see every price at every rate, and the rate discounts. Keep anything you don't want seen out of the catalog,
  or put the site behind your host's access protection (basic auth, IP allow-list, or a private network).
- Serve it over **HTTPS** when it's online, so the PIN and token aren't sent in plain text.
- The app writes to `data/`, so deploy it somewhere with a persistent disk (not a read-only or
  throw-away filesystem), and back up `data/` now and then.
- The current quote and the last-loaded catalog are saved in your phone's browser.
- Use **Add to Home Screen** on your phone to get an app-like icon.
