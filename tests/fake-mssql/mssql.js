// test stand-in for the mssql driver: understands only the statements the app sends, and is strict about types
const fs=require('fs'),path=require('path');const LOG=process.env.FAKE_LOG;
const T=n=>{const f=x=>({n,x});f.n=n;return f};const NVarChar=T('nvarchar'),VarChar=T('varchar'),Float=T('float'),Bit=T('bit');
class RequestError extends Error{constructor(m){super(m);this.name='RequestError';this.code='EREQUEST'}}
const db={};let connected=0;
const D=['Date','Created','OS End of Life','Removal Date','Added On','Removed On','Billed From','Billed To'],N=/^(CPU Cores|RAM GB|Storage GB|Actual .*|Added .*GB|Added CPU Cores|Number of Clients|Price)$/;
function seed(){const {SHEETS}=require(process.cwd()+'/schema'),rows=JSON.parse(fs.readFileSync(process.env.FAKE_SEED)),names={servers:'Servers',upgrades:'Upgrades',clientApps:'ClientApps',history:'capacity_history',backupPaths:'Backup Paths',clientLog:'Client Billing$',containers:'containers'};
for(const [k,[,cols]] of Object.entries(SHEETS)){const under=k==='history';db[names[k]]={cols:cols.filter(([,h])=>!process.env.FAKE_OLD||!['Cost Type','Price','Currency','Billing Cycle','VAT/PAN Number','Client ID','Client Type','Client Company Name','App Type'].includes(h)).map(([key,h])=>{const num=N.test(h)||(k==='history'&&key==='clients'),date=D.includes(h);return{col:under?h.replace(/ /g,'_').toLowerCase():h,h,type:num?(k==='servers'&&h!=='Price'?'int':'float'):date?(k==='upgrades'?'datetime':'date'):'nvarchar',size:num||date?8:key==='id'||key==='sid'?100:-1,nullable:!['id','sid','name'].includes(key)}}),rows:[]};
if(k==='upgrades')db[names[k]].cols.unshift({col:'RowNo',type:'int',size:4,ident:true,nullable:false});
let n=0;for(const r of rows[k]){const o={};for(const c of db[names[k]].cols){if(c.ident){o[c.col]=++n;continue}const key=cols.find(x=>x[1]===c.h)[0],v=r[key];o[c.col]=v===''||v==null?null:c.type==='date'||c.type==='datetime'?new Date(v+'T00:00:00Z'):c.type==='nvarchar'?String(v):Number(v)}db[names[k]].rows.push(o)}}}
const un=s=>s.replace(/]]/g,']'),I='\\[((?:[^\\]]|\\]\\])+)\\]';
const table=m=>{const t=db[un(m)];if(!t)throw new RequestError(`Invalid object name '${m}'.`);return t};
const colOf=(t,c)=>{const x=t.cols.find(y=>y.col===un(c));if(!x)throw new RequestError(`Invalid column name '${c}'.`);return x};
function put(t,o,c,p){if(!p)throw new RequestError('Must declare the scalar variable.');let v=p.v;if(c.ident)throw new RequestError('Cannot insert explicit value for identity column.');
if(v===null){if(!c.nullable)throw new RequestError(`Cannot insert the value NULL into column '${c.col}'.`)}
else if(c.type==='int'||c.type==='float'){if(p.t.n!=='float'||typeof v!=='number')throw new RequestError('Error converting data type.')}
else if(c.type==='date'||c.type==='datetime'){if(p.t.n!=='varchar'||!/^\d{8}$/.test(v))throw new RequestError('Conversion failed when converting date.');v=new Date(v.replace(/(....)(..)(..)/,'$1-$2-$3')+'T00:00:00Z')}
else{if(typeof v!=='string')throw new RequestError('Validation failed: not a string');if(c.size>0&&v.length>c.size/2)throw new RequestError('String or binary data would be truncated.')}o[c.col]=v}
class Request{constructor(){this.p={}}input(n,t,v){if(n in this.p)throw new Error('duplicate param');this.p[n]={t,v};return this}
async query(q){if(LOG)fs.appendFileSync(LOG,JSON.stringify(q)+'\n');if(process.env.FAKE_DOWN&&fs.existsSync(process.env.FAKE_DOWN)){const e=new Error('Connection lost');e.name='ConnectionError';throw e}
await new Promise(r=>setTimeout(r,1));let m;const id=()=>this.p.id.v,ok=(rows,n)=>({recordset:rows,rowsAffected:[n]});
if(/FROM sys\.objects/.test(q)){if(this.p.schema.v!=='dbo')return ok([],0);return ok(Object.entries(db).flatMap(([tbl,t])=>t.cols.map(c=>({tbl,col:c.col,type:c.type,size:c.size,nullable:c.nullable,ident:!!c.ident,computed:false,def:0}))),0)}
if(m=q.match(new RegExp(`^SELECT COUNT\\(\\*\\) AS n FROM \\[dbo\\]\\.${I} WITH \\(UPDLOCK, HOLDLOCK\\) WHERE ${I} = @id$`))){const t=table(m[1]),c=colOf(t,m[2]);return ok([{n:t.rows.filter(r=>r[c.col]===id()).length}],1)}
if(m=q.match(new RegExp(`^SELECT (.+) FROM \\[dbo\\]\\.${I}(?: WHERE ${I} = @id)?(?: ORDER BY ${I})?$`))){const t=table(m[2]),cs=[...m[1].matchAll(new RegExp(`${I} AS ${I}`,'g'))].map(x=>[colOf(t,x[1]).col,un(x[2])]);if(m[4])colOf(t,m[4]);let R=t.rows;if(m[3]){const c=colOf(t,m[3]);R=R.filter(r=>r[c.col]===id())}return ok(R.map(r=>Object.fromEntries(cs.map(([c,k])=>[k,r[c]]))),R.length)}
if(m=q.match(new RegExp(`^UPDATE \\[dbo\\]\\.${I} SET (.+) WHERE ${I} = @id$`))){const t=table(m[1]),c=colOf(t,m[3]),R=t.rows.filter(r=>r[c.col]===id());for(const x of m[2].matchAll(new RegExp(`${I} = @(\\w+)`,'g')))R.forEach(r=>put(t,r,colOf(t,x[1]),this.p[x[2]]));return ok([],R.length)}
if(m=q.match(new RegExp(`^DELETE FROM \\[dbo\\]\\.${I} WHERE ${I} = @id$`))){const t=table(m[1]),c=colOf(t,m[2]),n=t.rows.length;t.rows=t.rows.filter(r=>r[c.col]!==id());return ok([],n-t.rows.length)}
if(m=q.match(new RegExp(`^INSERT INTO \\[dbo\\]\\.${I} \\((.+)\\) VALUES \\((.+)\\)$`))){const t=table(m[1]),cs=[...m[2].matchAll(new RegExp(I,'g'))].map(x=>colOf(t,x[1])),ps=m[3].split(', ');if(cs.length!==ps.length)throw new RequestError('column count');const o=Object.fromEntries(t.cols.map(c=>[c.col,c.ident?1+Math.max(0,...t.rows.map(r=>r[c.col])):null]));cs.forEach((c,i)=>put(t,o,c,this.p[ps[i].slice(1)]));for(const c of t.cols)if(!c.nullable&&o[c.col]===null)throw new RequestError(`NULL into '${c.col}'`);if(process.env.FAKE_BAD&&Object.values(o).includes('FAILHERE'))throw new RequestError('forced failure');t.rows.push(o);return ok([],1)}
throw new RequestError('Incorrect syntax (stand-in does not know): '+q.slice(0,200))}}
const snap=()=>Object.fromEntries(Object.entries(db).map(([k,t])=>[k,t.rows.map(r=>({...r}))]));
class Transaction{async begin(){this.s=snap()}request(){if(!this.s)throw new Error('no transaction');return new Request()}async commit(){this.s=null}async rollback(){for(const k in this.s)db[k].rows=this.s[k];this.s=null}}
class ConnectionPool{constructor(c){this.c=c}on(){}async connect(){if(process.env.FAKE_DOWN&&fs.existsSync(process.env.FAKE_DOWN)){const e=new Error('Failed to connect');e.name='ConnectionError';throw e}if(!connected++)seed()}request(){return new Request()}async close(){}}
module.exports={NVarChar,VarChar,Float,Bit,MAX:-1,ConnectionPool,Transaction,db,seed};
