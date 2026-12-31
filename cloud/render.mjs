// Render terminates TLS. Keep credentials in Render environment variables.
// This is an experimental single-instance gateway, not an emergency stop.
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {Readable} from 'node:stream';
import worker from './worker.mjs';
const {OWNER_KEY, DEVICE_KEY, RENDER_EXTERNAL_URL, PUBLIC_ORIGIN, PORT='10000'}=process.env;
const origin=PUBLIC_ORIGIN||RENDER_EXTERNAL_URL||'';
if(!/^[a-f0-9]{64}$/.test(OWNER_KEY||'')||!/^[a-f0-9]{64}$/.test(DEVICE_KEY||'')||OWNER_KEY===DEVICE_KEY||!/^https:\/\/[a-z0-9.-]+$/.test(origin))throw Error('Set distinct 64-hex OWNER_KEY and DEVICE_KEY and an HTTPS public origin');
const port=Number(PORT);if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid PORT');
// Free instances may restart; never retain/replay old pending commands across restart.
// Only the latest snapshot is needed, and the ESP sends a fresh one periodically.
const db=new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
const DB={prepare(sql){return {bind(...args){const stmt=db.prepare(sql);return {first:async()=>stmt.get(...args)||null,run:async()=>stmt.run(...args)}},first:async()=>db.prepare(sql).get()||null}}};
const env={DB,OWNER_KEY,DEVICE_KEY};
const server=createServer({requestTimeout:10000,headersTimeout:8000,maxHeaderSize:8192},async(req,res)=>{
 try{
  if(!req.url?.startsWith('/')||req.url.startsWith('//')){res.writeHead(400);res.end();return}
  const dest=new URL(req.url,origin);if(dest.origin!==origin){res.writeHead(400);res.end();return}
  if(dest.pathname==='/healthz'&&req.method==='GET'){res.writeHead(200,{'Cache-Control':'no-store','Content-Type':'text/plain'});res.end('ok');return}
  const headers=new Headers();for(const [k,v] of Object.entries(req.headers))if(v!=null)headers.set(k,Array.isArray(v)?v.join(', '):v);
  const input=new Request(dest,{method:req.method,headers,...(req.method!=='GET'&&req.method!=='HEAD'?{body:Readable.toWeb(req),duplex:'half'}:{})});
  const out=await worker.fetch(input,env);res.writeHead(out.status,Object.fromEntries(out.headers));res.end(Buffer.from(await out.arrayBuffer()));
 }catch{if(!res.headersSent)res.writeHead(500,{'Cache-Control':'no-store'});res.end('Internal error')}
});
server.listen(port,'0.0.0.0',()=>console.log('PumpController gateway ready'));
