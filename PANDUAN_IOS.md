# Panduan aplikasi iOS (iPhone)

Aplikasi iOS ialah mini-app (`/m`) dalam bekas Capacitor 8, sama seperti APK Android. Projek Xcode ada dalam folder `ios/`. Ia **mesti dibina di Mac**; Windows hanya boleh menyediakan bahagian web.

## Dua jenis aplikasi

| Jenis | Arahan | Kandungan |
|---|---|---|
| Staging | `npm run ios:staging` | Membuka https://how-staging.alhidayahgroup.com.my/m/ dalam aplikasi: log masuk Keycloak dan data sebenar staging. Ciri baharu muncul sebaik staging dikemas kini, tanpa pasang semula. |
| Demo | `npm run ios:demo` | Data demo yang dirakam, dalam aplikasi. Berfungsi tanpa internet tetapi tidak menyimpan apa-apa, dan chat AI tidak berfungsi. |

Kedua-duanya menggunakan ID aplikasi yang sama (`my.com.alhidayahgroup.houseofwealth`), jadi hanya satu boleh dipasang pada satu iPhone.

## Yang diperlukan

- Mac dengan **Xcode 16 atau lebih baharu** (dari App Store).
- **Node.js 22** (Capacitor 8; Capacitor 9 memerlukan Node 24).
- **Apple ID** untuk dipasang pada iPhone sendiri (percuma, aplikasi tamat selepas 7 hari), atau akaun **Apple Developer** (USD 99 setahun) untuk TestFlight dan App Store.
- iPhone dengan kabel, dengan **Developer Mode** dihidupkan (Settings › Privacy & Security › Developer Mode).

## Langkah di Mac

```bash
git clone https://github.com/D8-Alliance/mockup-house-of-wealth.git
cd mockup-house-of-wealth
git checkout feat/keycloak-oidc-auth
npm ci
npm run ios:staging -- --open      # atau ios:demo; --open membuka Xcode
```

Dalam Xcode:

1. Pilih projek **App** › target **App** › tab **Signing & Capabilities**.
2. Tandakan **Automatically manage signing** dan pilih **Team** (Apple ID atau akaun Developer).
3. Jika Xcode menyatakan ID aplikasi sudah digunakan, tukar **Bundle Identifier** (contohnya tambah `.test`), dan jangan commit perubahan itu.
4. Sambungkan iPhone, pilih iPhone itu di bahagian atas Xcode, tekan **Run** (▶).
5. Kali pertama: di iPhone, Settings › General › VPN & Device Management › percayai pembangun.

Selepas `git pull` untuk versi baharu, jalankan semula `npm run ios:staging` (atau `ios:demo`) sebelum Run.

## TestFlight (perlu akaun Apple Developer)

1. Xcode › **Product › Archive**.
2. **Distribute App › TestFlight & App Store** › ikut langkah.
3. Di App Store Connect › TestFlight, tambah penguji (e-mel). Mereka memasang melalui aplikasi TestFlight.

Naikkan **Version** atau **Build** (tab General) bagi setiap muat naik baharu.

## Nota

- **Kamera:** KYC (semakan wajah) dan muat naik gambar dokumen meminta kebenaran kamera dan galeri. Teks permintaan ada dalam `ios/App/App/Info.plist` (`NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`). Tanpa teks itu iOS menutup aplikasi apabila kamera dibuka.
- **Notch dan home indicator:** `ios.contentInset: 'always'` dalam `capacitor.config.ts` menjauhkan kandungan daripada notch dan bar bawah.
- **Notifikasi push:** belum ada dalam aplikasi iOS (perlu sijil APNs dan plugin Push Notifications).
- **App Store:** Apple boleh menolak aplikasi yang hanya memaparkan laman web (garis panduan 4.2, fungsi minimum). Untuk ujian dalaman melalui TestFlight ia tidak menjadi masalah. Sebelum dihantar ke App Store, versi produksi perlu dibincangkan (contohnya web dibundel dalam aplikasi dan notifikasi push).
- **Ikon:** dijana daripada `public/wealth-pooling-logo.svg` dengan `npm run apk:icons` (Android dan iOS sekali).
- **Fail yang dijana:** `ios/App/App/public` dan `ios/App/App/capacitor.config.json` dijana oleh `cap sync` dan tidak di-commit.
