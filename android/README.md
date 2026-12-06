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

## Sharing a receipt to the app

The app is also a share target for images (`ShareReceiptActivity`). Share a
payment receipt from a UPI app, choose Splitr, and:

1. The image is read here with ML Kit's Latin text reader, which comes from
   Google Play services (on the phone, nothing leaves it). It takes about a second.
2. The result, trimmed to what the site's parser uses (every line and word with
   its box; the characters of words with a digit), is put in the address's
   **fragment**: `https://<host>/share?source=android-app&from=app#r=<base64url JSON>`
   (`ReceiptHandoff.kt`). Browsers never send a fragment to a server. It is
   3-8 KB, and capped at 150,000 characters.
3. The site (`src/lib/receipts/appHandoff.ts`) treats it as untrusted: size and
   shape checked, wiped from the address bar and history at once, kept only in
   memory. It runs the same parser as for a web share and shows the same review
   card. The image is not needed.

If anything fails (not an image, over 10 MB, nothing read, ML Kit not downloaded
yet), the app asks Play services for the reader for next time, and the
share goes to the site's own share target instead (`METADATA_SHARE_TARGET` in
the manifest, androidbrowserhelper's share delegation), and the page reads the
image with Tesseract.js, as before. An older app without this screen never
shows up in the share sheet, so nothing changes for it. Deploy the site first:
an app that opens `/share?from=app` on an older site finds no such page.

Testing: debug builds install as `money.splitr.app.debug` next to the real app,
and log the opened address (receipt contents included), or why a share fell
back, to logcat under `SplitrHandoff`. The shell can't grant a MediaStore image
to the app, so copy the image into the debug app's own files and share that:

```sh
adb push receipt.png /data/local/tmp/r.png
adb shell run-as money.splitr.app.debug sh -c "'mkdir -p files && cp /data/local/tmp/r.png files/r.png'"
adb shell am start -n money.splitr.app.debug/money.splitr.app.ShareReceiptActivity -a android.intent.action.SEND -t image/png --eu android.intent.extra.STREAM file:///data/user/0/money.splitr.app.debug/files/r.png
adb logcat -d -s SplitrHandoff
```

### Size

The text reader comes from Google Play services
(`play-services-mlkit-text-recognition`), shared with other apps, so the release
APK is 1.8 MB (1.2 MB before). Bundling ML Kit's own copy instead would make it
about 21 MB (arm64 + armeabi-v7a) or 44 MB (all CPU types). The manifest asks
Play services to fetch the reader when the app is installed from Play; installs
from elsewhere, or a first share offline, fall back to the site's reader once
while the app requests it.

Hindi: ML Kit's Devanagari reader is not added until the parser reads Hindi
labels (docs/upi-capture/ocr-plan.md step 6). It is also available through Play
services, at no size cost.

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
- Permissions: none (the shared image is read through the grant the sharing app gives). Saving to Photos needs none on Android 10+ (minSdk 29).
- `<queries>` asks only for apps that open `upi://` links, not every installed app.
- Data safety: the app itself collects nothing; the website's own data
  handling applies (sign-in, groups and expenses in Firebase).
