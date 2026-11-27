import { notifyUnauthorized } from './client';

/**
 * Streaming chat over Server-Sent Events (POST + fetch, because EventSource
 * cannot POST and Axios cannot stream in the browser).
 *
 *   event: status → onStatus("Checking your order…")   (live progress)
 *   event: done   → resolves with { handledBy, aiAvailable, ticket }
 *   event: error  → rejects
 *
 * Errors are shaped like Axios errors ({ response: { status, data } } or
 * { request }) so getErrorMessage() works unchanged.
 */
function httpError(status, data) {
  const err = new Error(data?.error?.message || `Request failed (${status})`);
  err.response = { status, data };
  return err;
}

async function streamPost(path, body, { onStatus } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(body),
    });
  } catch {
    const err = new Error('Network error');
    err.request = {};
    throw err;
  }

  // Errors before the stream opens (validation, auth, rate limit) are JSON.
  if (!res.ok || !res.headers.get('content-type')?.includes('text/event-stream')) {
    const data = await res.json().catch(() => null);
    if (res.status === 401) notifyUnauthorized();
    throw httpError(res.status, data);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result = null;

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let boundary;
    while ((boundary = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      const event = block.match(/^event: (.+)$/m)?.[1];
      const dataLine = block.match(/^data: (.+)$/m)?.[1];
      if (!event || !dataLine) continue;
      const data = JSON.parse(dataLine);
      if (event === 'status') onStatus?.(data.text);
      else if (event === 'done') result = data;
      else if (event === 'error') throw httpError(0, data);
    }
  }

  if (!result) {
    const err = new Error('The connection closed before a reply arrived.');
    err.request = {};
    throw err;
  }
  return result;
}

/** Message on an existing ticket. */
export const streamChatMessage = (ticketId, message, opts) => streamPost(`/tickets/${ticketId}/chat/stream`, { message }, opts);

/** Start a new conversation. */
export const streamStartChat = ({ message, orderRef }, opts) =>
  streamPost('/chat/stream', orderRef ? { message, orderRef } : { message }, opts);
