// Pencocokan nilai PUSAKA dengan teks pilihan nyata di SATUSEHAT (tidak peka huruf besar/kecil,
// tanda kutip, Ya/Iya). Teks nyata berbeda dari skema PUSAKA, jadi memakai alias per isian.
function norm(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[‘’“”'"`]/g, '')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/\biya\b/g, 'ya')
    .replace(/\s+/g, ' ')
    .trim();
}
const rapat = (s) => norm(s).replace(/\s+/g, '');

// ALIAS[key][nilai ternormalisasi] = daftar potongan teks yang dicari (urut prioritas)
const ALIAS = {
  'Nakes - KPSP': {
    'sesuai usia': ['sesuai usia'],
    'meragukan': ['meragukan'],
    'curiga penyimpangan': ['curiga']
  },
  // Anak < 3 th: pertanyaan penapisan hanya berpilihan Ya/Tidak. "Ya" = ada kondisi = pemeriksaan lanjutan; "Tidak" = normal.
  'Nakes - Penapisan KMPE GPPH 1': {
    'pemeriksaan lanjutan': ['pemeriksaan lanjutan', 'lanjutan', 'ya'],
    'normal': ['normal', 'tidak']
  },
  'Nakes - KMPE': {
    'tidak ada ya': ['tidak ada jawaban'],
    '1 ya': ['ada 1 jawaban', '1 jawaban'],
    '2 ya': ['ada 2 jawaban', '2 jawaban']
  },
  'Nakes - GPPH': {
    '<13': ['<13'],
    '<13 pemeriksa ragu': ['ragu'],
    '>=13': ['>=13', '>13']
  },
  'Nakes - Daya Dengar': {
    'sesuai umur': ['sesuai'],
    'ada kemungkinan penyimpangan': ['penyimpangan']
  },
  'Nakes - Daya Lihat': { 'baik': ['daya lihat anak baik', 'baik', 'sesuai'], 'kurang': ['daya lihat anak kurang', 'kurang', 'penyimpangan'] },
  'Nakes - Serumen Impaksi': { 'ada': ['ada serumen'], 'tidak': ['tidak ada serumen'] },
  'Nakes - Infeksi Telinga': { 'ada': ['ada infeksi'], 'tidak': ['tidak ada infeksi'] },
  'Nakes - Kelainan Mata': { 'curiga': ['curiga'] },
  'Nakes - TB Batuk': {
    'ya >2 minggu': ['lebih dari 2 minggu', '>2 minggu'],
    'ya <2 minggu': ['kurang dari 2 minggu', '<2 minggu'],
    'tidak batuk': ['tidak batuk']
  },
  'Nakes - TB Anak Skoring': { 'skor <6': ['<6'], 'skor >=6': ['>=6'] }
};

function pilihOpsi(key, nilai, teksOpsi) {
  const v = norm(nilai);
  const t = teksOpsi.map(norm);
  if (!t.length) return -1;

  // 1. alias khusus isian
  const alias = (ALIAS[key] || {})[v];
  if (alias) {
    for (const a of alias) {
      const idx = t.findIndex((x) => x.includes(a));
      if (idx >= 0) {
        // jika alias cocok ke >1 opsi, pilih yang terpendek
        const kand = t.map((x, i) => [x, i]).filter(([x]) => x.includes(a));
        kand.sort((p, q) => p[0].length - q[0].length);
        return kand[0][1];
      }
    }
  }
  // 2. persis
  let idx = t.findIndex((x) => rapat(x) === rapat(v));
  if (idx >= 0) return idx;
  // 3. diawali
  idx = t.findIndex((x) => x.startsWith(v));
  if (idx >= 0) return idx;
  // 4. mengandung (pilih terpendek)
  const kand = t.map((x, i) => [x, i]).filter(([x]) => x.includes(v));
  if (kand.length) {
    kand.sort((p, q) => p[0].length - q[0].length);
    return kand[0][1];
  }
  return -1;
}

module.exports = { norm, pilihOpsi };
