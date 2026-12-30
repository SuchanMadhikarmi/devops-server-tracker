# DevOps Server Tracker (Excel or SQL Server, with login)

Server data is stored in an Excel file, `data/servers.xlsx`, unless you connect it to SQL Server (see below).
A copy is made to `data/backups/` once a day. Users are kept in `data/users.json` (passwords are hashed, never stored in plain text).
Every login, password change, user change and server change is written to `data/audit.log` (view it in the app under "Activity log").

## Run
1. Install Node.js 20 or newer (18 works too, but then email needs the API key).
2. `npm install`
3. `npm start`, then open http://SERVER-IP:3000
4. First run only: the console prints a one-time password for the user **admin**. Sign in and you are asked to change it.
   (Or set your own with `ADMIN_PASSWORD=... npm start` on the very first start.)

## Roles
An admin decides what each role may do: click your name at the bottom of the sidebar, then **Roles and permissions**. A change works within a minute for everyone with that role, without signing in again. To start with:

| May | Admin | Editor | Finance | Viewer |
|---|---|---|---|---|
| See costs, billing and profit | yes | yes | yes | yes |
| Download data (Excel, CSV, JSON) | yes | yes | yes | yes |
| Add, edit and delete servers | yes | yes | no | no |
| Change costs and billing (server costs, client amounts, billing, VAT/PAN numbers) | yes | yes | yes | no |
| Change prices per spec and exchange rates | yes | no | yes | no |
| See the activity log | yes | no | no | no |

- **Your own roles:** type a name under **Add a role** and tick what it may do. A role that is in use cannot be deleted; give its users another role first. Admin, Editor, Finance and Viewer always stay, but every box of Editor, Finance and Viewer can be changed.
- Changing costs or prices needs seeing them: ticking one of those also ticks **See costs, billing and profit**, and unticking that also unticks them.
- **Admin** always has every permission, and only admins manage users, roles and the logo.
- A role that may not see costs gets no amounts at all: they are left out of what the app sends, the Excel download and the activity log. It can still edit servers if you allow that; the amounts it cannot see are kept.
- Importing a JSON file needs all of add, edit, delete and change costs.
- Permissions are checked by the app itself for every request, not only hidden in the page. They are stored in `data/roles.json`.

Create users in the app: click your name at the bottom of the sidebar, then Manage users. New users get a temporary password and must change it at first sign in, or an emailed invitation to choose their own.

## Email (Zoho)
Admins: click your name at the bottom of the sidebar, then **Email settings**. Without these settings everything else works and no email is sent. There are two ways to send:

**Zoho API key** (Zoho CPaaS, formerly ZeptoMail)
1. In Zoho CPaaS, add your domain and publish the DKIM and CNAME records it shows. Wait until the domain is verified.
2. Create an Agent, link it to the domain and copy its Send Mail Token. That is the API key.
3. In the app, choose the region of your Zoho account and fill in the key and a sender address on that domain.

**Zoho mailbox**
1. Choose a mailbox to send from, for example `noreply@yourcompany.com`. If it uses two-step sign-in, create an app-specific password for it in the Zoho account settings.
2. In the app, choose the Zoho region, port 465 (or 587), and fill in the mailbox and its password.

For both, **Address of this app** is what people type to open it; the links in the emails start with it. **Save**, then **Send test**. After that, fill in the email address of each user under **Manage users**.

What it does:
- **Forgot password?** on the sign-in page emails a link that works once, for 30 minutes, at most 3 times an hour per account. The page never tells whether an account exists.
- **Email an invitation** when adding a user: a link that works for 3 days, so nobody has to pass on a temporary password. **Send invitation again** and **Email reset link** are in the list of users.
- A notice goes out when a password is changed. Resetting it through a link also ends every open session of that user.

Good to know:
- The API key needs outgoing https (port 443). A mailbox needs Node.js 20 or newer and an outgoing connection on port 465 or 587. Email is only sent over an encrypted connection.
- Links in the emails are not tracked by Zoho.
- The settings are in `data/mail.json`, with the API key or mailbox password as plain text because the app has to use it. Only the account that runs the app can read the file, but backups of the data folder contain it too, so keep those private. **Turn off email** deletes it.
- **Other** as the mail server works for any provider that offers port 465 or 587.
- Never put the key or password in GitHub, a chat or an email. If that happened, make a new one in Zoho, fill it in here and delete the old one.

## Security built in
- Passwords hashed with scrypt; 10 character minimum
- Sign-in lockout for 15 minutes after 5 wrong attempts
- HttpOnly, SameSite=Strict session cookie; sessions end after 8 hours (SESSION_HOURS)
- Permissions are checked on the server for every request, so hiding buttons is not the only protection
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
- `server.js`, `mail.js`, `config.json`, `public/`: the app (login version)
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
- **Inventory** and **Billing** show 25 rows per page with Previous and Next (or 50, 100, 200 or All). **Clients per server** in the Fleet overview shows 15 servers at a time in columns, with a search that also finds a server by one of its clients; click a server to see its clients, 10 at a time. CSV exports always contain every row. Inventory also has Provider and Owner filters.

## Apps and backups page
**Apps and backups** in the sidebar lists every client application and backup path on all working servers, and the clients that have no backup path. Search by client, application, address, path or server; sort by any column with **Sort by** or by clicking the column header, in either direction; open or copy an address or path; export to CSV. Filter by server, **application type** and **client type** (**No type set** lists what still needs one). For backup paths, the application type is that of the client's applications on the same server. In the edit form, applications and backup paths show 8 at a time with their own search, and **Add** opens a new row ready to type in.

## Docker containers (which clients are on which container and port)
In the add/edit form, open **Docker containers** (it opens by itself when "How the clients are hosted" is Docker containers or Kubernetes):
- One entry per container: **name**, **image or service** (e.g. mssql), **ports** as host:container (e.g. `14331:1433`, several separated by commas) and **clients on it** (separate with `;`, or pick from "Add a client").
- **Duplicate last (next port)** copies the last container and increases its number and host port by one. **Add several at once** accepts one line per container: `name | image | ports | client1; client2`.
- The server details show a table **By container** and **By client** (which container and port each client uses), with search, a warning if two containers use the same host port, and clients not yet on any container.
- Inventory search finds a port, container or client. Optional table column **Containers**. Analytics shows containers by image, servers with most containers, and data-quality checks.
- Excel sheet **Containers**: Server ID, Server Name, Container, Image / Service, Ports, Clients.

## Server cost
In the add/edit form, **Server cost** is **Not set**, **Free of cost**, **Billed** or your own wording with **+ Add your own**. Billed asks for a price, a currency and how it is charged (monthly, yearly or one time); with your own wording the price is optional. Typing only a number as your own cost makes it the price. The cost is shown in the server details, in the CSV and Excel exports, and as an optional **Cost** column in Inventory (View menu).

## Server costs page
**Server costs** in the sidebar shows what each server should cost from its specs, next to what you really pay, per month.
- **Price per spec** (admin and finance): type the price of one core, one GB of RAM and one GB of storage per month in the boxes at the top. They count for all providers. Choose a provider in the filter, or open **Prices per provider**, to give a provider its own prices. One server can have its own prices too, under **Edit cost** or in the edit form. The currency is set under Prices per provider. Stored in `data/finance.json`.
- The table shows the cost of the cores, RAM and storage of each server, the total, what you pay and the difference. It can be searched, filtered by provider, sorted by any column and exported to CSV.
- **Price the actual capacity** uses the recorded capacity (or the specs added, where no capacity is recorded). **Price the specs added** uses only what has been added so far.
- **Edit cost** changes what you pay for a server. **Use this** fills in the cost worked out from the price per spec; the edit form has the same button.
- The difference needs an exchange rate when a server is paid in another currency than the price per spec.

## Profit and loss
- **What a client pays:** in the add/edit form, each client has an **amount**, a currency and how often it is paid (monthly, yearly or one time), next to its billing status. The server's own cost is under **Cost and profit**, where the result is worked out while you type.
- **Profit = what clients pay - what the server costs**, per month. A yearly amount counts as one twelfth. One-time amounts are shown but are not part of the monthly figures.
- Only clients set to **Billed**, whose billing has started and not ended, are counted. A server is **Incomplete** until its cost is entered (or set to Free of cost), and billed clients without an amount are pointed out.
- **Profit and loss** in the sidebar lists every server with totals, filters, sorting and CSV export. The server details show the same figures, Inventory has an optional **Profit or loss** column, and a server whose clients pay less than it costs appears under Needs attention.
- **Exchange rates** (on that page) are needed when a server is paid in one currency and its clients pay in another, and for totals. They are typed in by hand and stored in `data/finance.json`; they are never fetched from the internet.
- **Spare capacity** on Inventory names each server with unused cores, RAM or storage. **Saves per month** is an estimate: the average unused share of the three, times the server's monthly cost.

Excel sheet **Servers**, last four columns: Cost Type, Price, Currency, Billing Cycle. Existing Excel files get them at the next save.

## Clients on a server: dates and billing
- In the add/edit form, pick clients from the **Clients on this server** drop-down, or type new names and press **Add**.
- Each client is one line, 10 at a time; click a line to change it, or **Open all**. Search by name, VAT/PAN number or billing, or list only clients that are being billed, not billed, billed without an amount, or removed.
- Each client has **Added on**, **Removed on**, **Billing** (**Billed**, **Not billed**, **Free of cost**, or your own wording with **+ Add your own**), **Billing start** and **Billing end**. Each record holds one billing period. Unticking a client sets Removed on to today and keeps the record. The button at the end of a row deletes the record.
- **Client name** has its own column in the form. Open the client's line and type the new name: it is changed on every server, with its applications, backup paths and containers, and the dates, amounts, client ID and VAT/PAN number stay. A name that another client already has is refused; to make two clients one, use **Providers and other lists > Clients**. Renaming needs the permissions to edit servers and to change costs and billing.
- **Client ID** is your own number or code for the client, typed next to its name in the form (up to 40 characters, not checked). Like the VAT/PAN number it belongs to the client, so it is the same on every server. It is shown in the server details, Fleet overview and Billing, is part of the CSV exports, and can be searched there and in Inventory.
- **Client applications** in the form are kept under their client: one client box, with all its applications below it. **+ Add** adds another one for that client. Changing the client box changes it for all of them; to move a single application, point at its row and use **Change client**. The server details show them the same way.
- **Client type** (for example Business, Government or your own wording) sits next to the client ID and is also the same on every server. **Application type** (Website, ERP, Database or your own wording) is set per application, so one client can have several applications of different types.
- **VAT/PAN number** is typed under the client ID in the form, or in its column on the Billing page (press Enter to save, Escape to cancel). It belongs to the client, so a change is saved on every server that client is on. Any text up to 40 characters is accepted; the number is not checked.
- **Client's company name** is next to the VAT/PAN number, in the form and on the Billing page, for the company behind a client (up to 120 characters). It is also the same on every server, is shown in the server details, is part of the CSV and Excel files, and can be searched in Billing and Inventory. Everyone who may edit servers or change costs and billing can fill it in.
- Clients that were there before this feature have empty dates until you fill them in.
- Excel sheet **Client Billing**: Server ID, Server Name, Client, Added On, Removed On, Billing (Yes, No, Free of cost or your own wording), Billed From, Billed To, VAT/PAN Number, Price, Currency, Billing Cycle, Client ID, Client Type, Client Company Name. Application types are in the App Type column of **Client Apps**.

## Hosting providers
Pick **+ Add new provider** in the Hosting provider list to type your own. It stays in the list while a server uses it.

## Rename or remove what you added
Click your name at the bottom of the sidebar, then **Providers and other lists**. It holds providers (also the built-in ones), your own billing statuses and server cost wordings, clients, application types, client types, owners and locations, with the number of servers that use each. **Rename or remove** next to Hosting provider in the edit form opens the same list.
- **Rename** changes the name on every server that uses it. A provider keeps its prices.
- **Remove** asks what its servers get instead (for example another provider, or Not set). Removing a client deletes its dates, billing, applications and backup paths on every server; there is no undo except the daily backup.
- Providers, owners and locations need the permission to edit servers; billing statuses and cost wordings need the permission to change costs and billing; clients need both.
- Wrong entries in the **upgrade history** and the **specs added** table are deleted with the ✕ in the server details. The server's specs do not change.

## Use SQL Server instead of Excel
The app can work directly on existing SQL Server tables that have the same layout as the Excel file: Servers, Upgrades, Client Apps, Capacity History, Backup Paths, Client Billing and Containers. Only Servers is required.

1. Copy `templates/mssql.example.json` to `data/mssql.json` (or into `DATA_DIR`) and fill in the server, database, user and password. On Linux, run `chmod 600` on it. This must be a SQL Server login; signing in with your Windows account is not supported. Give it read access only to begin with.
2. Run `npm run check-mssql`. It only reads, and lists the tables and columns it matched, what is missing, and values the app does not recognise.
3. When that looks right, set `"enabled": true` and restart the app. To go back to Excel, set it to `false` and restart.
4. The app starts read-only. To add, edit and delete from the app, set `"readOnly": false` and give the login permission to select, insert, update and delete. **Back up the database first.**

- Names are matched without regard to capitals, spaces or underscores (`Client Apps`, `client_apps` and `ClientApps` are the same). For other names use `"tables": { "Servers": "tbl_hosts" }` and `"columns": { "Servers": { "Hostname": "FQDN" } }`, with the Excel names on the left.
- Named instance: `"server": "HOST\\SQLEXPRESS"`. Internal server with its own certificate: `"trustServerCertificate": true`.
- The password can come from the `MSSQL_PASSWORD` environment variable instead of the file.
- Server cost needs four more columns in the Servers table: Cost Type (text), Price (decimal), Currency (text) and Billing Cycle (text). Without them everything else works, but saving a cost is refused with a message. The Client Billing table needs VAT/PAN Number (text), Price (decimal), Currency (text), Billing Cycle (text), Client ID (text), Client Type (text) and Client Company Name (text) in the same way, and the Client Apps table needs App Type (text). Free of cost and your own client billing wording need Billing to be a text column, not a yes/no (bit) column.
- The app never creates, changes or drops tables. A save only touches that server's rows, and is undone completely if any part fails.
- Rows in the related tables are replaced when they are edited, so if such a table has extra columns the app does not know, that edit is refused rather than losing data.
- Nothing is copied between Excel and SQL Server. The daily Excel backup and JSON import apply to Excel only, so back up the database yourself. Users and the activity log stay in the `data` folder.

## Billing page
**Billing** in the sidebar lists every server and client record (including servers with no clients, and names found on containers, app links or backup paths that are **Not set up** in the client list), with status buttons, search, filters (including shared or dedicated servers), sorting and CSV export. VAT/PAN numbers and company names can be searched, and edited in the table for clients in a server's client list. **Ending soon** means the billing end date is within 30 days.

**Analytics > Billing** shows every billing record, in charts and in a list. It follows the Analytics filters and adds its own:
- **Filters:** search (client, server or VAT/PAN), **Billing status**, **Server** and **Client** (choose as many as you like), and **Dates** (ended or ending soon, no end date, or a date range on billing start, billing end, added or removed). They apply to the figures, the charts and the list.
- **Billing by ...** has one bar for every server, client, provider, type, environment, owner or location, split by billing status. Scroll the chart to see all of them; click a bar to filter.
- **By month** counts billing end, billing start, added or removed dates.
- **All billing records** can be sorted by any column, and **Export CSV** saves every record that matches the filters.

## Inactive servers
Servers with status **Not working** or **Decommissioned** are listed under **Inactive servers**, not in Inventory.

The plain HTML version (`html-version/`) does not have these two features yet. Saving or exporting there drops the Client Billing sheet.
