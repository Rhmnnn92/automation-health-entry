// Poller laptop: Pendaftaran CKG Dewasa + CKG Gabungan + Pendaftaran CKG SEKOLAH + PELAYANAN CKG Dewasa/Lansia/Bayi/Balita (hosting -> bridge/bot yang sudah ada di laptop).
// Alur: ambil putaran dari hosting -> tulis antrean JSON lokal -> suruh bridge (127.0.0.1:3213) menjalankan bot
//       -> laporkan status tiap peserta ke hosting. Bridge dan bot TIDAK diubah.
// Jalankan lewat JALANKAN_POLLER_DAFTAR_DEWASA.cmd (biarkan jendelanya terbuka).
import {readFileSync,writeFileSync,existsSync,mkdirSync,renameSync,unlinkSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import os from 'node:os';

const DIR=dirname(fileURLToPath(import.meta.url));
// Satu poller saja: berkas PID mencegah dua poller (mis. dari Launcher + jendela manual) berjalan bersamaan.
const PID_FILE=join(DIR,'daftar_antre.pid');
try{
  const pLama=Number(readFileSync(PID_FILE,'utf8'));
  if(pLama>0&&pLama!==process.pid){
    let hidup=false;try{process.kill(pLama,0);hidup=true}catch(e){hidup=e.code==='EPERM'}
    if(hidup){console.error('Poller sudah berjalan (PID '+pLama+'). Jendela ini ditutup.');process.exit(3)}
  }
}catch{}
try{writeFileSync(PID_FILE,String(process.pid))}catch{}
process.on('exit',()=>{try{if(Number(readFileSync(PID_FILE,'utf8'))===process.pid)unlinkSync(PID_FILE)}catch{}});
const ROOT=resolve(DIR,'..','..','..');                       // C:\laragon\www\pusaka
const bacaJson=(f,cad)=>{try{return JSON.parse(readFileSync(f,'utf8'))}catch{return cad}};

// Konfigurasi: daftar_antre_config.json di folder ini; bila tidak ada, pakai url+token milik poller Si Jelita.
const cfg=bacaJson(join(DIR,'daftar_antre_config.json'),null)||bacaJson(join(ROOT,'UKM','si_jelita','bot_antre_config.json'),null);
if(!cfg||!cfg.url||!cfg.token){console.error('Konfigurasi tidak ditemukan. Isi daftar_antre_config.json: {"url":"https://pusaka-pagerageung.com","token":"..."}');process.exit(1);}
// Nama laptop ini (untuk dua laptop bekerja bersamaan). Boleh diisi "laptop" di berkas konfigurasi; bila kosong dipakai nama komputer.
const LAPTOP=String(cfg.laptop||os.hostname()).replace(/[^A-Za-z0-9_.-]/g,'').slice(0,18)||'laptop';
const BASE=String(cfg.url).replace(/\/+$/,'');
const TOKEN=String(cfg.token);
const BRIDGE=String(cfg.bridge||'http://127.0.0.1:3213');
const BRIDGE_G=String(cfg.bridge_gabungan||'http://127.0.0.1:3214');   // bridge CKG Gabungan (Dewasa 1/2/3 + Sekolah)
const BRIDGE_S=String(cfg.bridge_sekolah||'http://127.0.0.1:3212');    // bridge Pendaftaran CKG Sekolah (mode server; port 3212 juga dipakai bridge Balita)
const JEDA=Math.max(3,Number(cfg.detik||8))*1000;
// Jeda antar pemeriksaan: SIAGA = menunggu pekerjaan baru (cepat, agar bot aktif segera setelah "Jalankan antrean");
// KERJA = ada putaran berjalan (pantau progres). "detik" lama (30) hanya dipakai bila detik_siaga/detik_kerja tidak diisi.
const JEDA_SIAGA=Math.max(2,Number(cfg.detik_siaga||3))*1000;
const JEDA_KERJA=Math.max(3,Number(cfg.detik_kerja||10))*1000;
const JEDA_DETAK=10000;
let detakTerakhir=0;
const ENDPOINT=`${BASE}/pagar_bambu_ckg_daftar_bot.php`;
const ENDPOINT_L=`${BASE}/pagar_bambu_ckg_layanan_bot.php`;         // antrean pelayanan (Dewasa/Lansia/Bayi/Balita)
const DATA_CKG=join(ROOT,'data','ckg');
// Bridge pelayanan: port boleh sama (Lansia & Bayi = 3213, juga dipakai bridge pendaftaran) -> dikenali dari nama layanan di /health.
const LAYANAN={
  DEWASA:{label:'Dewasa',url:String(cfg.bridge_layanan_dewasa||'http://127.0.0.1:3215'),service:'ckg_dewasa_pusaka_bridge',queue:'queue_dewasa_v2.json',status:'status_dewasa_v2'},
  LANSIA:{label:'Lansia',url:String(cfg.bridge_layanan_lansia||'http://127.0.0.1:3213'),service:'ckg_lansia_pusaka_bridge',queue:'queue_lansia.json',status:'status_lansia'},
  BAYI:{label:'Bayi',url:String(cfg.bridge_layanan_bayi||'http://127.0.0.1:3213'),service:'ckg_bayi_pusaka_bridge',queue:'queue_bayi.json',status:'status_bayi'},
  BALITA:{label:'Balita',url:String(cfg.bridge_layanan_balita||'http://127.0.0.1:3212'),service:'ckg_balita_pusaka_bridge',queue:'queue_balita.json',status:'status_balita'}
};
// Sekolah: satu bridge (3218, bridge_sekolah_semua.js) menjalankan 4 kelompok; antrean & status per kelompok (_k = sd13|sd46|smp|sma).
const URL_SEKOLAH=String(cfg.bridge_sekolah_semua||'http://127.0.0.1:3218');
const SEKOLAH_KUNCI={sd13:{queue:'queue_sd13.json',status:'status_sd13'},sd46:{queue:'queue_sd46.json',status:'status_sd46'},smp:{queue:'queue_smp.json',status:'status_smp'},sma:{queue:'queue_sma.json',status:'status_sma'}};
for(const [jn,label,kunci] of [['SD13','SD Kelas 1-3','sd13'],['SD46','SD Kelas 4-6','sd46'],['SMP','SMP Kelas 7-9','smp'],['SMA','SMA Kelas 10-12','sma'],['SEMUA','Sekolah (semua kelas)','']])
  LAYANAN[jn]={label,url:URL_SEKOLAH,service:'ckg_sekolah_pusaka_bridge',sekolah:true,kunci};
const QUEUE=resolve(process.env.PUSAKA_CKG_DAFTAR_QUEUE||join(ROOT,'data','ckg','pendaftaran_dewasa_queue.json'));
const STATUS_DIR=join(dirname(QUEUE),'status_pendaftaran');
const STATE=join(DIR,'daftar_antre_state.json');
const log=(...a)=>console.log(new Date().toLocaleTimeString('id-ID'),...a);

async function post(a,body,ep=ENDPOINT){
  const r=await fetch(`${ep}?a=${a}`,{method:'POST',headers:{'X-Bot-Token':TOKEN,'X-Bot-Laptop':LAPTOP,'Content-Type':'application/json'},body:JSON.stringify(body||{}),signal:AbortSignal.timeout(60000)});
  const t=await r.text();
  try{return JSON.parse(t)}catch{throw new Error(`Balasan hosting tidak valid (HTTP ${r.status}) dari ${ep.split('/').pop()}?a=${a}${r.redirected?' [dialihkan ke '+r.url.slice(0,80)+']':''} :: ${t.replace(/\s+/g,' ').slice(0,220)}`)}
}
async function kesehatanBridge(base=BRIDGE){
  try{
    const r=await fetch(`${base}/health`,{signal:AbortSignal.timeout(2500)});
    const j=await r.json();
    return r.ok&&j&&j.ok?j:null;
  }catch{return null}
}
function simpanAtomik(file,teks){
  mkdirSync(dirname(file),{recursive:true});
  const tmp=file+'.'+process.pid+'.tmp';
  writeFileSync(tmp,teks,'utf8');
  renameSync(tmp,file);
}
const fileStatus=qid=>join(STATUS_DIR,`${qid}.json`);

function kumpulkanStatus(ids,terkirim){
  const out=[];
  for(const it of ids){
    const rt=bacaJson(fileStatus(it.qid),null);
    if(!rt||rt.id!==it.qid||!rt.status)continue;
    const s={
      db_id:it.db_id,id:it.qid,status:String(rt.status),
      nomor_tiket:rt.nomor_tiket||rt.nomorTiket||'',keterangan:rt.keterangan||'',code:rt.code||'',
      puskesmas_pemeriksa:rt.puskesmas_pemeriksa||'',tanggal_pemeriksaan_sebelumnya:rt.tanggal_pemeriksaan_sebelumnya||'',
      layanan_sebelumnya:rt.layanan_sebelumnya||''
    };
    const sidik=JSON.stringify(s);
    if(terkirim&&terkirim.get(it.qid)===sidik)continue;   // tidak berubah sejak laporan terakhir
    out.push({s,sidik});
  }
  return out;
}

async function laporkan(state,{status,pesan,hapus}){
  const kirim=kumpulkanStatus(state.ids,hapus?null:state.terkirim);
  const res=await post('lapor',{job_id:state.job_id,status,pesan,statuses:kirim.map(k=>k.s)});
  if(!res.ok)throw new Error(res.message||'Laporan ditolak hosting');
  const diterima=new Set(res.diterima||[]);
  for(const k of kirim){
    if(!diterima.has(k.s.id))continue;
    state.terkirim.set(k.s.id,k.sidik);
    if(hapus){try{unlinkSync(fileStatus(k.s.id))}catch{}}   // sudah masuk DB hosting; berkas lama tidak boleh menghantui putaran berikutnya
  }
  return kirim.length;
}
function ringkas(state){
  const h={};
  for(const it of state.ids){const rt=bacaJson(fileStatus(it.qid),null);const st=rt&&rt.status?String(rt.status):'MENUNGGU';h[st]=(h[st]||0)+1;}
  return Object.entries(h).map(([k,v])=>`${k}:${v}`).join(' ');
}
function muatState(){
  const s=bacaJson(STATE,null);
  if(!s||!s.job_id||!Array.isArray(s.ids))return null;
  s.terkirim=new Map();
  return s;
}
function simpanState(s){
  if(!s){try{unlinkSync(STATE)}catch{}return}
  simpanAtomik(STATE,JSON.stringify({job_id:s.job_id,ids:s.ids,mulai:s.mulai,bridge:s.bridge||'dewasa',jenis:s.jenis||'',jumlah:s.jumlah||0}));
}

let state=muatState();
let bridgeMatiBerturut=0;

async function mulaiPutaran(job){
  const items=job.items;
  const ids=items.map(x=>({qid:String(x.id),db_id:Number(x.db_id)}));
  // Hosting adalah sumber kebenaran: hapus berkas status lama milik peserta putaran ini agar tidak menimpa status dari hosting.
  for(const it of ids){try{unlinkSync(fileStatus(it.qid))}catch{}}
  simpanAtomik(QUEUE,JSON.stringify(items));
  const r=await fetch(`${BRIDGE}/run`,{method:'POST',headers:{'Content-Type':'application/json','X-PUSAKA-CKG-DAFTAR':'1'},body:JSON.stringify({queueIds:ids.map(i=>i.qid)}),signal:AbortSignal.timeout(30000)});
  const j=await r.json().catch(()=>({}));
  if(!r.ok||!j.ok){
    const pesan=(j.message||j.error||`Bridge menolak (HTTP ${r.status})`).slice(0,300);
    await post('lapor',{job_id:job.id,status:'GAGAL',pesan,statuses:[]});
    log('Putaran',job.id,'ditolak bridge:',pesan);
    return;
  }
  state={job_id:job.id,ids,mulai:new Date().toISOString(),terkirim:new Map(),bridge:'dewasa'};
  simpanState(state);
  bridgeMatiBerturut=0;
  log('Putaran',job.id,'dimulai:',ids.length,'peserta');
  await post('lapor',{job_id:job.id,status:'BERJALAN',pesan:`Bot dimulai (${ids.length} peserta)`,statuses:[]});
}

// Putaran GABUNGAN: antrean Dewasa ditulis ke berkas lokal (dibaca bot Dewasa di tab-tab gabungan);
// ID Sekolah diteruskan ke bridge Gabungan — bot Sekolah membaca & melapor langsung ke hosting.
async function mulaiPutaranGabungan(job){
  const items=job.items||[];
  const ids=items.map(x=>({qid:String(x.id),db_id:Number(x.db_id)}));
  for(const it of ids){try{unlinkSync(fileStatus(it.qid))}catch{}}
  if(items.length)simpanAtomik(QUEUE,JSON.stringify(items));
  const ln=job.lanes||{};
  const d1=ln.d1||[],d2=ln.d2||[],d3=ln.d3||[],sek=(job.sekolah||[]).map(Number);
  const body={versi:4,sekolahIds:sek,dewasa1Ids:d1,dewasa2Ids:d2,dewasa3Ids:d3,dewasaIds:[...d1,...d2,...d3],limit:Math.max(1,Number(job.limit)||Math.max(d1.length,d2.length,d3.length,sek.length,1))};
  const r=await fetch(`${BRIDGE_G}/run`,{method:'POST',headers:{'Content-Type':'application/json','X-PUSAKA-CKG-GABUNGAN':'1'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
  const j=await r.json().catch(()=>({}));
  if(!r.ok||!j.ok){
    const pesan=(j.message||j.error||`Bridge Gabungan menolak (HTTP ${r.status})`).slice(0,300);
    await post('lapor',{job_id:job.id,status:'GAGAL',pesan,statuses:[]});
    log('Putaran gabungan',job.id,'ditolak bridge:',pesan);
    return;
  }
  state={job_id:job.id,ids,mulai:new Date().toISOString(),terkirim:new Map(),bridge:'gabungan'};
  simpanState(state);
  bridgeMatiBerturut=0;
  log('Putaran gabungan',job.id,'dimulai: Dewasa',ids.length,'+ Sekolah',sek.length);
  await post('lapor',{job_id:job.id,status:'BERJALAN',pesan:`Gabungan dimulai (Dewasa ${ids.length}, Sekolah ${sek.length})`,statuses:[]});
}

// Putaran PENDAFTARAN SEKOLAH: bot Sekolah (mode server) membaca dan melapor langsung ke hosting
// (pagar_bambu_ckg_sekolah_bot.php); poller hanya menyuruh bridge 3212 memproses ID siswa dan memantau sampai selesai.
async function mulaiPutaranSekolah(job){
  const sek=(job.sekolah||[]).map(Number).filter(n=>Number.isInteger(n)&&n>0);
  const r=await fetch(`${BRIDGE_S}/run`,{method:'POST',headers:{'Content-Type':'application/json','X-PUSAKA-CKG-SEKOLAH':'1'},body:JSON.stringify({queueIds:sek,limit:sek.length}),signal:AbortSignal.timeout(30000)});
  const j=await r.json().catch(()=>({}));
  if(!r.ok||!j.ok){
    const pesan=(j.message||j.error||`Bridge Sekolah menolak (HTTP ${r.status})`).slice(0,300);
    await post('lapor',{job_id:job.id,status:'GAGAL',pesan,statuses:[]});
    log('Putaran sekolah',job.id,'ditolak bridge:',pesan);
    return;
  }
  state={job_id:job.id,ids:[],mulai:new Date().toISOString(),terkirim:new Map(),bridge:'sekolah',jumlah:sek.length};
  simpanState(state);
  bridgeMatiBerturut=0;
  log('Putaran sekolah',job.id,'dimulai:',sek.length,'siswa');
  await post('lapor',{job_id:job.id,status:'BERJALAN',pesan:`Bot Sekolah dimulai (${sek.length} siswa)`,statuses:[]});
}

// ================= PELAYANAN CKG (Dewasa/Lansia/Bayi/Balita) =================
// it = {qid,k}; peserta sekolah memakai folder status kelompoknya (k), pelayanan lain folder jenisnya.
const statusDirL=(jenis,k)=>join(DATA_CKG,LAYANAN[jenis].sekolah?(SEKOLAH_KUNCI[k]||SEKOLAH_KUNCI.sd13).status:LAYANAN[jenis].status);
const fileStatusL=(jenis,qid,k)=>join(statusDirL(jenis,k),`${qid}.json`);
function kumpulkanStatusL(st,terkirim){
  const out=[];
  for(const it of st.ids){
    const rt=bacaJson(fileStatusL(st.jenis,it.qid,it.k),null);
    if(!rt||rt.id!==it.qid||!rt.status)continue;
    const s={id:it.qid,status:String(rt.status),progress:rt.progress||'',tahap:rt.tahap||'',updated_at:rt.updated_at||''};
    if(it.k)s.kelompok=it.k;
    const sidik=JSON.stringify(s);
    if(terkirim&&terkirim.get(it.qid)===sidik)continue;
    out.push({s,sidik});
  }
  return out;
}
async function laporkanL(st,{status,pesan,hapus}){
  const kirim=kumpulkanStatusL(st,hapus?null:st.terkirim);
  const res=await post('lapor',{job_id:st.job_id,status,pesan,statuses:kirim.map(k=>k.s)},ENDPOINT_L);
  if(!res.ok)throw new Error(res.message||'Laporan ditolak hosting');
  const diterima=new Set(res.diterima||[]);
  for(const k of kirim){
    if(!diterima.has(k.s.id))continue;
    st.terkirim.set(k.s.id,k.sidik);
    if(hapus){try{unlinkSync(fileStatusL(st.jenis,k.s.id,k.s.kelompok))}catch{}}
  }
  return kirim.length;
}
function ringkasL(st){
  const h={};
  for(const it of st.ids){const rt=bacaJson(fileStatusL(st.jenis,it.qid,it.k),null);const x=rt&&rt.status?String(rt.status):'MENUNGGU';h[x]=(h[x]||0)+1;}
  return Object.entries(h).map(([k,v])=>`${k}:${v}`).join(' ');
}
async function mulaiPutaranLayanan(job,h){
  const L=LAYANAN[job.jenis];
  if(!L||!h){
    const nama=L?L.label:job.jenis;
    await post('lapor',{job_id:job.id,status:'GAGAL',pesan:`Penghubung bot ${nama} belum menyala di laptop. Jalankan ${L&&L.sekolah?'JALANKAN_BRIDGE_SEKOLAH_SEMUA':'JALANKAN_BRIDGE_'+String(job.jenis).toUpperCase()}.cmd lalu ulangi.`,statuses:[]},ENDPOINT_L);
    log('Putaran pelayanan',job.id,'ditolak: bridge',nama,'belum aktif');
    return;
  }
  const items=(job.items||[]).filter(x=>x&&/^[a-f0-9]{16}$/.test(String(x.id)));
  const kunciItem=x=>L.sekolah?String(x._k||L.kunci||''):'';
  const ids=items.map(x=>L.sekolah?{qid:String(x.id),k:kunciItem(x)}:{qid:String(x.id)});
  if(L.sekolah&&ids.some(i=>!SEKOLAH_KUNCI[i.k])){
    await post('lapor',{job_id:job.id,status:'GAGAL',pesan:'Data antrean Sekolah tidak memuat kelompok yang dikenal.',statuses:[]},ENDPOINT_L);
    log('Putaran pelayanan',job.id,'ditolak: kelompok sekolah tidak dikenal');
    return;
  }
  for(const it of ids){try{unlinkSync(fileStatusL(job.jenis,it.qid,it.k))}catch{}}
  const tulisAntrean=(berkas,daftar)=>{
    if(existsSync(berkas)){                                // antrean lokal lama dicadangkan sekali per hari sebelum ditimpa
      const cad=`${berkas}.sebelum-hosting-${new Date().toISOString().slice(0,10).replace(/-/g,'')}`;
      if(!existsSync(cad)){try{writeFileSync(cad,readFileSync(berkas))}catch{}}
    }
    simpanAtomik(berkas,JSON.stringify(daftar,null,2));
  };
  let badan;
  if(L.sekolah){
    const sumber={};
    for(const kn of Object.keys(SEKOLAH_KUNCI)){
      const dik=items.filter(x=>kunciItem(x)===kn).map(({_k,...sisa})=>sisa);
      if(!dik.length)continue;
      tulisAntrean(join(DATA_CKG,SEKOLAH_KUNCI[kn].queue),dik);
      sumber[kn]=dik.map(x=>String(x.id));
    }
    badan={sumber};
  }else{
    tulisAntrean(join(DATA_CKG,L.queue),items);
    badan={queueIds:ids.map(i=>i.qid)};
  }
  const r=await fetch(`${L.url}/run`,{method:'POST',headers:{'Content-Type':'application/json','X-PUSAKA-CKG':'1'},body:JSON.stringify(badan),signal:AbortSignal.timeout(30000)});
  const j=await r.json().catch(()=>({}));
  if(!r.ok||!j.ok){
    const pesan=(j.message||j.error||`Bridge ${L.label} menolak (HTTP ${r.status})`).slice(0,300);
    await post('lapor',{job_id:job.id,status:'GAGAL',pesan,statuses:[]},ENDPOINT_L);
    log('Putaran pelayanan',job.id,'ditolak bridge:',pesan);
    return;
  }
  state={job_id:job.id,ids,mulai:new Date().toISOString(),terkirim:new Map(),bridge:'layanan',jenis:job.jenis};
  simpanState(state);
  bridgeMatiBerturut=0;
  log('Putaran pelayanan',job.id,L.label,'dimulai:',ids.length,'pasien');
  await post('lapor',{job_id:job.id,status:'BERJALAN',pesan:`Bot ${L.label} dimulai (${ids.length} pasien)`,statuses:[]},ENDPOINT_L);
}

async function siklus(){
  // Semua bridge dicek BERSAMAAN (dulu satu per satu).
  const urls=[...new Set([BRIDGE,BRIDGE_G,BRIDGE_S,...Object.values(LAYANAN).map(L=>L.url)])];
  const hasil=await Promise.all(urls.map(u=>kesehatanBridge(u)));
  const cacheUrl=new Map(urls.map((u,i)=>[u,hasil[i]]));
  const hD0=cacheUrl.get(BRIDGE), hG=cacheUrl.get(BRIDGE_G), hS0=cacheUrl.get(BRIDGE_S);
  const hD=hD0&&hD0.service==='ckg_dewasa_pendaftaran_bridge'?hD0:null;   // port 3213 juga dipakai bridge Lansia/Bayi
  const hS=hS0&&hS0.service==='ckg_sekolah_pendaftaran_bridge'?hS0:null;      // 3212 juga dipakai bridge Balita
  const hL={};                                                              // bridge pelayanan menurut jenis
  for(const [jn,L] of Object.entries(LAYANAN)){
    const x=cacheUrl.get(L.url);
    hL[jn]=x&&x.service===L.service?x:null;
  }
  const semua=[...cacheUrl.values()].filter(Boolean);
  const adaJalan=semua.some(x=>x.running);
  const stL=state&&state.bridge==='layanan';
  const h=stL?hL[state.jenis]:(state&&state.bridge==='gabungan'?hG:(state&&state.bridge==='sekolah'?hS:hD));      // bridge milik putaran yang sedang berjalan
  if(Date.now()-detakTerakhir>=JEDA_DETAK){                               // detak ke hosting tiap 10 dtk (bukan tiap siklus)
    detakTerakhir=Date.now();
    await Promise.all([
      post('detak',{bridge_ok:!!(hD||hG),bridge_dewasa:!!hD,bridge_gabungan:!!hG,bridge_sekolah:!!hS,running:adaJalan,counts:hD?hD.counts:null,job_id:state&&!stL?state.job_id:0}),
      post('detak',{bridges:Object.fromEntries(Object.entries(hL).map(([k,v])=>[k,!!v])),running:adaJalan,job_id:stL?state.job_id:0},ENDPOINT_L)
    ]);
  }

  if(state){
    const sekS=state.bridge==='sekolah';
    const lap=stL?laporkanL:laporkan, rng=stL?ringkasL:(sekS?(()=>'bot melapor langsung ke server'):ringkas);
    if(h&&h.running){
      bridgeMatiBerturut=0;
      const n=await lap(state,{status:'BERJALAN',pesan:rng(state),hapus:false});
      if(n)log('Progres putaran',state.job_id,rng(state));
      return;
    }
    if(!h){
      bridgeMatiBerturut++;
      if(bridgeMatiBerturut<3)return;                     // beri kesempatan bridge hidup lagi
    }
    // Bot berhenti: laporan akhir lalu bersihkan berkas status yang sudah diterima hosting.
    const ringkasan=rng(state);
    const sukses=!!(h&&h.lastExit?h.lastExit.ok!==false:h);
    await lap(state,{status:sukses?'SELESAI':'GAGAL',pesan:(sukses?'Selesai. ':'Bridge/bot berhenti tidak normal. ')+ringkasan,hapus:true});
    log('Putaran',state.job_id,sukses?'selesai':'berhenti tidak normal','-',ringkasan);
    state=null;simpanState(null);
    return;
  }

  if(adaJalan)return;                                      // satu akun SATUSEHAT: ambil pekerjaan hanya bila tidak ada bot lain berjalan
  if(!hD&&!hG&&!hS){
    if(!Object.values(hL).some(Boolean))return;
    const dl=await post('ambil',{},ENDPOINT_L);
    if(!dl.ok||!dl.job)return;
    log('Pekerjaan baru: pelayanan',dl.job.jenis,'putaran',dl.job.id,'-',(dl.job.items||[]).length,'pasien');
    await mulaiPutaranLayanan(dl.job,hL[dl.job.jenis]);
    return;
  }
  const d=await post('ambil');
  if(!d.ok||!d.job){
    if(Object.values(hL).some(Boolean)){                    // tidak ada antrean pendaftaran -> cek antrean pelayanan
      const dl=await post('ambil',{},ENDPOINT_L);
      if(dl.ok&&dl.job){
        log('Pekerjaan baru: pelayanan',dl.job.jenis,'putaran',dl.job.id,'-',(dl.job.items||[]).length,'pasien');
        await mulaiPutaranLayanan(dl.job,hL[dl.job.jenis]);
      }
    }
    return;
  }
  if(d.job.tipe==='SEKOLAH'){
    log('Pekerjaan baru: pendaftaran sekolah putaran',d.job.id,'-',(d.job.sekolah||[]).length,'siswa');
    if(!hS){
      await post('lapor',{job_id:d.job.id,status:'GAGAL',pesan:'Bridge Sekolah (port 3212, mode server) belum aktif di laptop. Jalankan JALANKAN_BRIDGE_SEKOLAH_SERVER.cmd lalu ulangi.',statuses:[]});
      return;
    }
    await mulaiPutaranSekolah(d.job);
    return;
  }
  if(d.job.tipe==='GABUNGAN'){
    log('Pekerjaan baru: putaran gabungan',d.job.id,'- Dewasa',d.job.items.length,'+ Sekolah',(d.job.sekolah||[]).length);
    if(!hG){
      await post('lapor',{job_id:d.job.id,status:'GAGAL',pesan:'Bridge Gabungan (port 3214) belum aktif di laptop. Jalankan JALANKAN_BRIDGE_GABUNGAN_SERVER.cmd lalu ulangi.',statuses:[]});
      return;
    }
    await mulaiPutaranGabungan(d.job);
    return;
  }
  if(!hD){
    await post('lapor',{job_id:d.job.id,status:'GAGAL',pesan:'Bridge Dewasa (port 3213) belum aktif di laptop. Jalankan bridge lalu ulangi.',statuses:[]});
    return;
  }
  log('Pekerjaan baru: putaran',d.job.id,'-',d.job.items.length,'peserta');
  await mulaiPutaran(d.job);
}

log('Poller Pendaftaran CKG Dewasa + Gabungan + Sekolah + Pelayanan jalan.');
log('Hosting :',BASE,'| Laptop:',LAPTOP);
log('Bridge  :',BRIDGE,'| Gabungan:',BRIDGE_G,'| Sekolah:',BRIDGE_S);
log('Antrean :',QUEUE);
if(state)log('Melanjutkan putaran',state.job_id,'(poller sempat berhenti).');
let galatBerturut=0;
for(;;){
  try{await siklus();galatBerturut=0;}
  catch(e){galatBerturut++;if(galatBerturut===1||galatBerturut%10===0)log('Galat:',e.message);}
  await new Promise(r=>setTimeout(r,(state||galatBerturut>0)?JEDA_KERJA:JEDA_SIAGA));
}
