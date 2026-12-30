# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

DevOps Server Tracker: a server inventory web app (Express + vanilla JS) that stores its data in an Excel file or in existing SQL Server tables. The GitHub repository is public, so never commit `data/`, passwords or real server details.

Read `HANDOVER.md` first: current state, decisions to keep and open points. Update it when a piece of work is finished.

## Commands

```sh
npm install
npm start                       # node server.js, http://localhost:3000
npm run demo                    # copy 15 example servers into the data folder
npm run template                # copy the empty template into the data folder
npm run demo -- --force         # replace existing data (a backup is kept first)
npm run check-mssql             # read-only check of the SQL Server settings, tables and columns
```

There is no build step or linter.

```sh
npm test                        # every suite on Excel, then on the SQL Server stand-in (a few minutes)
npm test -- billing             # one suite, on both storage types
npm test -- --excel ui billing  # chosen suites on one storage type (--excel or --sql)
npm test -- --keep ui           # keep the screenshots and logs
```

Tests need a Chromium browser: `npx playwright-core install chromium-headless-shell`, or set `CHROME` to its path. Each suite is a script in `tests/` that drives a temporary copy of the app with the demo data and prints `PASS` or `FAIL` lines. Add checks to the matching suite; a new suite must also be listed in `SHARED` in `tests/run.js` (or in `SQL_ONLY` and the `jobs` line below it).

To try a change by hand, run against a throwaway data folder so the real `data/` is never touched:

```sh
export DATA_DIR=/some/tmp/dir PORT=auto ADMIN_PASSWORD=scratch-pass-123
npm run demo && npm start       # the chosen port is printed at start-up
```

`ADMIN_PASSWORD` only applies when `users.json` does not exist yet. Without it, a one-time admin password is printed on first run. `PORT` overrides `config.json`. Other settings (`COOKIE_SECURE`, `TRUST_PROXY`, `ALLOWED_HOSTS`, `SESSION_HOURS`) are described in `README.md`.

## Architecture

**There are two separate apps with duplicated code:**
- Login version: `server.js` + `public/index.html` + `public/login.html`.
- Plain HTML version: `html-version/index.html` and `html-version/demo.html`. No server or login; data is in localStorage and Excel is handled in the browser by inlined SheetJS. The two files differ only in title/branding, storage key and the embedded `DEMO` data.

The plain HTML version has not been changed since `v1-original`: it has the old design and no client dates or billing, server cost, profit and loss, VAT numbers or Inactive servers view, and it drops the Client Billing sheet on export. New work has gone into the login version only. Change the HTML version when asked to, and then make the same edit in both files. They are over 1 MB with inlined minified libraries (xlsx, Chart.js): search with `grep -n ... | cut -c1-200` rather than reading them whole.

**Storage**
- `schema.js` holds the column tables and `SHEETS`, plus `assemble()` (rows to servers) and `flatten()` (server to rows). Both storage types use it.
- `DATA_DIR/mssql.json` with `"enabled": true` switches from Excel to SQL Server (`mssql-store.js`). There is no fallback to Excel if the database is down, on purpose.
- SQL Server tables belong to the user: never create, alter or rebuild them. `save()` compares with the current rows inside a transaction and writes only what changed for one server. Read-only is the default.
- In both storage types the browser sends `_was` (the record as it was loaded) and `merge()` in `schema.js` keeps other people's edits or refuses with 409. Records are compared through `canon()`, because the page's version can lack empty fields.
- This code has only been tested against a stand-in for the driver, never a real SQL Server.

**Excel storage (`server.js`)**
- `DATA_DIR/servers.xlsx` has seven sheets: Servers, Upgrades, Client Apps, Capacity History, Backup Paths, Containers, Client Billing. The column tables `F`, `U`, `CA`, `HS`, `BP`, `CT`, `CB` in `schema.js` (`[key, header, width]`) are the schema. The last six sheets are joined to servers by `Server ID` and nested on each server as `upgrades`, `clientApps`, `history`, `backupPaths`, `containers`, `clientLog`.
- Every request re-reads the workbook, and every write rebuilds the whole file. Anything not in the column tables is silently lost on save.
- Columns are matched by header text, falling back to position. Renaming a header breaks existing users' files.
- Server data routes must go through the `h()` wrapper, which serialises file access via `lock()`. `write()` makes the daily backup and replaces the file atomically.

**Adding a server field** touches: `F` in `schema.js` (plus `NUM` or `LST` if numeric or a list), the form, `saveForm()` and `detail()` in `public/index.html`, and `templates/servers-template.xlsx`. For SQL Server, a missing column only makes saving that field fail with a message, so list the new column in `README.md`; if it is a number or date, also add its header to `N` or `D` in `tests/fake-mssql/mssql.js`. If the HTML version should have it too: the same UI code plus `F` and `fromWB()`/`toWB()` in both files.

**Auth (`server.js`)**
- Users are in `DATA_DIR/users.json`, sessions are in memory (a restart signs everyone out), and actions are appended to `DATA_DIR/audit.log`.
- Roles are permission lists in `DATA_DIR/roles.json` (`ROLES0` holds the defaults, `PERMS` the permissions: see, export, add, edit, delete, money, rates, audit). Guard routes with `allow('permission')`; `need('admin')` is only for users, roles and the logo, and `need()` for any signed-in user. `canOf('admin')` is always everything. A new permission goes in `PERMS`, `PERML` in the page and, if it hides something, `app.css`.
- Without `see`, amounts must never leave the server: `hideMoney()` strips them from servers and the export, `/api/finance` returns the empty default, and the activity log leaves out the changes. A new route that returns money needs the same.
- PUT of a server: `money` without `edit` goes through `financeEdit()` (applies only `FIN` and `FINLOG` fields), `edit` without `money` through `detailEdit()` (keeps the stored amounts with each client record, refuses changed ones), both permissions through `merge()`. A new money field must be added to `FIN` or `FINLOG`, `NOMONEY` and `hideMoney()`.
- In the page, `can('permission')` reads `ME.can`; `whoami()` also writes it to `body[data-can]`, which the rules in `app.css` use to hide controls (class `msee` = only with `see`). `form()` opens `finForm()` for money-only roles (`FINF` is then true).
- Email (`mail.js`, settings in `DATA_DIR/mail.json`, no file = off): `via` is `api` (Zoho CPaaS, formerly ZeptoMail; the key is only sent to the hosts in `API`, and tracking stays off so links are not rewritten) or `smtp` (a mailbox); `sendLink()` emails an invitation or reset link, `notice()` tells about a changed password, `setPw()` is the one place that sets a user's own new password and ends the other sessions. `users.json` holds only the hash of a link (`link: {hash, exp}`), `email` and `invited`. Links use the address from the settings, never the request's `Host`. `/api/forgot` must answer the same whether or not the account exists. The key and mailbox password never go to the page, and the password is only kept while the server and mailbox stay the same.
- `nodemailer` is loaded only when an email is sent, for `smtp`, because it needs Node 20 and the app supports 18. In the tests `tests/fake-mail.js` replaces it and Zoho's API, and writes the emails to `mail.log`.
- `mustChange` (forced password change) is enforced only by the frontend.
- Non-GET requests are rejected if the `Origin` hostname does not match the host (ports ignored).

**Frontend (`public/index.html`)**
- All servers are held in the global `S`. Code mutates `S`, then calls `save()` and `render()`. `save()` compares each server with the `synced` snapshots and sends a PUT or DELETE for each difference; `synced` is updated only when the server confirms, failed saves are retried (`later()`), and unsaved edits are carried over a forced sign-in (`toLogin()`, `restore()`); `pull()` reloads everything every 60 seconds unless a dialog is open. PUT sends the whole server record plus `_was` (see Storage).
- `saveForm()` generates the `upgrades` and `history` rows when specs or client counts change. The server does not.
- The script contains leftover earlier definitions of some functions. `save()` and `charts()` are each declared twice (in the HTML version `save()` three times and `pull()` twice), and the last one wins. Edit the last definition.
- The Analytics tab is driven by lookup tables: `DIMS` (group-by), `MET` (metrics), `SP` (special filters behind the warning cards) and `AF` (active filter state), all rendered by `anaRender()`.
- Values put into HTML strings must go through `esc()`.
- Styling is in `public/app.css` (light and dark colour tokens at the top). Blue means data or selection; green, amber and red only mean status; main buttons are near-black. `public/ui.js` adds the Ctrl K jump menu, toasts (it watches `#mode`), drawer section tabs, menu closing and the remembered theme. Icons are inline Lucide SVGs, fonts come from `@fontsource` through `/fonts`. Chart colours are `PAL_LIGHT` / `PAL_DARK`, copied into `PAL` by theme.
- The "Needs attention" list, its filters and the notices in a server's details all come from the `ISSUES` array; add a new warning there. Capacity bars come from `meter`, `capCell` and `capMeters`.
- Long lists in a form (`#clt`, `#ca`, `#bk`): every row stays in the DOM because saving reads them all; `lpDraw(id, row)` shows one page and brings `row` into view, `LP` holds page, search and filter. Call it after adding or removing rows. Client rows are one line (`.cs`) until opened (`tr.open`, `.ce`); without `money`, `clOne()` returns the untouched amounts from `data-rec`.
- Applications in the form (`#ca`) are grouped by client: every `.ca` row keeps its own client value for saving, but only the first visible row of a client shows the box (`data-g` is the client, `.sub` the rows under it, `.own` a row being moved). `caGroup()` sorts the rows and `grpMark()` marks them, also in the details (`capp()`). Rows move only after the mouse is released (`caPlace()`), or the click misses.
- Clients: `clientLog` holds one record per stay (`added`, `removed`, `billing`, `billedFrom`, `billedTo`, `vat`, `price`, `currency`, `cycle`, `cid`, `ctype`, `company`), and `clients` holds only the names currently on the server. `saveForm()` derives `clients` from the log; keep them in step. `logOf()` fills in records for older data that has none. A name changed in the form stays in the box until saving (`data-c` keeps the old one, `clTo()` gives the new one, `clNameBad()` checks it); `clRename()` then changes it on every server, or only in this form for a client that is not saved yet. The form code is `clFs()`/`clSet()`, the details view `clDetail()`.
- The Billing page is `#billMain`, drawn by `billRender()`; a client's billing status comes from `billState()`. `billing` is `Yes`, `No`, `Free of cost` or the user's own text, normalised by `billing()` in `schema.js` and `bNorm()` in the page (keep the two the same). Only `Yes` counts as billed. Own statuses get the prefix `c:` in `billState()`; `bLab()` gives the label.
- `vat` (VAT/PAN number), `cid` (client ID), `ctype` (client type) and `company` (client's company name) belong to the client: `recSet(field, ...)` writes them to that client's records on every server, `vatOf()`, `cidOf()`, `ctOf()` and `coOf()` look them up. `vat` counts as money (`FINLOG`), `cid` and `ctype` as details (need `edit`); `company` is neither secret nor money, so both `edit` and `money` may change it (`FINSET`). The application type `atype` belongs to one `clientApps` row; `typeTidy()` keeps one spelling of each type. On the Billing page `vatEdit()` edits the VAT number and the company name in the table (`EDC`), and `billRender()` waits while one is being typed.
- Server cost is `costType`, `cost`, `currency` and `costCycle`; `costText()` formats it and `costFs()`/`costInit()`/`readCost()` are its form. `costType` is blank, `Free of cost`, `Billed` or the user's own text (`cNorm()` in the page, `costType()` in `schema.js`; keep the two the same).
- Analytics > Billing is `billPane()`: `abRows()` builds one row per record, `bfMatch()` applies its own filters (`BLF`) on top of `AF`, and the figures, charts and list all use that result. `billBars()` makes the chart taller for each bar instead of cutting the list; do not bring back a top-N limit. `abDraw()` redraws only the list, for paging and sorting.
- Money: `finOf()` works out one server's cost, income and profit per month and is used everywhere (form, details, `#plMain`, Inventory column, `ISSUES`); do not calculate profit elsewhere. Missing costs or exchange rates give the state `open` (Incomplete), never a profit. `finBase()` converts to the base currency or returns null. Rates are in `DATA_DIR/finance.json` (`/api/finance`, `FX`). `spareOf()` gives the spare share and its saving. Client amounts are `price`, `currency` and `cycle` on `clientLog` records.
- Server costs is `#ucMain` (`ucRender()`, state `UCS`). Prices per spec are `FX.unit` (`{currency, per: [{provider, core, ram, disk}], srv: [{id, core, ram, disk}]}`, provider `''` = all others, null = no price) in `finance.json`; `unitOf()` picks server, then provider, then all; `specCost()` is the only place that prices specs, `paidOf()` gives what is paid per month. PUT `/api/finance` takes `{base, rates}`, `{unit}` or `{server}` and keeps the rest. A price box saves its provider's whole row, so changes and reloads of `FX` go through `fxNext()`, one at a time.
- Anything people can add to a list must also be removable: `OPTK` holds the lists of the "Providers and other lists" dialog (`#opt`, a second dialog so an open form stays; `optGo()` changes the servers, `optForm()` updates the form underneath). Removed providers are in `hidden` in `finance.json` (PUT `/api/provider`, which also moves their prices).
- Apps and backups is `#appMain` (`apRender()`, tables in `APK`). `copyBtn()` copies text and `rowQ()` adds a search box to a long list.
- Paging: `pagerBar()` draws the control and `pageOf()` cuts the list, for Inventory (`PG`), Billing (`BPG`), Analytics > Billing (`ABP`), Profit and loss (`PLS.pg`), Apps and backups (`APS.pg`), Server costs (`UCS.pg`) and Clients per server (`CPS.pg`, 15 servers or 10 clients). Set the page back to 0 when a filter or sort changes.
- Inventory and Inactive servers share `#invMain`; the `OFF` flag picks the view and `isOff()` defines inactive (`OFFST`). Inventory totals, alerts and overview count working servers only.
- Docker containers: the form section is `ctFs()`/`ctRow()`, the details view is `ctDetail()`, and `portConflicts()` finds duplicate host ports (used in the details view and the `portdup` check in `SP`). In Excel, a container's clients are one cell joined with `; `. `$("#dlg").oninput` and `.onchange` are single assigned handlers, so extend them rather than reassigning.

## Deployment

`deploy/` holds the systemd unit, nginx config, backup script and `UBUNTU-SETUP.md`. In production the app is in `/opt/devops-server-tracker` and its data in `/var/lib/devops-tracker`, so replacing app files does not affect data. nginx should pass `Host $http_host`, and `COOKIE_SECURE=1` must only be set over HTTPS, otherwise sign-in loops back to the login page.
