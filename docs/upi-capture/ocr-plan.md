# Plan: reading receipts well, for every user

> Follows [vision.md](vision.md); changes to its rules are recorded in its Decision log. Started 6 Dec 2026.

## 1. Where we are

On 15 real receipts (3 Google Pay, 5 BHIM, 3 super.money, 4 PhonePe), today's web reader (Tesseract.js) fills in the right amount on 3, mostly from Google Pay's file name. Nothing was filled in wrong, but the reader:

- drops large text, so the big headline amount (super.money, BHIM's green header) never appears;
- has no ₹ glyph: "₹155" comes out as "2155", "7155" or "155";
- joins the avatar, name and amount of a row ("mA SUNRISE CAFE 155") into one payee;
- takes a gateway UPI ID like `paytm.x@pty` on a PhonePe receipt for the Paytm app.

Google ML Kit (on the phone, free) read the same 15 at 0.1–1 s each. With the layout rules below, it gets every amount, payee, date and UPI ID right on these 15, and catches a failed payment. These are the receipts the rules were tuned on, so new receipts are the real test.

Shares carry no useful metadata (no EXIF, no PNG text). Google Pay's file name has the amount and payee, but only the image says whether the payment went through.

## 2. Who we serve

| User | How a receipt arrives | Reader |
|---|---|---|
| Android, Splitr app installed | Share from the UPI app | ML Kit |
| Android, web app only | Share from the UPI app | Tesseract.js |
| Android browser, iPhone, desktop | "Scan receipt" in Add Expense (pick, paste or drop a screenshot) | Tesseract.js |
| Older phones, slow networks | Any of the above | Smaller image, a time limit, cancel; typing by hand is always there |

iPhone web apps can't receive shares (Safari has no share target), and a native iPhone app needs Apple's yearly fee, so iPhone users scan a screenshot instead.

Receipts vary too: PhonePe, Google Pay, Paytm, BHIM, super.money, then Amazon Pay, CRED, bank apps; light and dark; large-text settings; cropped and long screenshots; apps set to Hindi; failed, pending and received payments.

## 3. Rules that don't change

1. A wrong amount is worse than an empty one. Unsure means empty.
2. Only a successful payment out fills anything in.
3. The image never leaves the phone. No cloud OCR.
4. Free services only.
5. Typing by hand is always one tap away.

## 4. Design: two readers, one parser

```
 Splitr Android app ── ML Kit ───┐
                                 ├─► lines → words → characters, each with a box and a confidence
 every other user ── Tesseract.js ┘                │
                                                   ▼
                                  src/lib/receipts (layout.ts + index.ts)
                                  amount · payee · date · UTR · UPI ID · failed/pending/received
```

- **The ₹ needs proof.** A figure counts as money only if it has a ₹, or its first character is a ₹ look-alike ("7", "3", "%"…) that the reader itself doubts (confidence under 0.3), or its first digit's box is wider than the word is tall (₹ and digit read as one). Every amount found must agree. A doubtful character that is not a look-alike is never dropped: "198" must not become "98".
- **Positions, not just text.** The payee is the name-like line under "Paid to" / "Banking Name" or after "To:", without the avatar's initials or the amount at the row's end. Names and UPI IDs that wrap onto more lines are joined back. The payee's UPI ID is the first one before the payer's ("From:", "Debited from").
- **The app** comes from the share text and file name first, and UPI IDs never name the app.
- **Fallbacks:** ML Kit → Tesseract.js (no Play services, offline first run) → typing.

## 5. The bench

`scripts/ocr-bench/` scores both readers on real receipts kept outside git (they hold UTRs and UPI IDs). Each change must give **0 wrong amounts**, at least 90% of amounts filled with ML Kit and 75% on the web, and no app worse than before. Repo tests use made-up layouts only.

Grow the set to 60+: Paytm, Amazon Pay, CRED, a bank app, a UPI app in Hindi, failed, pending and received payments, large text, cropped screenshots.

## 6. Labels and remembered names

Receipts name the account holder ("RAMESH KUMAR"), not the place you know ("Chai – office canteen").

- **Every expense gets a label** from Splitr's 16 (Food, Coffee/Chai, Groceries, Transport…), stored on the expense instead of guessed each time. The label row is preselected: the label you used last time at this place, else a guess from the name that updates as you type, else a guess from the payee (Zomato → Food), else Other.
- **The expense name is recommended too:** last time's name for this place is filled in, with "from last time · <payee>". Other names you've used there (up to 3) are chips, ranked by how recently and how often you used them, with an amount close to today's as the tie-breaker (₹299 at Reliance is the recharge, ₹2,400 the groceries). A new place gets the payee's name, tidied.
- **Same place** means the same UPI ID; for masked personal IDs, the name plus the visible digits and bank handle. A look-alike name only ever shows a chip, never fills in.
- **Typed expenses** get suggestions from your past names, each bringing its label.
- **Learning:** saving or later editing a receipt expense remembers its name and label for that place. Only your own choices count.
- **Privacy:** stored in your private user data (`users/{uid}/places`), keyed by an HMAC of the UPI ID with a secret only you hold, so not even the database holds the stranger's ID. "Forget this place" on a suggestion, "Clear name & label memory" in Profile.
- **Recorded with each label:** whether you picked it, kept our suggestion, or left the default. Only the first two are good training data (§8).

## 7. Steps, one pull request each

| # | Step | Helps |
|---|---|---|
| 1 | Shared parser on word positions, ₹ proof, payee, UPI ID, failed/pending/received, app detection; bench; tests | Everyone, once a reader feeds it |
| 2 | Web reader: adaptive threshold (Sauvola), sparse-text mode, reading at phone width, word positions to the parser; "Scan receipt" in Add Expense | iPhone, desktop, Android without the app |
| 3 | Labels on every expense: `category` + how it was set, label row, live guess, rules and rules tests, connector `add_expense` label | Everyone |
| 4 | Remembered names and labels per place, suggestions, Forget/Clear, rules tests | Everyone |
| 5 | Android app reads shares with ML Kit and hands the result to the page (in the address fragment, never sent anywhere); falls back to the web reader. Done: see android/README.md | Android app users |
| 6 | Hindi UPI apps (ML Kit's Devanagari model), more apps, large text, bank apps; then older-phone polish | Hindi and other-app users, budget phones |

Success: 9 in 10 shared receipts open with the right amount and payee (vision §9), and on repeat visits 8 in 10 receipt expenses are saved with the recommended name and label untouched.

## 8. Later: our own suggestion model

The model learns name → label (Hinglish, local shops), later ranks names by context. Personal memory always wins over it.

| Phase | What | Starts when |
|---|---|---|
| 0 | Record how each label was set | Step 3 |
| 1 | Opt-in "Help improve suggestions" (off by default, DPDP Act 2023 consent, withdraw and delete). Only name, label, amount band and time of day; never people's names, UPI IDs, UTRs, groups or images; person-like names scrubbed | Labels are in use |
| 2 | A tiny text classifier (under 1 MB, runs in every browser), trained free on a laptop or Colab/Kaggle; ships behind a flag if it beats the measured baseline | 2,000–5,000 opt-in labelled expenses |
| 3 | A small multilingual model, quantised (ONNX Runtime Web, LiteRT on Android), hosted on Cloudflare | Phase 2 stops improving |
| 4 | On-phone personalisation; acceptance and override rates; automatic rollback | Phase 3 is live |

## 9. Hosting and cost

Splitr stays on Firebase (a Google Cloud project) and the free Spark plan. Moving to Blaze is a billing switch on the same project, not a migration. Rough monthly costs at 1 million users are about $300–1,000 on Firebase with reads optimised, against roughly $3,500–6,500 elsewhere. The difference is mostly per-user sign-in charges, which standard Firebase Auth doesn't have.

Two things keep it cheap: reading only what a screen needs (Firestore bills per document read), and serving large files (OCR data, models) from Cloudflare. Firebase Hosting's free tier allows about 360 MB of downloads a day.

Upgrade to Blaze, with low budget alerts, when one of these arrives: server-side checks (Cloud Functions), the training-data export, free limits being hit, automatic backups, or revenue. Until then, a free encrypted local backup of Firestore is the safety net. It must not go in GitHub, because files saved by Actions on a public repo can be downloaded.
