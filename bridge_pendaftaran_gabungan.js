const http = require('http');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const dotenv = require('dotenv');

/*
|--------------------------------------------------------------------------
| BRIDGE PENDAFTARAN CKG GABUNGAN (DEWASA 1 + DEWASA 2 + SEKOLAH, 1 SESI LOGIN)
|--------------------------------------------------------------------------
| Taruh file ini SEJAJAR dengan main_pendaftaran_gabungan.js, yaitu di
| folder ckg_bot_modular_MODULAR.
|
| Bridge ini TIDAK menggantikan bridge lama:
| - Bridge Sekolah  (port 3212) tetap apa adanya.
| - Bridge Dewasa   (port 3213) tetap apa adanya.
| - Bridge Gabungan (port 3214) = file ini, opsi tambahan.
|
| Pola dibuat semirip mungkin dengan 2 bridge lama (originDiizinkan, cors,
| /health, /run, spawn stdio:'inherit') supaya perilakunya mudah ditebak.
|
| v0.2 (2026-09-28): 3 JALUR. /run menerima TIGA daftar ID sekaligus
| dalam satu body, tetap TERPISAH sampai ke bot (sekolahIds, dewasa1Ids,
| dewasa2Ids).
|
| v0.3 (2026-09-28): 4 JALUR. /run sekarang menerima EMPAT daftar ID
| sekaligus dalam satu body, tetap TERPISAH sampai ke bot:
|   { sekolahIds: [1919, 1920], dewasa1Ids: ["d68a680e2d13c73c"],
|     dewasa2Ids: ["a1b2c3d4e5f60718"], dewasa3Ids: [...], limit: 25 }
| sekolahIds  -> env PUSAKA_CKG_SEKOLAH_IDS       (angka id database)
| dewasa1Ids  -> env PUSAKA_CKG_DEWASA1_IDS       (16 karakter hex)
| dewasa2Ids  -> env PUSAKA_CKG_DEWASA2_IDS       (16 karakter hex)
| dewasa3Ids  -> env PUSAKA_CKG_DEWASA3_IDS       (16 karakter hex)
|
| KOMPATIBILITAS LAMA: body tanpa dewasa1Ids/dewasa2Ids/dewasa3Ids tapi
| dengan dewasaIds (bentuk v0.1) tetap diterima — dipakai sebagai Dewasa 1
| saja (Dewasa 2 & 3 kosong), supaya halaman/lawan bicara lama tidak
| langsung rusak. Halaman gabungan versi 4 jalur SELALU mengirim
| dewasa1Ids, dewasa2Ids, DAN dewasa3Ids (boleh salah satu kosong array
| []), jadi jalur ini otomatis terpakai begitu halaman diperbarui.
*/

const envCandidates = [
  process.env.PUSAKA_CKG_GABUNGAN_ENV,
  path.join(__dirname, '.env'),
  path.join(__dirname, 'CKG_SEKOLAH_PENDAFTARAN_v0_1', '.env'),
  path.join(__dirname, 'CKG_DEWASA_PENDAFTARAN_PUSAKA_V0_2_1', '.env')
].filter(Boolean);
for (const envPath of envCandidates) {
  if (fs.existsSync(envPath)) dotenv.config({ path: envPath, override: false });
}

const BUILD = '0.3';
const PORT = Number(process.env.PUSAKA_CKG_GABUNGAN_PORT || 3214);
const SCRIPT = path.join(__dirname, 'main_pendaftaran_gabungan.js');

let child = null;
let lastExit = null;

function originDiizinkan(origin) {
  if (!origin) return true;
  if (process.env.PUSAKA_ORIGIN && origin === process.env.PUSAKA_ORIGIN) return true;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.test');
  } catch (_) { return false; }
}

function cors(req, res) {
  const origin = req.headers.origin || '';
  if (origin && originDiizinkan(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-PUSAKA-CKG-GABUNGAN');
  res.setHeader('Cache-Control', 'no-store');
}

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function bacaBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        const e = new Error('Permintaan terlalu besar.');
        e.code = 'BODY_TERLALU_BESAR';
        reject(e);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text ? JSON.parse(text) : {});
      } catch (_) {
        const e = new Error('Data permintaan tidak valid.');
        e.code = 'BODY_TIDAK_VALID';
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

// ID Sekolah = id baris database (integer positif), sama seperti bridge 3212.
function validasiSekolahIds(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    const e = new Error('Daftar antrean Sekolah tidak valid.');
    e.code = 'SEKOLAH_IDS_TIDAK_VALID';
    throw e;
  }
  const ids = [...new Set(value.map(Number).filter(x => Number.isInteger(x) && x > 0))];
  if (ids.length > 2000) {
    const e = new Error('Antrean Sekolah terlalu banyak.');
    e.code = 'SEKOLAH_TERLALU_BANYAK';
    throw e;
  }
  return ids;
}

// ID Dewasa = 16 karakter hex, sama seperti bridge 3213. `label` dipakai
// di pesan error supaya operator tahu jalur mana yang bermasalah.
function validasiDewasaIds(value, label) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    const e = new Error(`Daftar antrean ${label} tidak valid.`);
    e.code = 'DEWASA_IDS_TIDAK_VALID';
    throw e;
  }
  const ids = [...new Set(value.map(v => String(v || '').trim()).filter(Boolean))];
  if (ids.some(id => !/^[a-f0-9]{16}$/.test(id))) {
    const e = new Error(`ID antrean ${label} tidak valid.`);
    e.code = 'DEWASA_ID_TIDAK_VALID';
    throw e;
  }
  if (ids.length > 5000) {
    const e = new Error(`Antrean ${label} terlalu banyak.`);
    e.code = 'DEWASA_TERLALU_BANYAK';
    throw e;
  }
  return ids;
}

function mulaiBot(body) {
  if (child) {
    const e = new Error('Bot gabungan sedang berjalan.');
    e.code = 'BOT_SEDANG_BERJALAN';
    throw e;
  }
  if (!fs.existsSync(SCRIPT)) {
    const e = new Error(`main_pendaftaran_gabungan.js tidak ditemukan: ${SCRIPT}`);
    e.code = 'SCRIPT_TIDAK_ADA';
    throw e;
  }

  const sekolahSemua = validasiSekolahIds(body && body.sekolahIds);

  // Kompatibilitas: kalau halaman lama masih mengirim dewasaIds tanpa
  // dewasa1Ids/dewasa2Ids/dewasa3Ids, perlakukan sebagai Dewasa 1 saja.
  const adaJalurBaru = (body && (
    body.dewasa1Ids !== undefined || body.dewasa2Ids !== undefined || body.dewasa3Ids !== undefined
  ));
  const dewasa1Semua = adaJalurBaru
    ? validasiDewasaIds(body && body.dewasa1Ids, 'Dewasa 1')
    : validasiDewasaIds(body && body.dewasaIds, 'Dewasa');
  const dewasa2Semua = adaJalurBaru
    ? validasiDewasaIds(body && body.dewasa2Ids, 'Dewasa 2')
    : [];
  const dewasa3Semua = adaJalurBaru
    ? validasiDewasaIds(body && body.dewasa3Ids, 'Dewasa 3')
    : [];

  // Cegah 1 pasien diproses 2 tab sekaligus (jaring pengaman tambahan,
  // main_pendaftaran_gabungan.js juga mengecek ini) — dicek tiap pasangan.
  const jalurDewasaSemua = [['Dewasa 1', dewasa1Semua], ['Dewasa 2', dewasa2Semua], ['Dewasa 3', dewasa3Semua]];
  for (let i = 0; i < jalurDewasaSemua.length; i++) {
    for (let j = i + 1; j < jalurDewasaSemua.length; j++) {
      for (const id of jalurDewasaSemua[i][1]) {
        if (jalurDewasaSemua[j][1].includes(id)) {
          const e = new Error(`ID antrean ${id} ada di ${jalurDewasaSemua[i][0]} DAN ${jalurDewasaSemua[j][0]} — tidak boleh tumpang tindih.`);
          e.code = 'DEWASA_TUMPANG_TINDIH';
          throw e;
        }
      }
    }
  }

  if (!sekolahSemua.length && !dewasa1Semua.length && !dewasa2Semua.length && !dewasa3Semua.length) {
    const e = new Error('Tidak ada antrean Sekolah maupun Dewasa yang dipilih.');
    e.code = 'ANTREAN_KOSONG';
    throw e;
  }

  // limit berlaku untuk MASING-MASING jalur, bukan gabungan semuanya,
  // supaya jumlah per putaran tiap jalur tetap bisa diprediksi petugas.
  const limitRaw = Number(body && body.limit);
  const limit = Number.isInteger(limitRaw) && limitRaw > 0
    ? limitRaw
    : Math.max(sekolahSemua.length, dewasa1Semua.length, dewasa2Semua.length, dewasa3Semua.length);

  const sekolahIds = sekolahSemua.slice(0, limit);
  const dewasa1Ids = dewasa1Semua.slice(0, limit);
  const dewasa2Ids = dewasa2Semua.slice(0, limit);
  const dewasa3Ids = dewasa3Semua.slice(0, limit);

  const env = {
    ...process.env,
    PUSAKA_CKG_SEKOLAH_IDS: sekolahIds.join(','),
    // Selalu di-set (walau string kosong) supaya
    // main_pendaftaran_gabungan.js mendeteksi "jalur baru aktif" dan
    // TIDAK jatuh ke mode kompatibilitas lama (lihat tentukanJalurDewasa()
    // di file itu — dicek lewat `!== undefined`, jadi string kosong tetap
    // dianggap ada).
    PUSAKA_CKG_DEWASA1_IDS: dewasa1Ids.join(','),
    PUSAKA_CKG_DEWASA2_IDS: dewasa2Ids.join(','),
    PUSAKA_CKG_DEWASA3_IDS: dewasa3Ids.join(',')
  };

  child = spawn(process.execPath, [SCRIPT], {
    cwd: __dirname,
    env,
    stdio: 'inherit',
    windowsHide: false
  });

  const pid = child.pid;
  lastExit = null;
  child.once('error', err => {
    lastExit = { ok: false, code: null, message: err.message, at: new Date().toISOString() };
    child = null;
  });
  child.once('exit', (code, signal) => {
    lastExit = { ok: code === 0, code, signal: signal || null, at: new Date().toISOString() };
    child = null;
  });

  return {
    pid,
    sekolah: sekolahIds.length,
    dewasa1: dewasa1Ids.length,
    dewasa2: dewasa2Ids.length,
    dewasa3: dewasa3Ids.length
  };
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') {
    if (!originDiizinkan(req.headers.origin || '')) return json(res, 403, { ok: false, error: 'ORIGIN_DITOLAK' });
    res.writeHead(204); return res.end();
  }
  if (!originDiizinkan(req.headers.origin || '')) return json(res, 403, { ok: false, error: 'ORIGIN_DITOLAK' });

  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/health') {
    return json(res, 200, {
      ok: true,
      service: 'ckg_gabungan_pendaftaran_bridge',
      build: BUILD,
      running: Boolean(child),
      pid: child ? child.pid : null,
      script: SCRIPT,
      lastExit
    });
  }

  if (req.method === 'POST' && url.pathname === '/run') {
    if (req.headers['x-pusaka-ckg-gabungan'] !== '1') {
      return json(res, 403, { ok: false, error: 'HEADER_PUSAKA_WAJIB' });
    }
    try {
      const body = await bacaBody(req);
      const started = mulaiBot(body);
      return json(res, 202, {
        ok: true,
        running: true,
        pid: started.pid,
        sekolah: started.sekolah,
        dewasa1: started.dewasa1,
        dewasa2: started.dewasa2,
        dewasa3: started.dewasa3,
        // Kompatibilitas: field lama `dewasa` = jumlah gabungan Dewasa 1+2+3.
        dewasa: started.dewasa1 + started.dewasa2 + started.dewasa3,
        message: `Bot gabungan mulai: ${started.sekolah} siswa + Dewasa 1: ${started.dewasa1} + Dewasa 2: ${started.dewasa2} + Dewasa 3: ${started.dewasa3} (1 sesi login).`
      });
    } catch (err) {
      return json(res, err.code === 'BOT_SEDANG_BERJALAN' ? 409 : 400, {
        ok: false,
        error: err.code || 'GAGAL_MENJALANKAN_BOT',
        message: err.message
      });
    }
  }

  return json(res, 404, { ok: false, error: 'NOT_FOUND' });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('============================================');
  console.log(' BRIDGE PENDAFTARAN CKG GABUNGAN SIAP');
  console.log('============================================');
  console.log(`Build  : v${BUILD}`);
  console.log(`Alamat : http://127.0.0.1:${PORT}`);
  console.log(`Script : ${SCRIPT}`);
  console.log('Dewasa 1 + Dewasa 2 + Dewasa 3 + Sekolah berbagi 1 sesi login SATUSEHAT (hingga 4 tab).');
  console.log('Bridge Sekolah (3212) & Dewasa (3213) tidak disentuh.');
  console.log('Biarkan jendela ini tetap terbuka.');
});
