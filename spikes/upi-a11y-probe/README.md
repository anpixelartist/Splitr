# UPI accessibility probe (spike, not shipped)

Question it answers (see `docs/upi-bubble/vision.md`, milestone 3 spike):
**Do PhonePe, Paytm, BHIM, super.money (and Google Pay) expose their "Payment successful" page to an Accessibility Service, and what does reading it cost?**

- Scoped by the system to those five packages (`res/xml/probe_service.xml`). No INTERNET permission.
- Logs every event (no screen text) with the cost of the cheap "success word" check → `events.csv`.
- On a success-looking page, dumps the window tree twice (+0.7 s, +2.5 s) → `dumps/`.
- "Capture the next UPI screen I open" dumps one screen on demand (for apps whose success words we don't match).

## Build & install
```bash
cd spikes/upi-a11y-probe
./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```
Android 13+: after installing from a file, open App info → ⋮ → **Allow restricted settings** before turning the service on.

## Test
1. Open the app → turn on **Splitr UPI Probe** in Accessibility settings.
2. Pay ₹1 in each UPI app; stay on the success page ~3 s.
3. Back in the probe: check the summary and latest dump; **Share results**, or
   `adb pull /sdcard/Android/data/money.splitr.probe/files/probe`.
4. Turn the service off and uninstall when done.

The dumps contain your payment details (amount, payee, transaction ID). They stay on the phone unless you share them.

## Findings

### 2026-12-04 · moto g54 5G, Android 15 · PhonePe P2P (pay a contact via chat), ₹ amount
- **Readable: yes.** The success page is plain Android Views with stable resource ids:
  - `com.phonepe.app:id/txn_conf_root_view` (container) → `title_tv` = "Payment Successful", `time_tv` = "04 December 2026 at 10:37 PM"
  - Payee: chat header (Compose, no ids) → contact name + "Bank - last4"; `tv_title` = "Banking name: …"
  - Amount: the newest chat bubble (Compose `TextView` "₹500" + "PAID"); also `etInput` still holds the typed amount.
  - **No transaction ID on this screen** (it's on the details page). Dedupe must use amount + payee + minute, or open-details is out of scope.
- Window classes: `Navigator_P2PContactPaymentUseCaseActivity` → `Navigator_ChatActivity`; UPI PIN is `org.npci.upi.security.pinactivitycomponent.GetCredential` (must never be read).
- A "Rate PhonePe" dialog can pop up ~2 s after success → read at ~0.5–1 s, not later.
- **Cost of the naive gate is too high:** 246 events in ~57 s of use; `rootInActiveWindow` + 7 text searches per event averaged **26.5 ms**, max **613 ms**. Full dump 240 ms (175 nodes).
  → Production gate must be: package check → event-type check → `findAccessibilityNodeInfosByViewId("…:id/txn_conf_root_view")` (one lookup) with a 300 ms debounce, never a text search on every content change.
- Not yet tested: PhonePe merchant/QR payments, Paytm, BHIM, super.money, Google Pay.

### 2026-12-04 · super.money
- On opening, super.money shows a full-screen sheet: **"Turn off accessibility access. These apps can control your screen or tap on buttons. Turn it off to protect your UPI payments."** It lists only *Splitr UPI Probe*, not StayFree or Wispr Flow (both accessibility services, both installed from Play: `installer=com.android.vending`; the probe has `installer=null`).
- Hypothesis: it flags accessibility services that weren't installed from the Play Store. Not yet known: whether it blocks payment or only warns.

### 2026-12-04 · BHIM
- BHIM also refuses while the probe's accessibility service is on (user report). So far: PhonePe works, super.money and BHIM object. Paytm not tested yet.
