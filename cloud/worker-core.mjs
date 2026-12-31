// One controller per Worker/D1 deployment. No public status, no browser configuration of devices.
const HEAD={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY"};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...HEAD,"Content-Type":"application/json; charset=utf-8"}});
const plain=(data,status=200)=>new Response(data,{status,headers:{...HEAD,"Content-Type":"text/plain; charset=utf-8"}});
const hex64=s=>typeof s==="string"&&/^[0-9a-f]{64}$/.test(s);
const hex32=s=>typeof s==="string"&&/^[0-9a-f]{32}$/.test(s);
const newId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");
function auth(req,secret){if(!hex64(secret))return false;const raw=req.headers.get("Authorization")||"";if(raw.length!==71)return false;const expected="Bearer "+secret;let diff=0;for(let i=0;i<71;i++)diff|=raw.charCodeAt(i)^expected.charCodeAt(i);return diff===0}
async function body(req){if(!req.headers.get("content-type")?.startsWith("application/json"))throw Error("Content-Type");const rd=req.body?.getReader();if(!rd)throw Error("empty");let n=0,parts=[];try{while(true){const {done,value}=await rd.read();if(done)break;n+=value.length;if(n>2048)throw Error("size");parts.push(value)}}finally{await rd.cancel().catch(()=>{});rd.releaseLock()}const bytes=new Uint8Array(n);let off=0;for(const p of parts){bytes.set(p,off);off+=p.length}return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes))}
function snapshot(b){if(!b||typeof b.v!=="string"||!/^\d{1,2}\.\d{1,2}(\.\d{1,2})?$/.test(b.v))return null;if(typeof b.boot!=="string"||!/^[0-9a-f]{16}$/.test(b.boot))return null;const out={v:b.v,boot:b.boot};for(const k of ["p","lo","hi","range"]){if(typeof b[k]!=="number"||!Number.isFinite(b[k])||b[k]<0||b[k]>1000)return null;out[k]=b[k]}for(const k of ["valid","running","flow","ready","blocked"])if(b[k]===0||b[k]===1)out[k]=b[k];else return null;if(!Number.isInteger(b.fault)||b.fault<0||b.fault>255||![1,2].includes(b.mode))return null;out.fault=b.fault;out.mode=b.mode;return out}
async function device(req,env,now){if(!auth(req,env.DEVICE_KEY))return plain("unauthorized",401);let b;try{b=await body(req)}catch{return plain("bad request",400)}const s=snapshot(b);if(!s)return plain("bad data",400);
 const db=env.DB;
 // Acknowledge only a command already delivered to this device; never retry a delivered command.
 if(hex32(b.ack)&&[1,2].includes(b.result))await db.prepare("UPDATE pump SET command_state=? WHERE id=1 AND command_id=? AND command_state='sent'").bind(b.result===1?"ok":"rejected",b.ack).run();
 await db.prepare("UPDATE pump SET snapshot=?, seen=?, mode=? WHERE id=1").bind(JSON.stringify(s),now,s.mode).run();
 if(s.mode!==2)return plain("none");
 // Atomic consume; concurrent polls cannot claim the same command.
 const cmd=await db.prepare("UPDATE pump SET command_state='sent' WHERE id=1 AND command_state='queued' AND expires>=? AND mode=2 AND command_boot=json_extract(snapshot,'$.boot') RETURNING command_id,command_type").bind(now).first();
 if(!cmd)return plain("none");
 if(cmd.command_type==="arm"&&(s.blocked||s.ready)){await db.prepare("UPDATE pump SET command_state='rejected' WHERE id=1 AND command_id=? AND command_state='sent'").bind(cmd.command_id).run();return plain("none")}
 return plain(cmd.command_id+" "+(cmd.command_type==="stop"?"S":"A"));
}
async function state(env,now){const r=await env.DB.prepare("SELECT * FROM pump WHERE id=1").first();if(!r)throw Error("database initialization required");let s=JSON.parse(r.snapshot);return {online:r.seen>0&&now-r.seen<26000,seen:r.seen,snapshot:s,command:r.command_id?{id:r.command_id,state:["queued","sent"].includes(r.command_state)&&r.expires<now?"expired":r.command_state}:null}}
async function command(req,env,now){
 let b;try{b=await body(req)}catch{return json({error:"Неверные данные"},400)}
 if(!b||!["arm","stop"].includes(b.type))return json({error:"Неизвестная команда"},400);
 // Require browser same-origin with bearer; no cookie-backed CSRF.
 if(req.headers.get("Origin")!==new URL(req.url).origin)return json({error:"Неверный источник"},403);
 const db=env.DB,id=newId();
 const c=await db.prepare("UPDATE pump SET command_id=?,command_boot=json_extract(snapshot,'$.boot'),command_type=?,command_state='queued',expires=? WHERE id=1 AND seen>? AND mode=2 AND (command_state IS NULL OR command_state NOT IN ('queued','sent') OR expires<?) AND (?='stop' OR (json_extract(snapshot,'$.blocked')=0 AND json_extract(snapshot,'$.ready')=0)) RETURNING command_id").bind(id,b.type,now+23000,now-26000,now,b.type).first();
 if(!c)return json({error:"Нет связи, управление запрещено или команда уже ожидает"},409);
 return json({id},202);
}
export default {async fetch(req,env){const {pathname}=new URL(req.url);const now=Date.now();try{
 if(!hex64(env.DEVICE_KEY)||!hex64(env.OWNER_KEY)||env.DEVICE_KEY===env.OWNER_KEY||!env.DB)return plain("Server is not configured",503);
 if(pathname==="/"&&req.method==="GET"){
  return new Response(PANEL,{headers:{...HEAD,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; script-src 'sha256-"+SCRIPT_HASH+"'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"}});
 }
 if(pathname==="/api/device"&&req.method==="POST")return await device(req,env,now);
 if(pathname==="/api/status"||pathname==="/api/command"){
  if(!auth(req,env.OWNER_KEY))return json({error:"Требуется ключ владельца"},401);
  if(pathname==="/api/status"&&req.method==="GET")return json(await state(env,now));
  if(pathname==="/api/command"&&req.method==="POST")return await command(req,env,now);
 }
 return plain("Not found",404);
 }catch{return json({error:"Сервер временно недоступен"},503)}
}};
