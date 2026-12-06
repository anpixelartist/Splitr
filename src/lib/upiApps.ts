// UPI apps Splitr can open on Android, on their home screen with nothing filled
// in. That isn't a payment request: NPCI only bars another app from opening a
// person-to-person payment (docs/upi-capture/vision.md). A web page can't see
// which apps are installed, so the person picks theirs once and Splitr remembers it.
//
// Package names checked on Google Play (Dec 2026); the list Razorpay keeps of
// UPI apps was the starting point. `scheme` is the app's own link scheme where
// known: it opens the app directly. Without one, Chrome opens the app's Play
// Store page, which has an Open button.

export interface UpiApp {
  name: string;
  pkg: string;
  scheme?: string;
  bank?: boolean;
}

export const UPI_APPS: readonly UpiApp[] = [
  // Most used first
  { name: 'Google Pay', pkg: 'com.google.android.apps.nbu.paisa.user', scheme: 'tez' },
  { name: 'PhonePe', pkg: 'com.phonepe.app', scheme: 'phonepe' },
  { name: 'Paytm', pkg: 'net.one97.paytm', scheme: 'paytmmp' },
  { name: 'BHIM', pkg: 'in.org.npci.upiapp', scheme: 'bhim' },
  { name: 'super.money', pkg: 'money.super.payments' },
  { name: 'Navi', pkg: 'com.naviapp', scheme: 'navi' },
  { name: 'CRED', pkg: 'com.dreamplug.androidapp', scheme: 'credpay' },
  { name: 'Amazon Pay', pkg: 'in.amazon.mShop.android.shopping', scheme: 'amazonpay' },
  { name: 'WhatsApp', pkg: 'com.whatsapp' },
  { name: 'MobiKwik', pkg: 'com.mobikwik_new', scheme: 'mobikwik' },
  { name: 'Kiwi', pkg: 'in.gokiwi.kiwitpap', scheme: 'kiwi' },
  { name: 'slice', pkg: 'indwin.c3.shareapp', scheme: 'slice-upi' },
  { name: 'POP', pkg: 'com.popclub.android' },
  { name: 'FamApp', pkg: 'com.fampay.in' },
  { name: 'Jupiter', pkg: 'money.jupiter', scheme: 'jupiter' },
  { name: 'Tata Neu', pkg: 'com.tatadigital.tcp' },
  { name: 'Freecharge', pkg: 'com.freecharge.android', scheme: 'freecharge' },
  { name: 'Groww', pkg: 'com.nextbillion.groww' },
  { name: 'JioFinance', pkg: 'in.jfs.jiofinance' },
  { name: 'Samsung Wallet', pkg: 'com.samsung.android.spay' },
  { name: 'BharatPe', pkg: 'com.postpe.app' },
  { name: 'Bajaj Finance', pkg: 'org.altruist.BajajExperia' },
  { name: 'Shriram One', pkg: 'com.shriram.one', scheme: 'shriramone' },
  { name: 'Flipkart', pkg: 'com.flipkart.android' },
  // Banks
  { name: 'YONO SBI', pkg: 'com.sbi.lotusintouch', scheme: 'sbiyono', bank: true },
  { name: 'BHIM SBI Pay', pkg: 'com.sbi.upi', bank: true },
  { name: 'HDFC Bank', pkg: 'com.hdfcbank.android.now', bank: true },
  { name: 'PayZapp (HDFC)', pkg: 'com.hdfcbank.payzapp', scheme: 'payzapp', bank: true },
  { name: 'iMobile (ICICI)', pkg: 'com.csam.icici.bank.imobile', bank: true },
  { name: 'Axis Mobile', pkg: 'com.axis.mobile', bank: true },
  { name: 'Kotak 811', pkg: 'com.kotak811mobilebankingapp.instantsavingsupiscanandpayrecharge', bank: true },
  { name: 'Kotak Bank', pkg: 'com.msf.kbank.mobile', bank: true },
  { name: 'bob World', pkg: 'com.bankofbaroda.mconnect', bank: true },
  { name: 'bob e Pay', pkg: 'com.bankofbaroda.upi', scheme: 'bobupi', bank: true },
  { name: 'PNB ONE', pkg: 'com.Version1', bank: true },
  { name: 'Canara ai1', pkg: 'com.canarabank.mobility', bank: true },
  { name: 'Union Bank (Vyom)', pkg: 'com.infrasoft.uboi', bank: true },
  { name: 'IDFC FIRST Bank', pkg: 'com.idfcfirstbank.optimus', bank: true },
  { name: 'IndusInd Bank', pkg: 'com.indusind.indie', bank: true },
  { name: 'Federal Bank (FedMobile)', pkg: 'com.fedmobile', bank: true },
  { name: 'India Post (IPPB)', pkg: 'com.iexceed.appzillon.ippbMB', bank: true },
  { name: 'AU 0101', pkg: 'com.ausmallfinancebank.amb', bank: true },
  { name: 'digibank (DBS)', pkg: 'com.dbs.in.digitalbank', bank: true },
  { name: 'RBL MyBank', pkg: 'com.rblbank.mobank', bank: true },
  { name: 'IRIS (YES BANK)', pkg: 'in.irisbyyes.app', bank: true },
  { name: 'SIB Mirror+', pkg: 'com.SIBMobile', bank: true },
  { name: 'BHIM UCO', pkg: 'com.lcode.ucoupi', bank: true },
];

/**
 * Android's own list of the UPI apps installed on this phone: a payment link
 * with no payee and no amount, so it can't become a payment (NPCI bars
 * opening a person-to-person payment). Splitr never learns which apps are in
 * the list or which one is picked.
 */
export const UPI_CHOOSER_LINK = 'upi://pay';

/** How many to show before searching */
export const POPULAR_COUNT = 8;

/** Opens the app on its home screen: no payee, no amount */
export const openUpiAppLink = (app: UpiApp) =>
  app.scheme
    ? `intent://#Intent;scheme=${app.scheme};package=${app.pkg};end`
    : `intent://#Intent;package=${app.pkg};end`;

/** Apps whose name matches the search, ignoring case, spaces and dots */
export function searchUpiApps(query: string, apps: readonly UpiApp[] = UPI_APPS): UpiApp[] {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const q = norm(query);
  return q ? apps.filter(a => norm(a.name).includes(q)) : [...apps];
}

/** intent:// links only work in Chrome-based browsers on Android */
export const isAndroid = () => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

const APP_KEY = 'splitr_upi_app';
const store = (): Storage | null => {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
};

/** The UPI app this person picked, so the pay sheet shows just that one */
export function preferredUpiApp(s: Storage | null = store()): UpiApp | undefined {
  try { return UPI_APPS.find(a => a.pkg === s?.getItem(APP_KEY)); } catch { return undefined; }
}

export function rememberUpiApp(app: UpiApp, s: Storage | null = store()): void {
  try { s?.setItem(APP_KEY, app.pkg); } catch { /* storage blocked: they'll pick again */ }
}
