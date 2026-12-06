// Opening a UPI app from the pay sheet with nothing filled in. That isn't a
// payment request: NPCI only bars another app from opening a person-to-person
// payment (docs/upi-capture/vision.md).

/**
 * Android's own list of the UPI apps installed on this phone: a payment link
 * with no payee and no amount, so it can't become a payment. Splitr never
 * learns which apps are in the list or which one is picked. Phone test
 * (Dec 2026): Google Pay opens cleanly; PhonePe, Paytm, BHIM and super.money
 * open behind an error message.
 */
export const UPI_CHOOSER_LINK = 'upi://pay';

/**
 * iPhone: there's no list of UPI apps, so the main ones are opened by their own
 * link scheme (the schemes Razorpay documents for iOS). Not yet tested on an
 * iPhone; if an app isn't installed, Safari says the address is invalid.
 */
export const IOS_UPI_APPS = [
  { name: 'GPay', url: 'tez://' },
  { name: 'PhonePe', url: 'phonepe://' },
  { name: 'Paytm', url: 'paytmmp://' },
  { name: 'BHIM', url: 'bhim://' },
] as const;
