const http = require('http');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const BRIDGE_BUILD = 'semua-1.0';

require('dotenv').config({
  path: path.join(__dirname, '.env')
});

const PORT = Number(process.env.PUSAKA_SEMUA_PORT || 3218);
const DATA_DIR = path.resolve(__dirname, '..', '..', '..', 'data', 'ckg');
// Kunci kelompok -> berkas antrean & folder status (sama dengan halaman PUSAKA tiap kelompok).
const ANTREAN = {
  sd13: { file: 'queue_sd13.json', dir: 'status_sd13' },
  sd46: { file: 'queue_sd46.json', dir: 'status_sd46' },
  smp: { file: 'queue_smp.json', dir: 'status_smp' },
  sma: { file: 'queue_sma.json', dir: 'status_sma' }
};

let child = null;
let lastExit = null;

function originDiizinkan(origin) {
  if (!origin) return true;

  if (
    process.env.PUSAKA_ORIGIN &&
    origin === process.env.PUSAKA_ORIGIN
  ) {
    return true;
  }

  try {
    const hostname = new URL(origin).hostname.toLowerCase();
    return (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1' ||
      hostname.endsWith('.test')
    );
  } catch (_) {
    return false;
  }
}

function cors(req, res) {
  const origin = req.headers.origin || '';

  if (origin && originDiizinkan(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-PUSAKA-CKG');
  res.setHeader('Cache-Control', 'no-store');
}

function kirimJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function bacaAntrean(kunci) {
  try {
    const q = JSON.parse(fs.readFileSync(path.join(DATA_DIR, ANTREAN[kunci].file), 'utf8'));
    return Array.isArray(q) ? q : [];
  } catch (_) {
    return [];
  }
}

function statusItem(kunci, item) {
  let status = String(item.status || 'MENUNGGU').toUpperCase();
  const id = String(item.id || '');
  if (/^[a-f0-9]{16}$/.test(id)) {
    try {
      const rt = JSON.parse(fs.readFileSync(path.join(DATA_DIR, ANTREAN[kunci].dir, `${id}.json`), 'utf8'));
      if (rt && rt.id === id && rt.status) status = String(rt.status).toUpperCase();
    } catch (_) {}
  }
  return status;
}

function hitungStatus(pilihan = null) {
  const counts = { MENUNGGU: 0, DIPROSES: 0, SELESAI: 0, GAGAL: 0 };
  for (const kunci of Object.keys(ANTREAN)) {
    const allowed = pilihan && pilihan[kunci] ? new Set(pilihan[kunci]) : null;
    if (pilihan && !allowed) continue;
    for (const item of bacaAntrean(kunci)) {
      if (allowed && !allowed.has(String(item.id || ''))) continue;
      const st = statusItem(kunci, item);
      if (Object.prototype.hasOwnProperty.call(counts, st)) counts[st]++;
    }
  }
  return counts;
}

// body.sumber = { sd13: [id,...], sd46: [...], smp: [...], sma: [...] }
function validasiSumber(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    const err = new Error('Daftar antrean dari dashboard tidak tersedia.');
    err.code = 'DAFTAR_ANTREAN_WAJIB';
    throw err;
  }
  const hasil = {};
  let total = 0;
  for (const kunci of Object.keys(value)) {
    if (!ANTREAN[kunci]) {
      const err = new Error('Kelompok antrean tidak dikenal: ' + kunci);
      err.code = 'KELOMPOK_TIDAK_VALID';
      throw err;
    }
    if (!Array.isArray(value[kunci])) continue;
    const ids = [...new Set(value[kunci].map(x => String(x || '').trim()))];
    if (!ids.length) continue;
    if (ids.some(id => !/^[a-f0-9]{16}$/.test(id))) {
      const err = new Error('ID antrean dari dashboard tidak valid.');
      err.code = 'ID_ANTREAN_TIDAK_VALID';
      throw err;
    }
    const dikenal = new Set(bacaAntrean(kunci).map(item => String(item && item.id || '')));
    if (ids.some(id => !dikenal.has(id))) {
      const err = new Error('Sebagian antrean tidak ditemukan. Muat ulang dashboard.');
      err.code = 'ANTREAN_TIDAK_DITEMUKAN';
      throw err;
    }
    hasil[kunci] = ids;
    total += ids.length;
  }
  if (total < 1 || total > 5000) {
    const err = new Error('Tidak ada antrean hari ini yang siap diproses.');
    err.code = 'ANTREAN_KOSONG';
    throw err;
  }
  return hasil;
}

function bacaJsonBody(req, maxBytes = 128 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        const err = new Error('Permintaan terlalu besar.');
        err.code = 'BODY_TERLALU_BESAR';
        reject(err);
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
        const err = new Error('Data permintaan tidak valid.');
        err.code = 'BODY_TIDAK_VALID';
        reject(err);
      }
    });

    req.on('error', reject);
  });
}

function mulaiBot(sumberInput) {
  if (child) {
    const err = new Error('Bot sedang berjalan. Tunggu proses sebelumnya selesai.');
    err.code = 'BOT_SEDANG_BERJALAN';
    throw err;
  }

  const pilihan = validasiSumber(sumberInput);
  const counts = hitungStatus(pilihan);
  const siap = counts.MENUNGGU + counts.GAGAL + counts.DIPROSES;

  if (siap < 1) {
    const err = new Error('Tidak ada pasien menunggu atau gagal untuk diproses.');
    err.code = 'ANTREAN_KOSONG';
    throw err;
  }

  const gabungan = Object.keys(pilihan).map(kunci => ({
    queue: path.join(DATA_DIR, ANTREAN[kunci].file),
    dir: ANTREAN[kunci].dir,
    ids: pilihan[kunci]
  }));

  const script = path.join(__dirname, 'main_sekolah.js');

  child = spawn(
    process.execPath,
    [script],
    {
      cwd: __dirname,
      env: {
        ...process.env,
        PUSAKA_SEKOLAH_GABUNGAN: JSON.stringify(gabungan)
      },
      stdio: 'inherit',
      windowsHide: false
    }
  );

  const pid = child.pid;
  lastExit = null;

  child.once('error', (err) => {
    lastExit = { ok: false, code: null, message: err.message, at: new Date().toISOString() };
    child = null;
  });

  child.once('exit', (code, signal) => {
    lastExit = { ok: code === 0, code, signal: signal || null, at: new Date().toISOString() };
    child = null;
  });

  return { pid, counts };
}

const server = http.createServer(async (req, res) => {
  cors(req, res);

  if (req.method === 'OPTIONS') {
    if (!originDiizinkan(req.headers.origin || '')) {
      return kirimJson(res, 403, { ok: false, error: 'ORIGIN_DITOLAK' });
    }
    res.writeHead(204);
    return res.end();
  }

  if (!originDiizinkan(req.headers.origin || '')) {
    return kirimJson(res, 403, { ok: false, error: 'ORIGIN_DITOLAK' });
  }

  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/health') {
    return kirimJson(res, 200, {
      ok: true,
      service: 'ckg_sekolah_pusaka_bridge',
      build: BRIDGE_BUILD,
      running: Boolean(child),
      pid: child ? child.pid : null,
      counts: hitungStatus(),
      lastExit
    });
  }

  if (req.method === 'POST' && url.pathname === '/run') {
    if (req.headers['x-pusaka-ckg'] !== '1') {
      return kirimJson(res, 403, { ok: false, error: 'HEADER_PUSAKA_WAJIB' });
    }

    try {
      const body = await bacaJsonBody(req);
      const started = mulaiBot(body.sumber);
      return kirimJson(res, 202, {
        ok: true,
        running: true,
        pid: started.pid,
        counts: started.counts,
        message: 'Bot mulai memproses antrean PUSAKA.'
      });
    } catch (err) {
      const status = err.code === 'BOT_SEDANG_BERJALAN' ? 409 : 400;
      return kirimJson(res, status, {
        ok: false,
        error: err.code || 'GAGAL_MENJALANKAN_BOT',
        message: err.message
      });
    }
  }

  return kirimJson(res, 404, { ok: false, error: 'NOT_FOUND' });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('============================================');
  console.log(' BRIDGE CKG SEKOLAH SEMUA KELAS DARI PUSAKA SIAP');
  console.log('============================================');
  console.log(`Build  : v${BRIDGE_BUILD}`);
  console.log(`Alamat : http://127.0.0.1:${PORT}`);
  console.log(`Antrean: ${DATA_DIR} (SD 1-3, SD 4-6, SMP, SMA)`);
  console.log('Biarkan jendela ini tetap terbuka saat bekerja.');
});
