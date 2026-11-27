const crypto = require('crypto');

/**
 * Splits the policy Markdown into retrievable chunks.
 *
 * Strategy: one chunk per "## " section (sections are small, self-contained
 * rules — splitting mid-section would separate a rule from its heading).
 * A section longer than MAX_CHUNK_CHARS is split on bullet boundaries.
 * Each section declares its category with <!-- category: x --> so retrieval
 * can FILTER by category exactly, instead of hoping similarity finds it.
 */
const MAX_CHUNK_CHARS = 1200;
const CATEGORY_TAG = /<!--\s*category:\s*([a-z_]+)\s*-->/;

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

function parseSections(markdown) {
  const sections = [];
  let current = null;
  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      current = { title: line.slice(3).trim(), category: null, lines: [] };
      sections.push(current);
    } else if (current) {
      const tag = line.match(CATEGORY_TAG);
      if (tag) current.category = tag[1];
      else current.lines.push(line);
    }
    // Text before the first "## " (title, maintainer notes) is not indexed.
  }
  return sections;
}

/** Splits long text on line boundaries into pieces of at most maxChars. */
function splitLongText(text, maxChars) {
  if (text.length <= maxChars) return [text];
  const pieces = [];
  let buffer = '';
  for (const line of text.split('\n')) {
    if (buffer && buffer.length + line.length + 1 > maxChars) {
      pieces.push(buffer.trim());
      buffer = '';
    }
    buffer += `${line}\n`;
  }
  if (buffer.trim()) pieces.push(buffer.trim());
  return pieces;
}

/**
 * @returns {Array<{ chunkIndex, sectionTitle, category: string|null, content, contentHash }>}
 *          category null = general rules that apply to every order
 */
function chunkPolicyDocument(markdown, { maxChars = MAX_CHUNK_CHARS } = {}) {
  const chunks = [];
  for (const section of parseSections(markdown)) {
    const body = section.lines.join('\n').trim();
    if (!body) continue;
    const category = !section.category || section.category === 'general' ? null : section.category;
    for (const content of splitLongText(body, maxChars)) {
      chunks.push({
        chunkIndex: chunks.length,
        sectionTitle: section.title,
        category,
        content,
        contentHash: sha256(`${section.title}\n${category || 'general'}\n${content}`),
      });
    }
  }
  return chunks;
}

/**
 * Reads the machine-checkable facts from each category section:
 *   "- Returnable: Yes|No"  and  "- Return window: N days from delivery."
 * @returns {Map<string, { returnable: boolean|null, returnWindowDays: number|null }>}
 */
function parsePolicyFacts(markdown) {
  const facts = new Map();
  for (const section of parseSections(markdown)) {
    if (!section.category || section.category === 'general') continue;
    const text = section.lines.join('\n');
    const returnable = text.match(/^-\s*Returnable:\s*(Yes|No)\b/im);
    const window = text.match(/^-\s*Return window:\s*(\d+)\s*days?\b/im);
    facts.set(section.category, {
      returnable: returnable ? returnable[1].toLowerCase() === 'yes' : null,
      returnWindowDays: window ? Number(window[1]) : null,
    });
  }
  return facts;
}

module.exports = { chunkPolicyDocument, parsePolicyFacts, MAX_CHUNK_CHARS };
