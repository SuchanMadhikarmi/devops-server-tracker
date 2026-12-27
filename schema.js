// The shape of the data, shared by both storage types: which sheet or table holds what, and how rows become servers.
// Each column is [key used in the app, heading in Excel and SQL Server, Excel column width].
const F = [['id','ID',10],['name','Name',20],['host','Hostname',24],['ip','IP Address',15],['provider','Provider',14],['location','Location',16],['env','Environment',13],['status','Status',13],['type','Server Type',12],['clients','Clients',28],['apps','Applications',30],['os','OS',14],['osv','OS Version',12],['osEol','OS End of Life',14],['cpu','CPU Cores',10],['ram','RAM GB',9],['disk','Storage GB',11],['diskType','Storage Type',12],['created','Created',12],['owner','Owner',16],['removal','Removal Date',13],['backup','Backup',14],['capCpu','Actual CPU Cores',12],['capRam','Actual RAM GB',12],['capDisk','Actual Storage GB',14],['clientCount','Number of Clients',12],['hostModel','Hosting Model',24],['notes','Notes',34],['costType','Cost Type',13],['cost','Price',12],['currency','Currency',10],['costCycle','Billing Cycle',13]];
const U = [['sid','Server ID',10],['sname','Server Name',20],['date','Date',12],['what','Component',12],['from','From',16],['to','To',16],['note','Reason',34],['kind','Change',11]];
const CA = [['sid','Server ID',10],['sname','Server Name',20],['client','Client',22],['name','Application',24],['url','URL',44]];
const HS = [['sid','Server ID',10],['sname','Server Name',20],['date','Date',12],['clients','Clients',10],['cpu','Added CPU Cores',14],['ram','Added RAM GB',14],['disk','Added Storage GB',16],['capCpu','Actual CPU Cores',14],['capRam','Actual RAM GB',14],['capDisk','Actual Storage GB',16],['note','Note',30]];
const BP = [['sid','Server ID',10],['sname','Server Name',20],['client','Client',22],['path','Backup Path',50],['type','Storage Type',24],['freq','Frequency',12]];
const CT = [['sid','Server ID',10],['sname','Server Name',20],['name','Container',24],['image','Image / Service',30],['ports','Ports',26],['clients','Clients',70]];
const CB = [['sid','Server ID',10],['sname','Server Name',20],['client','Client',22],['added','Added On',12],['removed','Removed On',12],['billing','Billing',10],['billedFrom','Billed From',12],['billedTo','Billed To',12],['vat','VAT/PAN Number',16]];
const NUM = ['cpu','ram','disk','capCpu','capRam','capDisk','clientCount','cost'], LST = ['clients'];
const SHEETS = { // key: [sheet or table name, columns]
  servers: ['Servers', F], upgrades: ['Upgrades', U], clientApps: ['Client Apps', CA], history: ['Capacity History', HS],
  backupPaths: ['Backup Paths', BP], clientLog: ['Client Billing', CB], containers: ['Containers', CT],
};
const HNUM = ['clients', 'cpu', 'ram', 'disk', 'capCpu', 'capRam', 'capDisk'];
const split = v => String(v).split(/[;,]/).map(x => x.trim()).filter(Boolean);

// Client billing is Yes, No, "Free of cost" or the user's own wording. The page has the same rule (bNorm).
const billing = v => { const s = String(v ?? '').trim(), k = s.toLowerCase(); return ['yes', 'billed', 'enabled', 'true'].includes(k) ? 'Yes' : !k || ['no', 'not billed', 'disabled', 'false'].includes(k) ? 'No' : ['free', 'free of cost'].includes(k) ? 'Free of cost' : s; };
// Server cost is blank, "Free of cost", Billed or the user's own wording. The page has the same rule (cNorm).
const costType = (v, price) => { const s = String(v ?? '').trim(); return /^free( of cost)?$/i.test(s) ? 'Free of cost' : /^(billed|paid|yes)$/i.test(s) || (!s && price > 0) ? 'Billed' : /^not set$/i.test(s) ? '' : s; };

// rows of every sheet or table -> list of servers with their related rows nested inside
function assemble(t) {
  const of = (key, id) => (t[key] || []).filter(r => String(r.sid) === id).map(({ sid, sname, ...r }) => r);
  return t.servers.map(row => {
    const o = { ...row };
    if (!o.id) o.id = 'n_' + String(o.name).toLowerCase().replace(/[^a-z0-9]/g, '');
    o.id = String(o.id);
    if (typeof o.cost === 'string') o.cost = o.cost.replace(/[^\d.-]/g, ''); // "NPR 12,000" typed in Excel
    NUM.forEach(k => o[k] = Number(o[k]) || 0);
    o.costType = costType(o.costType, o.cost);
    LST.forEach(k => o[k] = split(o[k]));
    ['created', 'osEol', 'removal'].forEach(k => o[k] = String(o[k]));
    o.upgrades = of('upgrades', o.id);
    o.clientApps = of('clientApps', o.id);
    o.history = of('history', o.id).map(h => ({ ...h, date: String(h.date), ...Object.fromEntries(HNUM.map(k => [k, +h[k] || 0])) }));
    o.backupPaths = of('backupPaths', o.id);
    o.clientLog = of('clientLog', o.id).map(c => ({ client: String(c.client), added: String(c.added), removed: String(c.removed), billing: billing(c.billing), billedFrom: String(c.billedFrom), billedTo: String(c.billedTo), vat: String(c.vat ?? '').trim() }));
    o.containers = of('containers', o.id).map(c => ({ name: String(c.name), image: String(c.image), ports: String(c.ports), clients: split(c.clients) }));
    return o;
  });
}

// one server -> its rows for every sheet or table
function flatten(s) {
  const at = { sid: s.id, sname: s.name }, kids = (k, f = x => x) => (s[k] || []).map(x => ({ ...at, ...f(x) }));
  return {
    servers: [{ ...s, ...Object.fromEntries(LST.map(k => [k, (s[k] || []).join('; ')])) }],
    upgrades: kids('upgrades'), clientApps: kids('clientApps'), history: kids('history'), backupPaths: kids('backupPaths'), clientLog: kids('clientLog'),
    containers: kids('containers', c => ({ ...c, clients: (c.clients || []).join('; ') })),
  };
}

module.exports = { SHEETS, NUM, assemble, flatten };
