# DevOps Server Tracker (Excel or SQL Server, with login)

Server data is stored in an Excel file, `data/servers.xlsx`, unless you connect it to SQL Server (see below).
A copy is made to `data/backups/` once a day. Users are kept in `data/users.json` (passwords are hashed, never stored in plain text).
Every login, password change, user change and server change is written to `data/audit.log` (view it in the app under "Activity log").

## Run
1. Install Node.js 18 or newer.
2. `npm install`
3. `npm start`, then open http://SERVER-IP:3000
4. First run only: the console prints a one-time password for the user **admin**. Sign in and you are asked to change it.
   (Or set your own with `ADMIN_PASSWORD=... npm start` on the very first start.)

## Roles
- **admin**: everything, including adding users, resetting passwords, disabling users and the activity log
- **editor**: add, edit and delete servers, import, export
- **viewer**: read only (can view, filter, see charts, export)

Create users in the app: click your name at the bottom of the sidebar, then Manage users. New users get a temporary password and must change it at first sign in.

## Security built in
- Passwords hashed with scrypt; 10 character minimum
- Sign-in lockout for 15 minutes after 5 wrong attempts
- HttpOnly, SameSite=Strict session cookie; sessions end after 8 hours (SESSION_HOURS)
- Role is checked on the server for every request, so hiding buttons is not the only protection
- Disabling a user or changing their role takes effect immediately

## Settings (environment variables)
- Port: edit `config.json` (`{ "port": 8080 }`), or set `PORT`. Any number 1 to 65535, or `"auto"` / `PORT=auto` to let the system pick any free port (the address is printed at start-up). `PORT` beats config.json.
- `DATA_DIR` (./data), `SESSION_HOURS` (8)
- `COOKIE_SECURE=1` when served over HTTPS (recommended)
- `TRUST_PROXY=1` when behind nginx or another reverse proxy
- `ADMIN_PASSWORD` initial admin password (first start only)

## Important
- Put it behind HTTPS (nginx, Caddy or IIS) before exposing it beyond your office network. Without HTTPS, passwords travel unencrypted.
- Sessions are kept in memory, so everyone is signed out when the server restarts.
- Do not keep servers.xlsx open in Excel while using the app (Windows locks it). Back up the whole `data` folder.
- Run it as a service with pm2 or systemd so it restarts automatically.
- Lost the only admin password? Stop the app, delete `data/users.json`, start again and a new one-time admin password is printed. Servers and activity log are untouched.

## Logo
Admins: click your name at the bottom of the sidebar, then **Change logo** (PNG, JPG, WEBP or SVG, up to 500 KB). It appears in the sidebar and on the sign-in page for everyone. **Reset logo** brings back the default. The image is stored in `data/logo.json`.
(In the plain HTML files, put a file named `logo.png` next to the page to show your logo to everyone, or use Change logo to set it for your own browser only.)

## What is in this folder
- `server.js`, `config.json`, `public/`: the app (login version)
- `start.bat`, `start.sh`, `START-HERE.txt`: easy start and first-run guide
- `templates/servers-template.xlsx`: empty Excel template with dropdowns and an Instructions sheet
- `demo-data/servers-demo.xlsx`: 15 example servers (11 client application links, upgrade history)
- `tools/setup-data.js`: loads the template or the demo into the data folder
- `deploy/`: Ubuntu service file, nginx config, nightly backup script and step-by-step `UBUNTU-SETUP.md`
- `html-version/`: the plain HTML app (no login) with sample data

## Choose your starting data
- Empty: just start the app.
- Demo: `npm run demo` (copies the 15 example servers into the data folder; run before the first start or add `-- --force` to replace)
- Your own list: fill `templates/servers-template.xlsx`, then `npm run template` copies it into the data folder, or copy your finished file to `data/servers.xlsx`. The app reads the file on every request, so no restart is needed. Column headings must stay as in the template (their order does not matter).

## Sign-in fails behind a proxy or custom port
- The sign-in check compares the website name only and ignores the port, so `your.domain:336` works even if nginx drops the port. If you still see "Blocked: ... does not match", the website name differs from the one the server receives: set `ALLOWED_HOSTS=your.domain` (and `TRUST_PROXY=1`), or use `proxy_set_header Host $http_host;` in nginx.
- Sign-in seems to work, then returns to the login page: remove `COOKIE_SECURE=1` unless you use https://.

## Same fields for dedicated and shared servers
"Server type" (Dedicated or Shared) is only a label. Every server has the same fields:
- **Clients on this server** (pick or add names), **Number of clients** (e.g. 100), **How the clients are hosted** (Docker containers, Virtual machines, cPanel / Plesk, Kubernetes, Direct install, Bare metal, Other) and **Client application links**.
- **Actual capacity vs specs added:** actual CPU cores / RAM / storage the server really has (e.g. 52 cores, 104 GB, 1300 GB) next to what you have added so far (e.g. 24 cores, 72 GB, 300 GB, entered under System).
The app shows "24 of 52 cores, 46%" in the table, a Capacity table and growth history in the server details, totals of capacity not yet added on the dashboard, alerts at 90% or more added (or more than the capacity), and charts on the Analytics tab (actual vs added for CPU, RAM and storage, % added, clients per server, and growth of specs and clients over time).
Each change to specs or client count adds a dated row to the history (Excel sheet "Capacity History"). Use "Upgrade date" and "Upgrade reason" in the edit form to record when and why.

## Backup paths per client (dedicated and shared servers)
In the add/edit form, the section **Backup paths per client** records where each client's backup is stored:
- **Client** (leave empty for a backup of the whole server), **Backup path or location** (e.g. `/backup/acme`, `s3://bucket/acme`, `\\nas02\share\acme`), **Type** (Local disk, NAS / network share, Cloud storage, Remote server, Offline / tape, Other) and **Frequency** (Daily, Weekly, Monthly, Real-time, Manual).
- **Add a row for each client** creates a blank row for every client listed on the server, so none is forgotten.
- The server details show the backup table, and a warning "No backup path yet" naming clients that have none.
- Excel sheet **Backup Paths**: Server ID, Server Name, Client, Backup Path, Storage Type, Frequency. Optional table column **Backup paths** (View menu) shows the count; search also finds paths.

## Analytics (built for 300+ servers)
The Analytics tab has five sub-tabs and one filter bar that applies to everything on the page:
- **Filters:** Provider, Environment, Type, Status, Operating system, Owner, Location (each a multi-select), client name, created date range and "Include decommissioned". Active filters show as chips you can remove, with **Clear all**.
- **Summary cards** follow the filters: servers, cores, RAM, storage, clients, cores vs capacity, over 90% added, OS end of life (90 days), no backup path, removal due (90 days). Click a warning card to list those servers.
- **Overview:** four charts with "Group by" (provider, environment, type, status, OS, owner, location, hosting model) and "Show" (servers, cores, RAM, storage, clients). Click a bar or slice to filter.
- **Capacity:** actual capacity vs added, grouped; a fullness histogram (0-25% ... over capacity, or no capacity entered); a ranked list (highest % added, most spare, most clients...) with search and "Show all".
- **Clients and backups:** clients by group, hosting models, backup coverage, backup storage types, and a table of servers with no backup path or clients missing one.
- **Lifecycle and risk:** OS end of life buckets, data-quality checks (no IP, no owner, no OS date, provider not set, no capacity, no backup path), tables of OS end of life and removal dates.
- **Trends:** fleet growth, specs added over time vs actual capacity, and one server over time.
- **Open in Inventory** shows exactly the filtered servers (with a banner and a "Show all servers" button). **Export** saves the filtered servers (Excel in the plain HTML version, CSV in the login version). **Print report** prints the current view. Each chart has a **PNG** button.
- **Inventory** and **Billing** show 25 rows per page with Previous and Next (or 50, 100, 200 or All). **Clients per server** shows 25 at a time. CSV exports always contain every row. Inventory also has Provider and Owner filters.

## Docker containers (which clients are on which container and port)
In the add/edit form, open **Docker containers** (it opens by itself when "How the clients are hosted" is Docker containers or Kubernetes):
- One entry per container: **name**, **image or service** (e.g. mssql), **ports** as host:container (e.g. `14331:1433`, several separated by commas) and **clients on it** (separate with `;`, or pick from "Add a client").
- **Duplicate last (next port)** copies the last container and increases its number and host port by one. **Add several at once** accepts one line per container: `name | image | ports | client1; client2`.
- The server details show a table **By container** and **By client** (which container and port each client uses), with search, a warning if two containers use the same host port, and clients not yet on any container.
- Inventory search finds a port, container or client. Optional table column **Containers**. Analytics shows containers by image, servers with most containers, and data-quality checks.
- Excel sheet **Containers**: Server ID, Server Name, Container, Image / Service, Ports, Clients.

## Server cost
In the add/edit form, **Server cost** is **Not set**, **Free of cost**, **Billed** or your own wording with **+ Add your own**. Billed asks for a price, a currency and how it is charged (monthly, yearly or one time); with your own wording the price is optional. Typing only a number as your own cost makes it the price. The cost is shown in the server details, in the CSV and Excel exports, and as an optional **Cost** column in Inventory (View menu).

Excel sheet **Servers**, last four columns: Cost Type, Price, Currency, Billing Cycle. Existing Excel files get them at the next save.

## Clients on a server: dates and billing
- In the add/edit form, pick clients from the **Clients on this server** drop-down, or type new names and press **Add**.
- Each client has **Added on**, **Removed on**, **Billing** (**Billed**, **Not billed**, **Free of cost**, or your own wording with **+ Add your own**), **Billing start** and **Billing end**. Each record holds one billing period. Unticking a client sets Removed on to today and keeps the record. The button at the end of a row deletes the record.
- **VAT/PAN number** is typed under the client's name in the form, or in its column on the Billing page (press Enter to save, Escape to cancel). It belongs to the client, so a change is saved on every server that client is on. Any text up to 40 characters is accepted; the number is not checked.
- Clients that were there before this feature have empty dates until you fill them in.
- Excel sheet **Client Billing**: Server ID, Server Name, Client, Added On, Removed On, Billing (Yes, No, Free of cost or your own wording), Billed From, Billed To, VAT/PAN Number.

## Hosting providers
Pick **+ Add new provider** in the Hosting provider list to type your own. It stays in the list while a server uses it.

## Use SQL Server instead of Excel
The app can work directly on existing SQL Server tables that have the same layout as the Excel file: Servers, Upgrades, Client Apps, Capacity History, Backup Paths, Client Billing and Containers. Only Servers is required.

1. Copy `templates/mssql.example.json` to `data/mssql.json` (or into `DATA_DIR`) and fill in the server, database, user and password. On Linux, run `chmod 600` on it. This must be a SQL Server login; signing in with your Windows account is not supported. Give it read access only to begin with.
2. Run `npm run check-mssql`. It only reads, and lists the tables and columns it matched, what is missing, and values the app does not recognise.
3. When that looks right, set `"enabled": true` and restart the app. To go back to Excel, set it to `false` and restart.
4. The app starts read-only. To add, edit and delete from the app, set `"readOnly": false` and give the login permission to select, insert, update and delete. **Back up the database first.**

- Names are matched without regard to capitals, spaces or underscores (`Client Apps`, `client_apps` and `ClientApps` are the same). For other names use `"tables": { "Servers": "tbl_hosts" }` and `"columns": { "Servers": { "Hostname": "FQDN" } }`, with the Excel names on the left.
- Named instance: `"server": "HOST\\SQLEXPRESS"`. Internal server with its own certificate: `"trustServerCertificate": true`.
- The password can come from the `MSSQL_PASSWORD` environment variable instead of the file.
- Server cost needs four more columns in the Servers table: Cost Type (text), Price (decimal), Currency (text) and Billing Cycle (text). Without them everything else works, but saving a cost is refused with a message. The Client Billing table needs a VAT/PAN Number column (text) in the same way. Free of cost and your own client billing wording need Billing to be a text column, not a yes/no (bit) column.
- The app never creates, changes or drops tables. A save only touches that server's rows, and is undone completely if any part fails.
- Rows in the related tables are replaced when they are edited, so if such a table has extra columns the app does not know, that edit is refused rather than losing data.
- Nothing is copied between Excel and SQL Server. The daily Excel backup and JSON import apply to Excel only, so back up the database yourself. Users and the activity log stay in the `data` folder.

## Billing page
**Billing** in the sidebar lists every server and client record (including servers with no clients, and names found on containers, app links or backup paths that are **Not set up** in the client list), with status buttons, search, filters (including shared or dedicated servers), sorting and CSV export. VAT/PAN numbers can be searched, and edited in the table for clients in a server's client list. **Ending soon** means the billing end date is within 30 days.

**Analytics > Billing** shows billing status, clients by server and provider, end dates by month and what has ended or ends within 30 days. It follows the Analytics filters.

## Inactive servers
Servers with status **Not working** or **Decommissioned** are listed under **Inactive servers**, not in Inventory.

The plain HTML version (`html-version/`) does not have these two features yet. Saving or exporting there drops the Client Billing sheet.
