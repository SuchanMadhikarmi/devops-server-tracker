const M=require('module'),o=M._resolveFilename;M._resolveFilename=function(r,...a){return r==='mssql'?__dirname+'/mssql.js':o.call(this,r,...a)};
