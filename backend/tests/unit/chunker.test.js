const fs = require('fs');
const { chunkPolicyDocument, parsePolicyFacts } = require('../../src/rag/chunker');
const { DEFAULT_POLICY_FILE } = require('../../src/rag/ingest');

const doc = `# Title
Intro text is not indexed.

## General rule
<!-- category: general -->
- Applies to everyone.

## Gadgets
<!-- category: electronics -->
- Returnable: Yes
- Return window: 7 days from delivery.
`;

describe('chunkPolicyDocument', () => {
  it('creates one chunk per section with category metadata (general → null)', () => {
    const chunks = chunkPolicyDocument(doc);
    expect(chunks.map(({ chunkIndex, sectionTitle, category }) => ({ chunkIndex, sectionTitle, category }))).toEqual([
      { chunkIndex: 0, sectionTitle: 'General rule', category: null },
      { chunkIndex: 1, sectionTitle: 'Gadgets', category: 'electronics' },
    ]);
    expect(chunks[1].content).toBe('- Returnable: Yes\n- Return window: 7 days from delivery.');
    expect(JSON.stringify(chunks)).not.toContain('Intro text');
  });

  it('produces stable hashes (re-ingesting unchanged text does not re-embed)', () => {
    expect(chunkPolicyDocument(doc)[0].contentHash).toBe(chunkPolicyDocument(doc)[0].contentHash);
    expect(chunkPolicyDocument(doc.replace('everyone', 'all'))[0].contentHash).not.toBe(chunkPolicyDocument(doc)[0].contentHash);
  });

  it('splits an over-long section on line boundaries', () => {
    const long = `## Long\n${Array.from({ length: 40 }, (_, i) => `- Rule number ${i} with some explanatory words.`).join('\n')}`;
    const chunks = chunkPolicyDocument(long, { maxChars: 400 });
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.content.length <= 400 && c.sectionTitle === 'Long')).toBe(true);
  });

  it('chunks the real policy document into tagged sections', () => {
    const chunks = chunkPolicyDocument(fs.readFileSync(DEFAULT_POLICY_FILE, 'utf8'));
    const categories = new Set(chunks.map((c) => c.category));
    expect(categories).toEqual(new Set([null, 'electronics', 'apparel', 'home', 'books', 'beauty', 'groceries']));
  });
});

describe('parsePolicyFacts', () => {
  it('reads Returnable and Return window per category', () => {
    expect(parsePolicyFacts(doc).get('electronics')).toEqual({ returnable: true, returnWindowDays: 7 });
  });
});
