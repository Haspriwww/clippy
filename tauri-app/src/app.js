let items = [];
let currentTab = 'all';
let searchQuery = '';

const $ = id => document.getElementById(id);
const searchInput = $('searchInput');
const pinnedGrid = $('pinnedGrid');
const recentGrid = $('recentGrid');
const itemsList = $('itemsList');
const pinnedSection = $('pinnedSection');
const recentSection = $('recentSection');
const totalCount = $('totalCount');
const pinnedCount = $('pinnedCount');
const ringPercent = $('ringPercent');
const progressRing = $('progressRing');
const addBtn = $('addBtn');
const addModal = $('addModal');
const snippetInput = $('snippetInput');
const modalConfirm = $('modalConfirm');
const modalCancel = $('modalCancel');
const clearBtn = $('clearBtn');
const listHeader = $('listHeader');
const tabBar = $('tabBar');

const RING_CIRCUMFERENCE = 2 * Math.PI * 16;

function formatTime(ts) {
  const diff = Date.now() - ts;
  if (diff < 60000) return 'now';
  if (diff < 3600000) return Math.floor(diff / 60000) + 'm';
  if (diff < 86400000) return Math.floor(diff / 3600000) + 'h';
  return Math.floor(diff / 86400000) + 'd';
}

function truncate(str, len) {
  if (!str) return '';
  return str.length > len ? str.slice(0, len) + '…' : str;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function getFilteredItems() {
  let filtered = [...items];
  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    filtered = filtered.filter(i =>
      i.type === 'text' && i.content.toLowerCase().includes(q)
    );
  }
  switch (currentTab) {
    case 'all':
      break;
    case 'history':
      filtered.sort((a, b) => a.addedAt - b.addedAt);
      break;
    case 'mostused':
      filtered.sort((a, b) => (b.useCount || 0) - (a.useCount || 0));
      break;
    case 'notes':
      filtered = filtered.filter(i => i.label && i.label.trim());
      break;
  }
  return filtered;
}

function render() {
  const filtered = getFilteredItems();
  const pinned = filtered.filter(i => i.pinned);
  const unpinned = filtered.filter(i => !i.pinned);

  totalCount.textContent = items.length;
  pinnedCount.textContent = items.filter(i => i.pinned).length;

  const pct = Math.min(100, Math.round((items.length / 50) * 100));
  ringPercent.textContent = pct;
  const offset = RING_CIRCUMFERENCE - (pct / 100) * RING_CIRCUMFERENCE;
  progressRing.style.strokeDashoffset = offset;

  if (currentTab === 'notes') {
    listHeader.textContent = 'Notes';
  } else {
    listHeader.textContent = searchQuery ? `Results (${filtered.length})` : 'All Items';
  }

  renderGrid(pinnedGrid, pinned, true);
  renderGrid(recentGrid, unpinned.slice(0, 4), false);
  renderList(filtered);

  pinnedSection.style.display = pinned.length ? '' : 'none';
  recentSection.style.display = (unpinned.length && currentTab === 'all' && !searchQuery) ? '' : 'none';
}

function renderGrid(container, gridItems, isPinned) {
  container.innerHTML = '';
  if (!gridItems.length) {
    container.style.display = 'none';
    return;
  }
  container.style.display = 'grid';
  gridItems.slice(0, 6).forEach(item => {
    const card = document.createElement('div');
    card.className = 'clip-card';
    card.setAttribute('data-id', item.id);

    let body = '';
    if (item.type === 'image') {
      body = `<img class="preview-img" src="${item.content}" alt="clipboard image">`;
    } else {
      body = `<div class="preview">${escapeHtml(truncate(item.content, 120))}</div>`;
    }

    const isPinnedState = item.pinned;
    card.innerHTML = `
      ${item.type === 'image' ? '' : '<span class="type-badge">TXT</span>'}
      ${body}
      <div class="card-meta">
        <span class="card-time">${formatTime(item.lastUsedAt)}</span>
        <div class="card-actions">
          <button class="card-action-btn pin-btn ${isPinnedState ? 'pinned' : ''}" data-action="pin" title="${isPinnedState ? 'Unpin' : 'Pin'}">
            <svg viewBox="0 0 24 24" fill="${isPinnedState ? '#fff' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2z"/>
            </svg>
          </button>
          <button class="card-action-btn" data-action="delete" title="Delete">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
            </svg>
          </button>
          <button class="card-action-btn" data-action="copy" title="Copy">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
            </svg>
          </button>
        </div>
      </div>
    `;

    card.addEventListener('click', (e) => {
      if (e.target.closest('.card-action-btn')) return;
      handleCopy(item.id);
    });

    container.appendChild(card);
  });
}

function renderList(listItems) {
  itemsList.innerHTML = '';
  if (!listItems.length) {
    itemsList.innerHTML = '<div class="list-empty">No items yet — press ⌘/Ctrl + Shift + C to save the clipboard</div>';
    return;
  }
  listItems.forEach(item => {
    const el = document.createElement('div');
    el.className = 'list-item';
    el.setAttribute('data-id', item.id);

    const iconSvg = item.type === 'image'
      ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>`
      : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`;

    const preview = item.type === 'image' ? '[Image]' : truncate(item.content, 80);
    const previewClass = item.type === 'image' ? 'img-preview' : '';
    const label = item.label ? ` · ${escapeHtml(item.label)}` : '';
    const useInfo = (item.useCount || 0) > 1 ? ` · used ${item.useCount}x` : '';

    el.innerHTML = `
      <div class="item-icon">${iconSvg}</div>
      <div class="item-body">
        <div class="item-preview ${previewClass}">${escapeHtml(preview)}</div>
        <div class="item-sub">${formatTime(item.lastUsedAt)}${label}${useInfo}</div>
      </div>
      <div class="list-item-actions">
        <button class="card-action-btn pin-btn ${item.pinned ? 'pinned' : ''}" data-action="pin" title="${item.pinned ? 'Unpin' : 'Pin'}">
          <svg viewBox="0 0 24 24" fill="${item.pinned ? '#fff' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2z"/>
          </svg>
        </button>
        <button class="card-action-btn" data-action="delete" title="Delete">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
        <button class="card-action-btn" data-action="copy" title="Copy">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
          </svg>
        </button>
      </div>
    `;

    el.addEventListener('click', (e) => {
      if (e.target.closest('.card-action-btn')) return;
      handleCopy(item.id);
    });

    itemsList.appendChild(el);
  });
}

function handleAction(e) {
  const btn = e.target.closest('.card-action-btn');
  if (!btn) return;
  e.stopPropagation();
  const action = btn.dataset.action;
  const card = btn.closest('[data-id]');
  if (!card) return;
  const id = card.dataset.id;
  if (action === 'pin') handlePin(id);
  else if (action === 'delete') handleDelete(id);
  else if (action === 'copy') handleCopy(id);
}

document.addEventListener('click', handleAction);

async function handlePin(id) {
  items = await electronAPI.togglePin(id);
  render();
}

async function handleDelete(id) {
  items = await electronAPI.deleteItem(id);
  render();
}

async function handleCopy(id) {
  const ok = await electronAPI.copyItem(id);
  if (ok) showToast('Copied!');
  items = await electronAPI.getItems();
  render();
}

function showToast(msg) {
  let toast = document.querySelector('.toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toast._hide);
  toast._hide = setTimeout(() => toast.classList.remove('show'), 1200);
}

/* ─── SEARCH ─── */
searchInput.addEventListener('input', () => {
  searchQuery = searchInput.value.trim();
  render();
});

/* ─── TABS ─── */
tabBar.addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  tabBar.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  tab.classList.add('active');
  currentTab = tab.dataset.tab;
  searchInput.value = '';
  searchQuery = '';
  render();
});

/* ─── ADD MODAL ─── */
addBtn.addEventListener('click', () => {
  snippetInput.value = '';
  addModal.classList.add('open');
  snippetInput.focus();
});

function closeModal() {
  addModal.classList.remove('open');
}

modalCancel.addEventListener('click', closeModal);
addModal.addEventListener('click', (e) => {
  if (e.target === addModal) closeModal();
});

modalConfirm.addEventListener('click', async () => {
  const val = snippetInput.value.trim();
  if (!val) return;
  items = await electronAPI.addItem('text', val);
  closeModal();
  render();
});

snippetInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.ctrlKey) modalConfirm.click();
  if (e.key === 'Escape') closeModal();
});

/* ─── CLEAR ─── */
clearBtn.addEventListener('click', async () => {
  items = await electronAPI.clearAll();
  render();
  showToast('Cleared unpinned items');
});

/* ─── INIT ─── */
async function init() {
  items = await electronAPI.getItems();
  render();

  electronAPI.onClipboardUpdate((item) => {
    if (item) { items.unshift(item); render(); }
  });

  electronAPI.onRefreshItems((fresh) => {
    items = fresh;
    render();
  });
}

init();
