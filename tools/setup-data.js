// Usage: node tools/setup-data.js demo|template [--force]
// Puts a ready-made servers.xlsx into the data folder: demo = 15 example servers, template = empty sheet with dropdowns.
const fs = require('fs'), path = require('path');
const what = process.argv[2], force = process.argv.includes('--force');
const src = { demo: 'demo-data/servers-demo.xlsx', template: 'templates/servers-template.xlsx' }[what];
if (!src) { console.error('Use: npm run demo   or   npm run template   (add -- --force to replace existing data)'); process.exit(1); }
const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data'), dest = path.join(dir, 'servers.xlsx');
if (fs.existsSync(dest) && !force) { console.error(`${dest} already exists, so nothing was changed.\nTo replace it (a backup copy is kept first) run: npm run ${what} -- --force`); process.exit(1); }
fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
if (fs.existsSync(dest)) fs.copyFileSync(dest, path.join(dir, 'backups', `before-${what}-${Date.now()}.xlsx`));
fs.copyFileSync(path.join(__dirname, '..', src), dest);
console.log(`Done. ${what === 'demo' ? '15 example servers' : 'The empty template'} copied to ${dest}\nStart (or refresh) the app to see it.`);
