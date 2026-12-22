'use strict';

const XLSX = require('xlsx');

function s(v) {
  return String(v == null ? '' : v).trim();
}

function bacaSemuaPasien(excelPath) {
  const wb = XLSX.readFile(excelPath);
  const namaSheet = wb.SheetNames.includes('Pelayanan')
    ? 'Pelayanan'
    : wb.SheetNames[0];
  const ws = wb.Sheets[namaSheet];
  const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });

  return rows
    .map((row, i) => ({ ...row, __rowExcel: i + 2 }))
    .filter(row => s(row['NIK Peserta']) || s(row['Nomor Tiket']));
}

function ambil(row, header, fallback = '') {
  const value = row[header];
  return s(value === '' || value == null ? fallback : value);
}

function biner(row, header) {
  // Aturan proyek: pertanyaan BINER kosong = Tidak.
  const v = ambil(row, header, 'Tidak').toLowerCase();
  if (['ya', 'y', 'yes'].includes(v)) return 'Ya';
  if (['tidak', 't', 'no', 'n', ''].includes(v)) return 'Tidak';
  throw new Error(`Nilai ${header} harus Ya/Tidak. Terbaca: ${ambil(row, header)}`);
}

function angka(row, header, wajib = true) {
  const v = ambil(row, header);
  if (!v && wajib) throw new Error(`Excel "${header}" wajib diisi.`);
  if (!v) return '';
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n)) throw new Error(`Excel "${header}" harus angka. Terbaca: ${v}`);
  return String(n);
}

function pasienDariRow(row) {
  return {
    rowExcel: row.__rowExcel,
    sekolah: ambil(row, 'Sekolah'),
    kelas: ambil(row, 'Kelas'),
    nik: ambil(row, 'NIK Peserta').replace(/\D/g, ''),
    tiket: ambil(row, 'Nomor Tiket'),
    nama: ambil(row, 'Nama Peserta') || ambil(row, 'Nama Lengkap'),
    tanggalLahir: ambil(row, 'Tanggal Lahir'),
    jenisKelamin: ambil(row, 'Jenis Kelamin'),
    raw: row
  };
}

module.exports = {
  bacaSemuaPasien,
  pasienDariRow,
  ambil,
  biner,
  angka,
  s
};
