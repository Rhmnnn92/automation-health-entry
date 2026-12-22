require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { AsyncLocalStorage } = require('async_hooks');
const { buatBrowser, buatJalurTambahan, aktifkanModeHemat } = require('./core/browser');
const { jumlahJalur, jalankanBerjalur, buatPenjagaSesi } = require('../pb_jalur');
const penjaga = buatPenjagaSesi();
const { validasiLoginEnv } = require('./core/login');
const { bacaPasien, tulisStatus } = require('./core/queue_dewasa');
const { mulaiSesiDewasa, siapkanJalurDewasa, bukaPasienDewasa, isiSemuaForm } = require('./core/runner_dewasa');

const BUILD = '1.2-sesi';
const tagJalur = new AsyncLocalStorage();   // menandai baris log dengan nomor jalur

function opsi(args, nama) {
  const p = `--${nama}=`;
  const a = args.find((x) => x.startsWith(p));
  return a ? a.slice(p.length) : null;
}
const maskNik = (n) => (String(n).length < 8 ? '********' : String(n).slice(0, 4) + '********' + String(n).slice(-4));
const csv = (v) => '"' + String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1") + '"';

function laporan() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  fs.mkdirSync(path.resolve('hasil_dewasa'), { recursive: true });
  const f = path.resolve('hasil_dewasa', `hasil_dewasa_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.csv`);
  fs.writeFileSync(f, '﻿' + ['Waktu', 'Nomor', 'NIK', 'Nama', 'Tiket', 'Hasil', 'Tahap', 'Keterangan'].map(csv).join(',') + '\r\n', 'utf8');
  return f;
}
const tambah = (f, r) => fs.appendFileSync(f, [new Date().toISOString(), r.nomor, r.nik, r.nama, r.tiket, r.hasil, r.tahap, r.ket].map(csv).join(',') + '\r\n', 'utf8');

// Stempel jam di setiap baris log agar bagian yang lambat mudah terlihat.
{
  const asli = console.log.bind(console);
  const jam = () => { const d = new Date(); const p2 = (n) => String(n).padStart(2, '0'); return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
  console.log = (...a) => {
    const tj = tagJalur.getStore();
    if (a.length && typeof a[0] === 'string' && a[0].trim() !== '' && !/^[=\-]{5,}/.test(a[0].trim())) a[0] = `[${jam()}]${tj ? ' [' + tj + ']' : ''} ` + a[0];
    asli(...a);
  };
}

// Usia (tahun penuh) pada tanggal pemeriksaan; null bila tanggal tidak terbaca.
function usiaPasien(p) {
  const dmy = (v) => { const m = String(v || '').match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/); return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null; };
  const lahir = dmy(p.row && p.row['Tanggal Lahir']);
  const periksa = dmy(p.tanggalPemeriksaanDmy) || new Date();
  if (!lahir || isNaN(lahir)) return null;
  let u = periksa.getFullYear() - lahir.getFullYear();
  if (periksa.getMonth() < lahir.getMonth() || (periksa.getMonth() === lahir.getMonth() && periksa.getDate() < lahir.getDate())) u--;
  return u;
}

async function main() {
  validasiLoginEnv();
  const args = process.argv.slice(2);
  const queuePath = (opsi(args, 'pusaka-queue') || path.resolve(__dirname, '..', '..', '..', 'data', 'ckg', 'queue_dewasa_v2.json'));
  const semua = args.includes('--semua');
  const batas = Number(opsi(args, 'batas') || Number.MAX_SAFE_INTEGER);
  const ids = String(process.env.PUSAKA_DEWASA_QUEUE_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!semua && ids.length === 0) throw new Error('Tidak ada ID antrean. Jalankan dari tombol di PUSAKA atau pakai --semua.');
  for (const id of ids) if (!/^[a-f0-9]{16}$/.test(id)) throw new Error('ID antrean tidak valid.');

  const data = bacaPasien(queuePath, { allowedIds: new Set(ids), semua });
  const pasien = data.pasien.slice(0, batas);
  for (const e of data.galat) if (e.queueId) tulisStatus(queuePath, e.queueId, { status: 'GAGAL', progress: e.message, tahap: 'VALIDASI DATA' });
  if (!pasien.length) throw new Error('Tidak ada pasien valid untuk diproses.');

  const lap = laporan();
  for (const e of data.galat) tambah(lap, { nomor: e.nomor, nik: e.nik, nama: '', tiket: '', hasil: 'DATA_TIDAK_VALID', tahap: 'PUSAKA', ket: e.message });

  console.log('\n========================================\n CKG DEWASA - INPUT MULTI-PASIEN\n========================================');
  console.log(` BUILD BOT DEWASA: v${BUILD}`);
  console.log(`Pasien dalam antrean: ${pasien.length} | data tidak valid: ${data.galat.length}`);
  console.log('Laporan:', lap);
  console.log('CATATAN: Mandiri diisi dulu, lalu Mulai Pemeriksaan (tanggal: ' + (process.env.PUSAKA_TANGGAL_DEWASA || 'awal') + '), lalu Nakes. Bot TIDAK menekan "Selesaikan Layanan".');

  const ring = { BERHASIL: 0, SUDAH_SELESAI: 0, GAGAL: 0 };
  const nJalur = jumlahJalur(pasien.length);
  // Beberapa jalur sudah membuka banyak halaman bersamaan: isi form per pasien berurutan (kecuali diatur sendiri).
  if (nJalur > 1 && process.env.PUSAKA_FORM_PARALEL === undefined) process.env.PUSAKA_FORM_PARALEL = '1';
  let browser;
  const jalurAktif = [];

  // Memproses SATU pasien di satu jalur (isi sama seperti loop lama; hanya page/context milik jalur itu).
  const prosesPasien = async (lane, p, i) => {
    console.log(`\n========================================\n PASIEN ${i + 1}/${pasien.length} - ${p.namaLengkap}\n========================================`);
    console.log('NIK:', maskNik(p.nik), '| Tiket:', p.nomorTiket, '| Form:', p.formDiisi.length);
    let r;
    for (let coba = 0; ; coba++) {
    await penjaga.jaga(lane);
    try {
      // Penjaga usia: Dewasa hanya 18-59 th (pada tanggal pemeriksaan). Di luar itu form Mandiri/Nakes Dewasa tidak ada,
      // jadi langsung dilewati dengan alasan jelas (bukan menunggu gagal di form).
      const usia = usiaPasien(p);
      if (usia !== null && (usia < 18 || usia > 59)) {
        r = { hasil: 'GAGAL', tahap: 'USIA', ket: `Usia ${usia} tahun bukan Dewasa (18-59). Pindahkan ke menu ${usia < 1 ? 'Bayi' : usia < 6 ? 'Balita' : usia < 18 ? 'Sekolah' : 'Lansia'}; dilewati.` };
        console.log('⚠ ' + r.ket);
        throw { __usia: true };
      }
      tulisStatus(queuePath, p.queueId, { status: 'DIPROSES', progress: `Pasien ${i + 1}/${pasien.length} sedang diproses`, tahap: 'PELAYANAN DEWASA' });
      let buka = await bukaPasienDewasa(lane.page, p);
      if (buka.ok && buka.status === 'ERROR_DETAIL') {
        console.log('⚠ Halaman detail tidak terbuka. Mencoba sekali lagi dari pencarian tiket...');
        for (const pg of lane.context.pages()) if (pg !== lane.page && !pg.isClosed()) await pg.close().catch(() => {});
        await lane.page.waitForTimeout(3000).catch(() => {});
        buka = await bukaPasienDewasa(lane.page, p);
      }
      if (!buka.ok) r = { hasil: 'GAGAL', tahap: buka.gagalDi, ket: 'Pasien dilewati; antrean dilanjutkan.' };
      else if (buka.status === 'SELESAI') r = { hasil: 'SUDAH_SELESAI', tahap: 'PELAYANAN', ket: 'Sudah di tab Selesai Pemeriksaan; tidak diinput ulang.' };
      else if (buka.status === 'TIDAK_DITEMUKAN') {
        // Tiket tidak ada di tiga tab Pelayanan -> pasien belum benar-benar terdaftar di SATUSEHAT.
        // Server (laporan status) mengembalikan pasien ini ke antrean Pendaftaran agar didaftarkan ulang.
        r = { hasil: 'GAGAL', tahap: 'TIKET TIDAK DITEMUKAN', ket: `Tiket ${p.nomorTiket} tidak ada di tiga tab Pelayanan; dikembalikan ke Pendaftaran untuk didaftarkan ulang.` };
      }
      else if (buka.status !== 'DETAIL_SIAP') r = { hasil: 'GAGAL', tahap: 'PELAYANAN', ket: `Status: ${buka.status}. Pasien dilewati.` };
      else {
        const h = await isiSemuaForm(buka.page, p, (m) => tulisStatus(queuePath, p.queueId, { status: 'DIPROSES', progress: m, tahap: 'FORM' }));
        if (h.gagal.length) r = { hasil: 'GAGAL', tahap: 'FORM', ket: `${h.hitunganAkhir}. Gagal: ${h.gagal.join(' || ')}` };
        else r = { hasil: 'BERHASIL', tahap: 'FORM', ket: `${h.berhasil.length} form terkirim, ${h.dilewati.length} dilewati. ${h.hitunganAkhir}. Selesaikan Layanan belum ditekan.` };
      }
    } catch (err) {
      if (err && err.__usia) { /* r sudah diisi penjaga usia */ } else
      r = { hasil: 'GAGAL', tahap: 'ERROR TIDAK TERDUGA', ket: err && err.message ? err.message : String(err) };
      console.log('❌ ERROR PASIEN DILOKALISIR:', err && err.stack ? err.stack : err);
    }
    if (r.hasil === 'GAGAL' && coba < 2 && penjaga.perluPulih(lane)) { console.log('↻ Sesi habis saat memproses; ini diulang setelah login ulang.'); continue; }
    break;
    }
    tambah(lap, { nomor: p.nomor, nik: p.nik, nama: p.namaLengkap, tiket: p.nomorTiket, ...r });
    const selesai = ['BERHASIL', 'SUDAH_SELESAI'].includes(r.hasil);
    tulisStatus(queuePath, p.queueId, { status: selesai ? 'SELESAI' : 'GAGAL', progress: selesai ? r.ket : `${r.tahap}: ${r.ket}`, tahap: r.tahap });
    ring[r.hasil] = (ring[r.hasil] || 0) + 1;
    console.log(`\nHASIL PASIEN: ${r.hasil}\nTAHAP: ${r.tahap}\n${r.ket}`);

    // Bersihkan tab sisa HANYA di jendela (context) milik jalur ini; jalur lain tidak tersentuh.
    for (const pg of lane.context.pages()) if (pg !== lane.page && !pg.isClosed()) await pg.close().catch(() => {});
    if (lane.page.isClosed()) {
      lane.page = await lane.context.newPage();
      await lane.page.goto('https://sehatindonesiaku.kemkes.go.id/', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
    }
  };

  try {
    const b = await buatBrowser();
    browser = b.browser;
    const sesi = await mulaiSesiDewasa(b.page);
    if (!sesi.ok) throw new Error('Sesi pelayanan gagal di: ' + sesi.gagalDi);
    await aktifkanModeHemat(b.context);
    jalurAktif.push({ nama: 'J1', context: b.context, page: b.page });

    // Jalur 2..N: jendela sendiri, sesi login DISALIN dari jalur 1 (tanpa CAPTCHA lagi).
    if (nJalur > 1) {
      console.log(`\nMenyiapkan ${nJalur - 1} jalur tambahan (login yang sama, jendela terpisah)...`);
      const state = await b.context.storageState();
      for (let k = 2; k <= nJalur; k++) {
        const nama = 'J' + k;
        try {
          const j = await buatJalurTambahan(browser, state);
          const ok = await tagJalur.run(nama, () => siapkanJalurDewasa(j.page));
          if (!ok.ok) {
            console.log(`⚠ [${nama}] tidak siap (${ok.gagalDi}) — jalur ini dilewati, antrean dikerjakan jalur lain.`);
            await j.context.close().catch(() => {});
            continue;
          }
          await aktifkanModeHemat(j.context);
          jalurAktif.push({ nama, context: j.context, page: j.page });
          console.log(`✓ [${nama}] siap.`);
        } catch (e) {
          console.log(`⚠ [${nama}] gagal disiapkan: ${e && e.message ? e.message : e} — jalur dilewati.`);
        }
      }
    }
    console.log(`\nJALUR AKTIF: ${jalurAktif.length} dari ${nJalur} (${jalurAktif.map((j) => j.nama).join(', ')}) | pasien: ${pasien.length}`);

    const bagi = await jalankanBerjalur({
      jalur: jalurAktif,
      antrean: pasien,
      proses: (lane, p, i) => tagJalur.run(lane.nama, () => prosesPasien(lane, p, i))
    });
    console.log('Pasien per jalur:', Object.entries(bagi).map(([k, v]) => `${k}=${v}`).join(' | '));
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
  console.log('\n========================================\n RINGKASAN\n========================================');
  console.log('Berhasil:', ring.BERHASIL, '| Sudah selesai:', ring.SUDAH_SELESAI, '| Gagal:', ring.GAGAL, '| Data tidak valid:', data.galat.length);
  console.log('Laporan:', lap);
}

main().catch((err) => { console.error('\nERROR UTAMA DEWASA:', err && err.stack ? err.stack : err); process.exitCode = 1; });
