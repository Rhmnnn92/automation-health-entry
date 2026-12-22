const fs = require('fs');
const path = require('path');

function pastikanQueueId(id) {
  const value = String(id || '').trim();
  if (!/^[a-f0-9]{16}$/.test(value)) throw new Error('ID antrean PUSAKA tidak valid.');
  return value;
}

function statusDir(queuePath) {
  return path.join(path.dirname(path.resolve(queuePath)), 'status_pendaftaran');
}

function bacaJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return fallback; }
}

function bacaStatusPendaftaran(queuePath, id) {
  const safeId = pastikanQueueId(id);
  const data = bacaJson(path.join(statusDir(queuePath), `${safeId}.json`), null);
  return data && data.id === safeId ? data : null;
}

function tulisStatusPendaftaran(queuePath, id, patch) {
  const safeId = pastikanQueueId(id);
  const dir = statusDir(queuePath);
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, `${safeId}.json`);
  const current = bacaStatusPendaftaran(queuePath, safeId) || { id: safeId };
  const next = { ...current, ...patch, id: safeId, updated_at: new Date().toISOString() };
  const temp = path.join(dir, `${safeId}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(temp, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(temp, target);
  return next;
}

function normKey(k) {
  return String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function nilaiAlias(row, aliases) {
  if (!row || typeof row !== 'object') return '';
  const map = new Map(Object.entries(row).map(([k, v]) => [normKey(k), v]));
  for (const alias of aliases) {
    const value = map.get(normKey(alias));
    if (value !== undefined && value !== null && String(value).trim() !== '') return value;
  }
  return '';
}

function hanyaAngka(value) {
  return String(value ?? '').replace(/\D/g, '');
}

function parseTanggal(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return new Date(value.getTime());

  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = Math.round((value - 25569) * 86400 * 1000);
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }

  const s = String(value ?? '').trim();
  if (!s) return null;

  let m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?:[T\s].*)?$/);
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/);
  if (m) {
    const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const bulan = {
    jan:0, januari:0, feb:1, februari:1, mar:2, maret:2, apr:3, april:3,
    mei:4, may:4, jun:5, juni:5, jul:6, juli:6, agt:7, agu:7, agustus:7,
    sep:8, september:8, okt:9, oktober:9, nov:10, november:10, des:11, desember:11
  };
  m = s.toLowerCase().match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/);
  if (m && Object.prototype.hasOwnProperty.call(bulan, m[2])) {
    const d = new Date(Number(m[3]), bulan[m[2]], Number(m[1]));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const native = new Date(s);
  if (!Number.isNaN(native.getTime())) return new Date(native.getFullYear(), native.getMonth(), native.getDate());
  return null;
}

function normalisasiWa(value) {
  let d = hanyaAngka(value);
  if (d.startsWith('62')) d = '0' + d.slice(2);
  if (d && !d.startsWith('0')) d = '0' + d;
  return /^08\d{7,13}$/.test(d) ? d : '';
}

// v0.2.71: LANSIA — usia dihitung pada TANGGAL PEMERIKSAAN (bukan hari ini),
// batas bawah default 60 tahun (UU No. 13/1998), bisa diubah lewat env
// PUSAKA_CKG_USIA_LANSIA bila ketentuan CKG berbeda.
function hitungUsiaTahun(tanggalLahir, acuan) {
  if (!(tanggalLahir instanceof Date) || Number.isNaN(tanggalLahir.getTime())) return null;
  const ref = acuan instanceof Date && !Number.isNaN(acuan.getTime()) ? acuan : new Date();
  let usia = ref.getFullYear() - tanggalLahir.getFullYear();
  const belumUlangTahun =
    ref.getMonth() < tanggalLahir.getMonth() ||
    (ref.getMonth() === tanggalLahir.getMonth() && ref.getDate() < tanggalLahir.getDate());
  if (belumUlangTahun) usia -= 1;
  return usia;
}

function batasUsiaLansia() {
  const n = Number(process.env.PUSAKA_CKG_USIA_LANSIA || 60);
  return Number.isFinite(n) && n > 0 ? n : 60;
}

function patientDariQueueRow(row) {
  const nik = hanyaAngka(nilaiAlias(row, ['NIK Peserta', 'NIK', 'Nomor NIK']));
  if (nik.length !== 16) throw new Error('NIK Peserta harus 16 digit.');

  const namaLengkap = String(nilaiAlias(row, ['Nama Lengkap', 'Nama', 'Nama Peserta']) || '').trim();
  if (!namaLengkap) throw new Error('Nama Lengkap kosong.');

  const tanggalLahir = parseTanggal(nilaiAlias(row, ['Tanggal Lahir', 'Tgl Lahir']));
  if (!tanggalLahir) throw new Error('Tanggal Lahir tidak terbaca.');

  const tanggalPemeriksaan = parseTanggal(nilaiAlias(row, ['Tanggal Pemeriksaan', 'Tgl Pemeriksaan', 'Tanggal CKG']));
  if (!tanggalPemeriksaan) throw new Error('Tanggal Pemeriksaan tidak terbaca.');

  const noWhatsapp = normalisasiWa(nilaiAlias(row, ['No. WhatsApp Aktif', 'No WhatsApp Aktif', 'Whatsapp', 'No WA']));
  if (!noWhatsapp) throw new Error('No. WhatsApp Aktif kosong/tidak valid.');

  const jenisKelamin = String(nilaiAlias(row, ['Jenis Kelamin', 'JK']) || '').trim();
  if (!jenisKelamin) throw new Error('Jenis Kelamin kosong.');

  // DATA WALI — sebelumnya ada di queue JSON tetapi tidak dinaikkan ke objek
  // patient. Akibatnya bot Dewasa menganggap NIK/Nama Wali tidak tersedia.
  const waliNik = hanyaAngka(nilaiAlias(row, [
    'NIK Wali', 'NIK Orang Tua', 'NIK Orangtua', 'NIK Pendamping'
  ]));
  const waliNama = String(nilaiAlias(row, [
    'Nama Wali', 'Nama Lengkap Wali', 'Nama Orang Tua', 'Nama Orangtua', 'Nama Pendamping'
  ]) || '').trim();
  const waliTglLahirRaw = String(nilaiAlias(row, [
    'Tanggal Lahir Wali', 'Tgl Lahir Wali', 'Tanggal Lahir Orang Tua'
  ]) || '').trim();
  const waliTanggalLahir = waliTglLahirRaw ? parseTanggal(waliTglLahirRaw) : null;
  const waliWhatsapp = normalisasiWa(nilaiAlias(row, [
    'No. WhatsApp Wali', 'WhatsApp Wali', 'No WhatsApp Wali', 'WA Wali', 'HP Wali'
  ]));
  // Belum ada di skema PUSAKA saat ini (tidak ada kolom wali_jenis_kelamin
  // di database maupun di export queue.json) — disiapkan di sini supaya
  // begitu kolomnya ditambahkan di PHP, runner otomatis bisa memakainya
  // tanpa perubahan lain. Selama belum ada, nilainya tetap string kosong.
  const waliJenisKelamin = String(nilaiAlias(row, [
    'Jenis Kelamin Wali', 'JK Wali', 'Jenis Kelamin Orang Tua'
  ]) || '').trim();

  // rawRow dinormalisasi juga agar kode bot lama yang membaca header secara
  // langsung tetap menemukan "Nama Wali" walaupun PUSAKA mengirim
  // "Nama Lengkap Wali".
  const normalizedRawRow = {
    ...row,
    'NIK Wali': waliNik || String(nilaiAlias(row, ['NIK Wali']) || '').trim(),
    'Nama Wali': waliNama,
    'Nama Lengkap Wali': waliNama,
    'Tanggal Lahir Wali': waliTglLahirRaw,
    'WhatsApp Wali': waliWhatsapp,
    'No. WhatsApp Wali': waliWhatsapp,
    'Jenis Kelamin Wali': waliJenisKelamin
  };

  const usia = hitungUsiaTahun(tanggalLahir, tanggalPemeriksaan);
  const lansia = usia !== null && usia >= batasUsiaLansia();

  return {
    nik,
    namaLengkap,
    tanggalLahir,
    tanggalPemeriksaan,
    usia,
    lansia,
    noWhatsapp,
    jenisKelamin,
    statusPernikahan: String(nilaiAlias(row, ['Status Pernikahan', 'Status Menikah']) || '').trim(),
    disabilitas: String(nilaiAlias(row, ['Penyandang Disabilitas', 'Disabilitas']) || '').trim(),
    pekerjaan: String(nilaiAlias(row, ['Pekerjaan']) || '').trim(),
    alamatDomisili: String(nilaiAlias(row, ['Alamat Domisili', 'Alamat']) || '').trim(),

    // Nama properti ganda untuk kompatibilitas main_pendaftaran_dewasa lama/baru.
    waliNik,
    nikWali: waliNik,
    waliNama,
    namaWali: waliNama,
    waliTglLahir: waliTglLahirRaw,
    waliTanggalLahir,
    tanggalLahirWali: waliTanggalLahir,
    waliWhatsapp,
    noWhatsappWali: waliWhatsapp,
    waliJenisKelamin,
    dataWali: {
      nik: waliNik,
      nama: waliNama,
      tanggalLahir: waliTanggalLahir,
      tanggalLahirRaw: waliTglLahirRaw,
      whatsapp: waliWhatsapp,
      jenisKelamin: waliJenisKelamin
    },
    rawRow: normalizedRawRow
  };
}

function prioritasStatusAntrean(status) {
  switch (String(status || '').toUpperCase()) {
    case 'MENUNGGU': return 0;          // peserta fresh
    case 'DIPROSES': return 80;         // run lama terputus -> ekor batch
    case 'GAGAL': return 90;            // data/wali/step bermasalah -> ekor batch
    case 'BERHASIL_DAFTAR': return 100; // sudah daftar tetapi belum Hadir -> paling akhir batch
    // v0.2.66: bukti nyata (2026-09-20) — status baru dari
    // pendaftaran_dewasa.js (v0.2.61) untuk peserta "Sudah Terdaftar"
    // yang belum pasti setara Sudah Hadir. Sebelumnya TIDAK terdaftar di
    // sini sama sekali, jadi jatuh ke default (999) DAN tidak lolos
    // filter status eligible di bawah — pasien dengan status ini
    // terkunci permanen, tidak pernah dicoba ulang. Sertakan dengan
    // prioritas sama seperti BERHASIL_DAFTAR (kasusnya serupa: sudah
    // ada tiket, tinggal dipastikan lagi).
    case 'PERLU_VERIFIKASI_MANUAL': return 100;
    default: return 999;
  }
}

function readPatientsFromPusakaPendaftaran(queuePath, options = {}) {
  const absolute = path.resolve(queuePath);
  const queue = bacaJson(absolute, null);
  if (!Array.isArray(queue)) throw new Error('Antrean PUSAKA tidak dapat dibaca atau formatnya rusak.');

  const patients = [];
  const errors = [];
  const allowedIds = options.allowedIds instanceof Set ? options.allowedIds : null;
  const urutanBatch = new Map();
  let nomorBatch = 0;

  queue.forEach((item, index) => {
    const rowNumber = index + 1;
    const id = String(item && item.id || '').trim();
    if (allowedIds && !allowedIds.has(id)) return;

    let runtime = null;
    try { runtime = id ? bacaStatusPendaftaran(absolute, id) : null; } catch (_) {}
    const status = String(runtime && runtime.status || item && item.status || 'MENUNGGU').toUpperCase();

    // Status terminal tidak ikut lagi. GAGAL/BERHASIL_DAFTAR tetap boleh
    // diulang, tetapi akan dipindah ke EKOR batch lewat sorting di bawah.
    // v0.2.66: PERLU_VERIFIKASI_MANUAL ("Sudah Terdaftar" yang belum
    // pasti) disertakan juga — lihat catatan di prioritasStatusAntrean.
    if (!['MENUNGGU', 'GAGAL', 'DIPROSES', 'BERHASIL_DAFTAR', 'PERLU_VERIFIKASI_MANUAL'].includes(status)) return;

    const row = item && item.data;
    const nikMentah = String(item && item.nik || row && nilaiAlias(row, ['NIK Peserta','NIK']) || '').trim();

    try {
      pastikanQueueId(id);
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Payload data pasien pada antrean kosong.');

      const patient = patientDariQueueRow(row);
      patient.sourceRowNumber = rowNumber;
      patient.sourceSheetName = 'PUSAKA';
      patient.queueId = id;
      patient.nomorTiket = String(
        runtime && runtime.nomor_tiket ||
        item && (item.nomor_tiket || item.nomorTiket) ||
        nilaiAlias(row, ['Nomor Tiket', 'No Tiket', 'Tiket']) || ''
      ).trim();
      patient.statusPendaftaran = status;

      // batch_id ditambahkan oleh PHP PUSAKA. Semua peserta dari satu upload
      // mempunyai batch yang sama, sehingga retry baru dilakukan setelah
      // peserta fresh pada upload tersebut habis.
      const batchId = String(item && item.batch_id || '').trim() || '__LEGACY__';
      if (!urutanBatch.has(batchId)) urutanBatch.set(batchId, nomorBatch++);
      patient.batchId = batchId;
      patient.batchOrder = urutanBatch.get(batchId);
      patient.queuePriority = prioritasStatusAntrean(status);

      patients.push(patient);
    } catch (err) {
      errors.push({
        rowNumber,
        nik: nikMentah,
        queueId: /^[a-f0-9]{16}$/.test(id) ? id : null,
        message: err && err.message ? err.message : String(err)
      });
    }
  });

  // KUNCI PERUBAHAN: urutkan per upload/batch, lalu peserta fresh dulu.
  // Pasien GAGAL / belum Konfirmasi Hadir tidak kembali ke urutan pertama.
  patients.sort((a, b) => {
    const batch = (a.batchOrder ?? 0) - (b.batchOrder ?? 0);
    if (batch) return batch;
    const priority = (a.queuePriority ?? 999) - (b.queuePriority ?? 999);
    if (priority) return priority;
    return (a.sourceRowNumber ?? 0) - (b.sourceRowNumber ?? 0);
  });

  return { sheetName: 'PUSAKA', totalRows: queue.length, patients, errors };
}

module.exports = {
  pastikanQueueId,
  statusDir,
  bacaStatusPendaftaran,
  tulisStatusPendaftaran,
  nilaiAlias,
  parseTanggal,
  normalisasiWa,
  patientDariQueueRow,
  hitungUsiaTahun,
  batasUsiaLansia,
  readPatientsFromPusakaPendaftaran
};
