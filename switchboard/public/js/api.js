// Talking to the server: JSON requests and the live event stream of a run.

export async function api(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new Error('Could not reach Switchboard. Is the computer it runs on awake and online?');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    // An empty or non-JSON body; handled by the status check below.
  }
  if (!res.ok) {
    const err = new Error(data?.error || `The server answered with an error (${res.status}).`);
    err.status = res.status;
    if (res.status === 401 && url !== '/api/login') window.dispatchEvent(new Event('signed-out'));
    throw err;
  }
  return data;
}

export const get = (url) => api('GET', url);
export const post = (url, body = {}) => api('POST', url, body);
export const patch = (url, body = {}) => api('PATCH', url, body);
export const del = (url) => api('DELETE', url);

const EVENT_TYPES = [
  'user_message', 'title', 'message_start', 'delta', 'thinking', 'notice', 'message_end', 'message_drop',
  'approval_request', 'approval_resolved', 'tool_output', 'tool_message', 'doc_update', 'run_error', 'done',
];

// Follows a run. Events arrive over a socket, which hosting proxies pass
// through as written; if a socket cannot be opened at all, the plain event
// stream is used instead. Either way a dropped connection resumes from the
// last event received, so nothing is lost or repeated. `onEvent` receives
// { type, data }; a final { type: 'closed' } means the stream is over
// (finished, or no longer available).
export function followRun(runId, onEvent) {
  let over = false;
  let last = 0;
  let socket = null;
  let source = null;
  let retry = null;
  let failures = 0;
  let everOpened = false;

  const finish = () => {
    if (over) return;
    over = true;
    clearTimeout(retry);
    socket?.close();
    source?.close();
    onEvent({ type: 'closed', data: {} });
  };
  const deliver = (id, type, data) => {
    if (over || (id && id <= last)) return;
    if (id) last = id;
    onEvent({ type, data });
    if (type === 'done') finish();
  };

  const viaStream = () => {
    source = new EventSource(`/api/runs/${runId}/events?after=${last}`);
    for (const type of EVENT_TYPES) {
      source.addEventListener(type, (e) => {
        let data = {};
        try {
          data = JSON.parse(e.data);
        } catch {
          // Only our own server writes to this stream; an unreadable frame is skipped.
        }
        deliver(Number(e.lastEventId) || 0, type, data);
      });
    }
    source.onerror = () => {
      // CLOSED means the server refused the stream (the run is gone); anything
      // else is a blip the browser is already retrying.
      if (source.readyState === EventSource.CLOSED) finish();
    };
  };

  const viaSocket = () => {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    let opened = false;
    socket = new WebSocket(`${scheme}://${location.host}/ws/run?id=${encodeURIComponent(runId)}&after=${last}`);
    socket.onopen = () => {
      opened = true;
      everOpened = true;
      failures = 0;
    };
    socket.onmessage = (e) => {
      let event;
      try {
        event = JSON.parse(e.data);
      } catch {
        return;
      }
      deliver(event.id, event.type, event.data || {});
    };
    socket.onclose = () => {
      if (over) return;
      socket = null;
      failures += 1;
      // Never connected: sockets are blocked here, or the run is gone. The
      // event stream tells those two apart.
      if (!opened && (!everOpened || failures > 3)) return viaStream();
      retry = setTimeout(viaSocket, Math.min(4000, 300 * failures));
    };
  };

  if (typeof WebSocket === 'function') viaSocket();
  else viaStream();
  return { close: () => { over = true; clearTimeout(retry); socket?.close(); source?.close(); } };
}
