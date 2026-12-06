# Splitr for Android

A thin Android app around the Splitr website: a [Trusted Web Activity](https://developer.chrome.com/docs/android/trusted-web-activity)
that opens the site full screen in Chrome, plus one native screen for paying.
Everything else, including updates, still comes from the website.

## Why there's an app at all

NPCI doesn't let another app open a UPI app with a person-to-person payment
filled in (docs/upi-capture/vision.md), so paying a friend means scanning a QR
inside your own UPI app. A web page can't see which UPI apps are installed, and
most UPI apps show an error when opened without a payment. The app's pay screen
(`PayActivity`) fixes both:

1. The site's pay sheet hands it the payment (`splitr-pay://pay?upi=…`).
2. It checks every field, draws the QR and saves it to **Photos › Splitr**,
   replacing the last Splitr QR, so old ones don't pile up.
3. It lists the UPI apps on the phone (with their icons), and opens the chosen
   one on its home screen with nothing filled in.
4. The person taps Scan, picks the QR from the gallery, checks the name and
   enters their PIN.

The site knows it's inside the app from `?source=android-app` on the start
address (`src/lib/platform.ts`).

## Building

Needs JDK 17 or newer and the Android SDK (platform 36).

```sh
cd android
cp splitr.properties.example splitr.properties   # set host= to your site, e.g. splitr-yourname.web.app
./gradlew assembleDebug                          # app/build/outputs/apk/debug/app-debug.apk
```

`splitr.properties` is ignored by git: each deployment has its own address.
`SPLITR_HOST` overrides it, for CI.

## Signing and the site's asset links

The app runs full screen only when the site's `/.well-known/assetlinks.json`
(`public/.well-known/assetlinks.json`, served because `firebase.json` sets
`"appAssociation": "NONE"`) lists the SHA-256 fingerprint of the key that
signed the installed app. Otherwise Chrome shows an address bar.

1. Make an upload key, outside the repo, and back it up with its password:
   ```sh
   keytool -genkeypair -keystore ~/.splitr-keys/splitr-upload.jks -storetype PKCS12 \
     -alias upload -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Splitr"
   ```
2. `cp keystore.properties.example keystore.properties` and fill it in (ignored by git).
   Debug builds are then signed with it too, so a test install opens full screen.
3. Put the key's fingerprint in `public/.well-known/assetlinks.json`:
   ```sh
   keytool -list -v -keystore ~/.splitr-keys/splitr-upload.jks -alias upload | grep SHA256
   ```
4. **Publishing on Google Play:** Play re-signs the app with its own key (Play
   App Signing). Add that key's SHA-256 (Play Console → Test and release →
   App integrity) to the same `sha256_cert_fingerprints` list, and deploy the site.

Release build for Play: `./gradlew bundleRelease` → `app/build/outputs/bundle/release/app-release.aab`.

## Play Store notes

- Package: `money.splitr.app` (permanent).
- Permissions: none. Saving to Photos needs none on Android 10+ (minSdk 29).
- `<queries>` asks only for apps that open `upi://` links, not every installed app.
- Data safety: the app itself collects nothing; the website's own data
  handling applies (sign-in, groups and expenses in Firebase).
