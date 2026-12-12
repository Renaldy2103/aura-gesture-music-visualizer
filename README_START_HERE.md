# AURA — Antigravity Project Kit

Paket ini berisi dokumen kebutuhan produk dan instruksi implementasi untuk membangun **AURA — Gesture Music Visualizer**.

## Isi paket

1. `PRD_AURA_Gesture_Music_Visualizer.md` — spesifikasi produk, fitur, perilaku gestur, arsitektur, batasan MVP, dan kriteria penerimaan.
2. `ANTIGRAVITY_MASTER_PROMPT.md` — prompt utama yang dapat ditempelkan ke Antigravity untuk mengimplementasikan aplikasi.

## Cara menggunakan

1. Buat folder kerja baru, misalnya `AURA-Gesture-Music-Visualizer`.
2. Buka folder tersebut di Antigravity.
3. Buka `ANTIGRAVITY_MASTER_PROMPT.md`, salin seluruh isinya, lalu kirim sebagai instruksi kepada agent.
4. Lampirkan atau salin `PRD_AURA_Gesture_Music_Visualizer.md` sebagai spesifikasi acuan. Bila Antigravity dapat membaca file workspace, letakkan kedua file Markdown ini di folder project dan minta agent membaca keduanya terlebih dahulu.
5. Minta agent mengerjakan implementasi secara bertahap dan menjalankan build serta test setelah setiap tahap.

## Lingkup awal

AURA adalah aplikasi web lokal berbasis browser. Pengguna memutar file audio dari perangkat sendiri, mengaktifkan webcam, lalu mengendalikan visualisasi musik menggunakan gestur tangan.

- Tidak membutuhkan backend atau database untuk MVP.
- Video webcam dan file audio diproses secara lokal di browser.
- Computer Vision menggunakan MediaPipe Hand Landmarker.
- Audio dianalisis menggunakan Web Audio API.
- Grafis dibuat dengan Three.js.

## Perintah pengembangan

Setelah agent menyelesaikan inisialisasi project, perintah umumnya:

```bash
npm install
npm run dev
```

Perintah test dan build harus mengikuti script yang benar-benar dibuat di `package.json`.

**Catatan:** akses kamera browser umumnya memerlukan `localhost` atau HTTPS. Jangan membuka aplikasi melalui skema `file://`.
