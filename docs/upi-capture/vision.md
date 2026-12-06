# Vision: UPI payments into Splitr

> This is the north star for the feature. Read it before starting work on the feature and at every milestone.
> If a change goes against something here, either change the plan or update this document **on purpose**, with a dated entry in the Decision log. Never let it drift quietly.
> Research behind it: [research.md](research.md).

## 1. The problem

People pay friends and shops in PhonePe, Paytm, BHIM, super.money and Google Pay every day. Then they forget to put the expense in Splitr, and remembering it later is the main reason group balances go wrong.

## 2. The promise (one sentence)

**Share the receipt from your UPI app to Splitr, or pay from Splitr itself, and the expense is filled in for you: amount, payee and date. Nothing is read in the background and nothing leaves your phone except the expense you save.**

## 3. What it is

- **Share to Splitr.** On any UPI app's receipt, tap Share → Splitr. Splitr reads the receipt **on the phone**, shows a review card (amount, payee, date, group), and you save it. It works with PhonePe, BHIM, super.money, Paytm and Google Pay (all tested on a real phone, 5 Dec 2026).
- **Pay & split.** In a group's "who pays whom" plan, "Pay via UPI" opens your UPI app with the amount filled in. When you come back, Splitr asks whether it went through, and the person you paid confirms it, as payments already work today.
- **Quick add.** Long-press the Splitr icon → Add expense. A link like `/add?amount=450&desc=Swiggy` opens Add Expense already filled in, with recently used groups first.
- **Web only.** Everything is part of the installed Splitr web app (PWA) on Android Chrome. There is no separate native app. iPhone users can still add expenses by hand; Safari doesn't support share targets.

## 4. What it is NOT (non-goals)

- **No background detection.** No accessibility service, no reading of notifications or SMS, no floating bubble. Splitr only sees a payment when you share it or start it from Splitr.
- Not an expense tracker of all your spending. We keep no payment history beyond the expenses you choose to save.
- **No automatic saving.** A receipt only ever fills in a form that you confirm.
- No uploading of receipt images or text, ever, and no server-side OCR.
- No storing of bank account digits, raw receipt text, or UPI IDs or payee names from receipts in the clear. The one exception (Decision log, 6 Dec 2026): a place key, an HMAC of the payee's ID with a secret only the user holds, kept in their private data (`users/{uid}/places`) to remember the names and label they used there.
- A thin Android app only (a wrapper around the website, `android/`), for opening UPI apps and saving the payment QR; everything else stays on the web (Decision log, 7 Dec 2026).

## 5. Principles (in priority order when they conflict)

1. **Trust.** Read only what the user hands us. Keep it on the phone. Delete the receipt image as soon as it has been read.
2. **Correct money.** A wrong amount is worse than no prefill. If reading is unsure, leave the field empty for the user to fill in. Only take an amount from text with a ₹ sign, or, where OCR lost the sign, from proof of one (word positions and confidence) or two sightings that agree (see the Decision log). A rupee amount only fills in a rupee group.
3. **Never get around a UPI app's security checks.** If an app blocks or warns about something we do, we stop doing it for that app.
4. **Fast.** The review card opens within about 3 s of sharing on a mid-range phone, including on-device OCR.
5. **Simple.** The smallest design that works. Nothing added just in case.

## 6. How it works

| Part | Design |
|---|---|
| Receiving a share | The Splitr manifest declares a **Web Share Target** (`POST`, `multipart/form-data`, files accepting images). Our own service worker (vite-plugin-pwa `injectManifest`) catches `POST /share`, keeps the image only in the phone's Cache Storage, and opens `/share`. |
| Checking the file | Accept only **PNG, JPEG or WebP, detected from the file's bytes**, because apps mislabel them (PhonePe says JPEG but sends PNG; super.money the reverse). At most 10 MB. Everything else is rejected. |
| Reading the receipt | Cheapest source first: **Paytm's share text** ("I paid ₹200.00 to …") and **Google Pay's file name** ("… - 15.00 To NAME on Google Pay.png") need no OCR. Otherwise **Tesseract.js on the phone**, loaded only when needed, with its files hosted by Splitr (no CDN). |
| Understanding it | One small parser per app in `src/lib/receipts/` (PhonePe, BHIM, super.money, Paytm, Google Pay), plus a generic fallback that looks for "₹ amount" and a 12-digit UPI reference. Pure functions, unit-tested. |
| Saving | The review card prefills the existing Add Expense form. Saving goes through `GroupContext.addExpense` → `validateExpense` / `splitEqually`, so all current rules apply. |
| Duplicates | Every tested receipt shows a **12-digit UPI reference (RRN/UTR)**. We store only a **SHA-256 hash** of it on the expense (`source: { kind: 'upi', app, refHash }`) and warn if the same receipt is shared again in that group. |
| Pay & split | An optional UPI ID on the member's profile (visible only to group members), and a `upi://pay` link the user taps. Splitr gets no result back from the UPI app, so the payee's confirmation stays the source of truth. |

## 7. Security rules

| Risk | Rule |
|---|---|
| Malicious or huge shared file | Images only, checked by bytes, at most 10 MB. No SVG, HTML or PDF. Decoded only through canvas. |
| Receipt data leaving the phone | OCR on the phone. The image is deleted right after reading. No receipt image or text is uploaded or logged. |
| Third-party code | Tesseract files are hosted by Splitr with pinned versions. A Content-Security-Policy allows no other script origins. |
| Wrong amount saved | Nothing saves automatically. Unsure fields stay empty. |
| Over-sharing bank data | Store only amount, payee name, date and the reference hash. |
| Database abuse | `firestore.rules` checks the `source` field's shape (app from an allowed list, a 64-character hex hash). Rules tests cover it. |
| Fake or edited receipt | A receipt is only a suggestion, treated like a typed expense, with the usual group rules and edit history. |
| Script injection from receipt text | Shown only through React's normal escaping, never as raw HTML. |
| Breaking offline mode or updates | The service-worker change ships in its own PR, behind a feature flag, tested on a real phone for offline use and auto-update. |
| UPI IDs for Pay & split | Visible only to group members (rules). Format-checked. Only ever used in a link the user taps. |

## 8. What we learned (prior art and tests)

- **On-device test, 4 Dec 2026 (moto g54, Android 15):** an accessibility service limited to UPI apps could read PhonePe's success page, but **BHIM and super.money refused or warned** while it was merely switched on. They flag accessibility apps not installed from the Play Store. Automatic detection is a dead end for an app that respects those checks.
- **UPI apps post no "payment successful" notification**, and **banks may stop SMS for UPI payments of ₹500 or less from 1 Jan 2027** (RBI June 2026 directions). Email alerts stay mandatory.
- **Account Aggregator** is open only to regulated entities, and becoming a UPI app (TPAP) is far too heavy.
- **Share test, 5 Dec 2026:** all five UPI apps share their receipt image to an installed web app. Details per app are in [research.md](research.md) and the decision log.
- **BHIM already has a "Split this expense" button**, which shows the need is real.

## 9. Success measures

- Most shared receipts (target 9 in 10) open with the amount and payee filled in correctly.
- No wrong-amount saves reported.
- No duplicate expenses from sharing the same receipt twice.
- Offline mode and app updates keep working after the service-worker change.

## 10. Milestones (one pull request each)

1. This document and the research.
2. Prefill groundwork: `/add` link, prefilled Add Expense, recent groups.
3. Receipt parsers in `src/lib/receipts/` with tests on made-up or redacted samples (never real receipts).
4. Share target and our own service worker, behind a feature flag.
5. Share page: on-device OCR, review card, save.
6. Duplicate check: the `source` field, rules, rules tests, MCP connector.
7. Pay & split: UPI ID on the profile, `upi://pay` button.
8. Feature flag on: the deploy reads the `VITE_UPI_SHARE` repository variable (DEPLOYMENT.md). Set it after the phone check below. The share-test deployment is already taken down (5 Dec 2026).

**Phone check before the flag goes on** (installed Splitr, Android Chrome):
- [ ] Share a receipt from each of PhonePe, BHIM, super.money, Paytm and Google Pay: Splitr is in the share sheet and the card shows the right amount, payee and date (or leaves them empty).
- [ ] The same receipt shared twice into a group shows the duplicate warning.
- [ ] Airplane mode: the app opens and a second share still reads (OCR files cached).
- [ ] A new deploy reaches the phone (auto-update) and the share target still works after it.
- [ ] Pay in Settle Up opens a UPI app with the amount filled in; coming back asks whether it went through.

## 11. Drift check (answer at every milestone)

- [ ] Does Splitr read anything the user didn't explicitly share or start?
- [ ] Does any receipt image or text leave the phone, or stay after it's read?
- [ ] Can anything be saved without the user confirming it?
- [ ] Do we store anything from a receipt beyond amount, payee, date and the reference hash?
- [ ] Does any script load from outside Splitr's own origin?
- [ ] Do offline mode and auto-update still work?
- [ ] Did we build anything listed in section 4?

## 12. Decision log

| Date | Decision | Why |
|---|---|---|
| 2026-12-04 | Started as an Android floating bubble that appears after a UPI payment (Kotlin + Capacitor), first by reading notifications, then the success screen through accessibility | The user wanted a Wispr Flow-style prompt. Kotlin chosen over Java and Rust because Android's APIs are Kotlin/Java-first. |
| 2026-12-04 | Notification idea dropped | UPI apps post no success notification. |
| 2026-12-04 | Accessibility idea dropped | BHIM and super.money refuse while a non-Play accessibility service is on. Play approval for it is unlikely, and Android 17 can revoke it. We don't get around security checks. |
| 2026-12-04 | SMS rejected | Banks may stop SMS for UPI payments of ₹500 or less from 1 Jan 2027, and Play rarely allows SMS access when manual entry exists. |
| 2026-12-05 | **Bubble dropped. New direction: share to Splitr, pay & split, quick add, all in the web app** | All five UPI apps share receipts to an installed PWA (tested). No risky permissions, no native app, works with every app. |
| 2026-12-05 | Build inside the Splitr repo in small PRs, not a separate project | The share target must live in Splitr's own manifest and service worker on Splitr's domain. |
| 2026-12-05 | Store a hash of the UPI reference, not the reference | Enough to catch duplicates without keeping bank data. |
| 2026-12-05 | OCR amounts: accept N when "N" and a misread "₹N" ("3500" next to "500") both appear, and only one N qualifies; times and dates are ignored | Tesseract has no ₹ glyph, so a strict ₹-only rule never read an amount from an image. A lone figure is still never trusted. |
| 2026-12-05 | A ₹ amount is prefilled only into an INR group | Found in testing: ₹500 shared into a GBP group would have become £500. |
| 2026-12-05 | Content-Security-Policy (§7) moved to its own PR after the flag goes on | A CSP must also allow Firebase sign-in and Firestore; it needs testing on the live site, not only locally. Tesseract is already self-hosted with pinned versions. |
| 2026-12-05 | UPI IDs live in a members-only `groups/{id}/payIds/{uid}` doc, copied from the person's private profile; not on the group doc | Anyone signed in who has a group's code can read the group doc (that's how joining works), so it can't hold UPI IDs. Each member can write only their own; it's removed when they leave. |
| 2026-12-05 | A shared receipt suggests a group: the rupee group you've added the most expenses to lately (on this phone), with "Choose another group" for the rest | One tap for the usual case. "Lately" halves every 30 days, so an old trip doesn't stay first; only a rupee group is suggested, since the amount is in rupees. |
| 2026-12-07 | Pay & split shows a QR (upi://pay details) that the payer's own UPI app scans, instead of opening the UPI app with a link. The payee can also show the QR. | NPCI OC 76A (in force 1 Apr 2024) and the UPI Consolidated Circular (18 Sep 2026, clause 7.9) bar P2P intent: apps declined the link after the PIN. Scanning is the UPI app's own flow, so the UPI ID and amount still fill in without typing. A shared or saved QR may be capped at ₹2,000; the sheet says so and offers the UPI ID as a fallback. |
| 2026-12-07 | The pay sheet saves the QR and opens a UPI app (Android's own list of installed UPI apps, from a `upi://pay` link with no payee or amount), with Splitr's list of 47 apps as a backup | Sharing the QR image didn't reach UPI apps (phone test). A web page can't see installed apps, so Android's chooser is the only way to show just those. With no payee or amount the link can't become a payment; how each app treats it is still to be checked on a phone. |
| 2026-12-07 | A thin Android app (Trusted Web Activity, `android/`, package `money.splitr.app`) after all, with one native screen for paying; iPhones keep the website, with Save QR going to Photos and buttons for the main UPI apps | Phone test: opened without a payment, PhonePe, Paytm, BHIM and super.money all show an error, and Splitr's list could only reach their Play Store pages. Only an app can see which UPI apps are installed and open them cleanly, and it can replace old QRs in Photos. The payment itself still goes by QR: NPCI's rule applies to apps too. Reverses "no native app for now" (§4). |
| 2026-12-06 | OCR reads word positions and confidence, not just text. A ₹ amount needs proof: a ₹, a doubtful ₹ look-alike in front (confidence under 0.3), or a first digit too wide to be a digit alone; all amounts found must agree. Failed, pending and received payments fill nothing in, even when Google Pay's file name has the amount | On 15 real receipts the text-only reader got 3 amounts; with positions ML Kit got all 15, and the file name would have prefilled a failed payment. Plan and bench: [ocr-plan.md](ocr-plan.md). |
| 2026-12-06 (plan) | The Android app will read shared receipts with Google ML Kit on the phone, the web keeps Tesseract.js; one parser for both | ML Kit reads these receipts far better, free and offline. iPhones can't receive shares into a web app, so they scan a screenshot. Extends the thin app (§4) by one native step. |
| 2026-12-06 | The Android app is a share target for images: it reads the receipt with ML Kit (the Latin reader from Google Play services) and opens the site at `/share?from=app#r=<compact base64url JSON>`; anything that fails sends the image to the site's own share target (Tesseract.js) instead. Hindi (Devanagari) model not added yet | The fragment is never sent to a server, so the receipt stays on the phone and the page needs no image. The site checks it as untrusted (size, shape) and wipes it from the address at once. Apps without the update keep the old path. Bundling ML Kit's own reader would grow the app from 1.2 MB to about 21 MB; the Play-services reader keeps it at 1.8 MB, and until it's downloaded (install outside Play, first share offline) the share falls back to the web reader once. Hindi (Devanagari) waits until the parser knows Hindi labels (step 6). |
| 2026-12-06 (plan) | Every expense gets a label; the name and label used last time at the same place are recommended. The place is keyed by an HMAC of the payee's UPI ID, in the user's private data | Receipts show the account holder, not the place people know. Changes "no storing of UPI IDs from receipts" (§4) to: only a keyed hash, visible to no one else. |
| Reconsider | A native Android app | Only if we later want a Quick Settings tile or a feature the web can't do. |

## 13. Open questions

- How well does Tesseract.js read the dark-themed receipts (PhonePe, BHIM, Google Pay)? Answered 6 Dec 2026 on 15 real receipts: poorly (3 amounts). See [ocr-plan.md](ocr-plan.md).
- super.money's receipt date has no year. Take the year from the share time, using the previous year if that date would be in the future.
