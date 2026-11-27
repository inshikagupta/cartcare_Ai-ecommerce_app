const { rupeesToPaise, paiseToRupees, formatINR, REFUND_AUTO_APPROVAL_LIMIT_PAISE } = require('../../src/utils/money');

describe('money utils', () => {
  it('converts rupees to integer paise without float errors', () => {
    expect(rupeesToPaise(1499)).toBe(149900);
    expect(rupeesToPaise(0.1 + 0.2)).toBe(30); // 0.30000000000000004 → 30
    expect(rupeesToPaise('42999.99')).toBe(4299999);
  });

  it('rejects non-numeric amounts', () => {
    expect(() => rupeesToPaise('abc')).toThrow(TypeError);
  });

  it('converts paise back to rupees', () => {
    expect(paiseToRupees(649900)).toBe(6499);
  });

  it('formats paise as Indian rupees', () => {
    expect(formatINR(4299900)).toBe('₹42,999.00');
  });

  it('sets the auto-approval limit at exactly ₹5,000', () => {
    expect(REFUND_AUTO_APPROVAL_LIMIT_PAISE).toBe(rupeesToPaise(5000));
  });
});
