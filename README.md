# Splitr

Split group expenses fairly and settle up. Works on phones and laptops as an installable app (PWA), syncs in real time between members, and keeps working offline.

- **Home:** search your groups, pin the ones you use most (the rest sort by recent use), and see an unread badge when someone adds an expense or payment
- **Groups:** create a group, invite people with a link or a 6-character code, and add people who don't use the app as named participants. People who join can claim a name-only participant ("that's me")
- **Expenses:** split equally (exact to the cent), by exact amounts, by percent, by shares, or item by item with tax, tip and fees, in the group's own currency (₹, $, €, ¥ and more), shown in the phone's local number and date format. The person who added an expense, or an admin, can edit it
- **Balances:** see who owes whom, with a short settlement plan
- **Settle up:** record payments (the receiver confirms them, or rejects them), share a summary image, or tap **Pay** to open a UPI app with the amount filled in
- **UPI receipts:** on Android, share a UPI payment screenshot from PhonePe, Paytm, BHIM, super.money or Google Pay to Splitr and it fills in the expense. The image is read on your phone with OCR; nothing is uploaded, and the same receipt shared twice is flagged. See [docs/upi-capture/vision.md](docs/upi-capture/vision.md)
- **Profile:** your name, photo (your Google picture, or one you choose), UPI ID and contacts; light and dark themes
- **Admins:** promote or revoke admins, delete expenses (with a 5-second Undo) or the whole group
- **Accounts:** Google sign-in (same data on every device) or "continue without account" (upgrade to Google later without losing anything)
- **AI assistants:** ask Claude, ChatGPT and others about your balances, or add expenses and confirm payments, through the optional connector in [mcp/](mcp/README.md)

Tech: React 19 + TypeScript + Vite + Tailwind, Firebase Auth + Cloud Firestore (offline persistence), `vite-plugin-pwa` with its own service worker, Tesseract.js (on-device OCR for receipts).

## Getting started

```bash
npm install
npm run dev
```

Needs Node.js 20.19 or newer (22 recommended). Without Firebase keys, the app runs in **local-only mode**: everything is stored in your browser and nothing can be shared. To go online for free, follow **[DEPLOYMENT.md](DEPLOYMENT.md)**.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Type-check and production build into `dist/` |
| `npm test` | Unit tests (`src/**/*.test.ts`) |
| `npm run test:rules` | Firestore security-rules tests on the emulator (needs Java 11+) |
| `npm run lint` | oxlint |
| `npm run preview` | Serve the production build locally |
| `npm run deploy` | Build and deploy hosting + rules to Firebase (merges to `main` deploy automatically once set up, see DEPLOYMENT.md) |

## Project layout

```
src/
  context/                  AuthContext (sign-in, profile, contacts), GroupContext (groups,
                            expenses, settlements; Firestore + local cache), PrefsContext, ToastContext
  lib/                      pure logic with tests: settlement.ts (balances, plan), splits.ts,
                            money.ts, claims.ts, payments.ts, activity.ts (home ordering, unread),
                            upi.ts, receipts/ (UPI receipt parsers and OCR)
  pages/, components/       UI (Home, GroupDetails, SharePage, AddPicker, modals)
  sw.ts                     the app's own service worker (offline cache, receipt share target)
mcp/                        the AI assistant connector (Cloudflare Worker), see mcp/README.md
docs/                       UPI capture vision and research, archived audit
firestore.rules             who can read/write what (the real security boundary)
rules-tests/                tests for the rules
firebase.json               hosting + rules + emulator config
```

### Data model (Firestore)

```
users/{uid}                          { name, contacts[], upiId?, photo? }
groups/{code}                        { name, members[], admins[], memberNames{}, participants[], claims{}, currency, createdBy, activity }
groups/{code}/expenses/{id}          { description, amount, paidBy, splits[], split?, source?, createdBy, createdAt, editedBy?, editedAt? }
groups/{code}/settlements/{id}       { from, to, amount, recordedBy, createdAt, status, recordedAt, decidedBy?, decidedAt? }
groups/{code}/payIds/{uid}           { upiId }  (members only; used by the Pay button)
```

The group code doubles as the invite: any signed-in user can look up a group by its exact code and join it, which is why the group document holds only names and a small activity counter (for unread badges), never amounts or UPI IDs. Expenses and settlements are visible to members only. The person who added an expense, or an admin, can edit it (it keeps its date; edits are stamped with who and when). `split` remembers how an expense was split so editing reopens it the same way. `source` holds only the app name and a hash of the UPI reference from a shared receipt, to catch duplicates. Admins delete wrong ones, with a 5-second Undo. When someone joins, they can claim a name-only participant ("that's me"): `claims` maps participant id to their uid and every balance is read through it, so no expense is rewritten. Admins can undo a claim. Recorded payments are never removed by deleting an expense, because they're money that really changed hands. A payment counts once the receiver confirms it (immediately if the receiver recorded it or is name-only, or automatically after 7 days of server time); the receiver can reject or undo it and the recorder can cancel it while pending.

## Support

Questions or problems using Splitr: **splitr.support1@gmail.com**. For anything that could be a security hole, please don't email; follow [SECURITY.md](SECURITY.md) instead.

## License

Apache-2.0, see [LICENSE](LICENSE).
