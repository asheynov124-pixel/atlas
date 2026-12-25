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
  'approval_request', 'approval_resolved', 'tool_output', 'tool_message', 'server_tool', 'doc_update', 'artifact', 'run_error', 'done',
];

// Follows a run. The browser reconnects by itself after a dropped connection
// and the server resumes from the last event received, so nothing is lost or
// repeated. `onEvent` receives { type, data }; a final { type: 'closed' }
// means the stream is over (finished, or no longer available).
export function followRun(runId, onEvent) {
  const source = new EventSource(`/api/runs/${runId}/events`);
  let over = false;
  const finish = () => {
    if (over) return;
    over = true;
    source.close();
    onEvent({ type: 'closed', data: {} });
  };
  for (const type of EVENT_TYPES) {
    source.addEventListener(type, (e) => {
      if (over) return;
      let data = {};
      try {
        data = JSON.parse(e.data);
      } catch {
        // Only our own server writes to this stream; an unreadable frame is skipped.
      }
      onEvent({ type, data });
      if (type === 'done') finish();
    });
  }
  source.onerror = () => {
    // CLOSED means the server refused the stream (the run is gone); anything
    // else is a blip the browser is already retrying.
    if (source.readyState === EventSource.CLOSED) finish();
  };
  return { close: () => { over = true; source.close(); } };
}
