const listeners = new Map();
let eventSource = null;
let hasOpenedOnce = false;

export function pubCol(name) {
  return { type: 'collection', name };
}

export function pubDoc(name, id) {
  return { type: 'doc', name, id };
}

async function request(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`API ${res.status}: ${text || res.statusText}`);
  }
  return res.json();
}

function toSnapshot(docs) {
  return {
    empty: docs.length === 0,
    docs: docs.map((d) => ({
      id: d.id,
      data: () => d.data,
    })),
  };
}

async function notifyCollection(collection) {
  const colListeners = listeners.get(collection);
  if (!colListeners || colListeners.size === 0) return;

  try {
    const snap = await getDocs(pubCol(collection));
    for (const { callback } of colListeners) {
      callback(snap);
    }
  } catch (err) {
    for (const { onError } of colListeners) {
      if (typeof onError === 'function') onError(err);
    }
  }
}

function initEventStream() {
  if (eventSource) return;
  eventSource = new EventSource('/api/events');

  eventSource.onopen = () => {
    if (hasOpenedOnce) {
      for (const collection of listeners.keys()) {
        notifyCollection(collection);
      }
    }
    hasOpenedOnce = true;
  };

  eventSource.onmessage = (ev) => {
    try {
      const payload = JSON.parse(ev.data);
      if (payload && payload.collection) {
        notifyCollection(payload.collection);
      }
    } catch {
      // Ignore malformed heartbeat/comment messages
    }
  };
}

export async function connectBackend() {
  const health = await request('/api/health');
  if (!health || health.ok !== true) {
    throw new Error('Backend health check failed');
  }
  initEventStream();
  return { uid: 'session-user' };
}

export async function getDocs(colRef) {
  const result = await request(`/api/collections/${encodeURIComponent(colRef.name)}`);
  return toSnapshot(result.docs || []);
}

export async function setDoc(docRef, data) {
  return request(
    `/api/collections/${encodeURIComponent(docRef.name)}/${encodeURIComponent(docRef.id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(data),
    }
  );
}

export async function addDoc(colRef, data) {
  const result = await request(`/api/collections/${encodeURIComponent(colRef.name)}`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
  return { id: result.id };
}

export async function updateDoc(docRef, patch) {
  return request(
    `/api/collections/${encodeURIComponent(docRef.name)}/${encodeURIComponent(docRef.id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
}

export async function deleteDoc(docRef) {
  return request(
    `/api/collections/${encodeURIComponent(docRef.name)}/${encodeURIComponent(docRef.id)}`,
    {
      method: 'DELETE',
    }
  );
}

export function onSnapshot(colRef, callback, onError) {
  const name = colRef.name;
  if (!listeners.has(name)) {
    listeners.set(name, new Set());
  }
  const entry = { callback, onError };
  listeners.get(name).add(entry);

  getDocs(colRef)
    .then((snap) => callback(snap))
    .catch((err) => {
      if (typeof onError === 'function') onError(err);
    });

  return () => {
    const set = listeners.get(name);
    if (set) {
      set.delete(entry);
    }
  };
}
