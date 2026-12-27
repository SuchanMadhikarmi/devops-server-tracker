# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

DevOps Server Tracker: a server inventory web app (Express + vanilla JS) that stores its data in an Excel file or in existing SQL Server tables. This is the active version (12262026). The older 12242026 copy two folders up is kept only for reference; do not edit it.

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

There is no build step or linter. `npm test` runs the browser and API checks in `tests/` on Excel and on a SQL Server stand-in; `npm test -- --excel ui billing` runs only some (see the top of `tests/run.js`). To try a change by hand, run against a throwaway data folder so the real `data/` is never touched:

```sh
export DATA_DIR=/some/tmp/dir PORT=auto ADMIN_PASSWORD=scratch-pass-123
npm run demo && npm start       # the chosen port is printed at start-up
```

`ADMIN_PASSWORD` only applies when `users.json` does not exist yet. Without it, a one-time admin password is printed on first run. `PORT` overrides `config.json`. Other settings (`COOKIE_SECURE`, `TRUST_PROXY`, `ALLOWED_HOSTS`, `SESSION_HOURS`) are described in `README.md`.

## Architecture

**There are two separate apps with duplicated code:**
- Login version: `server.js` + `public/index.html` + `public/login.html`.
- Plain HTML version: `html-version/index.html` and `html-version/demo.html`. No server or login; data is in localStorage and Excel is handled in the browser by inlined SheetJS. The two files differ only in title/branding, storage key and the embedded `DEMO` data.

UI code is copied between `public/index.html` and both HTML files, so a UI change usually has to be made in all three. The HTML files are over 1 MB with inlined minified libraries (xlsx, Chart.js): search with `grep -n ... | cut -c1-200` rather than reading them whole.

**Storage**
- `schema.js` holds the column tables and `SHEETS`, plus `assemble()` (rows to servers) and `flatten()` (server to rows). Both storage types use it.
- `DATA_DIR/mssql.json` with `"enabled": true` switches from Excel to SQL Server (`mssql-store.js`). There is no fallback to Excel if the database is down, on purpose.
- SQL Server tables belong to the user: never create, alter or rebuild them. `save()` compares with the current rows inside a transaction and writes only what changed for one server. The browser sends `_was` (the record as it was loaded) so edits by two people are merged or refused. Read-only is the default.
- This code has only been tested against a stand-in for the driver, never a real SQL Server.

**Excel storage (`server.js`)**
- `DATA_DIR/servers.xlsx` has seven sheets: Servers, Upgrades, Client Apps, Capacity History, Backup Paths, Containers, Client Billing. The column tables `F`, `U`, `CA`, `HS`, `BP`, `CT`, `CB` in `schema.js` (`[key, header, width]`) are the schema. The last six sheets are joined to servers by `Server ID` and nested on each server as `upgrades`, `clientApps`, `history`, `backupPaths`, `containers`, `clientLog`.
- Every request re-reads the workbook, and every write rebuilds the whole file. Anything not in the column tables is silently lost on save.
- Columns are matched by header text, falling back to position. Renaming a header breaks existing users' files.
- Server data routes must go through the `h()` wrapper, which serialises file access via `lock()`. `write()` makes the daily backup and replaces the file atomically.

**Adding a server field** touches: `F` in `schema.js` (plus `NUM` or `LST` if numeric or a list), the form, `saveForm()` and `detail()` in `public/index.html`, the same UI code plus `F` and `fromWB()`/`toWB()` in both HTML files, and `templates/servers-template.xlsx`.

**Auth (`server.js`)**
- Users are in `DATA_DIR/users.json`, sessions are in memory (a restart signs everyone out), and actions are appended to `DATA_DIR/audit.log`.
- Guard routes with `need(...roles)`; roles are admin, editor and viewer. The frontend only hides controls by role.
- `mustChange` (forced password change) is enforced only by the frontend.
- Non-GET requests are rejected if the `Origin` hostname does not match the host (ports ignored).

**Frontend (`public/index.html`)**
- All servers are held in the global `S`. Code mutates `S`, then calls `save()` and `render()`. `save()` compares each server with the `synced` snapshots and sends a PUT or DELETE for each difference; `synced` is updated only when the server confirms, failed saves are retried (`later()`), and unsaved edits are carried over a forced sign-in (`toLogin()`, `restore()`); `pull()` reloads everything every 60 seconds unless a dialog is open. PUT sends the whole server record, so the last write wins.
- `saveForm()` generates the `upgrades` and `history` rows when specs or client counts change. The server does not.
- The script contains leftover earlier definitions of some functions. `save()` and `charts()` are each declared twice (in the HTML version `pull()` is too), and the later one wins. Edit the last definition.
- The Analytics tab is driven by lookup tables: `DIMS` (group-by), `MET` (metrics), `SP` (special filters behind the warning cards) and `AF` (active filter state), all rendered by `anaRender()`.
- Values put into HTML strings must go through `esc()`.
- Styling is in `public/app.css` (light and dark colour tokens at the top). Blue means data or selection; green, amber and red only mean status; main buttons are near-black. `public/ui.js` adds the Ctrl K jump menu, toasts (it watches `#mode`), drawer section tabs, menu closing and the remembered theme. Icons are inline Lucide SVGs, fonts come from `@fontsource` through `/fonts`. Chart colours are `PAL_LIGHT` / `PAL_DARK`, copied into `PAL` by theme.
- The "Needs attention" list, its filters and the notices in a server's details all come from the `ISSUES` array; add a new warning there. Capacity bars come from `meter`, `capCell` and `capMeters`.
- Clients: `clientLog` holds one record per stay (`added`, `removed`, `billing`, `billedFrom`, `billedTo`, `vat`), and `clients` holds only the names currently on the server. `saveForm()` derives `clients` from the log; keep them in step. `logOf()` fills in records for older data that has none. The form code is `clFs()`/`clSet()`, the details view `clDetail()`.
- The Billing page is `#billMain`, drawn by `billRender()`; a client's billing status comes from `billState()`. `billing` is `Yes`, `No`, `Free of cost` or the user's own text, normalised by `billing()` in `schema.js` and `bNorm()` in the page (keep the two the same). Only `Yes` counts as billed. Own statuses get the prefix `c:` in `billState()`; `bLab()` gives the label.
- `vat` (VAT/PAN number) belongs to the client: `vatSet()` writes it to that client's records on every server, `vatOf()` looks it up. On the Billing page `vatEdit()` edits it in the table, and `billRender()` waits while a number is being typed.
- Server cost is `costType`, `cost`, `currency` and `costCycle`; `costText()` formats it. `costType` is blank, `Free of cost`, `Billed` or the user's own text (`cNorm()` in the page, `costType()` in `schema.js`; keep the two the same).
- Paging: `pagerBar()` draws the control and `pageOf()` cuts the list, for Inventory (`PG`), Billing (`BPG`) and Clients per server (`CPS.pg`). Set the page back to 0 when a filter or sort changes.
- Inventory and Inactive servers share `#invMain`; the `OFF` flag picks the view and `isOff()` defines inactive (`OFFST`). Inventory totals, alerts and overview count working servers only.
- The plain HTML version does not yet have client billing or the Inactive view, and drops the Client Billing sheet on export.
- Docker containers: the form section is `ctFs()`/`ctRow()`, the details view is `ctDetail()`, and `portConflicts()` finds duplicate host ports (used in the details view and the `portdup` check in `SP`). In Excel, a container's clients are one cell joined with `; `. `$("#dlg").oninput` and `.onchange` are single assigned handlers, so extend them rather than reassigning.

## Deployment

`deploy/` holds the systemd unit, nginx config, backup script and `UBUNTU-SETUP.md`. In production the app is in `/opt/devops-server-tracker` and its data in `/var/lib/devops-tracker`, so replacing app files does not affect data. nginx should pass `Host $http_host`, and `COOKIE_SECURE=1` must only be set over HTTPS, otherwise sign-in loops back to the login page.
