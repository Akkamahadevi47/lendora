/* lendora browser data client
 * Account visitor IDs map signed-in users to their saved listings and requests.
 */
(function () {
  const API_BASE = '/api';
  const VISITOR_KEY = 'lendora_visitor_id';
  const ACCOUNT_VISITOR_KEY = 'lendora_account_visitor_id';
  const LOCATION_KEY = 'lendora_location';

  function visitorId() {
    let id = localStorage.getItem(ACCOUNT_VISITOR_KEY) || localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `visitor-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  }

  function getLocation() {
    try { return JSON.parse(sessionStorage.getItem(LOCATION_KEY) || 'null'); } catch { return null; }
  }

  function saveLocation(location) {
    sessionStorage.setItem(LOCATION_KEY, JSON.stringify(location));
    return location;
  }

  async function request(path, options = {}) {
    let response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
      });
    } catch (error) {
      throw new Error('Cannot reach the lendora API. Start the Express server with npm start and configure MYSQL_URL in .env.');
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.message || `The lendora API returned HTTP ${response.status}. Check the MySQL server and API logs.`);
    return body;
  }

  function queryString(params) {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => { if (value !== undefined && value !== null && value !== '') query.set(key, value); });
    const encoded = query.toString();
    return encoded ? `?${encoded}` : '';
  }

  window.LendoraStore = {
    visitorId,
    setAccountVisitorId(id) { if (id) { localStorage.setItem(ACCOUNT_VISITOR_KEY, id); localStorage.setItem(VISITOR_KEY, id); } else { localStorage.removeItem(ACCOUNT_VISITOR_KEY); localStorage.removeItem(VISITOR_KEY); } },
    async auth(path, payload) { return request(`/auth/${path}`, { method: path === 'me' ? 'GET' : 'POST', ...(payload ? { body: JSON.stringify(payload) } : {}) }); },
    getLocation,
    saveLocation,
    async getItems(filters = {}) { return request(`/items${queryString(filters)}`); },
    async getItem(id) { return request(`/items/${encodeURIComponent(id)}`); },
    async addItem(item) { return request('/items', { method: 'POST', body: JSON.stringify({ ...item, visitorId: visitorId() }) }); },
    async updateItem(id, patch) { return request(`/items/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ ...patch, visitorId: visitorId() }) }); },
    async deleteItem(id) { return request(`/items/${encodeURIComponent(id)}?visitorId=${encodeURIComponent(visitorId())}`, { method: 'DELETE' }); },
    async getRequests(scope = 'mine') { return request(`/requests?scope=${encodeURIComponent(scope)}&visitorId=${encodeURIComponent(visitorId())}`); },
    async requestBorrow(itemId, payload) { return request('/requests', { method: 'POST', body: JSON.stringify({ ...payload, itemId, visitorId: visitorId() }) }); },
    async updateRequest(id, patch) { return request(`/requests/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ ...patch, visitorId: visitorId() }) }); }
  };
})();
