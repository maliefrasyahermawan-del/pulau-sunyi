# 🏝️ Pulau Sunyi — Open World Ringan

Game open world 3D kecil yang jalan langsung di browser, dibangun dengan [Three.js](https://threejs.org/). Satu pulau, satu rumah, satu penghuni, satu golem batu — dan semuanya *ringan*: tanpa engine berat, tanpa aset audio eksternal (semua suara & musik disintesis langsung via Web Audio API), tanpa proses build.

## Fitur

- **Dunia** — pulau prosedural dengan bukit, pantai, salju, danau, siklus siang-malam, rumput & kunang-kunang.
- **Rumah walk-in** — interior dengan kasur, lemari, meja, pintu berengsel yang bisa dibuka/tutup (`E`).
- **Collision** — tidak tembus dinding rumah, pohon, atau batu besar.
- **NPC** — penduduk dengan AI wander + dialog (`E` untuk bicara).
- **Golem Batu** — musuh reaktif: diam kalau tidak diganggu, mengamuk kalau diserang, health bar, bisa diajak damai (`E`) atau dikalahkan (respawn 5 detik kemudian).
- **Senjata** — tinju, pedang, dan kapak yang bisa dilempar (klik kanan). Senjata bisa dilepas (`G`) dan akan muncul lagi di lokasi lain setelah 3 detik.
- **Musik & SFX** — musik latar gitar chill (Karplus-Strong string synthesis) + seluruh efek suara, semuanya disintesis di browser tanpa file audio.
- **Menu grafis** — preset kualitas, resolusi adaptif, FOV, sensitivitas mouse, dll.

## Cara main

Butuh server lokal (modul ES6 tidak bisa dibuka langsung lewat `file://`):

```bash
python -m http.server 5500
```

Lalu buka `http://localhost:5500` di browser.

## Kontrol

| Tombol | Aksi |
|---|---|
| `WASD` | Bergerak |
| `Mouse` | Lihat sekitar |
| `Shift` | Lari |
| `Space` | Lompat |
| `Klik Kiri` | Tinju / ayun senjata |
| `Klik Kanan` | Lempar kapak |
| `E` | Interaksi (ambil barang, bicara, buka pintu, minta damai) |
| `G` | Lepaskan senjata |
| `F` | Peta besar |
| `Esc` | Menu jeda |

## Struktur proyek

```
index.html          Halaman utama + menu
css/style.css        Semua styling UI
js/
  main.js            Loop game & wiring semua sistem
  config.js          Konstanta tuning
  terrain.js         Height field & warna terrain
  noise.js            Perlin noise
  scenery.js         Rumah, pohon, batu, rumput, bunga
  sky.js             Langit, siklus siang-malam, pencahayaan
  player.js          Physics & kontrol first-person
  collision.js       Collision circle & OBB
  npc.js             NPC + AI wander + dialog
  golem.js           Golem: state machine, health bar, respawn
  weapons.js         Sistem senjata, viewmodel, weapon pickup
  audio.js           Semua suara & musik (Web Audio API)
```

Dibuat bersama [Claude Code](https://claude.com/claude-code).
