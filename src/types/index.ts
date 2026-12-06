export type User = {
  id: string;
  name: string;
};

export type Contact = {
  id: string;   // stable UUID, used as participant ID in groups
  name: string;
};

export type Group = {
  id: string;
  name: string;
  members: string[];                             // Firebase UIDs (users with the app)
  participants?: { id: string; name: string }[]; // Named participants (no app required)
  participantIds?: string[];                     // Their ids, so firestore.rules know who the placeholders are
  createdBy?: string;                            // Firebase UID of the creator (admin by default)
  admins?: string[];                             // Firebase UIDs with admin privileges
  memberNames?: Record<string, string>;          // uid → display name cache (no Firestore read needed)
  claims?: Record<string, string>;
  currency?: string;                             // ISO 4217 code, chosen at creation (older groups: USD)               // participant id → uid of the member who said "that's me"
  createdAt: string;
  activity?: GroupActivity;                      // latest expense/payment, for unread badges (lib/activity.ts)
};

/**
 * What last happened in a group, kept on the group doc so the home screen can
 * show unread badges without reading every group's expenses. Only a counter,
 * who and when: anyone with the invite code can read the group doc, while
 * expenses are for members only, so no description or amount goes here.
 */
export type GroupActivity = {
  n: number;                    // count of expenses + payments added since tracking began
  at: number;                   // ms, server time of the latest one
  by: string;                   // uid of whoever added it
  kind: 'expense' | 'payment';
};

export type Split = {
  userId: string;
  amount: number; // Exact amount this person is responsible for
};

export type Expense = {
  id: string;
  groupId: string;
  description: string;
  amount: number;
  paidBy: string;       // User ID of the person who paid
  splits: Split[];
  createdBy?: string;   // Firebase UID of whoever added this expense
  createdAt: string;
  editedBy?: string;    // who last edited it
  editedAt?: number;    // ms, server time
  split?: SplitConfig;  // how it was split, so editing reopens it the same way (absent on older expenses)
  source?: ExpenseSource; // added from a shared UPI receipt
  category?: ExpenseCategory;          // its label (absent on older expenses: guessed from the description)
  categorySource?: CategorySource;     // how the label was set
  labelId?: string;                    // a custom label of this group (lib/customLabels.ts); `category` is then its base
  placeKey?: string;                   // receipt expenses: HMAC of the place with its adder's own secret (lib/places.ts)
};

/** The labels an expense can have, in the order they are offered */
export const EXPENSE_CATEGORIES = [
  'food', 'drinks', 'coffee', 'groceries', 'transport', 'fuel', 'flight', 'train',
  'stay', 'rent', 'bills', 'shopping', 'fun', 'health', 'gift', 'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

/**
 * How a label was set: 'picked' (the person tapped it), 'suggested' (they kept
 * what their own place or name memory recommended), 'guessed' (they left the
 * keyword guess or Other). Only the first two are trustworthy training labels.
 */
export const CATEGORY_SOURCES = ['picked', 'suggested', 'guessed'] as const;
export type CategorySource = (typeof CATEGORY_SOURCES)[number];

/** The colours a custom label can have: keys of LABEL_COLORS in lib/categoryLook.ts (same list in firestore.rules) */
export const LABEL_COLOR_IDS = [
  'orange', 'purple', 'brown', 'green', 'blue', 'coral', 'sky', 'indigo', 'teal', 'yellow', 'pink', 'red', 'gray',
] as const;
export type LabelColor = (typeof LABEL_COLOR_IDS)[number];

/** A label a group made up: groups/{gid}/labels/{id}. Members only; the group's expenses point at it by `labelId`. */
export type CustomLabel = {
  id: string;
  name: string;               // 1 to 24 characters
  emoji: string;
  color: LabelColor;
  base: ExpenseCategory;      // the built-in label its expenses count as (totals, the connector)
  createdBy: string;          // uid: they and the group's admins can change or delete it
  createdAt: number;          // ms, server time
};

/** Apps a shared UPI receipt can come from ('other': not recognised) */
export const RECEIPT_APPS = ['phonepe', 'bhim', 'supermoney', 'paytm', 'gpay', 'other'] as const;

/**
 * Where an expense came from. Only a SHA-256 hash of the 12-digit UPI
 * reference is kept, to spot the same receipt shared twice; never the
 * reference itself or anything else from the receipt.
 */
export type ExpenseSource = {
  kind: 'upi';
  app: (typeof RECEIPT_APPS)[number];
  refHash: string; // 64 lowercase hex characters
};

// ── How an expense is split (see lib/splits.ts) ─────────────────────────────
// Stored next to the resulting `splits`, which stay the source of truth for
// balances. Only the fields for the chosen method are present.

export type SplitMethod = 'equal' | 'exact' | 'percent' | 'shares' | 'itemized';

export type SplitItem = {
  name: string;
  price: number;                    // per unit
  qty: number;
  portions: Record<string, number>; // who shared it and how much of it each had (1 each = evenly)
};

export type SplitCharge = {
  kind: 'tax' | 'service' | 'tip' | 'fee' | 'discount';
  mode: 'percent' | 'amount';       // percent of the items, or a fixed amount
  value: number;
};

export type SplitConfig = {
  method: SplitMethod;
  people: string[];                  // who is in this expense
  amounts?: Record<string, number>;  // exact: typed amounts (blank people share the rest)
  percents?: Record<string, number>; // percent: typed percentages (blank people share the rest)
  shares?: Record<string, number>;   // shares: parts / ratio / weight per person (blank = 1)
  items?: SplitItem[];               // itemized
  charges?: SplitCharge[];           // itemized: tax, service, tip, fees, discounts
};

export type Balance = {
  userId: string;
  netBalance: number; // Positive means they are owed, negative means they owe
};

export type SettlementTransaction = {
  from: string; // User ID who owes money
  to: string;   // User ID who is owed money
  amount: number;
};

export type SettlementRecord = {
  id: string;
  groupId: string;
  from: string;        // who paid
  to: string;          // who received
  amount: number;
  recordedBy?: string; // UID of whoever tapped "settle"
  createdAt: string;
  // Confirmation by the receiver (absent on older records = confirmed)
  status?: PaymentStatus;
  recordedAt?: number;  // ms, server time: the 7-day auto-confirm counts from here
  decidedBy?: string;   // who last changed the status
  decidedAt?: number;   // ms, server time
};

export type PaymentStatus = 'pending' | 'confirmed' | 'rejected' | 'cancelled';
