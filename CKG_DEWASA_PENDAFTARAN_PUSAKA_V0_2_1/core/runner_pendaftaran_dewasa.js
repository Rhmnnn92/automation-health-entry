const {
  bukaHalamanLoginRobust,
  isiLoginOtomatis,
  waitEnter
} = require('./login');

const { tanganiPopupPrivasiASIK } = require('./privasi');
const { bukaCariIndividu } = require('./navigasi');
const { prosesPendaftaranDewasa } = require('./pendaftaran_dewasa');

async function mulaiSesiPendaftaranDewasa(page) {
  console.log('');
  console.log('========================================');
  console.log(' LOGIN SEKALI - PENDAFTARAN CKG DEWASA');
  console.log('========================================');

  if (!(await bukaHalamanLoginRobust(page))) return { ok: false, gagalDi: 'BUKA LOGIN' };
  if (!(await isiLoginOtomatis(page))) return { ok: false, gagalDi: 'ISI LOGIN' };

  await waitEnter('\nIsi CAPTCHA, klik Login. Setelah halaman masuk/popup Privasi muncul, tekan ENTER di CMD... ');

  if (!(await tanganiPopupPrivasiASIK(page))) return { ok: false, gagalDi: 'PRIVASI' };
  if (!(await bukaCariIndividu(page))) return { ok: false, gagalDi: 'BUKA CARI/DAFTARKAN INDIVIDU' };

  return { ok: true, page };
}

async function prosesPasienPendaftaranDewasa(page, patient) {
  // Setiap pasien selalu dimulai dari route yang bersih. Ini sekaligus
  // membersihkan modal error/riwayat pasien sebelumnya tanpa meneruskan
  // pasien terminal ke Pelayanan.
  if (!(await bukaCariIndividu(page))) {
    // v0.2.6: bukti nyata — 6+ pasien beruntun gagal identik persis
    // setelah URL balik sendiri ke /auth/login (sesi SATUSEHAT habis di
    // tengah antrean panjang). Sebelumnya semua pasien SISA langsung
    // gagal tanpa ada kesempatan pulih, padahal CAPTCHA memang selalu
    // butuh manusia — jadi solusinya BUKAN re-login otomatis penuh,
    // tapi berhenti sejenak dan minta operator login ulang manual, lalu
    // otomatis melanjutkan antrean dari pasien yang sama.
    if (/\/auth\/login(?:[/?#]|$)/i.test(page.url())) {
      console.log('');
      console.log('⚠ Sesi login tampaknya HABIS (halaman kembali ke /auth/login) di tengah antrean.');
      const relogin = await cobaLoginUlangDiTengahAntrean(page);
      if (!relogin || !(await bukaCariIndividu(page))) {
        return { status: 'GAGAL', tahap: 'BUKA CARI/DAFTARKAN INDIVIDU', code: 'SESI_HABIS_LOGIN_ULANG_GAGAL' };
      }
      console.log('✓ Login ulang berhasil — melanjutkan antrean dari pasien ini.');
    } else {
      return { status: 'GAGAL', tahap: 'BUKA CARI/DAFTARKAN INDIVIDU', code: 'BUKA_CARI_GAGAL' };
    }
  }

  return prosesPendaftaranDewasa(page, patient);
}

async function cobaLoginUlangDiTengahAntrean(page) {
  if (!(await bukaHalamanLoginRobust(page))) return false;
  if (!(await isiLoginOtomatis(page))) return false;
  await waitEnter('\nSesi login SATUSEHAT habis di tengah antrean. Isi CAPTCHA, klik Login, lalu tekan ENTER di CMD untuk melanjutkan antrean... ');
  if (!(await tanganiPopupPrivasiASIK(page))) return false;
  return true;
}

module.exports = {
  mulaiSesiPendaftaranDewasa,
  prosesPasienPendaftaranDewasa
};
