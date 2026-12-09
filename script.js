(() => {
  const store = window.LendoraStore;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  let activeFilter = 'All';
  let activeRequestTab = 'incoming';
  let selectedItemId = null;
  let selectedItem = null;
  let editingItemId = null;
  let currentItems = [];
  let accountUser = null;
  let authMode = 'login';

  const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
  const formatDate = date => date ? new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(date)) : '—';
  const money = value => Number(value || 0).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
  const today = () => new Date().toISOString().slice(0, 10);

  function showAccountButton() { const button = $('#account-button'); if (!button) return; button.textContent = accountUser ? `Sign out · ${accountUser.name.split(' ')[0]}` : 'Sign in'; button.setAttribute('aria-label', accountUser ? `Sign out ${accountUser.name}` : 'Sign in or create an account'); }
  function openAuth(mode = 'login') { authMode = mode; $('#auth-form').reset(); $('#auth-message').textContent = ''; const signup = mode === 'signup'; $('#auth-name-wrap').classList.toggle('hidden', !signup); $('#auth-name').required = signup; $('#auth-password').autocomplete = signup ? 'new-password' : 'current-password'; $('#auth-title').innerHTML = signup ? 'Join the <em>circle.</em>' : 'Welcome <em>back.</em>'; $('#auth-description').textContent = signup ? 'Create an account to keep your community shelf with you.' : 'Sign in to return to your community shelf.'; $('#auth-submit').innerHTML = signup ? 'Create account <span>↗</span>' : 'Sign in <span>↗</span>'; $('#auth-switch-prompt').textContent = signup ? 'Already have an account?' : 'New to lendora?'; $('#auth-switch').textContent = signup ? 'Sign in' : 'Create account'; $('#auth-modal').classList.remove('hidden'); if (signup) $('#auth-name').focus(); else $('#auth-email').focus(); }
  function showToast(message) { $('#toast-text').textContent = message; $('#toast').classList.add('show'); clearTimeout(showToast.timer); showToast.timer = setTimeout(() => $('#toast').classList.remove('show'), 3200); }
  function showError(target, error) { if (target) target.textContent = error.message || 'Something went wrong.'; else showToast(error.message || 'Something went wrong.'); }
  function imageFor(item) { return item.image || 'https://images.unsplash.com/photo-1587145820266-a5951ee6f620?auto=format&fit=crop&w=900&q=85'; }

  async function getLocation() {
    const existing = store.getLocation();
    if (existing) return existing;
    if (!navigator.geolocation) throw new Error('Geolocation is not supported by this browser.');
    return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(position => {
      const location = { lat: position.coords.latitude, lng: position.coords.longitude, accuracy: Math.round(position.coords.accuracy) };
      store.saveLocation(location); resolve(location);
    }, () => reject(new Error('Location permission was not granted.')),
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 }));
  }

  async function useLocation(context = 'explore') {
    try {
      const location = await getLocation();
      if (context === 'explore') { $('#location-label').textContent = 'Sorted by your location'; $('#location-help').textContent = 'Nearest listings are shown first.'; await renderExplore(); }
      if (context === 'listing') { $('#item-latitude').value = location.lat; $('#item-longitude').value = location.lng; $('#listing-location-status').textContent = `Location saved with ±${location.accuracy}m accuracy.`; }
      if (context === 'borrow') { $('#borrow-latitude').value = location.lat; $('#borrow-longitude').value = location.lng; $('#borrow-location-status').textContent = `Location ready with ±${location.accuracy}m accuracy.`; }
      showToast('Location enabled for nearby matching');
      return location;
    } catch (error) { showToast(error.message); return null; }
  }

  function itemCard(item) {
    const distance = item.distanceKm !== undefined ? `<span class="distance-badge">⌖ ${item.distanceKm} km away</span>` : '';
    return `<article class="item-card" data-item-id="${escapeHtml(item.id)}"><div class="item-card-image"><img src="${escapeHtml(imageFor(item))}" alt="${escapeHtml(item.name)}" loading="lazy" /><span class="status-pill"><i></i> ${escapeHtml(item.availability || 'Available now')}</span><button class="icon-button item-save" data-save="${escapeHtml(item.id)}" aria-label="Save ${escapeHtml(item.name)}">♡</button></div><div class="item-card-body"><div class="item-card-top"><div><h3>${escapeHtml(item.name)}</h3><p>${escapeHtml((item.description || '').slice(0, 76))}${(item.description || '').length > 76 ? '…' : ''}</p></div><span class="category-chip">${escapeHtml(item.category)}</span></div><div class="item-card-meta"><span>${distance || escapeHtml(item.locationName || 'Community pickup')}</span><strong>${item.ratePerDay ? `${money(item.ratePerDay)}/day` : 'Free share'}</strong></div></div></article>`;
  }

  async function renderHome() {
    try { const items = await store.getItems(); $('#recent-items-grid').innerHTML = items.slice(0, 3).map(itemCard).join(''); } catch (error) { showToast('Connect MySQL to load listings.'); }
  }

  async function renderExplore(category = activeFilter) {
    if (category) activeFilter = category;
    const location = store.getLocation();
    try {
      currentItems = await store.getItems({ category: activeFilter, search: $('#search-input')?.value?.trim(), lat: location?.lat, lng: location?.lng });
      $('#all-count').textContent = currentItems.length;
      $('#explore-grid').innerHTML = currentItems.map(itemCard).join('');
      $('#empty-state').classList.toggle('hidden', currentItems.length > 0);
    } catch (error) { $('#explore-grid').innerHTML = ''; $('#empty-state').classList.remove('hidden'); showError($('#empty-state p'), error); }
  }

  async function renderListings() {
    try {
      const items = await store.getItems({ mine: 'true', visitorId: store.visitorId() });
      $('#listing-stats').innerHTML = `<div class="stat-card"><strong>${items.length}</strong><small>Items shared from this browser</small></div><div class="stat-card"><strong>—</strong><small>Pending matches</small></div><div class="stat-card"><strong>${items.filter(item => item.availability === 'Available now').length}</strong><small>Available now</small></div>`;
      $('#my-listings-grid').innerHTML = items.map(item => itemCard(item).replace('</article>', `<div class="listing-actions"><button class="small-btn accept" data-edit-item="${item.id}">Edit</button><button class="small-btn reject" data-delete-item="${item.id}">Delete</button></div></article>`)).join('');
      $('#listings-empty').classList.toggle('hidden', items.length > 0);
    } catch (error) { showToast(error.message); }
  }

  function requestCard(request, incoming) {
    const item = request.item || {};
    const actions = incoming && request.status === 'pending' ? `<button class="small-btn accept" data-accept-request="${request.id}">Accept</button><button class="small-btn reject" data-reject-request="${request.id}">Decline</button>` : (!incoming && request.status === 'accepted' && !request.returned ? `<button class="small-btn return" data-return-request="${request.id}">Mark returned</button>` : '');
    const period = `${formatDate(request.startDate)} · ${request.durationDays} day${request.durationDays === 1 ? '' : 's'}`;
    return `<div class="request-card"><img class="request-thumb" src="${escapeHtml(imageFor(item))}" alt="${escapeHtml(item.name || 'Borrowed item')}" /><div class="request-info"><h3>${escapeHtml(item.name || 'Item')}</h3><p>${incoming ? `Requested by ${escapeHtml(request.borrowerName)}` : `Pickup: ${escapeHtml(request.handoffLocation || item.locationName || 'To coordinate')}`} · ${period}</p><small class="request-payment">${escapeHtml(request.paymentMethod || 'No payment')} · ${request.totalAmount ? money(request.totalAmount) : 'Free share'}</small></div><span class="request-status ${escapeHtml(request.status)}">${request.returned ? 'Returned' : escapeHtml(request.status)}</span><div class="request-actions">${actions}</div></div>`;
  }

  async function renderRequests() {
    try {
      const incoming = await store.getRequests('incoming');
      const outgoing = await store.getRequests('outgoing');
      const shown = activeRequestTab === 'incoming' ? incoming : outgoing;
      $('#incoming-count').textContent = incoming.filter(request => request.status === 'pending').length;
      $('#outgoing-count').textContent = outgoing.filter(request => request.status === 'pending').length;
      $('#requests-list').innerHTML = shown.map(request => requestCard(request, activeRequestTab === 'incoming')).join('');
      $('#requests-empty').classList.toggle('hidden', shown.length > 0);
    } catch (error) { showToast(error.message); }
  }

  async function renderDetails(id) {
    try {
      selectedItemId = id; selectedItem = await store.getItem(id);
      const item = selectedItem;
      $('#detail-image').src = imageFor(item); $('#detail-image').alt = item.name; $('#detail-name').textContent = item.name; $('#detail-owner').textContent = item.ownerName || 'Community member'; $('#detail-location').textContent = item.locationName || 'Pickup location to coordinate'; $('#detail-category').textContent = item.category; $('#detail-meta-category').textContent = item.category; $('#detail-condition').textContent = item.condition; $('#detail-availability').textContent = item.availability; $('#detail-description').textContent = item.description; $('.detail-status').innerHTML = `<i></i> ${escapeHtml(item.availability)}`; $('#request-borrow').disabled = false; $('#request-borrow').innerHTML = 'Request to borrow <span>↗</span>';
    } catch (error) { showToast(error.message); navigate('explore'); }
  }

  function resetItemForm(item = null) {
    editingItemId = item?.id || null; $('#item-form').reset(); $('#item-rate').value = item?.ratePerDay || 0; $('#image-preview').classList.add('hidden'); $('#item-message').textContent = '';
    if (!item) { $('#item-form button[type="submit"]').innerHTML = 'Publish item <span>↗</span>'; return; }
    $('#item-name').value = item.name; $('#item-category').value = item.category; $('#item-condition').value = item.condition; $('#item-description').value = item.description; $('#owner-name').value = item.ownerName; $('#owner-contact').value = ''; $('#item-location').value = item.locationName || ''; $('#item-availability').value = item.availability; $('#item-latitude').value = item.latitude || ''; $('#item-longitude').value = item.longitude || ''; $('#image-preview').src = imageFor(item); $('#image-preview').classList.remove('hidden'); $('#item-form button[type="submit"]').innerHTML = 'Save changes <span>↗</span>';
  }

  function openBorrowModal() {
    if (!selectedItem) return;
    $('#borrow-item-summary').textContent = `${selectedItem.name} · ${selectedItem.ratePerDay ? `${money(selectedItem.ratePerDay)} per day` : 'free share'} · pickup near ${selectedItem.locationName || 'the listed location'}.`;
    $('#borrow-start').value = today(); $('#borrow-duration').value = 3; $('#borrow-handoff').value = selectedItem.locationName || ''; $('#borrow-message').textContent = ''; $('#borrow-modal').classList.remove('hidden'); updateBorrowTotal();
  }
  function updateBorrowTotal() { const total = (Number(selectedItem?.ratePerDay) || 0) * (Number($('#borrow-duration')?.value) || 0); $('#borrow-total').textContent = total ? `Estimated total: ${money(total)}` : 'Estimated total: free share'; }

  async function navigate(route, params = {}) {
    $$('.view').forEach(view => view.classList.toggle('is-visible', view.dataset.view === route));
    $$('.nav-link').forEach(link => link.classList.toggle('is-active', link.dataset.route === route));
    window.location.hash = route; window.scrollTo({ top: 0, behavior: 'smooth' });
    if (route === 'home') await renderHome();
    if (route === 'explore') await renderExplore(params.category || activeFilter);
    if (route === 'add-item') resetItemForm();
    if (route === 'my-listings') await renderListings();
    if (route === 'requests') await renderRequests();
    if (route === 'details' && params.id) await renderDetails(params.id);
  }

  function bindEvents() {
    document.addEventListener('click', async event => {
      if (event.target.closest('#account-button')) { if (accountUser) { try { await store.auth('logout'); accountUser = null; store.setAccountVisitorId(null); showAccountButton(); showToast('Signed out'); } catch (error) { showToast(error.message); } } else openAuth('login'); return; }
      const routeEl = event.target.closest('[data-route]');
      if (routeEl) { event.preventDefault(); await navigate(routeEl.dataset.route, { category: routeEl.dataset.category }); return; }
      const card = event.target.closest('[data-item-id]');
      if (card && !event.target.closest('button')) { await navigate('details', { id: card.dataset.itemId }); return; }
      const save = event.target.closest('[data-save]');
      if (save) { event.stopPropagation(); save.textContent = save.textContent === '♡' ? '♥' : '♡'; showToast(save.textContent === '♥' ? 'Saved in this browser' : 'Removed from saved'); return; }
      const filter = event.target.closest('[data-filter]');
      if (filter) { activeFilter = filter.dataset.filter; $$('.filter-pill').forEach(pill => pill.classList.toggle('active', pill === filter)); await renderExplore(); return; }
      const requestTab = event.target.closest('[data-request-tab]');
      if (requestTab) { activeRequestTab = requestTab.dataset.requestTab; $$('.request-tab').forEach(tab => tab.classList.toggle('active', tab === requestTab)); await renderRequests(); return; }
      const accept = event.target.closest('[data-accept-request]');
      if (accept) { await store.updateRequest(accept.dataset.acceptRequest, { status: 'accepted' }); await renderRequests(); showToast('Request accepted'); return; }
      const reject = event.target.closest('[data-reject-request]');
      if (reject) { await store.updateRequest(reject.dataset.rejectRequest, { status: 'rejected' }); await renderRequests(); showToast('Request declined'); return; }
      const returned = event.target.closest('[data-return-request]');
      if (returned) { await store.updateRequest(returned.dataset.returnRequest, { returned: true }); await renderRequests(); showToast('Marked as returned'); return; }
      const del = event.target.closest('[data-delete-item]');
      if (del && confirm('Delete this listing from MySQL?')) { await store.deleteItem(del.dataset.deleteItem); await renderListings(); showToast('Listing deleted'); return; }
      const edit = event.target.closest('[data-edit-item]');
      if (edit) { const item = await store.getItem(edit.dataset.editItem); await navigate('add-item'); resetItemForm(item); return; }
    });
    $('#auth-switch').addEventListener('click', () => openAuth(authMode === 'login' ? 'signup' : 'login'));
    $('#auth-modal-close').addEventListener('click', () => $('#auth-modal').classList.add('hidden'));
    $('#auth-modal').addEventListener('click', event => { if (event.target.id === 'auth-modal') $('#auth-modal').classList.add('hidden'); });
    $('#auth-form').addEventListener('submit', async event => { event.preventDefault(); const payload = { email: $('#auth-email').value.trim(), password: $('#auth-password').value }; if (authMode === 'signup') payload.name = $('#auth-name').value.trim(); const submit = $('#auth-submit'); submit.disabled = true; $('#auth-message').textContent = ''; try { const result = await store.auth(authMode === 'signup' ? 'signup' : 'login', payload); accountUser = result.user; store.setAccountVisitorId(accountUser.visitorId); showAccountButton(); $('#auth-modal').classList.add('hidden'); showToast(authMode === 'signup' ? 'Account created and saved in MySQL' : 'Signed in successfully'); } catch (error) { $('#auth-message').textContent = error.message; } finally { submit.disabled = false; } });
    $('#menu-toggle').addEventListener('click', () => $('.main-nav').classList.toggle('open'));
    $('#search-input').addEventListener('input', () => renderExplore());
    $('#sort-select').addEventListener('change', () => renderExplore());
    $('#clear-search').addEventListener('click', () => { $('#search-input').value = ''; activeFilter = 'All'; $$('.filter-pill').forEach(pill => pill.classList.toggle('active', pill.dataset.filter === 'All')); renderExplore(); });
    $('#location-toggle').addEventListener('click', () => useLocation('explore'));
    $('#explore-location').addEventListener('click', () => useLocation('explore'));
    $('#listing-location').addEventListener('click', () => useLocation('listing'));
    $('#borrow-location').addEventListener('click', () => useLocation('borrow'));
    $('#borrow-duration').addEventListener('input', updateBorrowTotal);
    $('#borrow-modal-close').addEventListener('click', () => $('#borrow-modal').classList.add('hidden'));
    $('#borrow-modal').addEventListener('click', event => { if (event.target.id === 'borrow-modal') $('#borrow-modal').classList.add('hidden'); });
    $('#request-borrow').addEventListener('click', openBorrowModal);
    $('#item-image').addEventListener('change', event => { const file = event.target.files[0]; if (!file) return; if (file.size > 5 * 1024 * 1024) { $('#item-message').textContent = 'Please choose an image under 5MB.'; return; } const reader = new FileReader(); reader.onload = event => { $('#image-preview').src = event.target.result; $('#image-preview').classList.remove('hidden'); }; reader.readAsDataURL(file); });
    $('#item-form').addEventListener('submit', async event => { event.preventDefault(); const payload = { name: $('#item-name').value.trim(), category: $('#item-category').value, condition: $('#item-condition').value, description: $('#item-description').value.trim(), ownerName: $('#owner-name').value.trim(), ownerContact: $('#owner-contact').value.trim(), locationName: $('#item-location').value.trim(), ratePerDay: Number($('#item-rate').value) || 0, availability: $('#item-availability').value, image: $('#image-preview').src || '' , latitude: Number($('#item-latitude').value) || null, longitude: Number($('#item-longitude').value) || null }; try { if (editingItemId) await store.updateItem(editingItemId, payload); else await store.addItem(payload); showToast(editingItemId ? 'Listing updated in MySQL' : 'Item shared with the community'); setTimeout(() => navigate('my-listings'), 400); } catch (error) { showError($('#item-message'), error); } });
    $('#borrow-form').addEventListener('submit', async event => { event.preventDefault(); const payload = { borrowerName: $('#borrower-name').value.trim(), borrowerContact: $('#borrower-contact').value.trim(), startDate: $('#borrow-start').value, durationDays: Number($('#borrow-duration').value), paymentMethod: $('#borrow-payment').value, paymentReference: $('#borrow-reference').value.trim(), handoffLocation: $('#borrow-handoff').value.trim(), latitude: Number($('#borrow-latitude').value) || null, longitude: Number($('#borrow-longitude').value) || null }; try { await store.requestBorrow(selectedItemId, payload); $('#borrow-modal').classList.add('hidden'); showToast('Borrow request saved in MySQL'); } catch (error) { showError($('#borrow-message'), error); } });
  }

  async function init() {
    bindEvents();
    try { const session = await store.auth('me'); accountUser = session.user; store.setAccountVisitorId(accountUser.visitorId); } catch { accountUser = null; }
    showAccountButton();
    const hash = window.location.hash.replace('#', '');
    await navigate(hash && $(`[data-view="${hash}"]`) ? hash : 'home');
  }
  init();
})();
