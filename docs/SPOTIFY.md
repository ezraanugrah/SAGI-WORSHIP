# Spotify di SAGI WORSHIP

Tab **Spotify** memutar lagu dan playlist dari akun Spotify gereja langsung di SAGI. Suara keluar dari laptop operator, jadi terdengar lewat HDMI atau sound system. Proyektor tetap menampilkan lirik atau latar seperti biasa, dan musik tidak berhenti saat slide berganti, tab lain dibuka, atau Pengaturan dibuka.

## Syarat

- Akun **Spotify Premium**. Akun gratis tidak bisa memutar lagu di aplikasi lain.
- Internet. Bagian lain SAGI tetap bisa jalan offline, tetapi Spotify tidak.
- Chrome, Edge, atau Firefox terbaru di laptop.
- Aplikasi developer Spotify milik gereja (gratis), untuk mendapatkan **Client ID**.

## Batasan dari Spotify (aturan 2026)

- Satu aplikasi developer hanya untuk **5 akun Spotify** yang didaftarkan manual. Pemiliknya juga harus Premium.
- Pencarian memberi paling banyak **10 lagu** sekali cari.
- Akun Spotify ditujukan untuk pemakaian pribadi. Aturan developer Spotify juga melarang lagu Spotify disinkronkan dengan tampilan visual seperti slideshow. Pastikan pemakaian di ibadah sesuai aturan Spotify dan lisensi lagu gereja.

## Menyiapkan (sekali)

1. Buka https://developer.spotify.com, masuk dengan akun Spotify Premium gereja, lalu buka **Dashboard › Create app**.
2. Isi nama, misalnya "SAGI Worship", dan deskripsi bebas.
3. Di **Redirect URIs**, isi alamat yang tampil di SAGI (Pengaturan › Video & audio › Spotify). Untuk situs live, alamatnya:
   `https://sagi-worship.vercel.app/spotify-callback.html`
4. Centang **Web API** dan **Web Playback SDK**, setujui syaratnya, lalu **Save**.
5. Buka **Settings** aplikasi itu dan salin **Client ID**. Jangan salin Client Secret; SAGI tidak memakainya.
6. Buka **User Management**, lalu tambahkan nama dan email setiap akun Spotify yang akan masuk di SAGI (maksimal 5).
7. Di SAGI: **Pengaturan › Video & audio › Spotify**, tempel Client ID, lalu klik **Simpan Client ID**.

Client ID tersimpan per laptop. Supaya semua laptop langsung terisi, Client ID bisa dipasang saat build dengan variabel `VITE_SPOTIFY_CLIENT_ID` di Vercel. Client ID bukan kata sandi.

## Memakai

1. Tab **Spotify** › **Masuk dengan Spotify**. Jendela kecil Spotify terbuka; masuk di sana. Jendela utama SAGI tidak berpindah, jadi LIVE yang sedang berjalan aman.
2. Cari lagu, lalu klik judulnya. Lagu hasil pencarian berikutnya ikut diputar sesudahnya.
3. Atau klik playlist di **Playlist saya**.
4. Pemutar di atas daftar: Acak, Sebelumnya, Putar/Jeda, Berikutnya, dan volume Spotify (terpisah dari volume video).
5. Titik oranye di tab Spotify menandai musik sedang diputar.
6. **Keluar** menghapus login di laptop ini saja.

## Bila ada masalah

| Pesan | Artinya |
| --- | --- |
| Spotify belum diatur | Client ID belum diisi di Pengaturan. |
| Client ID Spotify tidak dikenal, atau Redirect URI belum didaftarkan | Client ID salah, atau Redirect URI di dashboard Spotify tidak persis sama. |
| Spotify menolak akun ini | Akun bukan Premium, atau emailnya belum ada di User Management. |
| Memutar lagu di SAGI butuh akun Spotify Premium | Akun yang masuk adalah akun gratis. |
| Jendela masuk Spotify diblokir browser | Izinkan pop-up untuk situs SAGI. |
| Login Spotify sudah berakhir | Klik Masuk dengan Spotify lagi. |

## Teknis

- Login memakai *Authorization Code with PKCE* (`src/spotify/spotify.ts`): tanpa Client Secret dan tanpa server. Halaman `public/spotify-callback.html` mengirim kode kembali ke jendela SAGI lewat BroadcastChannel, postMessage, dan localStorage, lalu menutup diri.
- Pemutar memakai Spotify Web Playback SDK (`src/spotify/player.ts`): satu pemutar per jendela SAGI dengan nama perangkat "SAGI Worship".
- Login dan volume Spotify disimpan di localStorage laptop itu. Keduanya tidak ikut backup dan tidak disinkronkan.
- Tes: `src/spotify/spotify.test.ts` dan `e2e/spotify.spec.ts` memakai Spotify tiruan dan tidak pernah menghubungi Spotify.
