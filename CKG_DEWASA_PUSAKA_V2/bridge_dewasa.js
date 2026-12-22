const http = require('http');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const BRIDGE_BUILD = 'dewasa-2.0';

require('dotenv').config({
  path: path.join(__dirname, '.env')
});

const PORT = Number(process.env.PUSAKA_DEWASA_PORT || 3215);
const QUEUE_PATH = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  'data',
  'ckg',
  'queue_dewasa_v2.json'
);

let child = null;
let jalanIds = [];

// Bot berhenti (jendela ditutup / error / macet lalu dimatikan): status pasien yang tertinggal "DIPROSES"
// diubah menjadi GAGAL supaya tidak menggantung dan bisa dijalankan ulang (bot melewati form yang sudah terisi).
function tandaiTerhenti(queueIds) {
  const dir = path.join(path.dirname(QUEUE_PATH), 'status_dewasa_v2');
  for (const id of queueIds || []) {
    if (!/^[a-f0-9]{16}$/.test(String(id))) continue;
    const f = path.join(dir, id + '.json');
    try {
      const st = JSON.parse(fs.readFileSync(f, 'utf8'));
      if (st && st.id === id && String(st.status).toUpperCase() === 'DIPROSES') {
        st.status = 'GAGAL';
        st.progress = 'Bot berhenti sebelum selesai (' + (st.progress || '-') + '). Jalankan ulang.';
        st.updated_at = new Date().toISOString();
        fs.writeFileSync(f, JSON.stringify(st, null, 2));
      }
    } catch (_) {}
  }
}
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

function hitungStatus(queueIds = null) {
  let queue = [];

  try {
    queue = JSON.parse(fs.readFileSync(QUEUE_PATH, 'utf8'));
    if (!Array.isArray(queue)) queue = [];
  } catch (_) {
    queue = [];
  }

  const dir = path.join(path.dirname(QUEUE_PATH), 'status_dewasa_v2');
  const counts = {
    MENUNGGU: 0,
    DIPROSES: 0,
    SELESAI: 0,
    GAGAL: 0
  };
  const allowed = queueIds
    ? new Set(queueIds)
    : null;

  for (const item of queue) {
    let status = String(item.status || 'MENUNGGU').toUpperCase();
    const id = String(item.id || '');

    if (allowed && !allowed.has(id)) {
      continue;
    }

    if (/^[a-f0-9]{16}$/.test(id)) {
      try {
        const runtime = JSON.parse(
          fs.readFileSync(path.join(dir, `${id}.json`), 'utf8')
        );
        if (runtime && runtime.id === id && runtime.status) {
          status = String(runtime.status).toUpperCase();
        }
      } catch (_) {
        // Belum ada status runtime: gunakan status asli antrean.
      }
    }

    if (Object.prototype.hasOwnProperty.call(counts, status)) {
      counts[status]++;
    }
  }

  return counts;
}

function validasiQueueIds(value) {
  if (!Array.isArray(value)) {
    const err = new Error('Daftar antrean dari dashboard tidak tersedia.');
    err.code = 'DAFTAR_ANTREAN_WAJIB';
    throw err;
  }

  const ids = [...new Set(
    value.map(item => String(item || '').trim())
  )];

  if (ids.length < 1 || ids.length > 5000) {
    const err = new Error('Tidak ada antrean hari ini yang siap diproses.');
    err.code = 'ANTREAN_KOSONG';
    throw err;
  }

  if (ids.some(id => !/^[a-f0-9]{16}$/.test(id))) {
    const err = new Error('ID antrean dari dashboard tidak valid.');
    err.code = 'ID_ANTREAN_TIDAK_VALID';
    throw err;
  }

  return ids;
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

function mulaiBot(queueIdsInput) {
  if (child) {
    const err = new Error('Bot sedang berjalan. Tunggu proses sebelumnya selesai.');
    err.code = 'BOT_SEDANG_BERJALAN';
    throw err;
  }

  const queueIds = validasiQueueIds(queueIdsInput);

  if (!fs.existsSync(QUEUE_PATH)) {
    const err = new Error('queue_dewasa_v2.json PUSAKA belum tersedia. Masukkan pasien lebih dahulu.');
    err.code = 'QUEUE_TIDAK_ADA';
    throw err;
  }

  let queue = [];
  try {
    queue = JSON.parse(fs.readFileSync(QUEUE_PATH, 'utf8'));
    if (!Array.isArray(queue)) queue = [];
  } catch (_) {
    queue = [];
  }

  const knownIds = new Set(
    queue.map(item => String(item && item.id || ''))
  );

  if (queueIds.some(id => !knownIds.has(id))) {
    const err = new Error('Sebagian antrean tidak ditemukan. Muat ulang dashboard.');
    err.code = 'ANTREAN_TIDAK_DITEMUKAN';
    throw err;
  }

  const counts = hitungStatus(queueIds);
  const siap = counts.MENUNGGU + counts.GAGAL + counts.DIPROSES;

  if (siap < 1) {
    const err = new Error('Tidak ada pasien menunggu atau gagal untuk diproses.');
    err.code = 'ANTREAN_KOSONG';
    throw err;
  }

  const script = path.join(__dirname, 'main_dewasa.js');

  child = spawn(
    process.execPath,
    [script, `--pusaka-queue=${QUEUE_PATH}`],
    {
      cwd: __dirname,
      env: {
        ...process.env,
        PUSAKA_DEWASA_QUEUE_IDS:
          queueIds.join(',')
      },
      stdio: 'inherit',
      windowsHide: false
    }
  );

  jalanIds = queueIds;
  const pid = child.pid;
  lastExit = null;

  child.once('error', (err) => {
    lastExit = {
      ok: false,
      code: null,
      message: err.message,
      at: new Date().toISOString()
    };
    child = null;
    tandaiTerhenti(jalanIds);
  });

  child.once('exit', (code, signal) => {
    lastExit = {
      ok: code === 0,
      code,
      signal: signal || null,
      at: new Date().toISOString()
    };
    child = null;
    tandaiTerhenti(jalanIds);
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
      service: 'ckg_dewasa_pusaka_bridge',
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
      const started = mulaiBot(body.queueIds);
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
  console.log(' BRIDGE CKG DEWASA DARI PUSAKA SIAP');
  console.log('============================================');
  console.log(`Build  : v${BRIDGE_BUILD}`);
  console.log(`Alamat : http://127.0.0.1:${PORT}`);
  console.log(`Antrean: ${QUEUE_PATH}`);
  console.log('Biarkan jendela ini tetap terbuka saat bekerja.');
});
