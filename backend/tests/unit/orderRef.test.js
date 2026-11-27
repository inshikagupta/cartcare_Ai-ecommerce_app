const { parseOrderRef } = require('../../src/utils/orderRef');

describe('parseOrderRef', () => {
  it.each([
    ['ORD-10001', { type: 'number', value: 'ORD-10001' }],
    ['ord-10001', { type: 'number', value: 'ORD-10001' }],
    ['  10001 ', { type: 'number', value: 'ORD-10001' }],
    ['3F2504E0-4F89-11D3-9A0C-0305E82C3301', { type: 'id', value: '3f2504e0-4f89-11d3-9a0c-0305e82c3301' }],
  ])('%s → %o', (input, expected) => {
    expect(parseOrderRef(input)).toEqual(expected);
  });

  it.each(['', 'ORD-', 'ORD-12', "ORD-10001' OR '1'='1", 'abc', '123', null, 42])('rejects %p', (input) => {
    expect(parseOrderRef(input)).toBeNull();
  });
});
