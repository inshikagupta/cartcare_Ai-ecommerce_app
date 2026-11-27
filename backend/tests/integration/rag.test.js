const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const createApp = require('../../src/app');
const { query, closePool } = require('../../src/db/pool');
const embeddings = require('../../src/rag/embeddings');
const { ingestPolicyDocument, DEFAULT_POLICY_FILE } = require('../../src/rag/ingest');
const { retrievePolicyPassages } = require('../../src/rag/retriever');
const { parsePolicyFacts } = require('../../src/rag/chunker');
const policyRepository = require('../../src/repositories/policy.repository');
const { truncateAll } = require('../helpers/db');
const { createUser, loginAs } = require('../helpers/auth');
const { ScriptedProvider, call, say } = require('../helpers/scriptedProvider');

const silent = { info: () => {}, warn: () => {} };
const llm = new ScriptedProvider();
const app = createApp({ llmProvider: llm });

beforeAll(async () => {
  await truncateAll();
  await query('DELETE FROM policy_chunks');
  await ingestPolicyDocument({ log: silent });
});

afterAll(async () => {
  await closePool();
});

describe('Policy document ↔ enforced rules consistency', () => {
  it('every category in refund_policies has a matching section with the SAME window and returnability', async () => {
    const facts = parsePolicyFacts(fs.readFileSync(DEFAULT_POLICY_FILE, 'utf8'));
    const policies = await policyRepository.findAll();

    expect([...facts.keys()].sort()).toEqual(policies.map((p) => p.category).sort());
    for (const p of policies) {
      expect({ category: p.category, ...facts.get(p.category) }).toEqual({
        category: p.category, returnable: p.isReturnable, returnWindowDays: p.returnWindowDays,
      });
    }
  });

  it('ingestion REFUSES a document that contradicts the database', async () => {
    const tampered = fs.readFileSync(DEFAULT_POLICY_FILE, 'utf8').replace('Return window: 7 days', 'Return window: 60 days');
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'policy-')), 'return-policy.md');
    fs.writeFileSync(file, tampered);

    await expect(ingestPolicyDocument({ filePath: file, log: silent })).rejects.toMatchObject({ code: 'POLICY_MISMATCH' });
    await expect(ingestPolicyDocument({ filePath: file, log: silent })).rejects.toThrow(/electronics: Return window is 60 days, database says 7/);
  });
});

describe('Keyword retrieval (no API key)', () => {
  it('always includes the asked category section (exact metadata filter)', async () => {
    const { mode, passages } = await retrievePolicyPassages({ category: 'electronics' });
    expect(mode).toBe('keyword');
    expect(passages[0]).toMatchObject({ section: 'Electronics', category: 'electronics' });
    expect(passages[0].text).toMatch(/Return window: 7 days from delivery/);
    expect(passages.filter((p) => p.category === 'electronics')).toHaveLength(1);
    expect(passages.slice(1).every((p) => p.category === 'general')).toBe(true);
  });

  it.each([
    ['How long until the money reaches my bank account?', 'How refunds are paid'],
    ['Why does my refund above 5000 need approval from a specialist?', 'Approval of refunds'],
    ['Can I get a partial refund of my order amount?', 'Refund amounts'],
  ])('ranks the most relevant general passage first: "%s"', async (question, expectedSection) => {
    const { passages } = await retrievePolicyPassages({ category: 'general', question });
    expect(passages[0].section).toBe(expectedSection);
  });
});

describe('Vector retrieval (pgvector) with deterministic fake embeddings', () => {
  // Topic-based fake embedding: same topic → same direction. No network.
  const TOPICS = [/bank|paid|payment method|reference/i, /approv|specialist|review/i, /partial|amount|balance/i, /eligib|deliver|window/i];
  const fakeEmbed = (text) => {
    const v = new Array(embeddings.DIMENSIONS).fill(0);
    TOPICS.forEach((re, i) => { if (re.test(text)) v[i] = 1; });
    v[10] = 0.01;
    return v;
  };

  beforeEach(() => {
    jest.spyOn(embeddings, 'isEnabled').mockReturnValue(true);
    jest.spyOn(embeddings, 'embedTexts').mockImplementation(async (texts) => texts.map(fakeEmbed));
  });

  it('ingestion stores embeddings and does NOT re-embed unchanged chunks', async () => {
    await query('UPDATE policy_chunks SET embedding = NULL');
    const first = await ingestPolicyDocument({ log: silent });
    expect(first.embedded).toBe(first.chunks);
    expect(first.newlyEmbedded).toBe(first.chunks);

    embeddings.embedTexts.mockClear();
    const second = await ingestPolicyDocument({ log: silent });
    expect(second.newlyEmbedded).toBe(0);
    expect(embeddings.embedTexts).not.toHaveBeenCalled();
  });

  it('uses cosine similarity on the question to rank general passages', async () => {
    const { mode, passages } = await retrievePolicyPassages({ category: 'apparel', question: 'when will the refund reach my bank?' });
    expect(mode).toBe('vector');
    expect(passages[0].section).toBe('Apparel & Footwear'); // category passage first, always
    expect(passages[1].section).toBe('How refunds are paid');
    expect(embeddings.embedTexts).toHaveBeenLastCalledWith(['when will the refund reach my bank?'], { taskType: 'RETRIEVAL_QUERY' });
  });

  it('falls back to keyword search if the embedding API fails', async () => {
    embeddings.embedTexts.mockRejectedValue(new Error('quota exceeded'));
    const { mode, passages } = await retrievePolicyPassages({ category: 'books', question: 'refund amount' });
    expect(mode).toBe('keyword');
    expect(passages[0].section).toBe('Books');
  });
});

describe('Policy API', () => {
  it('GET /api/policies is public and returns the inspectable source document + rules', async () => {
    const res = await request(app).get('/api/policies');
    expect(res.status).toBe(200);
    expect(res.body.source).toBe('policies/return-policy.md');
    expect(res.body.document).toMatch(/^# CartCare Return & Refund Policy/);
    expect(res.body.rules).toHaveLength(6);
    expect(res.body.index.chunks).toBeGreaterThan(5);
  });

  it('GET /api/policies/search requires login and shows exactly what the AI receives', async () => {
    expect((await request(app).get('/api/policies/search?category=books')).status).toBe(401);

    const session = await loginAs(app, await createUser());
    const res = await session.get('/api/policies/search?category=books&q=condition');
    expect(res.body).toMatchObject({ category: 'books', retrievalMode: 'keyword', rules: [expect.objectContaining({ returnWindowDays: 10 })] });
    expect(res.body.passages[0].section).toBe('Books');

    expect((await session.get('/api/policies/search?category=cars')).status).toBe(400);
  });
});

describe('AI tool search_return_policy returns retrieved passages', () => {
  it('passes the question through and gives the model rules + passages + source', async () => {
    const session = await loginAs(app, await createUser());
    llm.script(call('search_return_policy', { category: 'beauty', question: 'my serum arrived broken' }), say('ok'));
    await session.post('/api/chat').send({ message: 'My face serum arrived broken, can I return it?' });

    const { response } = llm.functionResponses(1)[0];
    expect(response.ok).toBe(true);
    expect(response.data.rules[0]).toMatchObject({ category: 'beauty', returnable: false });
    expect(response.data.passages[0]).toMatchObject({ section: 'Beauty & Personal Care' });
    expect(response.data.passages[0].text).toMatch(/support specialist will review the case/);
    expect(response.data.source).toBe('policies/return-policy.md');
  });
});
