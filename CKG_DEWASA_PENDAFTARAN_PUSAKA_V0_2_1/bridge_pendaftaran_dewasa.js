const http = require('http');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const BUILD = '0.2';

const dotenv = require('dotenv');
const envCandidates = [
  process.env.PUSAKA_CKG_DAFTAR_ENV,
  path.join(__dirname, '.env'),
  path.join(__dirname, '..', 'CKG_DEWASA_MULTI_PASIEN_PUSAKA_V1_2', '.env')
].filter(Boolean);
for (const envPath of envCandidates) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
    break;
  }
}

const PORT = Number(process.env.PUSAKA_CKG_DAFTAR_PORT || 3213);
const QUEUE_PATH = path.resolve(
  process.env.PUSAKA_CKG_DAFTAR_QUEUE ||
  path.join(__dirname, '..', '..', '..', 'data', 'ckg', 'pendaftaran_dewasa_queue.json')
);
const STATUS_DIR = path.join(path.dirname(QUEUE_PATH), 'status_pendaftaran');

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
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,X-PUSAKA-CKG-DAFTAR');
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

function bacaJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}

function validasiQueueIds(value) {
  if (!Array.isArray(value)) {
    const e = new Error('Daftar antrean dari PUSAKA tidak tersedia.');
    e.code = 'DAFTAR_ANTREAN_WAJIB';
    throw e;
  }
  const ids = [...new Set(value.map(v => String(v || '').trim()))];
  if (ids.length < 1 || ids.length > 5000) {
    const e = new Error('Tidak ada antrean yang dipilih.');
    e.code = 'ANTREAN_KOSONG';
    throw e;
  }
  if (ids.some(id => !/^[a-f0-9]{16}$/.test(id))) {
    const e = new Error('ID antrean tidak valid.');
    e.code = 'ID_ANTREAN_TIDAK_VALID';
    throw e;
  }
  return ids;
}

function statusItem(item) {
  const id = String(item && item.id || '');
  let status = String(item && item.status || 'MENUNGGU').toUpperCase();
  if (/^[a-f0-9]{16}$/.test(id)) {
    const runtime = bacaJson(path.join(STATUS_DIR, `${id}.json`), null);
    if (runtime && runtime.id === id && runtime.status) status = String(runtime.status).toUpperCase();
  }
  return status;
}

function hitungStatus(queueIds = null) {
  const queue = bacaJson(QUEUE_PATH, []);
  const allowed = queueIds ? new Set(queueIds) : null;
  const counts = {
    MENUNGGU: 0,
    DIPROSES: 0,
    GAGAL: 0,
    DATA_TIDAK_VALID: 0,
    SUDAH_DIPERIKSA_PAGERAGEUNG: 0,
    SUDAH_DIPERIKSA_PUSKESMAS_LAIN: 0,
    BERHASIL_DAFTAR: 0,
    SUDAH_HADIR: 0
  };
  if (!Array.isArray(queue)) return counts;
  for (const item of queue) {
    const id = String(item && item.id || '');
    if (allowed && !allowed.has(id)) continue;
    const st = statusItem(item);
    if (Object.prototype.hasOwnProperty.call(counts, st)) counts[st]++;
  }
  return counts;
}

function bacaBody(req, maxBytes = 128 * 1024) {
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

function mulaiBot(queueIdsInput) {
  if (child) {
    const e = new Error('Bot pendaftaran sedang berjalan.');
    e.code = 'BOT_SEDANG_BERJALAN';
    throw e;
  }
  const ids = validasiQueueIds(queueIdsInput);
  if (!fs.existsSync(QUEUE_PATH)) {
    const e = new Error(`queue.json tidak ditemukan: ${QUEUE_PATH}`);
    e.code = 'QUEUE_TIDAK_ADA';
    throw e;
  }
  const queue = bacaJson(QUEUE_PATH, []);
  if (!Array.isArray(queue)) {
    const e = new Error('Format queue.json rusak.');
    e.code = 'QUEUE_RUSAK';
    throw e;
  }
  const known = new Set(queue.map(x => String(x && x.id || '')));
  if (ids.some(id => !known.has(id))) {
    const e = new Error('Sebagian ID antrean tidak ditemukan. Muat ulang PUSAKA.');
    e.code = 'ANTREAN_TIDAK_DITEMUKAN';
    throw e;
  }

  const counts = hitungStatus(ids);
  const siap = counts.MENUNGGU + counts.GAGAL + counts.DIPROSES + counts.BERHASIL_DAFTAR;
  if (siap < 1) {
    const e = new Error('Antrean terpilih tidak memiliki peserta yang perlu diproses.');
    e.code = 'ANTREAN_KOSONG';
    throw e;
  }

  const script = path.join(__dirname, 'main_pendaftaran_dewasa.js');
  child = spawn(process.execPath, [script, `--pusaka-queue=${QUEUE_PATH}`], {
    cwd: __dirname,
    env: { ...process.env, PUSAKA_CKG_DAFTAR_QUEUE_IDS: ids.join(',') },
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
  return { pid, counts };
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
      service: 'ckg_dewasa_pendaftaran_bridge',
      build: BUILD,
      running: Boolean(child),
      pid: child ? child.pid : null,
      queue: QUEUE_PATH,
      counts: hitungStatus(),
      lastExit
    });
  }

  if (req.method === 'POST' && url.pathname === '/run') {
    if (req.headers['x-pusaka-ckg-daftar'] !== '1' && req.headers['x-pusaka-ckg'] !== '1') {
      return json(res, 403, { ok: false, error: 'HEADER_PUSAKA_WAJIB' });
    }
    try {
      const body = await bacaBody(req);
      const started = mulaiBot(body.queueIds);
      return json(res, 202, {
        ok: true,
        running: true,
        pid: started.pid,
        counts: started.counts,
        message: 'Bot pendaftaran CKG Dewasa mulai memproses antrean.'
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
  console.log(' BRIDGE PENDAFTARAN CKG DEWASA SIAP');
  console.log('============================================');
  console.log(`Build  : v${BUILD}`);
  console.log(`Alamat : http://127.0.0.1:${PORT}`);
  console.log(`Antrean: ${QUEUE_PATH}`);
  console.log(`Status : ${STATUS_DIR}`);
  console.log('Pelayanan tidak dijalankan dari bridge ini.');
});
