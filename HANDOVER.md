# Handover

Where the project stands and how to pick it up again. Last updated 2026-12-30, version `v21-no-os-end-date`.
How the code works is in `CLAUDE.md`; how to use and set up the app is in `README.md`.

## Start here
```sh
npm install
npm start          # http://localhost:3000
npm test           # all checks, on throwaway copies; data/ is never touched
```
Sign in as `admin`. If the password is lost, see "Lost the only admin password?" in `README.md`.

## In progress: saves failing on another install (2026-12-27)
**Not confirmed fixed. Ask about this first.**
- **Symptom:** signing in and viewing work, but every save fails. The browser shows `{"error":"Server error"}` (v8) or the reason itself (v9).
- **What is known:** the page came from a different copy of the app, not the one on the development computer. That copy's log had no sign-in and no failed save at the time, and no second copy was running there. The address and the way the other copy was installed were never confirmed.
- **Most likely cause:** the account running the app cannot write to its data folder. Removing write access on a test copy gave exactly the same error. It often happens after placing `servers.xlsx` or the demo data with `sudo`.
- **What the owner was told to do there** (paths from `deploy/UBUNTU-SETUP.md`):
  1. `sudo chown -R tracker /var/lib/devops-tracker`
  2. Update the app to the latest version and run `sudo npm install --omit=dev`
  3. `sudo systemctl restart devops-tracker`, then `sudo journalctl -u devops-tracker -n 20 --no-pager`. A folder problem shows as `WARNING: changes cannot be saved`, with the command that fixes it.
- **If it still fails:** ask for the exact message, the address in the browser, and those log lines.
- Each install has its own Excel file, users and passwords. A change on one never appears on another.

## Where the app runs
- **Development computer:** started by hand (`npm start`, or by Claude during a session). It stops when that terminal or session ends. A background service was offered; the owner has not answered.
- **Another machine:** see above. The guide installs the app in `/opt/devops-server-tracker` with data in `/var/lib/devops-tracker`.
- Pushing to GitHub updates neither; each install must be updated and restarted.

## Versions (GitHub: SuchanMadhikarmi/devops-server-tracker, branch main)
| Tag | What it added |
|---|---|
| `v1-original` | The app as first received |
| `v2-client-billing` | Dates and billing per client, client drop-down, Inactive servers page |
| `v3-billing-dates-providers` | Billing end date, own hosting providers, clients per server for all servers |
| `v4-billing-page` | Billing page in the sidebar, listing every server |
| `v5-analytics-billing` | Billing tab in Analytics |
| `v6-redesign` | New design, Ctrl K menu, Shared/Dedicated filter on Billing |
| `v7-sql-server` | SQL Server as an alternative to Excel |
| `v8-reliable-saving` | Edits are kept and retried when saving fails; tests and this handover added |
| `v9-clear-save-errors` | Failed saves show the real reason; warning at start-up if the data folder is not writable |
| `v10-cost-and-paging` | Server cost, Free of cost and own billing statuses for clients, 25 rows per page |
| `v11-own-cost-and-vat` | Own wording for server cost, VAT/PAN number per client (form and Billing page) |
| `v12-profit-and-finance-role` | Client amounts, profit and loss with exchange rates, spare capacity by server with its saving, Apps and backups page, finance role, edits by two people merged in Excel mode too. Analytics > Billing shows every record (no top 12), with its own filters, a full list and CSV export |
| `v13-server-costs-and-roles` | Server costs page with a price list per core, GB of RAM and GB of storage; admins set what each role may do and can add roles; short searchable lists in Fleet overview and the edit form; sorting in Apps and backups |
| `v14-client-id-and-lists` | Client ID per client; price per spec typed on the Server costs page, also for one server; Providers and other lists: rename or remove providers, billing statuses, cost wordings, clients, owners and locations; delete history entries |
| `v15-types-and-price-for-specs` | Price for specs: one amount per server, added to the prices per core, GB of RAM and GB of storage; application type and client type with filters in Apps and backups; prices typed quickly one after another no longer overwrite each other |
| `v16-open-permissions` | Price for specs removed again (the owner asked); every permission of Editor, Finance and Viewer can be ticked and unticked |
| `v17-zoho-email` | Email settings for Zoho, with an API key or a mailbox; forgotten passwords, invitations and password notices by email; an email address per user |
| `v18-client-name-column` | Client name in its own column of the edit form, where it can be changed (on every server) |
| `v19-company-name` | Client's company name next to the VAT/PAN number (form and Billing page) |
| `v20-apps-by-client` | Client applications grouped under their client in the edit form and the server details |
| `v21-no-os-end-date` | OS end-of-life date removed from the page, warnings, Analytics and CSV (the owner asked) |

To go back: `git checkout <tag>`, `npm install`, restart the app. To return: `git checkout main`, then the same.
`data/` (server list, accounts, activity log, SQL Server settings) is not on GitHub and needs its own backup.

## Decisions to keep
- **Design:** plain white pages with thin lines, not cards. Blue means data or selection; green, amber and red mean status (some Analytics charts also use them to tell categories apart). Main buttons are near-black. No gradients, no capital-letter labels. It must stay easy to navigate and feel premium.
- **SQL Server:** the tables already exist and belong to the company. The app never creates, alters or rebuilds them, starts read-only, writes only what changed for one server, and never falls back to Excel when the database is down.
- **Profit:** a server with a missing cost or exchange rate is Incomplete, never shown as profit. Only clients set to Billed count.
- **Roles:** the app itself checks every permission; hiding buttons is not enough. A role without "see costs" is never sent an amount. Admin cannot be limited, so nobody can lock everyone out. Editors may change costs but not the prices per spec (the owner asked for admins and finance); an admin can change that under Roles and permissions.
- **OS end-of-life date:** not shown anywhere, because the owner does not need it. The column stays in the Excel file and the SQL Server table so that older dates are not deleted and other columns keep their place.
- **Long lists:** nothing in a form or on the overview may make people scroll past a long list. Show one short page with search.
- **Saving:** a change stays "unsaved" in the page until the server confirms it. If the app cannot be reached it retries every 5 seconds, and after a forced sign-in it is saved again. Do not let `pull()` overwrite unsaved changes.
- **Error messages:** say what really went wrong and how to fix it. Do not guess a cause; a wrong hint about Excel being open cost time.
- **Publishing:** the GitHub repository is public. Never commit `data/`, passwords or real server details.

## Open points
1. **SQL Server has never been tried on a real database**, only on the stand-in in `tests/fake-mssql/` (this was the owner's choice). Next step: create `data/mssql.json`, run `npm run check-mssql`, and fix whatever it reports before setting `"enabled": true`. The company's Servers table also needs the four cost columns (see `README.md`) before a cost can be saved there, and its Client Billing table needs VAT/PAN Number, Price, Currency, Billing Cycle, Client ID and Client Type columns, and its Client Apps table an App Type column.
2. The plain HTML version (`html-version/`) has none of the work since v1: no client dates or billing, no Inactive servers, old design. Exporting from it drops the Client Billing sheet.
3. There is one price per GB of storage; SSD and HDD are not priced apart, except by giving a server its own price.
4. The saving shown for spare capacity is an estimate (average unused share of cores, RAM and storage, times the monthly cost). Exchange rates are typed in by hand.
5. The forced password change at first sign-in is only enforced by the page, not by the server.
6. A Docker container with only its image filled in is dropped when saving.
7. If the sign-in ends while a dialog such as Manage users is in use, the page goes to sign-in without storing unsaved edits first (the browser warns if there are any).
8. `npm audit` reports 3 problems in `exceljs` and packages it uses. The automatic fix would install a much older `exceljs`, so it was not applied.
9. No email has been sent through a real Zoho account yet, only through stand-ins; Zoho's API was reached with a made-up key. Use **Send test** after filling in the settings.

## Working on it
- If someone reports that saving fails, look in the app log for "save not accepted" or an error. If there is neither, the request never reached this copy of the app: check that it is running and on which address the page is open. Signing in works but every save fails: the account running the app cannot write to the data folder (`EACCES` in the log).
- `node --watch server.js` restarts on server changes, which signs everyone out. Changes in `public/` show after a refresh.
- Work in a copy when changing the page scripts: a syntax error there breaks the running app at once.
- Tests need a Chromium browser: `npx playwright-core install chromium-headless-shell`, or set `CHROME`. They run one at a time because several browsers at once ran the development machine out of memory.
- Everything together is over 1,000 checks and takes a few minutes; `npm test -- --excel` and `npm test -- --sql` run half each.
- To publish: check that nothing private is in the changes, commit, tag as `v13-short-name`, push `main` and the tag, and add a row to the version table above.
- When adding a feature, add a check to the matching file in `tests/` and list any new suite in `tests/run.js`.
- `mssql` is kept on `tedious` 19 (`overrides` in `package.json`), because version 20 needs Node 22 and the deployment guide uses Node 20.
