const fs = require('fs');
const path = require('path');

function pastikanId(id) {
  const v = String(id || '').trim();
  if (!/^[a-f0-9]{16}$/.test(v)) throw new Error('ID antrean Sekolah tidak valid.');
  return v;
}
const statusDir = (queuePath) => path.join(path.dirname(path.resolve(queuePath)), process.env.PUSAKA_SEKOLAH_STATUS_DIRNAME || 'status_sma');
function bacaJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; } }

function bacaStatus(queuePath, id) {
  const aman = pastikanId(id);
  const d = bacaJson(path.join(statusDir(queuePath), `${aman}.json`), null);
  return d && d.id === aman ? d : null;
}

function tulisStatus(queuePath, id, patch) {
  const aman = pastikanId(id);
  const dir = statusDir(queuePath);
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, `${aman}.json`);
  const next = { ...(bacaStatus(queuePath, aman) || { id: aman }), ...patch, id: aman, updated_at: new Date().toISOString() };
  const tmp = path.join(dir, `${aman}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmp, target);
  return next;
}

/** Baca pasien dari queue_sma.json. allowedIds: Set (wajib kecuali semua=true). */
function bacaPasien(queuePath, { allowedIds = null, semua = false } = {}) {
  const abs = path.resolve(queuePath);
  const queue = bacaJson(abs, null);
  if (!Array.isArray(queue)) throw new Error('Antrean Sekolah tidak terbaca atau rusak.');
  const pasien = [];
  const galat = [];
  queue.forEach((item, index) => {
    const id = String((item && item.id) || '').trim();
    if (!semua && !(allowedIds && allowedIds.has(id))) return;
    let rt = null;
    try { rt = id ? bacaStatus(abs, id) : null; } catch (_) {}
    const status = String((rt && rt.status) || (item && item.status) || 'MENUNGGU').toUpperCase();
    if (!['MENUNGGU', 'GAGAL', 'DIPROSES'].includes(status)) return;
    try {
      pastikanId(id);
      const row = item.data;
      if (!row || typeof row !== 'object') throw new Error('Data pasien pada antrean kosong.');
      const nik = String(item.nik || row['NIK Peserta'] || '').replace(/\D+/g, '');
      const tiket = String(item.nomor_tiket || row['Nomor Tiket'] || '').trim();
      if (nik && nik.length !== 16) throw new Error('NIK bukan 16 digit (boleh dikosongkan; Nomor Tiket yang dipakai).');
      const bb = String(row['Nakes Anak - Berat Badan'] || '').trim();
      const tb = String(row['Nakes Anak - Tinggi Badan'] || '').trim();
      if (!bb || !tb) throw new Error('Berat/Tinggi Badan belum diisi (lengkapi lewat Edit di PUSAKA).');
      if (!tiket) throw new Error('Nomor Tiket kosong.');
      pasien.push({
        queueId: id,
        nomor: index + 1,
        nik,
        sekolah: String(item.sekolah || row['Sekolah'] || '').trim(),
        kelas: String(item.kelas || row['Kelas'] || '').trim(),
        namaLengkap: String(item.nama || row['Nama Lengkap'] || '').trim(),
        nomorTiket: tiket,
        tanggalPemeriksaanDmy: String(item.tanggal_pemeriksaan || row['Tanggal Pemeriksaan'] || ''),
        formDiisi: Array.isArray(item.form_diisi) ? item.form_diisi : [],
        row
      });
    } catch (e) {
      galat.push({ queueId: /^[a-f0-9]{16}$/.test(id) ? id : null, nomor: index + 1, nik: String(item && item.nik || ''), message: e.message });
    }
  });
  return { pasien, galat, total: queue.length };
}

module.exports = { bacaPasien, tulisStatus, bacaStatus, statusDir };
