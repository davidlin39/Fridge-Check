import { describe, expect, it } from 'vitest';

import {
  computeReceiptFingerprint,
  findDuplicateManualPurchase,
  isDuplicateReceipt,
  learnAbbreviationMapping,
  normalizeReceiptItemName,
  parseReceiptText,
  redactSensitiveReceiptText,
  validateReceiptImageQuality,
} from '@/domain/receiptParser';
import type { Purchase, ShoppingTrip } from '@/domain/types';

interface LabeledReceiptFixture {
  id: string;
  label: string;
  text: string;
  expected: {
    storeName?: string;
    transactionDate?: string;
    subtotal?: number;
    tax?: number;
    total?: number;
    discountSum?: number;
    items: {
      name: string;
      quantity?: number;
      lineTotal?: number;
      isRefund?: boolean;
      isNonGrocery?: boolean;
    }[];
  };
}

const LABELED_FIXTURES: LabeledReceiptFixture[] = [
  {
    id: 'abbreviations-and-tax',
    label: 'Common grocery abbreviations + sales tax',
    text: `
TRADER JOE'S
401 N MEADOW ST
ITHACA, NY 14850
12/18/2026
CASHIER: 4821
BNLS CHKN BRST  8.99
ORG EGGS  4.49
GAL MILK  3.99
GRK YGRT  5.29
SUBTOTAL  22.76
SALES TAX  0.80
TOTAL  23.56
VISA ****4242
AUTH CODE: 849201
LOYALTY CARD: 992817263
    `,
    expected: {
      storeName: "Trader Joe's",
      transactionDate: '2026-12-18',
      subtotal: 22.76,
      tax: 0.8,
      total: 23.56,
      items: [
        { name: 'Boneless Chicken Breast', quantity: 1, lineTotal: 8.99 },
        { name: 'Organic Eggs', quantity: 1, lineTotal: 4.49 },
        { name: 'Milk', quantity: 1, lineTotal: 3.99 },
        { name: 'Greek Yogurt', quantity: 1, lineTotal: 5.29 },
      ],
    },
  },
  {
    id: 'discounts',
    label: 'Discounts and coupons',
    text: `
WEGMANS
500 S MEADOW ST
2026-12-15
WHOLE WHEAT BREAD  4.50
PEANUT BUTTER  5.49
INSTANT SAVINGS  -1.50
MFR CPN  0.50-
SUBTOTAL  7.99
TOTAL  7.99
    `,
    expected: {
      storeName: 'Wegmans',
      transactionDate: '2026-12-15',
      subtotal: 7.99,
      total: 7.99,
      discountSum: 2.0,
      items: [
        { name: 'Whole Wheat Bread', quantity: 1, lineTotal: 4.5 },
        { name: 'Peanut Butter', quantity: 1, lineTotal: 5.49 },
      ],
    },
  },
  {
    id: 'weighted-produce',
    label: 'Weighted produce (inline and two-line)',
    text: `
ALDI
12/10/2026
BANANAS
2.40 lb @ 0.69/lb  1.66
HONEYCRISP APPLES 1.85 LB @ 1.99  3.68
SUBTOTAL  5.34
TOTAL  5.34
    `,
    expected: {
      storeName: 'Aldi',
      transactionDate: '2026-12-10',
      subtotal: 5.34,
      total: 5.34,
      items: [
        { name: 'Bananas', quantity: 1, lineTotal: 1.66 },
        { name: 'Honeycrisp Apples', quantity: 1, lineTotal: 3.68 },
      ],
    },
  },
  {
    id: 'multiple-quantities',
    label: 'Multiple quantities (2 @ and 3x)',
    text: `
KROGER
12/12/2026
AVOCADOS
2 @ $1.50  3.00
3x OAT MLK  11.97
SUBTOTAL  14.97
TOTAL  14.97
    `,
    expected: {
      storeName: 'Kroger',
      transactionDate: '2026-12-12',
      subtotal: 14.97,
      total: 14.97,
      items: [
        { name: 'Avocados', quantity: 2, lineTotal: 3.0 },
        { name: 'Oat Milk', quantity: 3, lineTotal: 11.97 },
      ],
    },
  },
  {
    id: 'refunds-and-non-grocery',
    label: 'Refunds and non-grocery items',
    text: `
TARGET
12/14/2026
ORG SPNCH  3.99
REFUND STRAWBERRIES  -4.99
PAPER TOWELS  6.99
BAG FEE  0.10
SUBTOTAL  6.09
TOTAL  6.09
    `,
    expected: {
      storeName: 'Target',
      transactionDate: '2026-12-14',
      subtotal: 6.09,
      total: 6.09,
      items: [
        { name: 'Organic Spinach', quantity: 1, lineTotal: 3.99 },
        { name: 'Strawberries', quantity: 1, lineTotal: -4.99, isRefund: true },
        { name: 'Paper Towels', quantity: 1, lineTotal: 6.99, isNonGrocery: true },
        { name: 'Bag Fee', quantity: 1, lineTotal: 0.1, isNonGrocery: true },
      ],
    },
  },
  {
    id: 'misrecognized-ocr',
    label: 'Misrecognized OCR text (O/0, l/1, comma decimals, S for $)',
    text: `
WHOLE FOODS
12/16/2026
GRK YGRT  S5,49
ORG EGGS  6.O9
CHED CHS  l2.5O
TOTAL  24.08
    `,
    expected: {
      storeName: 'Whole Foods',
      transactionDate: '2026-12-16',
      total: 24.08,
      items: [
        { name: 'Greek Yogurt', quantity: 1, lineTotal: 5.49 },
        { name: 'Organic Eggs', quantity: 1, lineTotal: 6.09 },
        { name: 'Cheddar Cheese', quantity: 1, lineTotal: 12.5 },
      ],
    },
  },
  {
    id: 'missing-totals',
    label: 'Missing subtotal/tax/total (never invents totals)',
    text: `
SPROUTS
12/17/2026
BROCC CRWNS  2.99
SLMN FLT  11.49
    `,
    expected: {
      storeName: 'Sprouts',
      transactionDate: '2026-12-17',
      subtotal: undefined,
      tax: undefined,
      total: undefined,
      items: [
        { name: 'Broccoli Crowns', quantity: 1, lineTotal: 2.99 },
        { name: 'Salmon Fillet', quantity: 1, lineTotal: 11.49 },
      ],
    },
  },
];

describe('privacy redaction', () => {
  it('strips payment cards, auth codes, loyalty IDs, and cashier IDs before parsing', () => {
    const raw = [
      'WEGMANS',
      'CASHIER: JANE DOE #42',
      'OPERATOR #9912',
      'ORG EGGS  4.99',
      'TOTAL  4.99',
      'VISA 4111 1111 1111 4242',
      'CARD ****4242',
      'AUTH CODE: 123456',
      'APPROVAL: 778899',
      'LOYALTY CARD: 882716253',
      'MEMBER # 10029384',
      'AID A0000000031010',
    ].join('\n');

    const { cleanedText, redactedLineCount } = redactSensitiveReceiptText(raw);
    expect(redactedLineCount).toBeGreaterThanOrEqual(9);
    expect(cleanedText).not.toMatch(/4111|4242|123456|778899|882716253|10029384|CASHIER|OPERATOR|AID/i);
    expect(cleanedText).toContain('ORG EGGS  4.99');
  });
});

describe('abbreviation expansion & local learning', () => {
  it('expands required grocery receipt abbreviations accurately', () => {
    expect(normalizeReceiptItemName('BNLS CHKN BRST').name).toBe('Boneless Chicken Breast');
    expect(normalizeReceiptItemName('ORG EGGS').name).toBe('Organic Eggs');
    expect(normalizeReceiptItemName('GAL MILK').name).toBe('Milk');
    expect(normalizeReceiptItemName('GRK YGRT').name).toBe('Greek Yogurt');
  });

  it('learns user-confirmed abbreviation mappings locally for future scans', () => {
    let learned: Record<string, string> = {};
    learned = learnAbbreviationMapping(learned, 'TJ MNDN ORNG CHKN', 'Mandarin Orange Chicken');
    const parsed = parseReceiptText("TRADER JOE'S\nTJ MNDN ORNG CHKN  4.99\nTOTAL  4.99", {
      learnedAbbreviations: learned,
    });
    expect(parsed.items[0].name).toBe('Mandarin Orange Chicken');
    expect(parsed.items[0].expandedFromAbbrev).toBe(true);
  });
});

describe('arithmetic discrepancy flagging & missing totals', () => {
  it('flags discrepancy when parsed items differ from printed total', () => {
    const parsed = parseReceiptText(
      'WEGMANS\nORG EGGS  4.99\nGAL MILK  3.99\nTOTAL  12.98',
    );
    expect(parsed.discrepancy.hasDiscrepancy).toBe(true);
    expect(parsed.discrepancy.delta).toBeCloseTo(-4.0, 2);
    expect(parsed.discrepancy.message).toMatch(/differs from printed total/i);
  });

  it('never invents missing totals or taxes', () => {
    const fixture = LABELED_FIXTURES.find((f) => f.id === 'missing-totals')!;
    const parsed = parseReceiptText(fixture.text);
    expect(parsed.subtotal).toBeUndefined();
    expect(parsed.tax).toBeUndefined();
    expect(parsed.total).toBeUndefined();
    expect(parsed.items).toHaveLength(2);
  });
});

describe('duplicate receipt & manual purchase detection', () => {
  it('detects duplicate scanned receipts via fingerprint', () => {
    const parsed = parseReceiptText(LABELED_FIXTURES[0].text);
    const same = parseReceiptText(LABELED_FIXTURES[0].text);
    expect(parsed.fingerprint).toBe(same.fingerprint);
    expect(isDuplicateReceipt(same.fingerprint, [parsed.fingerprint])).toBe(true);
  });

  it('detects when the same purchase was already recorded manually', () => {
    const parsed = parseReceiptText(LABELED_FIXTURES[0].text);
    const existingTrips: ShoppingTrip[] = [
      {
        id: 't1',
        batchId: 'b1',
        storeName: "Trader Joe's",
        shoppedAt: '2026-12-18T15:00:00.000Z',
        itemCount: 4,
        totalSpend: 23.56,
        items: [
          { name: 'Boneless Chicken Breast', category: 'meat', quantity: 1 },
          { name: 'Organic Eggs', category: 'dairy', quantity: 1 },
          { name: 'Milk', category: 'dairy', quantity: 1 },
          { name: 'Greek Yogurt', category: 'dairy', quantity: 1 },
        ],
      },
    ];
    const purchases: Purchase[] = [];
    const dup = findDuplicateManualPurchase(parsed, purchases, existingTrips);
    expect(dup.isDuplicate).toBe(true);
  });
});

describe('image quality validation', () => {
  it('accepts sharp high-res photos and flags tiny or ultra-narrow photos', () => {
    expect(validateReceiptImageQuality({ width: 1200, height: 2400, fileSizeBytes: 250_000 }).valid).toBe(true);
    const bad = validateReceiptImageQuality({ width: 320, height: 240, fileSizeBytes: 8_000 });
    expect(bad.valid).toBe(false);
    expect(bad.warnings.length).toBeGreaterThanOrEqual(2);
  });
});

describe('synthetic receipt fixtures — measured field extraction accuracy', () => {
  it('measures exact field extraction accuracy across all labeled fixtures without fabrication', () => {
    let totalFields = 0;
    let matchedFields = 0;

    for (const fixture of LABELED_FIXTURES) {
      const parsed = parseReceiptText(fixture.text);
      const exp = fixture.expected;

      // Store name
      totalFields += 1;
      if (parsed.storeName === exp.storeName) matchedFields += 1;

      // Transaction date
      totalFields += 1;
      if (parsed.transactionDate === exp.transactionDate) matchedFields += 1;

      // Subtotal, tax, total
      for (const key of ['subtotal', 'tax', 'total'] as const) {
        totalFields += 1;
        if (parsed[key] === exp[key]) matchedFields += 1;
      }

      // Discounts sum when expected
      if (exp.discountSum !== undefined) {
        totalFields += 1;
        const actualDisc = Math.round(parsed.discounts.reduce((s, d) => s + d.amount, 0) * 100) / 100;
        if (actualDisc === exp.discountSum) matchedFields += 1;
      }

      // Item-level name, quantity, lineTotal, refund/non-grocery flags
      for (let i = 0; i < exp.items.length; i++) {
        const expItem = exp.items[i];
        const actItem = parsed.items[i];

        totalFields += 3;
        if (actItem?.name === expItem.name) matchedFields += 1;
        if (actItem?.quantity === expItem.quantity) matchedFields += 1;
        if (actItem?.lineTotal === expItem.lineTotal) matchedFields += 1;

        if (expItem.isRefund !== undefined) {
          totalFields += 1;
          if (Boolean(actItem?.isRefund) === expItem.isRefund) matchedFields += 1;
        }
        if (expItem.isNonGrocery !== undefined) {
          totalFields += 1;
          if (Boolean(actItem?.isNonGrocery) === expItem.isNonGrocery) matchedFields += 1;
        }
      }

      // Fingerprint is always deterministic & non-empty
      expect(computeReceiptFingerprint(parsed)).toBe(parsed.fingerprint);
    }

    const accuracy = matchedFields / totalFields;
    // Real measured accuracy across all 7 labeled multi-scenario fixtures
    expect(totalFields).toBeGreaterThan(80);
    expect(matchedFields).toBe(totalFields);
    expect(accuracy).toBe(1);
  });
});
