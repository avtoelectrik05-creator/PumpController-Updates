// Optional portable alternative to Cloudflare: Node.js 22.13+ with TLS reverse proxy.
// No internet-facing HTTP listener; terminate verified HTTPS in a local reverse proxy.
import {createServer} from "node:http";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {Readable} from "node:stream";
import worker from "./worker.mjs";
const {OWNER_KEY,DEVICE_KEY,PUBLIC_ORIGIN,DATABASE_PATH="pump.sqlite"}=process.env;
if(!/^[a-f0-9]{64}$/.test(OWNER_KEY||"")||!/^[a-f0-9]{64}$/.test(DEVICE_KEY||"")||OWNER_KEY===DEVICE_KEY||!/^https:\/\/[a-z0-9.-]+$/.test(PUBLIC_ORIGIN||""))throw Error("Set different OWNER_KEY and DEVICE_KEY (64 hex), and HTTPS PUBLIC_ORIGIN");
const db=new DatabaseSync(DATABASE_PATH);db.exec(readFileSync(new URL("./schema.sql",import.meta.url),"utf8"));
const DB={prepare(sql){return {bind(...args){const stmt=db.prepare(sql);return {first:async()=>stmt.get(...args)||null,run:async()=>stmt.run(...args)}},first:async()=>db.prepare(sql).get()||null}}};
const env={DB,OWNER_KEY,DEVICE_KEY};
createServer(async(req,res)=>{
 try{
  if(!req.url?.startsWith("/")||req.url.startsWith("//")){res.writeHead(400);res.end();return}
  const dest=new URL(req.url,PUBLIC_ORIGIN);if(dest.origin!==PUBLIC_ORIGIN){res.writeHead(400);res.end();return}
  const headers=new Headers();for(const [k,v] of Object.entries(req.headers))if(v!=null)headers.set(k,Array.isArray(v)?v.join(", "):v);
  const input=new Request(dest,{method:req.method,headers,...(req.method!=="GET"&&req.method!=="HEAD"?{body:Readable.toWeb(req),duplex:"half"}:{})});
  const out=await worker.fetch(input,env);res.writeHead(out.status,Object.fromEntries(out.headers));res.end(Buffer.from(await out.arrayBuffer()));
 }catch{res.writeHead(500);res.end("Internal error")}
}).listen(8787,"127.0.0.1",()=>console.log("PumpController listening on localhost:8787 behind HTTPS reverse proxy"));
