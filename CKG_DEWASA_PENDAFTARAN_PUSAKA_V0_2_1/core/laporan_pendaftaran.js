const fs = require('fs');
const path = require('path');

function amanCsv(value) {
  let text = String(value ?? '');
  if (/^[=+\-@]/.test(text)) text = "'" + text;
  return `"${text.replace(/"/g, '""')}"`;
}

function stamp() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}-${String(d.getHours()).padStart(2,'0')}${String(d.getMinutes()).padStart(2,'0')}${String(d.getSeconds()).padStart(2,'0')}`;
}

function buatPathLaporan(baseDir = process.cwd()) {
  return path.resolve(baseDir, `hasil_pendaftaran_dewasa_${stamp()}.csv`);
}

function mulaiLaporan(file) {
  const header = ['Waktu','Baris','NIK','Nama','Status','Tahap','Nomor Tiket','Keterangan'];
  fs.writeFileSync(file, '\uFEFF' + header.map(amanCsv).join(',') + '\r\n', 'utf8');
}

function tambahLaporan(file, result) {
  const row = [
    new Date().toISOString(),
    result.rowNumber || '',
    result.nik || '',
    result.nama || '',
    result.status || '',
    result.tahap || '',
    result.nomorTiket || '',
    result.keterangan || result.code || ''
  ];
  fs.appendFileSync(file, row.map(amanCsv).join(',') + '\r\n', 'utf8');
}

module.exports = { buatPathLaporan, mulaiLaporan, tambahLaporan };
