// PUSAKA — Peluncur Bot Pagar Bambu (laptop). Selalu menyala di latar belakang (dipasang di Startup Windows).
// 1) Menjaga poller antrean (daftar_antre.mjs) tetap jalan.
// 2) Melayani tombol di halaman hosting (browser di laptop ini -> http://127.0.0.1:3299): menyalakan/menghentikan bridge bot.
// Tanpa paket tambahan (hanya Node bawaan). Bot/bridge/poller tidak diubah.
import http from 'node:http';
import {spawn,execFile} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync,appendFileSync,statSync,renameSync,mkdirSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import os from 'node:os';

const DIR=dirname(fileURLToPath(import.meta.url));
const MOD=resolve(DIR,'..');                                    // ...\ckg_bot_modular_MODULAR
const POLLER_DIR=join(MOD,'CKG_DEWASA_PENDAFTARAN_PUSAKA_V0_2_1');
const POLLER=join(POLLER_DIR,'daftar_antre.mjs');
const PORT=Number(process.env.PUSAKA_LAUNCHER_PORT||3299);
const LOG=join(DIR,'launcher.log');
const bacaJson=(f,c)=>{try{return JSON.parse(readFileSync(f,'utf8'))}catch{return c}};
const log=(...a)=>{const s=new Date().toLocaleString('id-ID')+' '+a.join(' ');console.log(s);try{if(existsSync(LOG)&&statSync(LOG).size>1_500_000)renameSync(LOG,LOG+'.lama');appendFileSync(LOG,s+'\n')}catch{}};

// Asal halaman yang boleh memanggil launcher (alamat hosting diambil dari konfigurasi poller).
const cfg=bacaJson(join(POLLER_DIR,'daftar_antre_config.json'),null)||bacaJson(join(MOD,'..','..','UKM','si_jelita','bot_antre_config.json'),{});
// Nama laptop (sama dengan yang dipakai poller): dilaporkan ke halaman hosting agar putaran dikerjakan laptop yang menekan Jalankan.
const LAPTOP=String((cfg&&cfg.laptop)||os.hostname()).replace(/[^A-Za-z0-9_.-]/g,'').slice(0,18)||'laptop';
const ASAL=new Set(['http://localhost','http://127.0.0.1','http://pusaka.test','https://pusaka-pagerageung.com','https://www.pusaka-pagerageung.com']);
try{if(cfg&&cfg.url)ASAL.add(new URL(cfg.url).origin)}catch{}

const BRIDGES={
  daftar_dewasa:{label:'Pendaftaran Dewasa',dir:'CKG_DEWASA_PENDAFTARAN_PUSAKA_V0_2_1',cmd:'JALANKAN_PENDAFTARAN_CKG_DEWASA.cmd',port:3213,service:'ckg_dewasa_pendaftaran_bridge'},
  gabungan:{label:'CKG Gabungan',dir:'.',cmd:'JALANKAN_BRIDGE_GABUNGAN_SERVER.cmd',port:3214,service:'ckg_gabungan_pendaftaran_bridge'},
  sekolah_daftar:{label:'Pendaftaran Sekolah',dir:'CKG_SEKOLAH_PENDAFTARAN_v0_1',cmd:'JALANKAN_BRIDGE_SEKOLAH_SERVER.cmd',port:3219,service:'ckg_sekolah_pendaftaran_bridge'},
  dewasa_layanan:{label:'Pelayanan Dewasa',dir:'CKG_DEWASA_PUSAKA_V2',cmd:'JALANKAN_BRIDGE_DEWASA.cmd',port:3215,service:'ckg_dewasa_pusaka_bridge'},
  lansia:{label:'Pelayanan Lansia',dir:'CKG_LANSIA_PUSAKA_V1_0',cmd:'JALANKAN_BRIDGE_LANSIA.cmd',port:3213,service:'ckg_lansia_pusaka_bridge'},
  bayi:{label:'Pelayanan Bayi',dir:'CKG_BAYI_PUSAKA_V1_0',cmd:'JALANKAN_BRIDGE_BAYI.cmd',port:3213,service:'ckg_bayi_pusaka_bridge'},
  balita:{label:'Pelayanan Balita',dir:'CKG_BALITA_PUSAKA_V1_0',cmd:'JALANKAN_BRIDGE_BALITA.cmd',port:3212,service:'ckg_balita_pusaka_bridge'},
  sekolah_semua:{label:'Pelayanan Sekolah',dir:'CKG_SEKOLAH_PELAYANAN_CLEAN_v1_0',cmd:'JALANKAN_BRIDGE_SEKOLAH_SEMUA.cmd',port:3218,service:'ckg_sekolah_pusaka_bridge'}
};

async function sehat(port){
  try{const r=await fetch(`http://127.0.0.1:${port}/health`,{signal:AbortSignal.timeout(1500)});return await r.json()}catch{return null}
}
// Keadaan satu bridge: 'hidup' (layanan yang benar), 'bentrok' (port dipakai bridge lain), 'mati'.
async function keadaan(k){
  const b=BRIDGES[k];const h=await sehat(b.port);
  if(!h)return{state:'mati'};
  if(h.service===b.service)return{state:'hidup',running:!!h.running};
  return{state:'bentrok',service:String(h.service||'?'),running:!!h.running};
}
function jalankan(file,args,opsi={}){return new Promise(res=>execFile(file,args,{windowsHide:true,timeout:15000,...opsi},(e,o)=>res({e,o:String(o||'')})))}
async function pidPort(port){
  const {o}=await jalankan('netstat',['-ano','-p','tcp']);
  for(const baris of o.split(/\r?\n/)){
    const m=baris.trim().split(/\s+/);
    if(m.length>=5&&m[3]==='LISTENING'&&(m[1]===`127.0.0.1:${port}`||m[1]===`0.0.0.0:${port}`||m[1]===`[::1]:${port}`||m[1]===`[::]:${port}`)){const p=Number(m[4]);if(p>0)return p}
  }
  return 0;
}
async function hentikanPort(port){const p=await pidPort(port);if(!p)return false;await jalankan('taskkill',['/PID',String(p),'/T','/F']);return true}

async function nyalakan(k){
  const b=BRIDGES[k];if(!b)return{ok:false,message:'Bridge tidak dikenal.'};
  const s=await keadaan(k);
  if(s.state==='hidup')return{ok:true,message:`Bridge ${b.label} sudah menyala.`,sudah:true};
  if(s.state==='bentrok'){
    if(s.running)return{ok:false,message:`Port ${b.port} sedang dipakai bot lain yang SEDANG BERJALAN (${s.service}). Tunggu selesai dulu.`};
    if(!await hentikanPort(b.port))return{ok:false,message:`Port ${b.port} dipakai ${s.service} dan tidak bisa dihentikan otomatis. Tutup jendela hitamnya.`};
    log('Menghentikan',s.service,'di port',b.port,'untuk',k);
    await new Promise(r=>setTimeout(r,1200));
  }
  const dir=resolve(MOD,b.dir),cmd=join(dir,b.cmd);
  if(!existsSync(cmd))return{ok:false,message:`Berkas ${b.cmd} tidak ditemukan di ${dir}.`};
  // jendela baru (agar bridge hidup mandiri dan log-nya bisa dilihat); jangan ditutup.
  spawn('cmd.exe',['/c','start',`"PUSAKA Bridge ${b.label}"`,'/MIN','/D',`"${dir}"`,`"${cmd}"`],{detached:true,stdio:'ignore',windowsVerbatimArguments:true,windowsHide:false}).unref();
  log('Menyalakan bridge',k,cmd);
  return{ok:true,message:`Menyalakan bridge ${b.label}…`};
}

// ---------------- poller antrean: dijaga agar selalu hidup ----------------
const PID_POLLER=join(POLLER_DIR,'daftar_antre.pid');
const pidHidup=p=>{try{process.kill(p,0);return true}catch(e){return e.code==='EPERM'}};
const pollerAktif=()=>{try{const p=Number(readFileSync(PID_POLLER,'utf8'));return p>0&&pidHidup(p)}catch{return false}};
let anak=null;
function jagaPoller(){
  if(pollerAktif()||(anak&&anak.exitCode===null))return;
  if(!existsSync(POLLER)){log('Poller tidak ditemukan:',POLLER);return}
  const outLog=join(DIR,'poller.log');
  try{if(existsSync(outLog)&&statSync(outLog).size>1_500_000)renameSync(outLog,outLog+'.lama')}catch{}
  const fs=await_open(outLog);
  anak=spawn(process.execPath,[POLLER],{cwd:POLLER_DIR,stdio:['ignore',fs,fs],windowsHide:true});
  log('Poller dinyalakan, PID',anak.pid);
  anak.on('exit',c=>{log('Poller berhenti, kode',c);anak=null});
}
import {openSync} from 'node:fs';
function await_open(f){return openSync(f,'a')}
setInterval(jagaPoller,15000);jagaPoller();

// ---------------- HTTP ----------------
const kirim=(res,kode,obj,h={})=>{res.writeHead(kode,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...h});res.end(JSON.stringify(obj))};
const server=http.createServer(async(req,res)=>{
  const asal=String(req.headers.origin||'');
  const cors={};
  if(asal){
    if(!ASAL.has(asal))return kirim(res,403,{ok:false,message:'Asal tidak diizinkan.'});
    Object.assign(cors,{'Access-Control-Allow-Origin':asal,'Vary':'Origin','Access-Control-Allow-Headers':'Content-Type,X-PUSAKA-LAUNCHER','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Private-Network':'true'});
  }
  if(req.method==='OPTIONS'){res.writeHead(204,cors);return res.end()}
  const url=new URL(req.url,'http://x');
  try{
    if(req.method==='GET'&&url.pathname==='/health'){
      const b={};for(const k of Object.keys(BRIDGES)){const s=await keadaan(k);b[k]={label:BRIDGES[k].label,port:BRIDGES[k].port,...s}}
      return kirim(res,200,{ok:true,service:'pagar_bambu_launcher',laptop:LAPTOP,poller:pollerAktif(),bridges:b},cors);
    }
    if(req.method==='POST'&&(url.pathname==='/start'||url.pathname==='/stop')){
      if(req.headers['x-pusaka-launcher']!=='1')return kirim(res,403,{ok:false,message:'Header wajib tidak ada.'},cors);
      let body='';for await(const c of req)body+=c;
      const k=String((JSON.parse(body||'{}')).bridge||'');
      if(!BRIDGES[k])return kirim(res,400,{ok:false,message:'Bridge tidak dikenal.'},cors);
      if(url.pathname==='/start')return kirim(res,200,await nyalakan(k),cors);
      const s=await keadaan(k);
      if(s.state!=='hidup')return kirim(res,200,{ok:true,message:'Bridge memang tidak menyala.'},cors);
      if(s.running)return kirim(res,200,{ok:false,message:'Bot sedang berjalan; tidak dihentikan.'},cors);
      await hentikanPort(BRIDGES[k].port);log('Bridge dihentikan:',k);
      return kirim(res,200,{ok:true,message:`Bridge ${BRIDGES[k].label} dihentikan.`},cors);
    }
    kirim(res,404,{ok:false,message:'Tidak ditemukan.'},cors);
  }catch(e){kirim(res,500,{ok:false,message:String(e.message||e)},cors)}
});
server.on('error',e=>{log(e.code==='EADDRINUSE'?'Launcher sudah berjalan di port '+PORT+' (jendela lain). Keluar.':'Galat server: '+e.message);process.exit(e.code==='EADDRINUSE'?0:1)});
server.listen(PORT,'127.0.0.1',()=>log('Launcher Pagar Bambu siap di http://127.0.0.1:'+PORT));
