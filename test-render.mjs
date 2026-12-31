import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
const owner='1'.repeat(64),device='2'.repeat(64),origin='https://test.onrender.com';
const p=spawn(process.execPath,['cloud/render.mjs'],{cwd:new URL('.',import.meta.url),env:{...process.env,PORT:'19876',OWNER_KEY:owner,DEVICE_KEY:device,RENDER_EXTERNAL_URL:origin},stdio:['ignore','pipe','inherit']});
try{
 await new Promise((resolve,reject)=>{let t=setTimeout(()=>reject(Error('start timeout')),5000);p.stdout.on('data',d=>{if(d.toString().includes('ready')){clearTimeout(t);resolve()}});p.on('exit',c=>{clearTimeout(t);reject(Error('exit '+c))})});
 const url='http://127.0.0.1:19876';
 const request=(path,key,body,extra={})=>fetch(url+path,{method:body?'POST':'GET',headers:{...(key?{Authorization:'Bearer '+key}:{}),...(body?{'Content-Type':'application/json',Origin:origin}:{}),...extra},body:body?JSON.stringify(body):undefined});
 const b={v:'1.13',boot:'a'.repeat(16),p:0,lo:.6,hi:1.6,range:0,valid:0,running:0,flow:1,ready:0,fault:0,blocked:1,mode:1,ack:'',result:0};
 assert.equal(await (await request('/healthz')).text(),'ok');
 assert.equal((await request('/')).status,200);
 assert.equal((await request('/api/status')).status,401);
 assert.equal((await request('/api/device',owner,b)).status,401);
 assert.equal(await (await request('/api/device',device,b)).text(),'none');
 const s=await (await request('/api/status',owner)).json();assert.equal(s.online,true);assert.equal(s.snapshot.valid,0);assert.equal(s.snapshot.mode,1);
 assert.equal((await request('/api/command',owner,{type:'arm'})).status,409);
 assert.equal((await request('/api/command',owner,{type:'stop'},{Origin:'https://wrong.example'})).status,403);
 console.log('PASS HTTP gateway: public panel, authenticated device, read-only mode, device without sensors, origin validation.');
}finally{p.kill()}
