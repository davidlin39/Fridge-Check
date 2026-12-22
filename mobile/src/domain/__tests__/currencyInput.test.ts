import { describe, expect, it } from 'vitest';

import { centsToDollars, formatCentsInput, parseCentsInput } from '../currencyInput';

describe('currencyInput', () => {
  it('fills dollars and cents from right to left as digits are typed', () => {
    let cents = parseCentsInput('4');
    expect(formatCentsInput(cents)).toBe('0.04');

    cents = parseCentsInput(`${formatCentsInput(cents)}8`);
    expect(formatCentsInput(cents)).toBe('0.48');

    cents = parseCentsInput(`${formatCentsInput(cents)}5`);
    expect(formatCentsInput(cents)).toBe('4.85');

    cents = parseCentsInput(`${formatCentsInput(cents)}0`);
    expect(formatCentsInput(cents)).toBe('48.50');
    expect(centsToDollars(cents)).toBe(48.5);
  });

  it('shifts back down on backspace and clears to empty at zero', () => {
    let text = '48.50';
    let cents = parseCentsInput(text.slice(0, -1));
    expect(formatCentsInput(cents)).toBe('4.85');

    text = formatCentsInput(cents);
    cents = parseCentsInput(text.slice(0, -1));
    expect(formatCentsInput(cents)).toBe('0.48');

    text = formatCentsInput(cents);
    cents = parseCentsInput(text.slice(0, -1));
    expect(formatCentsInput(cents)).toBe('0.04');

    text = formatCentsInput(cents);
    cents = parseCentsInput(text.slice(0, -1));
    expect(cents).toBeNull();
    expect(formatCentsInput(cents)).toBe('');
    expect(centsToDollars(cents)).toBeUndefined();
  });

  it('ignores non-digits and leading zeros and clamps to max digits', () => {
    expect(parseCentsInput('')).toBeNull();
    expect(parseCentsInput('0')).toBeNull();
    expect(parseCentsInput('0.00')).toBeNull();
    expect(formatCentsInput(parseCentsInput('$48.50'))).toBe('48.50');
    expect(formatCentsInput(parseCentsInput('1234567890'))).toBe('123456.78');
  });
});
