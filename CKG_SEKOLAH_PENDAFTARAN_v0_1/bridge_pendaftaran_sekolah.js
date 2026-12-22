const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');
const dotenv = require('dotenv');

for (const p of [path.join(__dirname,'.env'), path.join(__dirname,'..','.env')]) {
  if (fs.existsSync(p)) dotenv.config({path:p,override:false});
}

const BUILD = '0.43-stop-pada-data-ditemukan-fix-viewport-click';
const PORT = Number(process.env.PUSAKA_CKG_SEKOLAH_PORT || 3212);
let child = null;
let lastExit = null;

function originAllowed(origin){
  if(!origin) return true;
  try{
    const h=new URL(origin).hostname.toLowerCase();
    return h==='localhost'||h==='127.0.0.1'||h==='::1'||h.endsWith('.test');
  }catch(_){return false;}
}
function cors(req,res){
  const origin=req.headers.origin||'';
  if(origin&&originAllowed(origin)){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');}
  res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type,X-PUSAKA-CKG-SEKOLAH');
  res.setHeader('Cache-Control','no-store');
}
function json(res,status,payload){
  const body=JSON.stringify(payload);
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(body)});res.end(body);
}
function bodyJson(req,max=128*1024){
  return new Promise((resolve,reject)=>{const chunks=[];let size=0;req.on('data',c=>{size+=c.length;if(size>max){reject(new Error('BODY_TERLALU_BESAR'));req.destroy();return;}chunks.push(c)});req.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}'))}catch(e){reject(e)}});req.on('error',reject);});
}
function validIds(value){
  if(!Array.isArray(value)) throw new Error('Daftar antrean tidak tersedia.');
  const ids=[...new Set(value.map(Number).filter(x=>Number.isInteger(x)&&x>0))];
  if(!ids.length) throw new Error('Tidak ada siswa siap diproses.');
  if(ids.length>500) throw new Error('Antrean terlalu banyak.');
  return ids;
}
function start(idsInput,limitInput){
  if(child) { const e=new Error('Bot sedang berjalan.'); e.code='BOT_SEDANG_BERJALAN'; throw e; }
  const ids=validIds(idsInput);
  const limit=Math.max(1,Math.min(Number(limitInput)||1,ids.length));
  const selected=ids.slice(0,limit);
  const script=path.join(__dirname,'main_pendaftaran_sekolah.js');
  child=spawn(process.execPath,[script],{cwd:__dirname,env:{...process.env,PUSAKA_CKG_SEKOLAH_IDS:selected.join(',')},stdio:'inherit',windowsHide:false});
  const pid=child.pid; lastExit=null;
  child.once('error',err=>{lastExit={ok:false,message:err.message,at:new Date().toISOString()};child=null;});
  child.once('exit',(code,signal)=>{lastExit={ok:code===0,code,signal:signal||null,at:new Date().toISOString()};child=null;});
  return {pid,count:selected.length};
}

const server=http.createServer(async(req,res)=>{
  cors(req,res);
  if(req.method==='OPTIONS'){if(!originAllowed(req.headers.origin||''))return json(res,403,{ok:false,error:'ORIGIN_DITOLAK'});res.writeHead(204);return res.end();}
  if(!originAllowed(req.headers.origin||''))return json(res,403,{ok:false,error:'ORIGIN_DITOLAK'});
  const url=new URL(req.url,`http://127.0.0.1:${PORT}`);
  if(req.method==='GET'&&url.pathname==='/health')return json(res,200,{ok:true,service:'ckg_sekolah_pendaftaran_bridge',build:BUILD,running:Boolean(child),pid:child?child.pid:null,lastExit});
  if(req.method==='POST'&&url.pathname==='/run'){
    if(req.headers['x-pusaka-ckg-sekolah']!=='1')return json(res,403,{ok:false,error:'HEADER_WAJIB'});
    try{const body=await bodyJson(req);const r=start(body.queueIds,body.limit);return json(res,202,{ok:true,running:true,pid:r.pid,count:r.count,message:`Bot memproses ${r.count} siswa.`});}
    catch(err){return json(res,err.code==='BOT_SEDANG_BERJALAN'?409:400,{ok:false,error:err.code||'GAGAL_MENJALANKAN',message:err.message});}
  }
  return json(res,404,{ok:false,error:'NOT_FOUND'});
});

server.listen(PORT,'127.0.0.1',()=>{
  console.log('============================================');
  console.log(' BRIDGE PENDAFTARAN CKG SEKOLAH SIAP');
  console.log('============================================');
  console.log(`Build  : v${BUILD}`);
  console.log(`Alamat : http://127.0.0.1:${PORT}`);
  console.log('Biarkan jendela ini tetap terbuka.');
});
