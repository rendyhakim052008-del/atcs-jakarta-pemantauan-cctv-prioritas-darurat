import { jsPDF } from 'jspdf';
import { JAKARTA_INTERSECTIONS } from '../data/jakartaIntersections';

interface ComponentSection {
  number: string;
  title: string;
  subtitle: string;
  items: Array<{ name: string; detail: string }>;
}

const SECTIONS: ComponentSection[] = [
  {
    number: '1',
    title: 'Perangkat di Kendaraan Darurat (On-Board Unit / OBU)',
    subtitle:
      'Dipasang pada ambulans, mobil pemadam kebakaran (damkar), dan patroli polisi agar lokasi dan status darurat terverifikasi.',
    items: [
      {
        name: 'Modul GNSS / GPS Presisi',
        detail:
          'Mendukung multi-konstelasi (GPS + GLONASS/Galileo) untuk akurasi posisi 2–5 meter di jalan raya perkotaan.',
      },
      {
        name: 'Modem Seluler 4G LTE / 5G Industri',
        detail:
          'Dilengkapi antena eksternal atap agar pengiriman telemetri koordinat stabil setiap 0,5–1 detik.',
      },
      {
        name: 'Mikrokontroler / Komputer Mini Otomotif',
        detail:
          'Tahan panas dan getaran; membaca pemicu status sirene aktif sehingga prioritas hanya diminta saat misi darurat.',
      },
      {
        name: 'Modul Keamanan & Sertifikat Perangkat',
        detail:
          'SIM Private APN / sertifikat TLS untuk mencegah pemalsuan sinyal permintaan lampu hijau.',
      },
      {
        name: 'Suplai Daya Kendaraan (DC-DC 12V/24V)',
        detail:
          'Adaptor daya otomotif terstabilisasi beserta baterai cadangan kecil agar transmisi tidak terputus.',
      },
    ],
  },
  {
    number: '2',
    title: 'Perangkat di Tiang Lampu Lalu Lintas (Roadside Unit / RSU)',
    subtitle:
      'Dipasang pada setiap persimpangan (termasuk TL-27 Pertigaan Harapan Indah) untuk mengatur sinyal dengan aman.',
    items: [
      {
        name: 'Traffic Light Controller (ATCS)',
        detail:
          'Memiliki jalur emergency preemption (relay/protokol industri) dengan mekanisme fail-safe kembali ke siklus lokal saat koneksi pusat putus.',
      },
      {
        name: 'Panel Tahan Cuaca (IP65 / IP66)',
        detail:
          'Melindungi router 4G/fiber, mini PC gateway lokal, terminal kabel, dan proteksi kelembapan/debu luar ruang.',
      },
      {
        name: 'Gateway Validasi Transisi Fase',
        detail:
          'Memastikan urutan aman Hijau -> Kuning -> Merah Semua (all-red clearing) sebelum membuka jalur prioritas kendaraan darurat.',
      },
      {
        name: 'Surge Arrester & UPS Baterai',
        detail:
          'Penangkal lonjakan petir/listrik serta cadangan daya sementara agar pengendali tidak mati mendadak saat kedip listrik.',
      },
      {
        name: 'Penerima Radio / V2I Lokal (Opsional)',
        detail:
          'Cadangan komunikasi jarak dekat (<300 meter) apabila jaringan seluler publik sedang padat.',
      },
    ],
  },
  {
    number: '3',
    title: 'Kamera CCTV Lalu Lintas & Kamera ANPR / LPR (Pembaca Plat)',
    subtitle:
      'Untuk mendeteksi seluruh kendaraan sekaligus membaca plat nomor dengan tajam, diperlukan kombinasi dua jenis kamera.',
    items: [
      {
        name: 'Kamera Pantau Umum (Overview CCTV)',
        detail:
          'Dipasang tinggi 6–10 meter dengan sudut lebar untuk memantau antrean, kepadatan, dan jenis kendaraan.',
      },
      {
        name: 'Kamera Khusus ANPR / LPR (2–4 MP+)',
        detail:
          'Dipasang lebih rendah mengarah tajam ke lajur kendaraan dengan lensa varifokal/tele agar ukuran huruf plat memadai.',
      },
      {
        name: 'Shutter Cepat, IR Illuminator & WDR',
        detail:
          'Shutter minimal 1/1000 detik mencegah blur gerak; inframerah dan WDR mengatasi kondisi gelap malam serta silau lampu depan.',
      },
      {
        name: 'Switch PoE Industri & Kabel Outdoor',
        detail:
          'Kabel LAN FTP/STP luar ruang atau fiber optik dari tiap tiang kamera menuju panel simpang.',
      },
    ],
  },
  {
    number: '4',
    title: 'Komputasi & AI Deteksi Kendaraan (Edge AI vs Server Pusat)',
    subtitle:
      'Untuk operasi 24 jam penuh di 30+ simpang, disarankan arsitektur hybrid Edge AI lokal dan verifikasi pusat.',
    items: [
      {
        name: 'Edge AI Box / Server GPU Lokal',
        detail:
          'Menjalankan inferensi real-time 15–30 fps langsung di dekat kamera untuk menghemat bandwidth dan biaya API cloud.',
      },
      {
        name: 'Model Deteksi Objek & Tracking',
        detail:
          'Kelas YOLO / RT-DETR untuk kotak pembatas (Mobil, Motor, Bus, Truk, Ambulans, Damkar, Polisi) dipadukan ByteTrack/DeepSORT agar tidak hitung ganda.',
      },
      {
        name: 'Model OCR Plat Nomor Indonesia',
        detail:
          'Membaca karakter plat hitam/putih/merah/kuning setelah area plat dipotong (crop) dari kamera ANPR.',
      },
      {
        name: 'NVR / Penyimpanan Surveillance (NAS)',
        detail:
          'Menyimpan potongan video kejadian darurat dan arsip snapshot foto sesuai jadwal retensi data.',
      },
    ],
  },
  {
    number: '5',
    title: 'Jaringan & Protokol Komunikasi',
    subtitle:
      'Menghubungkan kendaraan darurat, setiap titik lampu lalu lintas, CCTV pemerintah, dan ruang kendali pusat.',
    items: [
      {
        name: 'Fiber Optik / VPN Tertutup (Private APN)',
        detail:
          'Jalur komunikasi terenkripsi antara kendaraan, persimpangan, dan server pusat agar aman dari gangguan luar.',
      },
      {
        name: 'Broker Pesan Latensi Rendah (MQTT / WebSocket)',
        detail:
          'Mengirim data koordinat GPS, fase lampu lalu lintas, dan perintah prioritas secara real-time.',
      },
      {
        name: 'Server Streaming Video (RTSP ke HLS / WebRTC)',
        detail:
          'Mengonversi stream kamera RTSP menjadi HLS (.m3u8) atau WebRTC agar dapat dipantau langsung di peramban operator.',
      },
      {
        name: 'Redundansi Dual-SIM & Monitoring Kesehatan',
        detail:
          'Koneksi cadangan otomatis serta pemantauan status kamera online/offline secara berkala.',
      },
    ],
  },
  {
    number: '6',
    title: 'Perangkat Lunak Pusat, Basis Data & Regulasi',
    subtitle:
      'Sistem kendali, keamanan akses, audit riwayat plat nomor, serta kepatuhan hukum yang wajib dipenuhi.',
    items: [
      {
        name: 'Backend API & Engine Prioritas Konflik',
        detail:
          'Mengatur urutan jika dua kendaraan darurat datang bersamaan (mis. mendahulukan Damkar atau unit terdekat) beserta log audit.',
      },
      {
        name: 'Basis Data & Penyimpanan Objek',
        detail:
          'Menyimpan master koordinat 30+ simpang, daftar putih (whitelist) plat unit darurat resmi, serta foto snapshot deteksi.',
      },
      {
        name: 'Dashboard Operator (Command Center)',
        detail:
          'Menyatukan peta OpenStreetMap, dinding CCTV langsung 2x2, simulasi 3D, kontrol darurat, dan ekspor laporan CSV/PDF.',
      },
      {
        name: 'Hak Akses (RBAC) & Kepatuhan UU PDP',
        detail:
          'Akses bertingkat operator, enkripsi data, pembatasan foto plat nomor, serta jadwal penghapusan otomatis (auto-retention) untuk kendaraan sipil.',
      },
      {
        name: 'Koordinasi & Izin Resmi Antar Instansi',
        detail:
          'Persetujuan teknis dengan Dinas Perhubungan, Diskominfotik (akses CCTV DKI/Bekasi), Polres/Ditlantas, Dinkes (AGD), dan Gulkarmat/Damkar.',
      },
    ],
  },
];

const ROADMAP = [
  {
    phase: 'Tahap 1 — Mode Pemantauan (Shadow Mode)',
    desc: 'Pasang kamera dan Edge AI pada 1 simpang uji coba (TL-27 Pertigaan Harapan Indah) untuk memvalidasi akurasi deteksi, pembacaan plat, dan waktu respons tanpa mengubah fisik lampu lalu lintas.',
  },
  {
    phase: 'Tahap 2 — Uji Kendali Terbatas',
    desc: 'Pasang OBU pada 2–3 unit ambulans/damkar resmi dan integrasikan dengan controller lampu lalu lintas di bawah pengawasan langsung petugas Dishub.',
  },
  {
    phase: 'Tahap 3 — Ekspansi Koridor (Green Wave)',
    desc: 'Hubungkan simpang berurutan di koridor utama (Jl. Raya Bekasi -> Pulogadung -> Cakung -> TL-27 Harapan Indah -> Jl. Sultan Agung Bekasi) untuk membentuk gelombang hijau lintas batas.',
  },
];

export function exportBlueprintPdf(recordsCount = 0): void {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageW = doc.internal.pageSize.getWidth(); // 210
  const pageH = doc.internal.pageSize.getHeight(); // 297
  const margin = 16;
  const contentW = pageW - margin * 2;
  let y = margin;

  const palette = {
    navy: [15, 23, 42] as [number, number, number],
    slate: [51, 65, 85] as [number, number, number],
    muted: [100, 116, 139] as [number, number, number],
    sky: [2, 132, 199] as [number, number, number],
    emerald: [5, 150, 105] as [number, number, number],
    border: [203, 213, 225] as [number, number, number],
    softBg: [241, 245, 249] as [number, number, number],
  };

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 18) {
      doc.addPage();
      y = margin + 4;
    }
  };

  // --- Cover / Executive Header Banner ---
  doc.setFillColor(...palette.navy);
  doc.rect(0, 0, pageW, 50, 'F');

  doc.setFillColor(...palette.sky);
  doc.rect(0, 50, pageW, 2.2, 'F');

  doc.setTextColor(125, 211, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('SPESIFIKASI TEKNIS & ARSITEKTUR IMPLEMENTASI', margin, 16);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('Sistem ATCS, CCTV Lalu Lintas &', margin, 26);
  doc.text('Prioritas Kendaraan Darurat Jakarta – Bekasi', margin, 34);

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const dateStr = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  doc.text(
    `Dokumen acuan realisasi lapangan · Koridor TL-27 Harapan Indah · Dicetak ${dateStr}`,
    margin,
    43,
  );

  y = 62;

  // --- Executive Summary Box ---
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  const intro = doc.splitTextToSize(
    `Dokumen ini merinci seluruh komponen perangkat keras, perangkat lunak, jaringan, kecerdasan buatan (AI), serta perizinan yang diperlukan untuk merealisasikan dasbor pemantauan CCTV lalu lintas terintegrasi (Pemprov DKI Jakarta & Pemkot Bekasi), peta 30 titik lampu lalu lintas, deteksi kendaraan/plat nomor, dan sistem prioritas hijau otomatis di Pertigaan Harapan Indah (TL-27). Saat ini tercatat ${recordsCount} rekaman deteksi tersimpan pada sesi dasbor.`,
    contentW - 10,
  );
  const summaryBoxH = Math.max(25, intro.length * 4.1 + 13);

  doc.setFillColor(...palette.softBg);
  doc.setDrawColor(...palette.border);
  doc.roundedRect(margin, y, contentW, summaryBoxH, 2, 2, 'FD');

  doc.setTextColor(...palette.navy);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Ringkasan Ruang Lingkup', margin + 5, y + 7);

  doc.setTextColor(...palette.slate);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(intro, margin + 5, y + 12.8);
  y += summaryBoxH + 8;

  // --- Vector Architecture Flow Diagram ---
  doc.setTextColor(...palette.navy);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('Alur Arsitektur Sistem End-to-End', margin, y);
  y += 4;

  const boxTitles = [
    { label: '1. OBU Darurat', sub: 'GPS + Sirene + 4G' },
    { label: '2. CCTV & ANPR', sub: 'Overview + Plat' },
    { label: '3. Edge AI Box', sub: 'Deteksi & OCR' },
    { label: '4. Server ATCS', sub: 'GIS + Log Audit' },
    { label: '5. RSU Lampu', sub: 'Preemption TL-27' },
  ];
  const gap = 3.5;
  const boxW = (contentW - gap * 4) / 5;
  const boxH = 17;

  boxTitles.forEach((b, i) => {
    const bx = margin + i * (boxW + gap);
    doc.setFillColor(i === 4 ? 236 : 248, i === 4 ? 253 : 250, i === 4 ? 245 : 252);
    doc.setDrawColor(...(i === 4 ? palette.emerald : palette.sky));
    doc.setLineWidth(0.45);
    doc.roundedRect(bx, y, boxW, boxH, 1.5, 1.5, 'FD');

    doc.setTextColor(...palette.navy);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(b.label, bx + boxW / 2, y + 7, { align: 'center' });

    doc.setTextColor(...palette.muted);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(b.sub, bx + boxW / 2, y + 12.2, { align: 'center' });

    if (i < boxTitles.length - 1) {
      doc.setDrawColor(...palette.slate);
      doc.setLineWidth(0.4);
      const ax1 = bx + boxW + 0.5;
      const ax2 = bx + boxW + gap - 0.5;
      const ay = y + boxH / 2;
      doc.line(ax1, ay, ax2, ay);
    }
  });
  y += boxH + 10;

  // --- Detailed Sections 1..6 ---
  SECTIONS.forEach((section) => {
    ensureSpace(32);

    // Section heading bar
    doc.setFillColor(240, 249, 255);
    doc.setDrawColor(...palette.sky);
    doc.setLineWidth(0.3);
    doc.rect(margin, y, 2.2, 10, 'F');

    doc.setTextColor(...palette.navy);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.text(`${section.number}. ${section.title}`, margin + 5, y + 5.5);

    doc.setTextColor(...palette.muted);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const subLines = doc.splitTextToSize(section.subtitle, contentW - 5);
    doc.text(subLines, margin + 5, y + 10.2);
    y += 12 + (subLines.length - 1) * 3.8 + 2.5;

    // Items table-like clean rows
    section.items.forEach((item, idx) => {
      const detailLines = doc.splitTextToSize(item.detail, contentW - 64);
      const rowH = Math.max(9.5, detailLines.length * 4 + 4.5);
      ensureSpace(rowH + 2);

      if (idx % 2 === 0) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentW, rowH, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.line(margin, y + rowH, margin + contentW, y + rowH);

      doc.setTextColor(...palette.navy);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.6);
      const nameLines = doc.splitTextToSize(item.name, 54);
      doc.text(nameLines, margin + 3, y + 5.5);

      doc.setTextColor(...palette.slate);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.4);
      doc.text(detailLines, margin + 61, y + 5.5);

      y += rowH;
    });

    y += 7;
  });

  // --- Section 7: Roadmap ---
  ensureSpace(46);
  doc.setFillColor(...palette.emerald);
  doc.rect(margin, y, 2.2, 7.5, 'F');

  doc.setTextColor(...palette.navy);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text('7. Tahapan Realisasi yang Disarankan', margin + 5, y + 5.5);
  y += 11;

  ROADMAP.forEach((step) => {
    const descLines = doc.splitTextToSize(step.desc, contentW - 8);
    const cardH = descLines.length * 4.2 + 10.5;
    ensureSpace(cardH + 3);

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(...palette.border);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, y, contentW, cardH, 1.5, 1.5, 'FD');

    doc.setTextColor(...palette.emerald);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.text(step.phase, margin + 4, y + 5.8);

    doc.setTextColor(...palette.slate);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.4);
    doc.text(descLines, margin + 4, y + 10.8);

    y += cardH + 3;
  });

  // --- Appendix: 30 Intersections Coordinate Directory ---
  doc.addPage();
  y = margin + 2;

  doc.setTextColor(...palette.navy);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('Lampiran A — Daftar 30 Titik Lampu Lalu Lintas Jakarta & Perbatasan Bekasi', margin, y);
  y += 5;
  doc.setTextColor(...palette.muted);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    'Sumber koordinat WGS84 yang diintegrasikan pada peta OpenStreetMap dasbor (termasuk TL-27 Pertigaan Harapan Indah).',
    margin,
    y,
  );
  y += 6;

  // Table header
  const cols = [
    { x: margin, w: 14, label: 'Kode' },
    { x: margin + 14, w: 50, label: 'Nama Persimpangan' },
    { x: margin + 64, w: 54, label: 'Ruas Jalan' },
    { x: margin + 118, w: 30, label: 'Wilayah' },
    { x: margin + 148, w: 30, label: 'Lat, Lng' },
  ];

  const drawTableHeader = () => {
    doc.setFillColor(...palette.navy);
    doc.rect(margin, y, contentW, 7, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    cols.forEach((c) => {
      doc.text(c.label, c.x + 2, y + 4.7);
    });
    y += 7;
  };

  drawTableHeader();

  JAKARTA_INTERSECTIONS.forEach((pt, idx) => {
    if (y + 6.8 > pageH - 18) {
      doc.addPage();
      y = margin + 2;
      drawTableHeader();
    }
    const isSim = Boolean(pt.isSimulated);
    if (isSim) {
      doc.setFillColor(224, 242, 254);
    } else if (idx % 2 === 0) {
      doc.setFillColor(248, 250, 252);
    } else {
      doc.setFillColor(255, 255, 255);
    }
    doc.rect(margin, y, contentW, 6.6, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 6.6, margin + contentW, y + 6.6);

    doc.setFont('helvetica', isSim ? 'bold' : 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...(isSim ? palette.sky : palette.navy));
    doc.text(pt.id, cols[0].x + 2, y + 4.5);

    doc.setTextColor(...palette.navy);
    doc.text(pt.name.slice(0, 31), cols[1].x + 2, y + 4.5);

    doc.setTextColor(...palette.slate);
    doc.text(pt.road.slice(0, 34), cols[2].x + 2, y + 4.5);
    doc.text(pt.region.slice(0, 18), cols[3].x + 2, y + 4.5);

    doc.setFont('courier', 'normal');
    doc.setFontSize(6.6);
    doc.text(`${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}`, cols[4].x + 1.5, y + 4.5);

    y += 6.6;
  });

  // --- Official CCTV Sources note ---
  y += 8;
  ensureSpace(24);
  doc.setTextColor(...palette.navy);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('Lampiran B — Sumber Portal CCTV Pemerintah Terintegrasi', margin, y);
  y += 5;

  doc.setTextColor(...palette.slate);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  const sources = [
    '• Pemprov DKI Jakarta — JakCCTV Publik: https://jakcctv.jakarta.go.id/publik',
    '• Pemprov DKI Jakarta Timur — Diskominfotik: https://timur.jakarta.go.id',
    '• Pemerintah Kota Bekasi — ATCS Dishub (24 kamera HLS): https://bekasikota.go.id/cctv',
    '• Pemerintah Kota Bekasi — AduDondang CCTV Live: https://adudondang.bekasikota.go.id',
  ];
  sources.forEach((line) => {
    doc.text(line, margin + 2, y);
    y += 4.6;
  });

  // --- Add consistent footer with page numbers on every page ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(margin, pageH - 12, pageW - margin, pageH - 12);

    doc.setTextColor(...palette.muted);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(
      'ATCS Jakarta & Bekasi · Spesifikasi Komponen Implementasi',
      margin,
      pageH - 7.5,
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, pageW - margin, pageH - 7.5, {
      align: 'right',
    });
  }

  doc.save('Spesifikasi-Komponen-ATCS-Jakarta-Bekasi.pdf');
}
