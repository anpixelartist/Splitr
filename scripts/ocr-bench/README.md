# Receipt reading bench

Scores how well `src/lib/receipts` reads real UPI receipts, per field, per app and per reader. The plan is in [docs/upi-capture/ocr-plan.md](../../docs/upi-capture/ocr-plan.md).

**Real receipts never go in git.** They hold UTRs, UPI IDs and names. They live in `SPLITR_OCR_CORPUS` (default `~/.splitr/ocr-corpus`, created private to you).

## 1. Collect receipts

1. On an Android phone, install the share-test web app (`splitr-share-test` repo), then share receipts into it from each UPI app.
2. Tap **Export all**. The file lands in the phone's Downloads.
3. Copy it off and add it to the corpus:

```sh
adb pull /sdcard/Download/splitr-shares-<n>.json /tmp/
npx jiti scripts/ocr-bench/bench.ts import /tmp/splitr-shares-<n>.json
```

## 2. Write the right answers

Look at each image and add an entry to `truth.json` in the corpus. Leave out what you can't check. Use `null` for a field that must stay empty, such as the amount of a failed payment.

```json
{
  "001": { "app": "phonepe", "amount": "155", "payee": "SHOP NAME", "date": "2026-12-06", "upiId": "shop@bank" },
  "002": { "app": "gpay", "amount": null, "notPaid": "failed" }
}
```

Masked UPI IDs are written as the last 4 characters: `xxxxxx4821@ybl` → `*4821@ybl`.

## 3. Read and score

```sh
npx jiti scripts/ocr-bench/bench.ts tesseract     # the web app's reader (macOS: uses sips)
npx jiti scripts/ocr-bench/bench.ts score         # every reader with results
TEXT_ONLY=1 npx jiti scripts/ocr-bench/bench.ts score tesseract   # as the app read before word positions
```

**ML Kit results** come from the test app in `mlkit-app/` (package `bench.ocr`, separate from Splitr). It reads every image in its `files/in` folder on the phone and writes `<image>.json` to `files/out`:

```sh
cd scripts/ocr-bench/mlkit-app
echo "sdk.dir=$ANDROID_HOME" > local.properties
gradle assembleDebug && adb install -r app/build/outputs/apk/debug/app-debug.apk
P=/sdcard/Android/data/bench.ocr/files
adb shell mkdir -p $P/in $P/out && for f in "$SPLITR_OCR_CORPUS"/*.png "$SPLITR_OCR_CORPUS"/*.jpg; do adb push -q "$f" $P/in/; done
adb shell am start -n bench.ocr/.Main            # wait for $P/out/DONE
mkdir -p "$SPLITR_OCR_CORPUS/mlkit" && adb pull $P/out/. "$SPLITR_OCR_CORPUS/mlkit/"
adb uninstall bench.ocr                          # when done
```

The score exits with an error if any reader fills in a wrong amount. A wrong amount is worse than an empty one.
