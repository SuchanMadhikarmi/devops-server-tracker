# DevOps Server Tracker: required files, dependencies and setup

## 1. Which version do you need?
| | Login version (recommended) | Plain HTML version |
|---|---|---|
| Login, roles, activity log | Yes | No (protect with your web server's password) |
| Needs a server running Node.js | Yes | No, any web host or folder |
| Data saved in | `data/servers.xlsx` on the server | Each person's browser (Export Excel to keep it) |
| Files | whole folder | `html-version/index.html` only |

## 2. Files: login version
**Required (the app does not run without them)**
| File | Purpose |
|---|---|
| `server.js` | the application server |
| `package.json` | lists the dependencies |
| `public/index.html` | the main screen |
| `public/login.html` | the sign-in page |
| `node_modules/` | created by `npm install` (not in the zip) |

**Recommended:** `package-lock.json` (locks exact dependency versions), `config.json` (port setting; without it the port is 3000).

**Created automatically in the `data/` folder (back this up):** `servers.xlsx` (inventory), `users.json` (accounts, passwords hashed), `audit.log` (activity), `logo.json` (custom logo), `backups/` (one Excel copy per day).

**Optional helpers**
| File or folder | Purpose |
|---|---|
| `start.bat`, `start.sh`, `START-HERE.txt` | easy start and first-run guide |
| `templates/servers-template.xlsx` | empty Excel template with dropdowns and an Instructions sheet |
| `demo-data/servers-demo.xlsx` | 15 example servers |
| `tools/setup-data.js` | used by `npm run demo` and `npm run template` |
| `deploy/` | Ubuntu service file, nginx config, backup script, `UBUNTU-SETUP.md` |
| `html-version/` | plain HTML app, demo page and sample data |
| `README.md`, `SETUP-GUIDE.md` | documentation |

**Plain HTML version:** required is `index.html`. Optional: `servers.xlsx` (loads automatically), `logo.png`. All libraries are built into the file, so it needs no internet.

## 3. Dependencies
**On the server**
- Node.js 18 or newer with npm. It was tested on Node 22.
- Internet access during `npm install` (registry.npmjs.org). For a server with no internet, run `npm install --omit=dev` on another computer and copy the whole folder including `node_modules`. All packages are plain JavaScript, so this should work across systems, but it was not tested.
- npm packages, installed automatically: `express` 4.x (tested 4.22.3), `exceljs` 4.4.0, `chart.js` 4.4.1 (served to the browser from `node_modules`). About 218 packages, 61 MB, no compiled add-ons.
- No database. About 100 MB RAM is used. A server of 1 vCPU, 2 GB RAM and 10 GB disk is plenty.

**On users' computers:** a current browser (Chrome, Edge, Firefox or Safari). Nothing to install.

**Only for an internet-facing Ubuntu setup (optional):** nginx, certbot with python3-certbot-nginx (free HTTPS), ufw (firewall), unzip. Also useful: fail2ban, unattended-upgrades. A domain name is needed for HTTPS.

## 4. Quick setup (any computer, try it out)
1. Install Node.js from nodejs.org.
2. Unzip the kit. Windows: double-click `start.bat`. Linux or Mac: `./start.sh`.
3. Copy the one-time admin password printed in the window.
4. Open the address printed (default `http://localhost:3000`) and sign in as `admin`. You are asked to set a new password.
5. Left menu > **Manage users** to add people as admin, editor, finance or viewer. **Roles and permissions** sets what each role may do.

## 5. Production setup (Ubuntu server)
Follow `deploy/UBUNTU-SETUP.md`. In short: install Node and nginx, put the app in `/opt/devops-server-tracker`, data in `/var/lib/devops-tracker`, run it as the service in `deploy/devops-tracker.service`, add HTTPS with nginx and certbot, then set `COOKIE_SECURE=1`, open only ports 80 and 443, and schedule `deploy/backup.sh`. These commands were not run on your server by the author, so test on a spare machine first.

## 6. Starting data (choose one)
- **Empty:** just start the app.
- **Demo:** `npm run demo` loads 15 example servers.
- **Your own list:** fill `templates/servers-template.xlsx`, then `npm run template`, or copy your file to `data/servers.xlsx`. No restart is needed. Keep the column headings; the order does not matter.
Use `-- --force` after either command to replace existing data (a backup is kept first).

## 7. Settings
| Setting | Where | Default |
|---|---|---|
| Port | `config.json` (`"port": 8080` or `"auto"`) or `PORT` | 3000 |
| Data folder | `DATA_DIR` | `./data` |
| Session length | `SESSION_HOURS` | 8 |
| HTTPS cookie | `COOKIE_SECURE=1` (after HTTPS works) | off |
| Behind a proxy | `TRUST_PROXY=1` | off |
| First admin password | `ADMIN_PASSWORD` (first start only) | random, printed once |

## 8. Before you go live
- [ ] Admin password changed; only one or two admins
- [ ] HTTPS working, `COOKIE_SECURE=1` set, app port closed to the outside
- [ ] Nightly backup of the `data` folder, with a copy on another machine
- [ ] Service restarts automatically (systemd)
- [ ] Users added with the right roles

## 9. Good to know
- Everyone is signed out when the app restarts.
- Do not keep `servers.xlsx` open in Excel while the app saves (Windows locks it).
- `npm audit` reports 8 known issues (6 moderate, 2 high) in packages that ExcelJS depends on, such as `unzipper`. The app only reads and writes one Excel file that your own administrators place on the server, and it never extracts files to disk, so the practical exposure is low. Run `npm audit` now and then and update when a fix is available.
- The login version has no Excel import button; load Excel by placing the file in `data/`. Its screens offer Import JSON.
- Sign-in fails behind a proxy or on a custom public port (for example 336): the current server.js ignores the port in its sign-in check. If it still says "Blocked", set `ALLOWED_HOSTS=your.domain` with `TRUST_PROXY=1`, or use `proxy_set_header Host $http_host;` in nginx. Use `COOKIE_SECURE=1` only with https://. See `deploy/nginx-tracker.conf`.
- Dedicated and shared servers have the same fields: clients, number of clients, how clients are hosted, client application links, and actual capacity (e.g. 52 cores, 104 GB, 1300 GB) next to the specs added so far. The app shows the difference in the table, details, alerts and Analytics charts. Excel columns: Actual CPU Cores, Actual RAM GB, Actual Storage GB, Number of Clients, Hosting Model, plus a "Capacity History" sheet.
- Backup paths per client (both dedicated and shared servers) are stored in the Excel sheet "Backup Paths" (Server ID, Server Name, Client, Backup Path, Storage Type, Frequency). Leave Client empty for a whole-server backup.
- Analytics has five sub-tabs (Overview, Capacity, Clients and backups, Lifecycle and risk, Trends) with a shared filter bar, click-through to the Inventory, export and print. The Inventory pages its rows (50 per page by default). See README.md.
- Docker containers per server (name, image, ports, clients) are kept in the Excel sheet "Containers".
