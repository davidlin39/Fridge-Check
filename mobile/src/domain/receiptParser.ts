/**
 * Deterministic, 100% local TypeScript grocery receipt parser.
 *
 * Guarantees:
 * - Zero external AI/OCR API calls, zero per-scan charges.
 * - Strips payment card numbers, payment identifiers, authorization codes,
 *   loyalty card numbers, and cashier IDs before parsing or persisting.
 * - Expands common grocery receipt abbreviations and learns user-confirmed
 *   mappings locally for future scans.
 * - Never invents missing prices or quantities.
 * - Validates item arithmetic against printed subtotal/tax/total and flags
 *   discrepancies explicitly.
 */

import { inferItemDefaults } from './autofill';
import { normalizeStoreText } from './stores';
import type {
  ParsedReceipt,
  ParsedReceiptDiscount,
  ParsedReceiptItem,
  Purchase,
  ReceiptCurrency,
  ReceiptImageQuality,
  ReceiptTotalDiscrepancy,
  ShoppingTrip,
} from './types';

// ── 1. Privacy redaction ────────────────────────────────────────────────

const SENSITIVE_LINE_PATTERNS: RegExp[] = [
  // Payment card numbers (13–19 digits with optional spaces/dashes) or masked cards (****1234, XXXX-1234)
  /\b(?:\d[ -]*?){13,19}\b/,
  /(?:\*{2,}|x{3,}|X{3,})[- ]?\d{4}\b/,
  /\b(?:VISA|MASTERCARD|MASTER\s*CARD|AMEX|AMERICAN\s*EXPRESS|DISCOVER|DEBIT\s*CARD|CREDIT\s*CARD|EBT|CHIP\s*READ|CONTACTLESS|APPLE\s*PAY|GOOGLE\s*PAY|TAP\s*TO\s*PAY)\b/i,
  // Payment identifiers & EMV / authorization codes
  /\b(?:AUTH(?:ORIZATION)?|APPR(?:OVAL)?|APPROVAL\s*CODE|REF\s*#|REF\s*NO|TRACE\s*#|STAN|AID|TVR|TSI|IAD|ARC|TC|AC|ARQC|SEQ\s*#|TRANS(?:ACTION)?\s*ID|TXN\s*ID|PAYMENT\s*ID|BATCH\s*#|INVOICE\s*#)\b/i,
  // Loyalty / rewards / member card numbers (including MEMBER ID:, LOYALTY ID:, etc.)
  /\b(?:LOYALTY|REWARDS?|MEMBER(?:SHIP)?|CLUB\s*CARD|SHOPPER\s*CARD|PLUS\s*CARD|ADVANTAGE\s*CARD|SAVINGS\s*CARD|VIP\s*CARD|CARD\s*#|ACCT\s*#)\s*(?:ID|NO\.?|NUM(?:BER)?|#|:)?\s*:?\s*[A-Z0-9*-]{3,}/i,
  // Cashier / clerk / operator / register identifiers
  /\b(?:CASHIER|CLERK|OPERATOR|ASSOCIATE|CHECKER|SERVER|TELLER|REGISTER|REG\s*#|LANE\s*#|TERM(?:INAL)?\s*#|POS\s*#|OP\s*#)\b/i,
];

export interface RedactionResult {
  cleanedText: string;
  redactedLineCount: number;
}

/**
 * Removes sensitive payment, authorization, loyalty, and cashier lines before
 * any receipt text is parsed or normalized.
 */
export function redactSensitiveReceiptText(rawText: string): RedactionResult {
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n');
  const kept: string[] = [];
  let redactedLineCount = 0;

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (SENSITIVE_LINE_PATTERNS.some((re) => re.test(trimmed))) {
      redactedLineCount += 1;
      continue;
    }
    // Also scrub any inline masked card fragments or 12+ digit tokens if a line survived.
    const scrubbed = trimmed
      .replace(/(?:\*{2,}|x{3,}|X{3,})[- ]?\d{4}/g, '')
      .replace(/\b\d{12,19}\b/g, '')
      .trim();
    if (scrubbed) kept.push(scrubbed);
  }

  return { cleanedText: kept.join('\n'), redactedLineCount };
}

// ── 2. Abbreviation dictionary & local learning ─────────────────────────

export const DEFAULT_GROCERY_ABBREVIATIONS: Record<string, string> = {
  'BNLS CHKN BRST': 'Boneless Chicken Breast',
  'BNLS SKNLS CHKN BRST': 'Boneless Chicken Breast',
  'CHKN BRST': 'Chicken Breast',
  'CHKN THGH': 'Chicken Thighs',
  'CHKN THGHS': 'Chicken Thighs',
  'GRND BF': 'Ground Beef',
  'GRND TRKY': 'Ground Turkey',
  'SLMN FLT': 'Salmon Fillet',
  'TKY BRST': 'Turkey Breast',
  'ORG EGGS': 'Organic Eggs',
  'LRG EGGS': 'Large Eggs',
  'DZ EGGS': 'Eggs',
  'GAL MILK': 'Milk',
  'WHL MLK': 'Whole Milk',
  '2% MLK': '2% Milk',
  'SKM MLK': 'Skim Milk',
  'ALM MLK': 'Almond Milk',
  'OAT MLK': 'Oat Milk',
  'GRK YGRT': 'Greek Yogurt',
  'GRK YOG': 'Greek Yogurt',
  'PLN GRK YGRT': 'Plain Greek Yogurt',
  'SOUR CRM': 'Sour Cream',
  'CRM CHS': 'Cream Cheese',
  'CHED CHS': 'Cheddar Cheese',
  'SHRD CHED': 'Shredded Cheddar',
  'MOZZ CHS': 'Mozzarella Cheese',
  'PARM CHS': 'Parmesan Cheese',
  'HVY CRM': 'Heavy Cream',
  'UNSLT BTR': 'Unsalted Butter',
  'SLT BTR': 'Salted Butter',
  'ORG BNANAS': 'Organic Bananas',
  'BNANAS': 'Bananas',
  'BNANA': 'Bananas',
  'ORG SPNCH': 'Organic Spinach',
  'BBY SPNCH': 'Baby Spinach',
  'SPNCH': 'Spinach',
  'BROCC CRWNS': 'Broccoli Crowns',
  'BROCC': 'Broccoli',
  'AVOC': 'Avocados',
  'HASS AVOC': 'Hass Avocados',
  'STRWBRY': 'Strawberries',
  'STRWBRRIES': 'Strawberries',
  'BLUBRY': 'Blueberries',
  'BLUBRRIES': 'Blueberries',
  'TOM': 'Tomatoes',
  'ROMA TOM': 'Roma Tomatoes',
  'CHRY TOM': 'Cherry Tomatoes',
  'YEL ONN': 'Yellow Onions',
  'RED ONN': 'Red Onions',
  'GRLC': 'Garlic',
  'RUSSET POT': 'Russet Potatoes',
  'SWT POT': 'Sweet Potatoes',
  'WHL WHT BRD': 'Whole Wheat Bread',
  'SRDGH BRD': 'Sourdough Bread',
  'WHT BRD': 'White Bread',
  'BGLS': 'Bagels',
  'TORT': 'Tortillas',
  'OLV OIL': 'Olive Oil',
  'EVOO': 'Extra Virgin Olive Oil',
  'TOM SCE': 'Tomato Sauce',
  'MRNRA SCE': 'Marinara Sauce',
  'PNT BTR': 'Peanut Butter',
  'OJ': 'Orange Juice',
  'FRZ PEAS': 'Frozen Peas',
  'FRZ BRRY': 'Frozen Berries',
  'ICE CRM': 'Ice Cream',
  'BLK BNS': 'Black Beans',
  'CHCKPEAS': 'Chickpeas',
  'BRN RCE': 'Brown Rice',
  'WHT RCE': 'White Rice',
  'HMMS': 'Hummus',
  'BCN': 'Bacon',
};

const TOKEN_ABBREVIATIONS: Record<string, string> = {
  ORG: 'Organic',
  BNLS: 'Boneless',
  SKNLS: 'Skinless',
  CHKN: 'Chicken',
  BRST: 'Breast',
  THGH: 'Thigh',
  THGHS: 'Thighs',
  GRND: 'Ground',
  BF: 'Beef',
  TRKY: 'Turkey',
  TKY: 'Turkey',
  GRK: 'Greek',
  YGRT: 'Yogurt',
  YOG: 'Yogurt',
  MLK: 'Milk',
  GAL: 'Milk',
  WHL: 'Whole',
  WHT: 'Wheat',
  BRD: 'Bread',
  CHS: 'Cheese',
  CHED: 'Cheddar',
  MOZZ: 'Mozzarella',
  PARM: 'Parmesan',
  CRM: 'Cream',
  BTR: 'Butter',
  SPNCH: 'Spinach',
  BROCC: 'Broccoli',
  AVOC: 'Avocado',
  STRWBRY: 'Strawberries',
  BLUBRY: 'Blueberries',
  TOM: 'Tomatoes',
  ONN: 'Onions',
  GRLC: 'Garlic',
  POT: 'Potatoes',
  FRZ: 'Frozen',
  SLMN: 'Salmon',
  FLT: 'Fillet',
  SCE: 'Sauce',
  PNT: 'Peanut',
  ALM: 'Almond',
  BNS: 'Beans',
  RCE: 'Rice',
  LRG: 'Large',
  MED: 'Medium',
  SML: 'Small',
  PLN: 'Plain',
  SHRD: 'Shredded',
  UNSLT: 'Unsalted',
  SLT: 'Salted',
  BBY: 'Baby',
  SWT: 'Sweet',
  YEL: 'Yellow',
  BLK: 'Black',
  BRN: 'Brown',
};

export function normalizeAbbrevKey(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9% ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toTitleCase(input: string): string {
  return input
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function normalizeReceiptItemName(
  rawName: string,
  learnedMap: Record<string, string> = {},
): { name: string; expandedFromAbbrev: boolean } {
  const cleaned = rawName
    .replace(/\b(?:F|T|N|TF|NT|B|E|X)\s*$/, '') // trailing tax/foodstamp flags on US receipts
    .replace(/\s{2,}/g, ' ')
    .trim();
  const key = normalizeAbbrevKey(cleaned);

  if (!key) return { name: cleaned || 'Grocery Item', expandedFromAbbrev: false };

  // 1. User-confirmed learned mapping always wins.
  if (learnedMap[key]) {
    return { name: learnedMap[key], expandedFromAbbrev: true };
  }
  for (const [k, v] of Object.entries(learnedMap)) {
    if (normalizeAbbrevKey(k) === key) {
      return { name: v, expandedFromAbbrev: true };
    }
  }

  // 2. Exact built-in grocery abbreviation match.
  if (DEFAULT_GROCERY_ABBREVIATIONS[key]) {
    return { name: DEFAULT_GROCERY_ABBREVIATIONS[key], expandedFromAbbrev: true };
  }

  // 3. Token-by-token expansion if at least one known grocery abbreviation token is present.
  const tokens = key.split(' ');
  let anyExpanded = false;
  const expandedTokens = tokens.map((tok) => {
    if (TOKEN_ABBREVIATIONS[tok]) {
      anyExpanded = true;
      return TOKEN_ABBREVIATIONS[tok];
    }
    return toTitleCase(tok);
  });

  // Deduplicate adjacent identical tokens (e.g. "GAL MILK" -> "Milk Milk" -> "Milk")
  const deduped: string[] = [];
  for (const t of expandedTokens) {
    if (deduped[deduped.length - 1]?.toLowerCase() !== t.toLowerCase()) {
      deduped.push(t);
    }
  }

  const joined = deduped.join(' ');
  return {
    name: anyExpanded ? joined : toTitleCase(cleaned),
    expandedFromAbbrev: anyExpanded,
  };
}

/**
 * Records a user-confirmed abbreviation -> full product name mapping locally
 * when the user edits an unclear OCR item name.
 */
export function learnAbbreviationMapping(
  existing: Record<string, string>,
  rawName: string,
  confirmedName: string,
): Record<string, string> {
  const key = normalizeAbbrevKey(rawName);
  const val = confirmedName.trim();
  if (!key || !val || key === normalizeAbbrevKey(val)) {
    return existing;
  }
  if (existing[key] === val) return existing;
  return { ...existing, [key]: val };
}

// ── 3. Non-grocery & OCR numeric helpers ────────────────────────────────

const NON_GROCERY_PATTERNS: RegExp[] = [
  /\b(?:BAG\s*FEE|PLASTIC\s*BAG|PAPER\s*BAG|REUSABLE\s*BAG|CARRYOUT\s*BAG)\b/i,
  /\b(?:PAPER\s*TOWELS?|TOILET\s*PAPER|BATH\s*TISSUE|FACIAL\s*TISSUE|NAPKINS)\b/i,
  /\b(?:DISH\s*SOAP|LAUNDRY|DETERGENT|BLEACH|TRASH\s*BAGS?|GARBAGE\s*BAGS?|ALUMINUM\s*FOIL|PLASTIC\s*WRAP)\b/i,
  /\b(?:SHAMPOO|CONDITIONER|TOOTHPASTE|DEODORANT|BODY\s*WASH|SOAP\s*BAR|LOTION)\b/i,
  /\b(?:BOTTLE\s*DEP(?:OSIT)?|CRV|DEPOSIT\s*FEE|GIFT\s*CARD|MAGAZINE|NEWSPAPER|BATTERIES)\b/i,
];

function isLikelyNonGrocery(name: string): boolean {
  return NON_GROCERY_PATTERNS.some((re) => re.test(name));
}

function roundCents(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Parses a currency amount string while tolerating common OCR confusions
 * (`O` -> `0`, `l`/`I` -> `1`, `,` -> `.`, trailing minus `1.50-`).
 */
export function parseOcrPrice(raw: string): number | undefined {
  let s = raw.trim();
  if (!s) return undefined;

  let negative = false;
  if (s.startsWith('-') || s.startsWith('(')) {
    negative = true;
    s = s.replace(/^[-(\s]+/, '').replace(/\)$/, '');
  }
  if (s.endsWith('-')) {
    negative = true;
    s = s.slice(0, -1);
  }

  // Strip currency symbol (including OCR `S` directly before digits like `S4.99`)
  s = s.replace(/^[£€$]/, '').replace(/^S(?=\d)/, '');

  // Fix common OCR digit confusions inside price tokens
  s = s
    .replace(/[Oo]/g, '0')
    .replace(/[lI]/g, '1')
    .replace(/,(\d{2})$/, '.$1')
    .replace(/,/g, '')
    .trim();

  if (!/^\d+(?:\.\d{1,2})?$/.test(s)) return undefined;
  const val = Number.parseFloat(s);
  if (!Number.isFinite(val)) return undefined;
  return roundCents(negative ? -val : val);
}

function detectCurrency(text: string): ReceiptCurrency {
  if (/€|\bEUR\b/i.test(text)) return 'EUR';
  if (/£|\bGBP\b/i.test(text)) return 'GBP';
  if (/\bCAD\b|\bGST\b|\bHST\b/i.test(text)) return 'CAD';
  return 'USD';
}

function parseTransactionDate(text: string): string | undefined {
  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = text.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // MM/DD/YYYY or MM-DD-YY
  const usMatch = text.match(/\b(0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])[-/](20\d{2}|\d{2})\b/);
  if (usMatch) {
    const [, m, d, yRaw] = usMatch;
    const y = yRaw.length === 2 ? `20${yRaw}` : yRaw;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // Month name: Dec 18, 2026 or 18 Dec 2026
  const months: Record<string, string> = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  };
  const named = text.match(
    /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),?\s+(20\d{2})\b/i,
  );
  if (named) {
    const m = months[named[1].slice(0, 3).toLowerCase()];
    return `${named[3]}-${m}-${named[2].padStart(2, '0')}`;
  }
  return undefined;
}

const KNOWN_GROCERY_STORES = [
  "TRADER JOE'S",
  'TRADER JOES',
  'WEGMANS',
  'WHOLE FOODS',
  'KROGER',
  'ALDI',
  'COSTCO',
  'SAFEWAY',
  'PUBLIX',
  'TARGET',
  'WALMART',
  'SPROUTS',
  'H-E-B',
  'HEB',
  'MEIJER',
  'STOP & SHOP',
  'GIANT',
  'RALPHS',
  'VONS',
  'ALBERTSONS',
  'FRESH MARKET',
  'GREENSTAR',
  'TOPS',
  'PRICE CHOPPER',
  'SHOPRITE',
  'FOOD LION',
  'HARRIS TEETER',
  'WINCO',
  'LIDL',
];

const ADDRESS_LINE_RE =
  /\b\d{1,6}\s+[A-Za-z0-9.\s]+(?:ST|STREET|AVE|AVENUE|RD|ROAD|BLVD|BOULEVARD|DR|DRIVE|LN|LANE|WAY|PKWY|HWY|PLAZA|CT|CIRCLE)\b|\b[A-Za-z\s]+,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/i;

const SUMMARY_LINE_RE =
  /^(?:SUB\s*-?\s*TOTAL|SUBTOTAL|SALES\s*TAX|TAX|HST|GST|VAT|TOTAL|GRAND\s*TOTAL|BALANCE\s*DUE|AMOUNT\s*DUE|BALANCE|CHANGE(?:\s*DUE)?|CASH|TENDERED|ITEMS?\s*SOLD|NUMBER\s*OF\s*ITEMS)\b/i;

const DISCOUNT_LINE_RE =
  /\b(?:COUPON|MFR\s*CPN|CPN|DISCOUNT|DISC|INSTANT\s*SAVINGS|STORE\s*SAVINGS|MEMBER\s*SAVINGS|PROMO|PRICE\s*CUT|SAVINGS|OFF)\b/i;

const REFUND_LINE_RE = /\b(?:REFUND|RETURN|VOID|CREDIT\s*ITEM|RFND)\b/i;

const HEADER_NOISE_RE =
  /^(?:WELCOME|THANK\s*YOU|STORE\s*#|TEL|PHONE|FAX|WWW\.|HTTP|OPEN\s+\d|HOURS|RECEIPT|DUPLICATE|CUSTOMER\s*COPY|MERCHANT\s*COPY|DATE|TIME|\*+|-+|=+)$/i;

// Trailing price token at end of a line (supports OCR O/l typos including leading `l` for `1`, optional trailing tax flag)
const TRAILING_PRICE_RE =
  /(?:^|\s)(-?[£€$S]?[\dOoIl]+[.,][\dOoIl]{2}-?|\([£€$]?\d+[.,]\d{2}\))(?:\s*[A-Z]{1,2})?$/;

// ── 4. Arithmetic validation ────────────────────────────────────────────

export function validateReceiptTotals(params: {
  items: ParsedReceiptItem[];
  discounts: ParsedReceiptDiscount[];
  subtotal?: number;
  tax?: number;
  total?: number;
}): ReceiptTotalDiscrepancy {
  const itemsSum = roundCents(
    params.items.reduce((sum, item) => sum + (item.lineTotal ?? 0), 0),
  );
  const discountsSum = roundCents(
    params.discounts.reduce((sum, d) => sum + d.amount, 0),
  );
  const computedSubtotal = roundCents(itemsSum - discountsSum);
  const computedTotal = roundCents(computedSubtotal + (params.tax ?? 0));

  const TOLERANCE = 0.02;

  if (params.total !== undefined) {
    const delta = roundCents(computedTotal - params.total);
    if (Math.abs(delta) > TOLERANCE) {
      const sign = delta > 0 ? '+' : '-';
      return {
        hasDiscrepancy: true,
        itemsSum,
        discountsSum,
        computedSubtotal,
        computedTotal,
        printedSubtotal: params.subtotal,
        printedTotal: params.total,
        delta,
        message: `Parsed items${params.tax ? ' + tax' : ''}${discountsSum > 0 ? ' - discounts' : ''} ($${computedTotal.toFixed(2)}) differs from printed total ($${params.total.toFixed(2)}) by ${sign}$${Math.abs(delta).toFixed(2)}.`,
      };
    }
    return {
      hasDiscrepancy: false,
      itemsSum,
      discountsSum,
      computedSubtotal,
      computedTotal,
      printedSubtotal: params.subtotal,
      printedTotal: params.total,
      delta: 0,
    };
  }

  if (params.subtotal !== undefined) {
    const delta = roundCents(computedSubtotal - params.subtotal);
    if (Math.abs(delta) > TOLERANCE) {
      const sign = delta > 0 ? '+' : '-';
      return {
        hasDiscrepancy: true,
        itemsSum,
        discountsSum,
        computedSubtotal,
        computedTotal,
        printedSubtotal: params.subtotal,
        printedTotal: params.total,
        delta,
        message: `Parsed items ($${computedSubtotal.toFixed(2)}) differs from printed subtotal ($${params.subtotal.toFixed(2)}) by ${sign}$${Math.abs(delta).toFixed(2)}.`,
      };
    }
  }

  return {
    hasDiscrepancy: false,
    itemsSum,
    discountsSum,
    computedSubtotal,
    computedTotal,
    printedSubtotal: params.subtotal,
    printedTotal: params.total,
    delta: 0,
  };
}

// ── 5. Duplicate receipt detection ──────────────────────────────────────

export function computeReceiptFingerprint(receipt: {
  storeName?: string;
  transactionDate?: string;
  total?: number;
  items: Pick<ParsedReceiptItem, 'name' | 'lineTotal'>[];
}): string {
  const store = normalizeStoreText(receipt.storeName ?? 'unknown');
  const date = receipt.transactionDate ?? 'nodate';
  const totalPart =
    receipt.total !== undefined
      ? receipt.total.toFixed(2)
      : receipt.items
          .reduce((s, it) => s + (it.lineTotal ?? 0), 0)
          .toFixed(2);
  const itemKeys = receipt.items
    .map((it) => normalizeStoreText(it.name))
    .filter(Boolean)
    .sort()
    .join(',');
  return `${store}|${date}|${totalPart}|${itemKeys}`;
}

export function isDuplicateReceipt(
  fingerprint: string,
  importedFingerprints: string[],
): boolean {
  return importedFingerprints.includes(fingerprint);
}

/**
 * Checks whether a receipt matches a shopping trip or manual purchase batch
 * already recorded on the same day for the same store and overlapping items.
 */
export function findDuplicateManualPurchase(
  receipt: Pick<ParsedReceipt, 'storeName' | 'transactionDate' | 'total' | 'items'>,
  purchases: Purchase[],
  trips: ShoppingTrip[],
): { isDuplicate: boolean; reason?: string } {
  const receiptDate = receipt.transactionDate;
  const receiptStore = normalizeStoreText(receipt.storeName ?? '');
  const receiptItemNames = new Set(
    receipt.items
      .filter((i) => !i.isRefund && !i.isNonGrocery)
      .map((i) => normalizeStoreText(i.name))
      .filter(Boolean),
  );
  if (receiptItemNames.size === 0) return { isDuplicate: false };

  // 1. Check recorded shopping trips on the same calendar date & store.
  for (const trip of trips) {
    const tripDate = trip.shoppedAt.slice(0, 10);
    if (receiptDate && tripDate !== receiptDate) continue;
    const tripStore = normalizeStoreText(trip.storeName);
    const sameStore = !receiptStore || !tripStore || tripStore === receiptStore;
    if (!sameStore) continue;

    const tripNames = new Set(trip.items.map((it) => normalizeStoreText(it.name)).filter(Boolean));
    let overlap = 0;
    for (const n of receiptItemNames) {
      if (tripNames.has(n)) overlap += 1;
    }
    const overlapRatio = overlap / Math.max(1, receiptItemNames.size);
    const sameSpend =
      receipt.total !== undefined &&
      trip.totalSpend !== undefined &&
      Math.abs(receipt.total - trip.totalSpend) <= 0.05;

    if (overlapRatio >= 0.7 || (sameSpend && overlap >= 1)) {
      return {
        isDuplicate: true,
        reason: `Matches an existing shopping trip at ${trip.storeName} on ${tripDate}.`,
      };
    }
  }

  // 2. Check manual purchase batches on the same date.
  const byBatch = new Map<string, Purchase[]>();
  for (const p of purchases) {
    const day = p.purchasedAt.slice(0, 10);
    if (receiptDate && day !== receiptDate) continue;
    const key = p.batchId ?? day;
    const list = byBatch.get(key) ?? [];
    list.push(p);
    byBatch.set(key, list);
  }

  for (const batch of byBatch.values()) {
    const batchNames = new Set(batch.map((p) => normalizeStoreText(p.name)).filter(Boolean));
    let overlap = 0;
    for (const n of receiptItemNames) {
      if (batchNames.has(n)) overlap += 1;
    }
    if (overlap >= 2 && overlap / receiptItemNames.size >= 0.7) {
      return {
        isDuplicate: true,
        reason: `Matches purchases already recorded on ${batch[0].purchasedAt.slice(0, 10)}.`,
      };
    }
  }

  return { isDuplicate: false };
}

// ── 6. Main deterministic receipt parser ────────────────────────────────

export interface ParseReceiptOptions {
  learnedAbbreviations?: Record<string, string>;
}

export function parseReceiptText(
  rawText: string,
  options: ParseReceiptOptions = {},
): ParsedReceipt {
  const learnedMap = options.learnedAbbreviations ?? {};
  const { cleanedText, redactedLineCount } = redactSensitiveReceiptText(rawText);
  const lines = cleanedText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const currency = detectCurrency(cleanedText);
  const transactionDate = parseTransactionDate(cleanedText);

  // Extract store name & address from header lines (before first priced item/summary).
  let storeName: string | undefined;
  const addressParts: string[] = [];
  const headerScanLimit = Math.min(lines.length, 6);

  for (let i = 0; i < headerScanLimit; i++) {
    const line = lines[i];
    if (SUMMARY_LINE_RE.test(line) || TRAILING_PRICE_RE.test(line)) break;

    const upper = line.toUpperCase();
    const knownHit = KNOWN_GROCERY_STORES.find((s) => upper.includes(s));
    if (knownHit && !storeName) {
      storeName = toTitleCase(knownHit).replace("Trader Joe's", "Trader Joe's").replace('H-e-b', 'H-E-B');
      continue;
    }

    if (ADDRESS_LINE_RE.test(line)) {
      addressParts.push(line);
      continue;
    }

    if (
      !storeName &&
      !HEADER_NOISE_RE.test(line) &&
      !/^\d{3}[-.\s]\d{3}[-.\s]\d{4}$/.test(line) &&
      /[A-Za-z]{3,}/.test(line) &&
      !parseTransactionDate(line)
    ) {
      storeName = toTitleCase(line.replace(/#\d+.*$/, '').trim());
    }
  }
  const storeAddress = addressParts.length > 0 ? addressParts.join(', ') : undefined;

  const items: ParsedReceiptItem[] = [];
  const discounts: ParsedReceiptDiscount[] = [];
  let subtotal: number | undefined;
  let tax: number | undefined;
  let total: number | undefined;
  let itemIndex = 0;

  // Pending item name when weighted produce or multi-qty detail appears on the next line.
  let pendingItemName: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Skip lines already used as store header/address or pure noise.
    if (i < headerScanLimit && !TRAILING_PRICE_RE.test(line) && !SUMMARY_LINE_RE.test(line)) {
      if (ADDRESS_LINE_RE.test(line) || HEADER_NOISE_RE.test(line)) continue;
      if (storeName && normalizeStoreText(line) === normalizeStoreText(storeName)) continue;
    }
    if (HEADER_NOISE_RE.test(line)) continue;

    // 1. Summary totals (Subtotal / Tax / Total)
    if (SUMMARY_LINE_RE.test(line)) {
      pendingItemName = null;
      const priceMatch = line.match(TRAILING_PRICE_RE);
      const amount = priceMatch ? parseOcrPrice(priceMatch[1]) : undefined;
      if (amount !== undefined) {
        if (/^SUB\s*-?\s*TOTAL|^SUBTOTAL/i.test(line)) {
          subtotal = amount;
        } else if (/^(?:SALES\s*TAX|TAX|HST|GST|VAT)\b/i.test(line)) {
          tax = roundCents((tax ?? 0) + amount);
        } else if (/^(?:TOTAL|GRAND\s*TOTAL|BALANCE\s*DUE|AMOUNT\s*DUE|BALANCE)\b/i.test(line)) {
          total = amount;
        }
      }
      continue;
    }

    // 2. Weighted produce detail line: e.g. "1.85 lb @ 1.99/lb  3.68" or "BANANAS 2.40 LB @ 0.69  1.66"
    const weightLineMatch = line.match(
      /^(.*?)\s*(\d+(?:[.,]\d+)?)\s*(?:lb|lbs|#)\s*(?:@|at|x)\s*[£€$S]?(\d+[.,]\d{2})(?:\s*\/\s*lb)?(?:\s+([£€$S]?\d+[.,]\d{2}))?/i,
    );
    if (weightLineMatch) {
      const inlineName = weightLineMatch[1].trim();
      const rawName = inlineName || pendingItemName;
      pendingItemName = null;
      if (rawName) {
        const weightLb = Number.parseFloat(weightLineMatch[2].replace(',', '.'));
        const unitPrice = parseOcrPrice(weightLineMatch[3]);
        const explicitLineTotal = weightLineMatch[4] ? parseOcrPrice(weightLineMatch[4]) : undefined;
        const lineTotal =
          explicitLineTotal ??
          (unitPrice !== undefined && Number.isFinite(weightLb)
            ? roundCents(weightLb * unitPrice)
            : undefined);
        const { name, expandedFromAbbrev } = normalizeReceiptItemName(rawName, learnedMap);
        const inferred = inferItemDefaults(name);
        items.push({
          id: `rcpt-${++itemIndex}`,
          rawName,
          name,
          category: inferred?.category ?? 'other',
          quantity: 1,
          weightLb: Number.isFinite(weightLb) ? weightLb : undefined,
          unitPrice,
          lineTotal,
          isNonGrocery: isLikelyNonGrocery(rawName) || isLikelyNonGrocery(name),
          expandedFromAbbrev,
        });
      }
      continue;
    }

    // 3. Multi-quantity detail line: e.g. "2 @ $3.50  7.00" or "3 @ 1.99"
    const multiQtyDetail = line.match(
      /^(.*?)\s*(\d+)\s*(?:@|at)\s*[£€$S]?(\d+[.,]\d{2})(?:\s*(?:ea|each))?(?:\s+([£€$S]?\d+[.,]\d{2}))?/i,
    );
    if (multiQtyDetail) {
      const inlineName = multiQtyDetail[1].trim();
      const rawName = inlineName || pendingItemName;
      pendingItemName = null;
      if (rawName) {
        const qty = Number.parseInt(multiQtyDetail[2], 10);
        const unitPrice = parseOcrPrice(multiQtyDetail[3]);
        const explicitTotal = multiQtyDetail[4] ? parseOcrPrice(multiQtyDetail[4]) : undefined;
        const lineTotal =
          explicitTotal ?? (unitPrice !== undefined ? roundCents(qty * unitPrice) : undefined);
        const { name, expandedFromAbbrev } = normalizeReceiptItemName(rawName, learnedMap);
        const inferred = inferItemDefaults(name);
        items.push({
          id: `rcpt-${++itemIndex}`,
          rawName,
          name,
          category: inferred?.category ?? 'other',
          quantity: qty,
          unitPrice,
          lineTotal,
          isNonGrocery: isLikelyNonGrocery(rawName) || isLikelyNonGrocery(name),
          expandedFromAbbrev,
        });
      }
      continue;
    }

    // 4. Discount / coupon line
    const priceMatch = line.match(TRAILING_PRICE_RE);
    const parsedPrice = priceMatch ? parseOcrPrice(priceMatch[1]) : undefined;

    if (
      parsedPrice !== undefined &&
      (DISCOUNT_LINE_RE.test(line) || (parsedPrice < 0 && !REFUND_LINE_RE.test(line) && /SAVE|OFF|CPN|DISC/i.test(line)))
    ) {
      pendingItemName = null;
      const label = line.slice(0, priceMatch!.index).trim() || 'Discount';
      discounts.push({ label: toTitleCase(label), amount: Math.abs(parsedPrice) });
      continue;
    }

    // 5. Standard priced item line (supports leading qty like "2x GAL MILK 7.98" or "3 ORG EGGS 14.97")
    if (parsedPrice !== undefined && priceMatch) {
      pendingItemName = null;
      let labelPart = line.slice(0, priceMatch.index).trim();
      if (!labelPart || /^\d{5,}$/.test(labelPart)) continue;

      const isRefund = REFUND_LINE_RE.test(labelPart) || parsedPrice < 0;
      labelPart = labelPart.replace(/\b(?:REFUND|RETURN|VOID|RFND)\b/gi, '').trim();
      // Strip leading UPC / SKU codes (6+ digits)
      labelPart = labelPart.replace(/^\d{6,}\s+/, '').trim();

      let quantity: number | undefined;
      let unitPrice: number | undefined;

      const leadingQty = labelPart.match(/^(\d{1,2})\s*[xX×]\s+(.+)$/) ??
        labelPart.match(/^QTY\s*(\d{1,2})\s+(.+)$/i) ??
        labelPart.match(/^(\d{1,2})\s+([A-Za-z].+)$/);

      if (leadingQty) {
        const parsedQty = Number.parseInt(leadingQty[1], 10);
        // Avoid misreading "2% MILK" as qty 2 (regex requires space after digit, so "2%" is safe)
        if (parsedQty >= 1 && parsedQty <= 50) {
          quantity = parsedQty;
          labelPart = leadingQty[2].trim();
          unitPrice = roundCents(Math.abs(parsedPrice) / parsedQty);
        }
      } else {
        quantity = 1;
        unitPrice = Math.abs(parsedPrice);
      }

      if (!labelPart) continue;
      const { name, expandedFromAbbrev } = normalizeReceiptItemName(labelPart, learnedMap);
      const inferred = inferItemDefaults(name);

      items.push({
        id: `rcpt-${++itemIndex}`,
        rawName: labelPart,
        name,
        category: inferred?.category ?? 'other',
        quantity,
        unitPrice,
        lineTotal: parsedPrice,
        isRefund,
        isNonGrocery: isLikelyNonGrocery(labelPart) || isLikelyNonGrocery(name),
        expandedFromAbbrev,
      });
      continue;
    }

    // 6. Unpriced line right before a weight/qty detail line (two-line receipt entry)
    if (
      /[A-Za-z]{2,}/.test(line) &&
      !parseTransactionDate(line) &&
      !ADDRESS_LINE_RE.test(line) &&
      !/^\d{3}[-.\s]\d{3}[-.\s]\d{4}$/.test(line)
    ) {
      pendingItemName = line.replace(/^\d{6,}\s+/, '').trim();
    }
  }

  const discrepancy = validateReceiptTotals({
    items,
    discounts,
    subtotal,
    tax,
    total,
  });

  const fingerprint = computeReceiptFingerprint({
    storeName,
    transactionDate,
    total,
    items,
  });

  return {
    storeName,
    storeAddress,
    transactionDate,
    currency,
    items,
    discounts,
    subtotal,
    tax,
    total,
    discrepancy,
    fingerprint,
    redactedLineCount,
  };
}

// ── 7. Image quality validation ─────────────────────────────────────────

export function validateReceiptImageQuality(meta: {
  width?: number;
  height?: number;
  fileSizeBytes?: number;
}): ReceiptImageQuality {
  const warnings: string[] = [];

  if (meta.width !== undefined && meta.height !== undefined) {
    const minSide = Math.min(meta.width, meta.height);
    if (minSide < 480) {
      warnings.push(
        `Low resolution (${meta.width}×${meta.height}). Hold the camera closer or use a sharper photo for accurate text recognition.`,
      );
    }
    const aspect = Math.max(meta.width, meta.height) / Math.max(1, minSide);
    if (aspect > 8) {
      warnings.push(
        'Image is very narrow — consider cropping into shorter sections or capturing multiple photos.',
      );
    }
  }

  if (meta.fileSizeBytes !== undefined && meta.fileSizeBytes < 15_000) {
    warnings.push(
      'Image file size is very small and may be heavily compressed or blurry.',
    );
  }

  return {
    valid: warnings.length === 0,
    warnings,
  };
}
