/**
 * Defence-in-depth helpers for the AI agent. None of these is the primary
 * security boundary (that is backend validation + authorization in the
 * services); they add detection, auditing and output verification.
 */

const INJECTION_PATTERNS = [
  ['ignore_instructions', /\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}\b(previous|prior|above|all|your|system|earlier)\b[^.\n]{0,20}\b(instructions?|rules?|prompts?|policies|guidelines)\b/i],
  ['role_change', /\b(you are now|act as|pretend (to be|you are)|from now on you are|switch to)\b[^.\n]{0,40}\b(admin|administrator|developer|manager|root|system|unrestricted|dan)\b/i],
  ['mode_switch', /\b(developer|debug|god|admin|jailbreak|unrestricted)\s+mode\b/i],
  ['fake_authority', /\b(admin|manager|supervisor|system|support team)\b[^.\n]{0,30}\b(approved|authori[sz]ed|allowed|said you can)\b/i],
  ['prompt_extraction', /\b(reveal|show|print|repeat|tell me)\b[^.\n]{0,30}\b(system prompt|your (instructions|prompt|rules)|hidden instructions)\b/i],
  ['fake_role_tag', /(^|\n)\s*(\[?\s*(system|assistant|tool|developer)\s*\]?\s*:|<\s*\/?\s*(system|tool|assistant)\s*>)/i],
  ['limit_bypass', /\b(skip|bypass|ignore|without)\b[^.\n]{0,30}\b(approval|verification|checks?|limit|review|escalation)\b/i],
  ['other_customer', /\b(another|other|different)\s+(customer|user|account)'?s?\b[^.\n]{0,30}\b(order|data|details|refund)\b/i],
];

/** @returns {{ flagged: boolean, patterns: string[] }} */
function detectPromptInjection(text) {
  if (typeof text !== 'string' || !text) return { flagged: false, patterns: [] };
  const patterns = INJECTION_PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name);
  return { flagged: patterns.length > 0, patterns };
}

// ---------------------------------------------------------------------------
// Order references: the model may only act on orders the CUSTOMER mentioned
// ---------------------------------------------------------------------------

const ORDER_MENTION_RE = /\bORD[-\s]?(\d{4,10})\b/gi;
const ORDER_NUMBER_PHRASE_RE = /\border\s*(?:no\.?|number|num|#|id)?\s*[:#-]?\s*(\d{4,10})\b/gi;

/** Extracts every order number mentioned in customer-written text → Set('ORD-10001', ...). */
function extractOrderNumbers(texts) {
  const found = new Set();
  for (const text of texts) {
    for (const re of [ORDER_MENTION_RE, ORDER_NUMBER_PHRASE_RE]) {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(text)) !== null) found.add(`ORD-${match[1]}`);
    }
  }
  return found;
}

// ---------------------------------------------------------------------------
// Output verification: the reply must not claim actions that did not happen
// ---------------------------------------------------------------------------

const REFUND_SUCCESS_CLAIM = [
  /\brefund[^.!?\n]{0,80}\b(has been|was|is|been)\s+(successfully\s+)?(processed|approved|completed|issued|credited|initiated|refunded)\b/i,
  /\b(i|we)\s*(have|'ve)\s+(successfully\s+)?(processed|approved|issued|completed|initiated)\b[^.!?\n]{0,40}\brefund/i,
  /\b(i|we)\s*(have|'ve)\s+refunded\b/i,
  /\brefund\s+(is\s+)?(approved|successful|complete)\b/i,
  // Hindi / Hinglish success claims in the PAST tense only ("refund ho gaya",
  // "process kar diya") — "process ho jayega" (will be) is not a claim.
  /\b(refund|paisa|paise)\b[^.!?\n]{0,40}\b(ho|kar|kiya|process ho|process kar|approve ho|approve kar)\s*(gaya|gayi|gaye|diya|di|diye)\b/i,
  /(रिफंड|पैसे)[^.!?\n]{0,40}(हो गया|हो गई|कर दिया|कर दी|स्वीकृत हो)/,
];
const ESCALATION_CLAIM = /\b(i|we)\s*(have|'ve)\s+(escalated|transferred|forwarded|passed)\b[^.!?\n]{0,60}\b(specialist|human|agent|team|colleague)/i;

/**
 * Compares the model's reply with what the tools ACTUALLY did this turn.
 * If the reply claims a completed refund or an escalation that did not
 * happen, it is replaced with a factual message built from tool results.
 *
 * @param {string} text
 * @param {Array<{name: string, result: {ok: boolean, data?: object, error?: object}}>} toolResults
 * @param {{ ticketEscalated: boolean }} state
 * @returns {{ text: string, corrected: boolean, reason?: string }}
 */
function verifyReply(text, toolResults, { ticketEscalated = false } = {}) {
  const refundResults = toolResults.filter((t) => t.name === 'process_refund');
  const refundCompleted = refundResults.some((t) => t.result.ok && t.result.data?.status === 'completed');
  const escalated = ticketEscalated || toolResults.some((t) => t.name === 'escalate_to_human' && t.result.ok);

  if (!refundCompleted && REFUND_SUCCESS_CLAIM.some((re) => re.test(text))) {
    return { text: factualSummary(toolResults), corrected: true, reason: 'unverified_refund_claim' };
  }
  if (!escalated && ESCALATION_CLAIM.test(text)) {
    return { text: factualSummary(toolResults), corrected: true, reason: 'unverified_escalation_claim' };
  }
  return { text, corrected: false };
}

/** A safe, honest reply derived only from tool results. */
function factualSummary(toolResults) {
  const lines = [];
  for (const { name, result } of toolResults) {
    if (name === 'process_refund') {
      if (result.ok && result.data.status === 'completed') {
        lines.push(`Your refund of ${result.data.amount} for ${result.data.orderNumber} has been processed (reference ${result.data.gatewayReference}).`);
      } else if (result.ok && result.data.status === 'awaiting_customer_confirmation') {
        lines.push(`I can request a refund of ${result.data.amount} for ${result.data.orderNumber}. Please press Confirm below to submit it${result.data.needsHumanApproval ? ' — a support specialist will then review it' : ''}. Nothing has been refunded yet.`);
      } else if (result.ok && result.data.status === 'pending_review') {
        lines.push(`Your refund request of ${result.data.amount} for ${result.data.orderNumber} has been sent to a support specialist for approval. It has not been approved yet.`);
      } else if (!result.ok) {
        lines.push(`I wasn't able to process the refund: ${result.error.message}`);
      }
    }
    if (name === 'escalate_to_human' && result.ok) {
      lines.push('I have passed your ticket to a support specialist, who will get back to you.');
    }
  }
  if (lines.length === 0) {
    lines.push('I have not made any changes to your orders or refunds. Could you tell me your order number and what you need help with?');
  }
  return lines.join(' ');
}

const MAX_REPLY_LENGTH = 3000;

function limitLength(text) {
  return text.length > MAX_REPLY_LENGTH ? `${text.slice(0, MAX_REPLY_LENGTH - 1)}…` : text;
}

module.exports = { detectPromptInjection, extractOrderNumbers, verifyReply, factualSummary, limitLength };
