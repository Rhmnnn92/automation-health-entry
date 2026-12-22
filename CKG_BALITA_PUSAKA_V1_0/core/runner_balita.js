const path = require('path');
const { bukaHalamanLoginRobust, isiLoginOtomatis, waitEnter, tungguLoginOtomatis } = require('./login');
const { tanganiPopupPrivasiASIK } = require('./privasi');
const { bukaPelayanan, tanganiPopupPengaturanPelayanan, prosesPasienPelayanan, aturHookMulai } = require('./pelayanan');
const { cariPasienTiket } = require('./cari_tiket');
const D = require('./detail_balita');
const { isiFormSurvey, halamanBermasalah, pulihkanHalaman } = require('./form_surveyjs');
const SKEMA = require('./skema_balita.json');

const GRUP = Object.fromEntries(SKEMA.map((g) => [g.id, g]));

async function mulaiSesiBalita(page) {
  console.log('\n========================================\n LOGIN SEKALI - PELAYANAN CKG BALITA\n========================================');
  if (!(await bukaHalamanLoginRobust(page))) return { ok: false, gagalDi: 'BUKA LOGIN' };
  if (!(await isiLoginOtomatis(page))) return { ok: false, gagalDi: 'ISI LOGIN' };
  await tungguLoginOtomatis(page, '\nIsi CAPTCHA lalu klik Masuk. Bot melanjutkan OTOMATIS setelah login terdeteksi (tidak perlu Enter)...');
  if (!(await tanganiPopupPrivasiASIK(page))) return { ok: false, gagalDi: 'PRIVASI' };
  if (!(await bukaPelayanan(page))) return { ok: false, gagalDi: 'BUKA PELAYANAN' };
  if (!(await tanganiPopupPengaturanPelayanan(page))) return { ok: false, gagalDi: 'PENGATURAN PELAYANAN' };
  return { ok: true };
}

/** Menyiapkan JALUR TAMBAHAN (jalur 2..N): sesi login sudah dibawa (salinan dari jalur pertama), jadi TIDAK login ulang
 *  dan tidak perlu CAPTCHA. Hanya membuka beranda -> popup privasi -> menu Pelayanan -> popup pengaturan. */
async function siapkanJalurBalita(page) {
  await page.goto('https://sehatindonesiaku.kemkes.go.id/', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  if (/\/auth\/login/i.test(page.url())) return { ok: false, gagalDi: 'SESI LOGIN TIDAK TERBAWA' };
  if (!(await tanganiPopupPrivasiASIK(page))) return { ok: false, gagalDi: 'PRIVASI' };
  if (!(await bukaPelayanan(page))) return { ok: false, gagalDi: 'BUKA PELAYANAN' };
  if (!(await tanganiPopupPengaturanPelayanan(page))) return { ok: false, gagalDi: 'PENGATURAN PELAYANAN' };
  return { ok: true };
}

/** Membuka halaman detail pasien (cari tiket -> tab -> Mulai -> Mulai Pemeriksaan). */
async function bukaPasienBalita(page, pasien) {
  if (!(await bukaPelayanan(page))) return { ok: false, gagalDi: 'BUKA PELAYANAN' };
  if (!(await tanganiPopupPengaturanPelayanan(page))) return { ok: false, gagalDi: 'PENGATURAN PELAYANAN' };
  if (!(await cariPasienTiket(page, pasien.nomorTiket))) return { ok: false, gagalDi: 'CARI TIKET' };

  aturHookMulai((p, pt) => D.mulaiPemeriksaanBalita(p, pasien, (m) => console.log(m)));
  const hasil = await prosesPasienPelayanan(page, { nik: pasien.nik, namaLengkap: pasien.namaLengkap });
  return { ok: true, status: hasil.status, page: hasil.page || page };
}

/** Mengisi semua form pasien pada halaman detail. TIDAK menekan Selesaikan Layanan.
 *  Mode cepat: beberapa form (sejenis: Mandiri / Nakes) dibuka dan diisi BERSAMAAN, lalu dikirim.
 *  Form yang gagal pada mode bersamaan otomatis diulang BERURUTAN satu kali.
 *  Atur jumlah bersamaan dengan PUSAKA_FORM_PARALEL (1 = berurutan seperti dulu, maks 4, bawaan 3). */
async function isiSemuaForm(detailPage, pasien, onProgress) {
  const hasil = { berhasil: [], gagal: [], dilewati: [] };
  // M-CHAT (form Mandiri baru): selalu dicoba; jawaban bawaan "Tidak" kecuali petugas mengisi lain di data pasien.
  // Bila anak tidak punya form M-CHAT (usia tidak sesuai), barisnya tidak ada dan otomatis dilewati.
  if (!String((pasien.row || {})['Mandiri - M-CHAT Penapisan 1'] ?? '').trim()) (pasien.row = pasien.row || {})['Mandiri - M-CHAT Penapisan 1'] = 'Tidak';
  const urutan = SKEMA.map((g) => g.id).filter((id) => pasien.formDiisi.includes(id) || id === 'm_mchat');
  const total = urutan.length;

  const hitung0 = await D.bacaHitungan(detailPage);
  console.log(`Penghitung awal: Mandiri ${hitung0.mandiri ? hitung0.mandiri.selesai + '/' + hitung0.mandiri.total : '?'}, Nakes ${hitung0.nakes ? hitung0.nakes.selesai + '/' + hitung0.nakes.total : '?'}`);
  const mandiriLengkap = hitung0.mandiri && hitung0.mandiri.total > 0 && hitung0.mandiri.selesai === hitung0.mandiri.total;

  const ulang = process.env.PUSAKA_BALITA_ULANG === '1';
  const nakesLengkap = hitung0.nakes && hitung0.nakes.total > 0 && hitung0.nakes.selesai === hitung0.nakes.total;
  if (nakesLengkap && !ulang) console.log('Semua form Nakes sudah terisi (' + hitung0.nakes.selesai + '/' + hitung0.nakes.total + '); dilewati. (Kirim ulang: set PUSAKA_BALITA_ULANG=1)');

  // 1) Daftar kerja (form yang memang harus diisi)
  const kerja = [];
  let no = 0;
  for (const id of urutan) {
    no++;
    const g = GRUP[id];
    if (mandiriLengkap && g.kind === 'Mandiri') {
      console.log(`\n[${no}/${total}] ${g.title}: Mandiri sudah lengkap, dilewati.`);
      hasil.dilewati.push(g.title);
      continue;
    }
    if (nakesLengkap && !ulang && g.kind === 'Nakes') {
      console.log(`\n[${no}/${total}] ${g.title}: sudah terisi, dilewati.`);
      hasil.dilewati.push(g.title);
      continue;
    }
    kerja.push({ id, g, no });
  }

  const paralel = Math.max(1, Math.min(4, Number(process.env.PUSAKA_FORM_PARALEL || 3) || 1));
  if (paralel > 1) console.log(`Mode cepat: sampai ${paralel} form diisi bersamaan (PUSAKA_FORM_PARALEL=1 untuk berurutan).`);
  const detailUrl = detailPage.url();
  let nakesGateCek = false;
  let nakesTerkunci = false;
  let putus = false;
  const dilewatiK = [];   // form yang tadi dianggap "sudah terisi" (tombol Input Data tidak terbaca)

  const pesanGalat = (e) => (e && e.message ? e.message : String(e));
  // Awali baris log dengan nomor form saat berjalan bersamaan agar tidak tertukar.
  const logK = (k) => (m) => console.log(paralel > 1 ? `   [${k.no}] ${String(m).trim()}` : m);
  const tutup = async (fp) => { if (fp && fp !== detailPage && !fp.isClosed()) await fp.close().catch(() => {}); };

  const kembaliKeDetail = async () => {
    let kembali = await D.tungguKembaliKeDetail(detailPage, 20000);
    if (!kembali) {
      await detailPage.goto(detailUrl, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
      kembali = await D.tungguKembaliKeDetail(detailPage, 20000);
    }
    return kembali;
  };

  // Tunggu daftar "Input Data" siap; bila halaman detail macet/error: muat ulang (bertahap) sampai 3 kali.
  const siapkanDaftar = async (ms, label) => {
    let siap = await D.tungguBarisSiap(detailPage, ms);
    for (let t = 0; t < 3 && !siap; t++) {
      await pulihkanHalaman(detailPage, (m) => console.log(m), label || 'halaman detail', t);
      siap = await D.tungguBarisSiap(detailPage, 20000);
    }
    return siap;
  };

  // Membuka form: {skip,pesan,judul} | {gagal} | {formPage}
  const bukaSatu = async (k) => {
    if (await halamanBermasalah(detailPage)) await siapkanDaftar(1000, 'sebelum membuka form');
    let buka = await D.bukaForm(detailPage, k.id, logK(k));
    for (let ulang = 0; ulang < 2 && !buka.ok && /tidak terbuka|belum terbuka/i.test(buka.alasan || ''); ulang++) {
      console.log(`   ↻ [${k.no}] form belum terbuka, mencoba klik lagi (${ulang + 1}/2)...`);
      await detailPage.waitForTimeout(1000);
      if (!(await siapkanDaftar(15000, 'mau membuka form'))) break;
      buka = await D.bukaForm(detailPage, k.id, logK(k));
    }
    if (!buka.ok) {
      if (/sudah terisi/i.test(buka.alasan)) {
        dilewatiK.push(k);
        return { skip: true, pesan: '   ' + buka.alasan + ' — dianggap sudah terisi.', judul: k.g.title };
      }
      return { gagal: buka.alasan };
    }
    return { formPage: buka.formPage };
  };

  const isiSatu = async (k, formPage) => {
    await isiFormSurvey(formPage, k.g, pasien.row, logK(k));
  };

  const catatBerhasil = (k) => {
    const dtk = (((k.tSelesai || Date.now()) - k.t0) / 1000).toFixed(1);
    console.log(paralel > 1 ? `   ✓ [${k.no}] ${k.g.title} terkirim (${dtk} dtk).` : `   ✓ Terkirim (${dtk} dtk).`);
    hasil.berhasil.push(k.g.title);
  };

  // Satu form, berurutan penuh (dipakai untuk mengulang yang gagal). null = berhasil.
  const kerjakanBerurutan = async (k) => {
    let fp = null;
    k.t0 = Date.now();
    k.tSelesai = null;
    try {
      if (!(await siapkanDaftar(30000, 'mau membuka form'))) {
        throw new Error('Halaman detail tidak menampilkan tombol Input Data setelah menunggu 30 detik');
      }
      const r = await bukaSatu(k);
      if (r.skip) { console.log(r.pesan); hasil.dilewati.push(r.judul); return null; }
      if (r.gagal) throw new Error(r.gagal);
      fp = r.formPage;
      await isiSatu(k, fp);
      catatBerhasil(k);
      return null;
    } catch (e) {
      console.log('   ❌ ' + pesanGalat(e));
      await D.simpanDebug(fp || detailPage, 'gagal_' + k.id);
      return pesanGalat(e);
    } finally {
      await tutup(fp);
    }
  };

  const jalankanBatch = async (items) => {
    const tugas = [];
    const aktif = new Set();   // form yang sedang diisi (jendela bersamaan)
    const ulangi = [];         // [{k, pesan}] -> diulang berurutan setelah kembali ke detail

    // Satu form diisi di latar; selesai -> langsung ditutup supaya jumlah tab tetap kecil.
    const mulaiTugas = (k, formPage) => {
      const t = { k, formPage, galat: null };
      t.p = isiSatu(k, formPage)
        .then(() => null, (e) => e)
        .then(async (galat) => {
          t.galat = galat;
          k.tSelesai = Date.now();
          if (galat) await D.simpanDebug(formPage, 'gagal_' + k.id);
          else catatBerhasil(k);
          await tutup(formPage);
          aktif.delete(t);
        });
      aktif.add(t);
      tugas.push(t);
    };

    for (const k of items) {
      // jendela penuh -> tunggu salah satu selesai sebelum membuka form berikutnya
      while (aktif.size >= paralel) await Promise.race([...aktif].map((t) => t.p));
      console.log(`\n[${k.no}/${total}] ${k.g.title}`);
      onProgress && onProgress(`Form ${k.no}/${total}: ${k.g.title}`);
      k.t0 = Date.now();
      let r;
      try { r = await bukaSatu(k); } catch (e) { r = { gagal: pesanGalat(e) }; }

      if (r.skip) {
        // Saat bersamaan, baris bisa sesaat tidak terbaca karena daftar sedang menyegarkan diri: cek ulang berurutan.
        if (paralel > 1 && items.length > 1) { ulangi.push({ k, pesan: r.pesan.trim() }); continue; }
        console.log(r.pesan);
        hasil.dilewati.push(r.judul);
        continue;
      }
      if (r.gagal) {
        console.log('   ❌ ' + r.gagal);
        await D.simpanDebug(detailPage, 'gagal_' + k.id);
        if (paralel > 1) ulangi.push({ k, pesan: r.gagal });
        else hasil.gagal.push(`${k.g.title}: ${r.gagal}`);
        continue;
      }

      if (r.formPage === detailPage) {
        // Form terbuka di tab yang sama: tidak bisa bersamaan, selesaikan sekarang.
        try { await isiSatu(k, r.formPage); catatBerhasil(k); }
        catch (e) {
          console.log('   ❌ ' + pesanGalat(e));
          await D.simpanDebug(r.formPage, 'gagal_' + k.id);
          hasil.gagal.push(`${k.g.title}: ${pesanGalat(e)}`);
        }
        if (!(await kembaliKeDetail())) { hasil.gagal.push('Tidak bisa kembali ke halaman detail'); putus = true; return; }
        continue;
      }

      mulaiTugas(k, r.formPage);
    }

    await Promise.all(tugas.map((t) => t.p));
    for (const t of tugas) {
      if (!t.galat) continue;   // sukses sudah dicatat saat selesai
      const { k } = t;
      const pesan = pesanGalat(t.galat);
      console.log(`   ❌ ${paralel > 1 ? '[' + k.no + '] ' : ''}${pesan}`);
      if (paralel > 1) ulangi.push({ k, pesan });
      else hasil.gagal.push(`${k.g.title}: ${pesan}`);
    }

    if (!(await kembaliKeDetail())) {
      hasil.gagal.push('Tidak bisa kembali ke halaman detail');
      for (const u of ulangi) hasil.gagal.push(`${u.k.g.title}: ${u.pesan}`);
      putus = true;
      return;
    }

    for (const u of ulangi) {
      console.log(`\n↻ Mengulang berurutan: [${u.k.no}/${total}] ${u.k.g.title} (sebelumnya: ${u.pesan.slice(0, 120)})`);
      const err = await kerjakanBerurutan(u.k);
      if (err) hasil.gagal.push(`${u.k.g.title}: ${err}`);
      if (!(await kembaliKeDetail())) { hasil.gagal.push('Tidak bisa kembali ke halaman detail'); putus = true; return; }
    }
  };

  // 2) Kelompokkan: form berurutan yang sejenis (Mandiri / Nakes). Dalam satu kelompok,
  //    sampai `paralel` form berjalan bersamaan (jendela bergeser, bukan menunggu satu per satu).
  const kelompok = [];
  for (const k of kerja) {
    const akhir = kelompok[kelompok.length - 1];
    if (akhir && akhir.jenis === k.g.kind) akhir.items.push(k);
    else kelompok.push({ jenis: k.g.kind, items: [k] });
  }

  for (const b of kelompok) {
    if (putus) break;

    if (!(await siapkanDaftar(30000, 'mau mulai ' + b.jenis))) {
      for (const k of b.items) hasil.gagal.push(`${k.g.title}: Halaman detail tidak menampilkan tombol Input Data setelah menunggu 30 detik`);
      if (!(await kembaliKeDetail())) { hasil.gagal.push('Tidak bisa kembali ke halaman detail'); break; }
      continue;
    }

    // Form Nakes terkunci sampai SELURUH Pemeriksaan Mandiri lengkap
    if (b.jenis === 'Nakes' && !nakesGateCek) {
      nakesGateCek = true;
      if (await D.adaTombolMulai(detailPage)) {
        console.log('   Tombol "Mulai Pemeriksaan" masih tampil; mengkliknya dulu...');
        let m = await D.mulaiPemeriksaanBalita(detailPage, pasien, (x) => console.log(x));
        for (let u = 0; u < 3 && ['ERROR_POPUP_TANGGAL', 'MULAI_TAPI_BELUM_TERVERIFIKASI', 'ERROR_SIMPAN_TANGGAL_NONAKTIF'].includes(m.status); u++) {
          console.log('   ⚠ Mulai Pemeriksaan macet (' + m.status + '), muat ulang halaman lalu coba lagi (' + (u + 1) + '/3)...');
          await pulihkanHalaman(detailPage, (x) => console.log(x), 'Mulai Pemeriksaan', u);
          await D.tungguBarisSiap(detailPage, 20000);
          m = await D.mulaiPemeriksaanBalita(detailPage, pasien, (x) => console.log(x));
        }
        console.log('   Hasil Mulai Pemeriksaan: ' + m.status);
        await D.tungguBarisSiap(detailPage, 20000);
      }
      let h = await D.bacaHitungan(detailPage);
      if (h.mandiri && h.mandiri.selesai < h.mandiri.total) {
        // Daftar bisa belum menyegarkan diri setelah form Mandiri terkirim: muat ulang sekali sebelum menyimpulkan terkunci.
        await detailPage.reload({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
        await D.tungguBarisSiap(detailPage, 20000);
        h = await D.bacaHitungan(detailPage);
      }
      if (h.mandiri && h.mandiri.selesai < h.mandiri.total) {
        // Tampilan baru: tepat setelah "Mulai Pemeriksaan" tombol Input Data Mandiri kadang belum tampil, sehingga form
        // salah dianggap "sudah terisi". Coba lagi form Mandiri itu sekali, lalu baca hitungan ulang.
        const ulangM = [...new Map(dilewatiK.filter((k) => k.g.kind === 'Mandiri').map((k) => [k.id, k])).values()];
        if (ulangM.length) {
          console.log(`   ↻ Mandiri baru ${h.mandiri.selesai}/${h.mandiri.total}; mengulang form Mandiri yang tadi dianggap sudah terisi (${ulangM.length})...`);
          for (const k of ulangM) {
            const err = await kerjakanBerurutan(k);
            if (err) console.log('   ❌ ' + err);
            if (!(await kembaliKeDetail())) { putus = true; break; }
          }
          await D.tungguBarisSiap(detailPage, 20000);
          h = await D.bacaHitungan(detailPage);
        }
      }
      if (h.mandiri && h.mandiri.selesai < h.mandiri.total) {
        console.log(`   ⚠ Pemeriksaan Mandiri baru ${h.mandiri.selesai}/${h.mandiri.total}; form Nakes terkunci.`);
        hasil.gagal.push(`Form Nakes tidak dapat dibuka: Pemeriksaan Mandiri belum lengkap (${h.mandiri.selesai}/${h.mandiri.total}). Periksa form Mandiri yang gagal di atas.`);
        nakesTerkunci = true;
      }
    }
    if (nakesTerkunci && b.jenis === 'Nakes') {
      for (const k of b.items) {
        console.log(`\n[${k.no}/${total}] ${k.g.title}\n   dilewati (terkunci).`);
        hasil.dilewati.push(k.g.title + ' (terkunci)');
      }
      continue;
    }

    await jalankanBatch(b.items);
  }

  await D.tungguBarisSiap(detailPage, 20000);
  const hitung1 = await D.bacaHitungan(detailPage);
  hasil.hitunganAkhir = `Mandiri ${hitung1.mandiri ? hitung1.mandiri.selesai + '/' + hitung1.mandiri.total : '?'}, Nakes ${hitung1.nakes ? hitung1.nakes.selesai + '/' + hitung1.nakes.total : '?'}`;
  return hasil;
}

module.exports = { mulaiSesiBalita, siapkanJalurBalita, bukaPasienBalita, isiSemuaForm, GRUP };
