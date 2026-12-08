// Talks to the Express backend. The token lives in sessionStorage (cleared when the window closes).
const api = (() => {
  const KEY = 'erp_token';
  let onUnauthorized = () => {};

  async function request(method, url, body) {
    const token = sessionStorage.getItem(KEY);
    const res = await fetch('/api' + url, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && token) { sessionStorage.removeItem(KEY); onUnauthorized(); }
    return res;
  }

  async function json(method, url, body) {
    const res = await request(method, url, body);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  async function download(url, filename) {
    const res = await request('GET', url);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Download failed');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  return {
    get: (u) => json('GET', u), post: (u, b) => json('POST', u, b), put: (u, b) => json('PUT', u, b), patch: (u, b) => json('PATCH', u, b),
    download,
    setToken: (t) => sessionStorage.setItem(KEY, t),
    hasToken: () => !!sessionStorage.getItem(KEY),
    clear: () => sessionStorage.removeItem(KEY),
    onUnauthorized: (fn) => { onUnauthorized = fn; },
  };
})();
