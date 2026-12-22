'use strict';
const { biner } = require('../shared/excel');
const { pilihRadio, kirimDanVerifikasi } = require('../shared/form');
const { jalankanLayanan } = require('../shared/service');
const POLA = /Gejala\s+Depresi\s+Anak/i;

async function run(page, rowExcel) {
  return jalankanLayanan(page, 'MANDIRI 04 Gejala Depresi Anak', POLA, async form => {
    const qs = [
      [/2\s+minggu\s+terakhir.*sedih.*tertekan.*tidak\s+ada\s+penyebab/i, 'Sedih/tertekan', 'Depresi Anak - Sedih Tertekan'],
      [/2\s+minggu\s+terakhir.*tidak\s+tertarik.*kegiatan/i, 'Tidak tertarik kegiatan', 'Depresi Anak - Tidak Tertarik Kegiatan'],
      [/2\s+minggu\s+terakhir.*capek.*sulit\s+tidur.*sulit\s+fokus/i, 'Capek/sulit tidur/fokus', 'Depresi Anak - Capek Sulit Tidur Fokus']
    ];
    for (const [rx, label, header] of qs) if (!await pilihRadio(form, rx, label, biner(rowExcel, header))) return false;
    return kirimDanVerifikasi(form, 'Gejala Depresi Anak');
  });
}
module.exports = { run, POLA };
