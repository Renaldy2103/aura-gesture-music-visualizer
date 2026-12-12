# Product Requirements Document (PRD)
## AURA — Gesture Music Visualizer

**Versi dokumen:** 1.0  
**Jenis produk:** Aplikasi web interaktif berbasis Computer Vision  
**Target platform:** Laptop dan desktop browser  
**Status:** Spesifikasi MVP dan pengembangan lanjutan

---

## 1. Ringkasan Produk

**AURA** adalah aplikasi web yang mengubah pemutaran musik menjadi pengalaman visual interaktif. Pengguna memilih file musik dari perangkatnya, mengaktifkan webcam laptop, lalu mengendalikan efek visual menggunakan gerakan tangan.

AURA menggabungkan tiga subsistem utama:

1. **Computer Vision:** melacak landmark tangan dan menginterpretasikan gestur.
2. **Audio Processing:** menganalisis frekuensi dan amplitudo musik secara real-time.
3. **Visual Rendering:** menghasilkan animasi 2D/3D yang bereaksi terhadap audio dan gestur.

Aplikasi harus terasa seperti produk kreatif yang dapat digunakan, bukan sekadar demo deteksi tangan. Seluruh pemrosesan inti dilakukan di browser agar MVP ringan, mudah dijalankan, dan tidak memerlukan server.

## 2. Masalah dan Tujuan

### 2.1 Masalah

Music visualizer biasa umumnya hanya merespons audio dan tidak menyediakan interaksi langsung yang natural. Sementara itu, demo hand tracking sering berhenti pada visualisasi landmark tanpa pengalaman produk yang utuh.

### 2.2 Tujuan

- Menghasilkan visualisasi yang bereaksi terhadap karakteristik musik.
- Memungkinkan pengguna mengubah visualisasi menggunakan gestur tangan.
- Menyediakan beberapa mode visualisasi yang dapat dipilih.
- Berjalan pada laptop menggunakan webcam dan browser.
- Menjaga penggunaan resource tetap wajar melalui pengaturan kualitas.
- Menjadi proyek portofolio yang menunjukkan kemampuan Computer Vision, audio processing, real-time graphics, dan software engineering.

### 2.3 Bukan Tujuan MVP

- Melatih model deep learning dari nol.
- Mengunggah video atau musik ke server.
- Membuat akun pengguna atau sistem autentikasi.
- Menyimpan koleksi lagu di cloud.
- Mendukung banyak tangan sebagai fitur wajib.
- Menjanjikan beat detection yang akurat secara musikal tanpa algoritma khusus.

## 3. Target Pengguna

- Pengguna yang ingin menikmati musik dengan visual interaktif.
- Mahasiswa atau developer yang mempelajari Computer Vision dan creative coding.
- Kreator yang membutuhkan visualizer untuk demonstrasi atau konten.

## 4. Target Platform dan Batasan Teknis

| Area | Keputusan MVP |
|---|---|
| Platform | Web app, desktop/laptop-first |
| Framework | React + TypeScript + Vite |
| Hand tracking | MediaPipe Tasks Vision — Hand Landmarker |
| Webcam | Browser `getUserMedia()` |
| Audio | HTMLAudioElement + Web Audio API |
| Visual engine | Three.js |
| Testing | Vitest untuk fungsi murni |
| Backend | Tidak diperlukan |
| Database | Tidak diperlukan |
| Penyimpanan | File audio lokal; tidak diunggah |
| Deployment | Opsional: static hosting yang mendukung HTTPS |

Webcam memerlukan secure context, seperti `localhost` atau HTTPS. Aplikasi tidak boleh mengandalkan pembukaan melalui `file://`.

## 5. Alur Pengguna Utama

1. Pengguna membuka AURA.
2. Aplikasi menampilkan halaman visualizer dan status awal kamera/audio.
3. Pengguna mengunggah file audio lokal.
4. Pengguna menekan Play. Browser menginisialisasi atau melanjutkan `AudioContext` setelah interaksi pengguna.
5. Pengguna mengaktifkan kamera dan memberikan izin.
6. MediaPipe mendeteksi tangan dan menghasilkan landmark.
7. Gesture controller menginterpretasikan gestur dan posisi tangan.
8. Audio analyzer menghasilkan nilai bass, mid, treble, dan volume.
9. Visualizer menggabungkan data audio dan gestur untuk memperbarui animasi.
10. Pengguna mengganti mode visualizer atau mengatur sensitivitas dan kualitas.
11. Pengguna dapat menonaktifkan kamera atau mengganti musik kapan saja.

## 6. Persyaratan Fungsional

Prioritas:
- **P0:** wajib untuk MVP.
- **P1:** fitur peningkatan setelah MVP stabil.
- **P2:** pengembangan lanjutan.

| ID | Fitur | Prioritas | Kriteria ringkas |
|---|---|---:|---|
| FR-01 | Camera control | P0 | Kamera dapat diaktifkan/dinonaktifkan dan track dihentikan saat cleanup. |
| FR-02 | Hand landmarks | P0 | Mendeteksi satu tangan dan menggunakan 21 landmark. |
| FR-03 | Gesture recognition | P0 | Mengenali open palm, fist, pinch, victory, dan pointing. |
| FR-04 | Gesture stabilization | P0 | Mengurangi perubahan gestur akibat jitter dan mencegah trigger berulang. |
| FR-05 | Local music upload | P0 | Memilih file audio dari perangkat tanpa mengunggahnya. |
| FR-06 | Music player | P0 | Play, pause, seek, progress, duration, volume, replace/remove file. |
| FR-07 | Audio analysis | P0 | Menghasilkan data frekuensi dan waveform secara real-time. |
| FR-08 | Particle Sphere | P0 | Visual utama bereaksi terhadap audio dan gestur. |
| FR-09 | Gesture interaction | P0 | Gestur mengubah formasi, intensitas, dan posisi pengaruh visual. |
| FR-10 | Status UI | P0 | Status kamera, audio, gestur, dan error ditampilkan. |
| FR-11 | Circular Equalizer | P1 | Visualisasi lingkaran berbasis frequency bins. |
| FR-12 | Waveform | P1 | Visualisasi data time-domain. |
| FR-13 | Cosmic Particles | P1 | Sistem partikel bertema kosmik yang bereaksi terhadap audio. |
| FR-14 | Customization | P1 | Pengaturan warna, sensitivitas, particle count, dan kualitas. |
| FR-15 | Presets | P2 | Menyimpan/memilih preset konfigurasi lokal. |
| FR-16 | Two-hand interaction | P2 | Kontrol menggunakan dua tangan. |

## 7. Spesifikasi Computer Vision

### 7.1 Hand Tracking

Gunakan MediaPipe Hand Landmarker dari paket `@mediapipe/tasks-vision`.

Persyaratan:
- Satu tangan untuk MVP.
- Ambil 21 landmark tangan.
- Tampilkan preview webcam.
- Tampilkan overlay landmark/connection untuk membantu debugging.
- Tampilkan status seperti `Camera Off`, `Waiting for Hand`, `Hand Detected`, dan gestur aktif.
- Preview boleh di-mirror agar terasa natural, tetapi pemetaan koordinat ke visualizer harus konsisten.
- Gunakan konfigurasi kamera awal sekitar 640×480; sediakan penyesuaian bila diperlukan.
- Jalankan inferensi terkontrol, target awal 15–24 inferensi per detik.
- Jangan menjalankan inferensi berulang pada frame video yang sama bila dapat dihindari.
- Hentikan media tracks dan lepaskan resource saat kamera dimatikan atau komponen dilepas.

### 7.2 Definisi Gestur

Gestur merupakan logika aplikasi yang dihitung dari landmark, bukan asumsi bahwa semua label tersedia langsung dari model.

| Gestur | Cara penggunaan | Efek |
|---|---|---|
| Open Palm | Telapak terbuka | Spread: partikel bergerak keluar |
| Closed Fist | Jari ditekuk | Gather: partikel berkumpul |
| Pinch | Jarak ibu jari–telunjuk | Kontrol kontinu intensitas/ukuran |
| Victory | Telunjuk dan jari tengah terangkat | Berpindah ke mode visualizer berikutnya |
| Index Pointing | Telunjuk terangkat | Posisi ujung jari menjadi titik pengaruh |

Ketentuan implementasi:
- Gunakan jarak landmark yang dinormalisasi terhadap ukuran telapak/tangan agar lebih tahan terhadap jarak kamera.
- Terapkan smoothing pada koordinat dan nilai kontrol.
- Terapkan temporal voting, hysteresis, atau metode stabilisasi sejenis.
- Tambahkan cooldown untuk aksi diskret seperti mengganti mode.
- Hindari dua gestur yang saling bertentangan aktif bersamaan.
- Prioritaskan pinch sebagai kontrol kontinu ketika pinch sedang terdeteksi.
- Ketika tangan hilang sementara, visualizer harus kembali ke keadaan netral secara halus, bukan berhenti mendadak.
- Sediakan kontrol mouse/keyboard sebagai fallback saat kamera tidak tersedia.

## 8. Spesifikasi Audio Processing

### 8.1 Input

Pengguna memilih file audio lokal. Dukung format yang dapat didekode oleh browser, minimal MP3 dan WAV; format lain seperti OGG dapat didukung bila browser kompatibel.

Fitur player:
- Upload/replace/remove audio.
- Play dan pause.
- Seek/progress.
- Current time dan total duration.
- Volume.
- Nama file.
- Penanganan file rusak atau format yang tidak didukung.

### 8.2 Audio Graph

Gunakan satu `HTMLAudioElement` dan buat `MediaElementAudioSourceNode` satu kali untuk elemen tersebut. Audio graph:

`HTMLAudioElement → MediaElementAudioSourceNode → AnalyserNode → AudioContext.destination`

Pastikan audio tetap terdengar. Resume `AudioContext` setelah interaksi eksplisit pengguna untuk mematuhi kebijakan autoplay browser. Kelola object URL dan lepaskan/revoke URL lama saat file diganti atau komponen dibersihkan.

### 8.3 Data Audio

Ekstrak:
- Bass: rentang awal sekitar 20–250 Hz.
- Mid: rentang awal sekitar 250–2.000 Hz.
- Treble: rentang awal sekitar 2.000–10.000 Hz.
- Overall amplitude/volume: gunakan RMS atau analisis time-domain sejenis.
- Waveform/time-domain data.

Hitung indeks frequency bins berdasarkan sample rate dan konfigurasi FFT; jangan mengasumsikan indeks bin tetap untuk semua konfigurasi. Normalisasikan nilai ke rentang yang dapat dipakai visualizer dan terapkan smoothing.

Beat-like pulse boleh diestimasi dari perubahan energi audio dengan refractory cooldown. Jangan menyebutnya beat detection presisi kecuali algoritma beat detection yang sesuai benar-benar diterapkan.

## 9. Spesifikasi Visualizer

### 9.1 Mode 1 — Particle Sphere (default)

- Bentuk bola dari kumpulan partikel menggunakan `BufferGeometry` dan `Points`.
- Rotasi halus.
- Bass memengaruhi ekspansi/kontraksi radius.
- Volume memengaruhi intensitas cahaya/glow.
- Treble memengaruhi vibrasi kecil.
- Mid memengaruhi gelombang/deformasi.
- Open Palm menyebarkan partikel.
- Closed Fist mengumpulkan partikel.
- Pinch mengontrol intensitas/ukuran efek.
- Index Pointing memberi titik pengaruh pada partikel.

Ini adalah mode yang harus dipoles terlebih dahulu.

### 9.2 Mode 2 — Circular Equalizer

- Bar frekuensi disusun melingkar.
- Tinggi bar bereaksi terhadap frequency bins.
- Transisi dan warna halus.
- Gestur dapat mengatur rotasi/intensitas.

### 9.3 Mode 3 — Waveform

- Menggunakan time-domain data dari analyser.
- Garis waveform bergerak secara kontinu.
- Amplitudo mengikuti audio.
- Gestur dapat mengubah posisi atau distorsi gelombang.

### 9.4 Mode 4 — Cosmic Particles

- Partikel membentuk lingkungan bertema galaksi/nebula.
- Audio memengaruhi intensitas dan gerakan.
- Gestur mengendalikan spread, gather, dan arah.

Semua mode harus memiliki rendering aktual, bukan gambar statis atau placeholder.

## 10. Gesture-to-Visualizer Mapping

| Input | Parameter visual yang dikendalikan |
|---|---|
| Bass energy | Radius/scale partikel |
| Mid energy | Deformasi atau gelombang |
| Treble energy | Vibrasi/detail partikel |
| Overall volume | Intensitas cahaya |
| Open Palm | Spread factor |
| Closed Fist | Gather factor |
| Pinch distance | Intensity/scale control |
| Victory | Next visualizer mode (dengan cooldown) |
| Index fingertip | Interactive influence point |
| Hand movement | Direction/position offset |

Buat interaction engine terpisah sehingga visualizer tidak bergantung langsung pada komponen webcam atau React.

## 11. UI/UX Requirements

### 11.1 Arah Visual

Nama produk: **AURA**.

Gaya: premium, minimal, futuristic dark interface.

Palet:
- Background: deep black / dark navy.
- Primary accent: electric cyan.
- Secondary accent: violet.
- Highlight: soft blue.
- Text: white dan muted gray.

Hindari neon berlebihan, glow pada setiap elemen, terlalu banyak border, dashboard SaaS generik, dan layout yang terlalu padat.

### 11.2 Layout

**Header**
- Wordmark AURA.
- Status kamera.
- Status audio.
- Akses settings.

**Main Visualizer Stage**
- Three.js canvas sebagai area terbesar.
- Nama mode aktif.
- Transisi visual halus.

**Music Player**
- Nama file.
- Play/pause.
- Progress/seek.
- Current time/duration.
- Volume.

**Side Panel**
- Webcam preview.
- Status hand tracking.
- Gestur terdeteksi.
- Panduan gestur.

**Visualizer Selector**
- Particle Sphere.
- Circular Equalizer.
- Waveform.
- Cosmic Particles.

**Settings**
- Particle count.
- Audio sensitivity.
- Gesture sensitivity.
- Color theme.
- Rendering quality.

**Performance HUD**
- FPS.
- Tracking status.
- Audio status.
- Quality mode.

Desktop/laptop menjadi prioritas. Layout harus tetap usable pada ukuran layar lebih kecil.

## 12. Non-Functional Requirements

| Area | Target awal |
|---|---|
| Webcam input | 640×480 sebagai konfigurasi awal |
| Hand inference | 15–24 FPS sebagai target |
| Visual rendering | 30–60 FPS sebagai target |
| Visual quality | Low, Medium, High |
| Default particles | Mulai sekitar 1.500–2.500 |
| Privacy | Audio/video tidak dikirim ke server |
| Browser | Chrome/Edge modern |
| Resilience | Fallback saat kamera atau WebGL tidak tersedia |
| Maintainability | Modul terpisah, tipe jelas, cleanup resource |

Target performa bukan jaminan. Ukur pada perangkat nyata dan berikan mode Low Quality.

## 13. Performance dan Resource Management

- Batasi `devicePixelRatio` untuk mencegah beban rendering berlebih.
- Hindari membuat ulang geometry/material setiap frame.
- Update buffer yang sudah ada.
- Kurangi inferensi hand tracking bila tidak diperlukan.
- Pisahkan frekuensi inference dan rendering.
- Batasi update React state; data per-frame sebaiknya lewat ref atau engine yang sesuai.
- Hindari post-processing berat pada mode default.
- Gunakan satu animation loop yang terkoordinasi bila sesuai.
- Dispose geometry, material, texture, renderer, event listener, audio node, dan media tracks saat cleanup.
- Kurangi atau hentikan pekerjaan visual saat tab tidak aktif bila aman.

## 14. Privacy dan Error Handling

Semua pemrosesan kamera, audio, dan visual dilakukan di browser. Jangan menambahkan analytics, tracker, atau upload file secara diam-diam.

Tangani keadaan berikut:
- Kamera tidak ditemukan.
- Izin kamera ditolak.
- Kamera sedang digunakan aplikasi lain.
- Model MediaPipe gagal dimuat.
- Tangan tidak terdeteksi.
- File audio tidak valid/tidak didukung.
- AudioContext tidak tersedia/gagal dimulai.
- WebGL tidak tersedia.
- Renderer gagal diinisialisasi.

Pesan error harus jelas dan menyertakan langkah pemulihan. Aplikasi tetap memiliki kontrol mouse/keyboard dasar saat kamera tidak tersedia.

## 15. Testing

Buat unit test untuk fungsi murni, sekurangnya:
- Normalisasi landmark.
- Perhitungan jarak pinch.
- Klasifikasi gestur dari landmark.
- Cooldown dan stabilisasi gestur.
- Perhitungan frequency band.
- Normalisasi audio.
- Smoothing.

Jalankan type-check, test, dan production build. Jangan menyatakan perangkat kamera/audio telah lulus pengujian bila belum diuji secara nyata.

## 16. Struktur Folder Rekomendasi

```text
AURA-Gesture-Music-Visualizer/
├── public/
│   └── models/
│       └── hand_landmarker.task
├── src/
│   ├── components/
│   │   ├── CameraPanel.tsx
│   │   ├── MusicPlayer.tsx
│   │   ├── VisualizerStage.tsx
│   │   ├── GestureHUD.tsx
│   │   ├── VisualizerSelector.tsx
│   │   └── SettingsPanel.tsx
│   ├── hooks/
│   │   ├── useCamera.ts
│   │   ├── useHandTracking.ts
│   │   ├── useAudioAnalyzer.ts
│   │   └── usePerformance.ts
│   ├── lib/
│   │   ├── gesture/
│   │   ├── audio/
│   │   └── visualizers/
│   ├── types/
│   ├── styles/
│   ├── App.tsx
│   └── main.tsx
├── tests/
├── package.json
├── tsconfig.json
├── vite.config.ts
└── README.md
```

Struktur boleh disesuaikan selama pemisahan tanggung jawab dan kemudahan pemeliharaan tetap terjaga.

## 17. Acceptance Criteria MVP

MVP dinyatakan siap ketika:

- [ ] Aplikasi berjalan melalui localhost.
- [ ] Kamera dapat diaktifkan dan dimatikan.
- [ ] Satu tangan dan 21 landmark dapat dideteksi.
- [ ] Lima gestur utama dikenali dengan stabil.
- [ ] Status kamera dan gestur tampil di UI.
- [ ] Pengguna dapat memilih file audio lokal.
- [ ] Play, pause, seek, volume, dan replace audio bekerja.
- [ ] Audio tetap terdengar saat analyser aktif.
- [ ] Bass, mid, treble, dan volume memengaruhi Particle Sphere.
- [ ] Gestur tangan memengaruhi Particle Sphere.
- [ ] Kamera dan audio diproses lokal tanpa upload ke server.
- [ ] Error utama memiliki pesan yang dapat dipahami.
- [ ] Type-check, unit test, dan production build berhasil.
- [ ] README berisi cara instalasi, menjalankan aplikasi, izin kamera, dan checklist pengujian manual.

Mode visualizer P1 dapat dilanjutkan setelah Particle Sphere dan interaksi inti stabil.

## 18. Dokumentasi Teknis Acuan

Gunakan dokumentasi resmi dan verifikasi versi API ketika implementasi:

- MediaPipe Hand Landmarker: https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js
- MediaPipe Tasks Vision: https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker
- Web Audio API: https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API
- AnalyserNode: https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode
- Three.js documentation: https://threejs.org/docs/
- Vite documentation: https://vite.dev/guide/

---

**Prinsip produk:** AURA harus benar-benar menggabungkan audio dan gerakan tangan ke dalam visualisasi yang responsif. Prioritaskan fungsi inti, kestabilan interaksi, performa, dan kualitas visual di atas jumlah fitur.
