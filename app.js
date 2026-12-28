// Begin preparing the offline copy as soon as the calculator script runs.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
    .catch(err => console.warn('Offline setup failed:', err));
}

// PWA Install Prompt Handling
let deferredPrompt;
const installBtn = document.getElementById('installBtn');

window.addEventListener('beforeinstallprompt', async (e) => {
  e.preventDefault();
  if ('serviceWorker' in navigator) await navigator.serviceWorker.ready;
  deferredPrompt = e;
  installBtn.style.display = 'block';
});

installBtn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  installBtn.style.display = 'none';
  await promptEvent.prompt();
  await promptEvent.userChoice;
});

// ==========================================
// 1. CALCULATOR LOGIC & LOCAL STORAGE
// ==========================================
const STORAGE_KEYS = [
  'pick',
  'panno',
  'length',
  'warpDenier',
  'warpTar',
  'warpCostInput',
  'jobRate',
  'fixedCost',
  'sellRate'
];

const DIGIT_LIMITS = {
  pick: 4,
  length: 7,
  warpDenier: 4,
  warpTar: 7,
  warpCostInput: 5,
  jobRate: 4,
  fixedCost: 5
};

for (let i = 1; i <= 8; i++) {
  STORAGE_KEYS.push(`feeder${i}Denier`, `feeder${i}Rate`, `pick${i}`);
  DIGIT_LIMITS[`feeder${i}Denier`] = 4;
  DIGIT_LIMITS[`feeder${i}Rate`] = 5;
  DIGIT_LIMITS[`pick${i}`] = 6;
}

function limitDigits(input, limit) {
  let previous = input.value;
  input.addEventListener('beforeinput', (event) => {
    previous = input.value;
    // Exponent notation would bypass the decimal digit limit.
    if (/[eE]/.test(event.data || '')) event.preventDefault();
  });

  function enforceLimit(event) {
    const value = input.value;
    const digits = value.replace(/\D/g, '').length;
    if (/[eE]/.test(value)) {
      input.value = previous;
    } else if (digits > limit) {
      // Reject an extra keystroke anywhere in the field. Clip longer pastes.
      if (event.inputType === 'insertText' && event.data?.length === 1) {
        input.value = previous;
      } else {
        const end = limit + (value.startsWith('-') ? 1 : 0);
        const decimal = value.indexOf('.');
        input.value = value.slice(0, decimal >= 0 && decimal < end ? end + 1 : end);
      }
    }
    previous = input.value;
  }

  input.addEventListener('input', enforceLimit);
  input.addEventListener('change', enforceLimit);
}

let latestCalculation = null;

function getStoredValue(key) {
  try {
    return localStorage.getItem(key);
  } catch (err) {
    return null;
  }
}

function setStoredValue(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (err) {
    // The app remains usable when browser storage is unavailable.
  }
}

function saveInputs() {
  STORAGE_KEYS.forEach((id) => {
    const el = document.getElementById(id);
    if (el) setStoredValue(id, el.value);
  });
}

function loadInputs() {
  STORAGE_KEYS.forEach((id) => {
    const savedValue = getStoredValue(id);
    if (savedValue !== null) {
      const el = document.getElementById(id);
      if (el) el.value = savedValue;
    }
  });
}

function update() {
  saveInputs();

  const pick = parseFloat(document.getElementById('pick').value) || 0;
  const panno = parseFloat(document.getElementById('panno').value) || 50;
  const length = parseFloat(document.getElementById('length').value) || 0;

  const isValid = pick >= 1 && length >= 1 && panno >= 1;

  for (let i = 1; i <= 8; i++) {
    document.getElementById(`pick${i}`).disabled = !isValid;
  }
  document.getElementById('sellRate').disabled = !isValid;
  document.getElementById('openSaveBoxBtn').disabled = !isValid;

  if (!isValid) {
    setSaveBoxOpen(false);
    latestCalculation = null;
    clearResults();
    return;
  }

  // Fabric Cut Calculations
  const cutInches = length / pick;
  const cutMeters = cutInches / 39.37;
  document.getElementById('cutOutput').textContent =
    `Fabric Cut: ${cutMeters.toFixed(2)} meters (${cutInches.toFixed(2)} inches)`;

  // Warp Cost Calculations
  const warpDenierRaw = parseFloat(document.getElementById('warpDenier').value); const warpDenier = Number.isFinite(warpDenierRaw) ? warpDenierRaw : 50;
  const warpTarRaw = parseFloat(document.getElementById('warpTar').value); const warpTar = Number.isFinite(warpTarRaw) ? warpTarRaw : 28400;
  const warpRateRaw = parseFloat(document.getElementById('warpCostInput').value); const warpRate = Number.isFinite(warpRateRaw) ? warpRateRaw : 315;

  let warpCost = (warpTar * warpDenier * cutMeters) / 9000000 * warpRate;
  if (panno <= 100) {
    warpCost = warpCost / 3;
  }
  document.getElementById('warpCost').textContent = `Warp Cost: ₹${warpCost.toFixed(2)}`;

  // Feeder Calculations (Feeders 1 to 8)
  const fixedCost = parseFloat(document.getElementById('fixedCost').value) || 0;
  const jobRate = parseFloat(document.getElementById('jobRate').value) || 0;

  let totalYarnCost = 0;
  let totalPick = 0;
  let totalCards = 0;
  const feedersData = [];

  for (let i = 1; i <= 8; i++) {
    const feederPick = parseFloat(document.getElementById(`pick${i}`).value) || 0;
    const feederDenier = parseFloat(document.getElementById(`feeder${i}Denier`).value) || 0;
    const feederRate = parseFloat(document.getElementById(`feeder${i}Rate`).value) || 0;

    const cards = Math.round(feederPick * cutInches);
    const weight = (feederPick * panno * feederDenier * cutMeters) / 9000000;
    const yarnCost = weight * feederRate;

    document.getElementById(`cards${i}`).textContent = cards;
    document.getElementById(`weight${i}`).textContent = weight.toFixed(2);
    document.getElementById(`yarn${i}`).textContent = `₹${yarnCost.toFixed(2)}`;

    totalYarnCost += yarnCost;
    totalPick += feederPick;
    totalCards += cards;

    feedersData.push({
      feeder: i,
      pick: feederPick,
      denier: feederDenier,
      rate: feederRate,
      cards: cards,
      weight: Number(weight.toFixed(2)),
      cost: Number(yarnCost.toFixed(2))
    });
  }

  document.getElementById('totalCardsResult').textContent = `Total Cards: ${totalCards}`;
  document.getElementById('avgPickResult').textContent = `Average Pick: ${totalPick.toFixed(2)}`;

  // Total Cost & Sell Job Calculations
  const pannoMultiplier = panno > 100 ? 3 : 1;
  const totalCost =
    totalYarnCost + fixedCost + (totalPick * jobRate * cutMeters * pannoMultiplier) + warpCost;

  const totalCostEl = document.getElementById('totalCostResult');
  const nextTotalText = `Total Cost: ₹${totalCost.toFixed(2)}`;
  if (totalCostEl.textContent !== nextTotalText) {
    totalCostEl.textContent = nextTotalText;
  }

  const sellRate = parseFloat(document.getElementById('sellRate').value);
  const denominator = totalPick * cutMeters * pannoMultiplier;
  let sellJobValue = null;

  if (!isNaN(sellRate) && sellRate > 0 && denominator > 0) {
    sellJobValue = (sellRate - (totalYarnCost + fixedCost + warpCost)) / denominator;
    document.getElementById('sellJobResult').textContent = `Sell Job: ₹${sellJobValue.toFixed(4)}`;
  } else {
    document.getElementById('sellJobResult').textContent = 'Sell Job: —';
  }

  // Keep snapshot of all inputs & results ready for saving
  latestCalculation = {
    pick,
    panno,
    length,
    warpDenier,
    warpTar,
    warpRate,
    jobRate,
    fixedCost,
    sellRate: !isNaN(sellRate) && sellRate > 0 ? sellRate : '',
    cutInches: Number(cutInches.toFixed(2)),
    cutMeters: Number(cutMeters.toFixed(2)),
    warpCost: Number(warpCost.toFixed(2)),
    totalYarnCost: Number(totalYarnCost.toFixed(2)),
    totalCards,
    avgPick: Number(totalPick.toFixed(2)),
    totalCost: Number(totalCost.toFixed(2)),
    sellJob: sellJobValue !== null ? Number(sellJobValue.toFixed(4)) : null,
    feeders: feedersData
  };
}

function clearResults() {
  document.getElementById('cutOutput').textContent = 'Fabric Cut: —';
  document.getElementById('warpCost').textContent = 'Warp Cost: —';
  document.getElementById('totalCardsResult').textContent = 'Total Cards: —';
  document.getElementById('avgPickResult').textContent = 'Average Pick: —';
  document.getElementById('totalCostResult').textContent = 'Total Cost: —';
  document.getElementById('sellJobResult').textContent = 'Sell Job: —';

  for (let i = 1; i <= 8; i++) {
    document.getElementById(`cards${i}`).textContent = '—';
    document.getElementById(`weight${i}`).textContent = '—';
    document.getElementById(`yarn${i}`).textContent = '—';
  }
}

// ==========================================
// 2. INDEXEDDB STORAGE FOR SAVED DESIGNS
// ==========================================
const DB_NAME = 'JacquardDesignsDB';
const DB_VERSION = 1;
const STORE_NAME = 'designs';

function openDesignsDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function addDesignToDB(record) {
  const db = await openDesignsDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('Aborted'));
  });
}

async function getAllDesignsFromDB() {
  const db = await openDesignsDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function deleteDesignFromDB(id) {
  const db = await openDesignsDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('Aborted'));
  });
}

async function deleteDesignsFromDB(ids) {
  const db = await openDesignsDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    ids.forEach((id) => store.delete(id));
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Delete was cancelled.')); };
  });
}

// Compress uploaded image so dozens of designs store smoothly offline
function compressImage(file, maxWidth = 800, quality = 0.75) {
  return new Promise((resolve) => {
    if (!file) {
      resolve(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        try {
          resolve(canvas.toDataURL('image/jpeg', quality));
        } catch (err) {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = e.target.result;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

// ==========================================
// 3. TAB SWITCHING, SAVING, SEARCH & FILTER
// ==========================================
let currentCompressedPhoto = null;
let allSavedDesignsCache = [];
const selectedDesignIds = new Set();
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const easeOut = 'cubic-bezier(.22, .9, .28, 1)';
const tabAnimations = new Set();
let tabChange = 0;

function animateTabItems(items, startDelay = 0) {
  if (reducedMotion.matches || !Element.prototype.animate) return;

  // Keep the stagger short even when there are hundreds of saved designs.
  const visible = [];
  for (const item of items) {
    const bounds = item.getBoundingClientRect();
    if (bounds.top >= window.innerHeight) break;
    if (bounds.height && bounds.bottom > 0 && item.tagName !== 'BR') visible.push(item);
  }
  const step = Math.min(48, 240 / Math.max(1, visible.length - 1));
  visible.forEach((item, index) => {
    const animation = item.animate(
      [
        { opacity: 0, transform: 'translateY(12px)' },
        { opacity: 1, transform: 'translateY(0)' }
      ],
      { duration: 380, delay: startDelay + index * step, easing: easeOut, fill: 'backwards' }
    );
    tabAnimations.add(animation);
    animation.onfinish = () => tabAnimations.delete(animation);
  });
}

async function switchTab(tabName) {
  const calcPage = document.getElementById('calculatorPage');
  const savedPage = document.getElementById('savedDesignsPage');
  const tabCalc = document.getElementById('tabCalc');
  const tabSaved = document.getElementById('tabSaved');

  const showSaved = tabName === 'saved';
  if ((showSaved ? tabSaved : tabCalc).classList.contains('active')) return;

  const change = ++tabChange;
  tabAnimations.forEach(animation => animation.cancel());
  tabAnimations.clear();
  calcPage.style.display = showSaved ? 'none' : 'block';
  savedPage.style.display = showSaved ? 'block' : 'none';
  tabCalc.classList.toggle('active', !showSaved);
  tabSaved.classList.toggle('active', showSaved);
  setStoredValue('activeTab', tabName);
  window.scrollTo(0, 0);

  if (!showSaved) {
    animateTabItems(calcPage.children);
    return;
  }

  const list = document.getElementById('savedDesignsList');
  list.replaceChildren();
  animateTabItems(savedPage.querySelectorAll('.filter-bar, .bulk-actions'));
  await updateSavedBadge();
  if (change !== tabChange) return;
  renderFilteredDesigns();
  animateTabItems(list.children, 96);
}

const photoPreview = document.getElementById('designPhotoPreview');
const photoWrap = photoPreview.closest('.photo-wrap');

// Wait for the image's natural dimensions before expanding the preview.
photoPreview.addEventListener('load', () => {
  if (currentCompressedPhoto) photoWrap.removeAttribute('inert');
});
photoWrap.addEventListener('transitionend', (event) => {
  if (event.target === photoWrap && event.propertyName === 'grid-template-rows' && !currentCompressedPhoto) {
    photoPreview.removeAttribute('src');
  }
});

function setPreview(photo) {
  currentCompressedPhoto = photo;
  if (photo) {
    photoPreview.src = photo;
    if (photoPreview.naturalWidth) photoWrap.removeAttribute('inert');
  } else {
    photoWrap.setAttribute('inert', '');
    if (reducedMotion.matches) photoPreview.removeAttribute('src');
  }
}

document.getElementById('designPhotoInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  const statusMsg = document.getElementById('saveStatusMsg');
  if (!file) {
    setPreview(null);
    return;
  }
  if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) {
    setPreview(null);
    e.target.value = '';
    statusMsg.style.color = '#333';
    statusMsg.textContent = 'Choose an image smaller than 10 MB.';
    return;
  }
  statusMsg.textContent = '';
  setPreview(await compressImage(file));
  photoRemoved = false;
  if (!currentCompressedPhoto) {
    statusMsg.style.color = '#333';
    statusMsg.textContent = 'Could not read that photo. Try another image.';
  }
});

function getNameDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[a.length][b.length];
}

document.getElementById('designNameInput').addEventListener('input', (e) => {
  const raw = e.target.value.trim();
  const hintBox = document.getElementById('similarDesignsHint');

  if (!raw) {
    hintBox.style.display = 'none';
    hintBox.innerHTML = '';
    return;
  }

  const query = raw.toLowerCase();
  const normQuery = query.replace(/[\s\-_]+/g, '');

  const matches = allSavedDesignsCache.filter((d) => {
    const name = d.designName.trim().toLowerCase();
    const normName = name.replace(/[\s\-_]+/g, '');
    if (name.includes(query) || normName.includes(normQuery)) return true;
    if (normQuery.length >= 4 && Math.abs(normName.length - normQuery.length) <= 2) {
      return getNameDistance(normName, normQuery) <= 2;
    }
    return false;
  }).slice(0, 5);

  if (matches.length === 0) {
    hintBox.style.display = 'none';
    hintBox.innerHTML = '';
    return;
  }

  hintBox.innerHTML = '<strong>Already saved:</strong> ';
  matches.forEach((m) => {
    const chip = document.createElement('span');
    chip.textContent = m.designName;
  chip.style.cssText = 'display:inline-block; background:#f5f5f5; border:1px solid #ccc; color:#333; padding:2px 6px; border-radius:4px; margin:2px 4px 2px 0; cursor:pointer;';
    chip.addEventListener('click', () => {
      e.target.value = m.designName;
      e.target.dispatchEvent(new Event('input'));
    });
    hintBox.appendChild(chip);
  });
  hintBox.style.display = 'block';
});

const saveBox = document.getElementById('saveDesignBox');
const saveToggle = document.getElementById('openSaveBoxBtn');
const descriptionInput = document.getElementById('designDescriptionInput');
let descriptionEdited = false;

function setSaveBoxOpen(open) {
  saveBox.toggleAttribute('inert', !open);
  saveToggle.setAttribute('aria-expanded', String(open));
}

saveToggle.addEventListener('click', () => {
  if (!latestCalculation) return;
  const opening = saveBox.hasAttribute('inert');
  setSaveBoxOpen(opening);
  if (opening) document.getElementById('designNameInput').focus({ preventScroll: !reducedMotion.matches });
});

saveBox.addEventListener('transitionend', (event) => {
  if (event.target === saveBox && event.propertyName === 'grid-template-rows'
      && document.activeElement === document.getElementById('designNameInput')) {
    saveBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
});

function updateDescriptionCount() {
  document.getElementById('descriptionCount').textContent =
    `${descriptionInput.value.length} / ${descriptionInput.maxLength}`;
}

function resetDescription(value = '') {
  descriptionInput.value = value;
  descriptionEdited = false;
  const description = document.getElementById('descriptionDetails');
  if (description.open) setDetailsOpen(description, false);
  updateDescriptionCount();
}

descriptionInput.addEventListener('input', () => {
  descriptionEdited = true;
  updateDescriptionCount();
});

document.getElementById('saveDesignBtn').addEventListener('click', async () => {
  if (!latestCalculation) return;

  const nameInput = document.getElementById('designNameInput');
  const statusMsg = document.getElementById('saveStatusMsg');
  const hintBox = document.getElementById('similarDesignsHint');
  const saveButton = document.getElementById('saveDesignBtn');
  const designName = nameInput.value.trim();

  if (!designName) {
    statusMsg.style.color = '#333';
    statusMsg.textContent = 'Please enter a Design Name first.';
    nameInput.focus();
    return;
  }

  const existing = allSavedDesignsCache.find(
    (d) => d.designName.trim().toLowerCase() === designName.toLowerCase()
  );

  if (existing) {
    const ok = confirm(`A design named "${existing.designName}" already exists. Do you want to replace it?`);
    if (!ok) return;
  }

  const record = {
    ...(existing ? { id: existing.id } : {}),
    designName,
    // Keep an existing note on a name-only replacement, but allow explicit clearing.
    description: descriptionEdited ? descriptionInput.value.trim()
      : (descriptionInput.value || existing?.description || ''),
    photo: photoRemoved ? null : (currentCompressedPhoto || existing?.photo || null),
    createdAt: Date.now(),
    ...latestCalculation
  };

  saveButton.disabled = true;
  saveButton.textContent = 'Saving…';
  try {
    await addDesignToDB(record); photoRemoved = false;
    nameInput.value = '';
    resetDescription();
    document.getElementById('designPhotoInput').value = '';
    setPreview(null);
    hintBox.style.display = 'none';
    hintBox.innerHTML = '';
    setSaveBoxOpen(false);

    statusMsg.style.color = '#333';
    statusMsg.textContent = existing ? `Replaced "${designName}"!` : `Saved "${designName}"!`;
    setTimeout(() => { statusMsg.textContent = ''; }, 3000);

    await updateSavedBadge();
  } catch (err) {
    statusMsg.style.color = '#333';
    statusMsg.textContent = 'Error saving design. Storage may be full.';
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = 'Save Design & Costing';
  }
});

async function updateSavedBadge() {
  allSavedDesignsCache = await getAllDesignsFromDB();
  const savedIds = new Set(allSavedDesignsCache.map((item) => item.id));
  selectedDesignIds.forEach((id) => {
    if (!savedIds.has(id)) selectedDesignIds.delete(id);
  });
  document.getElementById('savedCountBadge').textContent = allSavedDesignsCache.length;
}

async function refreshSavedDesigns() {
  await updateSavedBadge();
  updateDesignGrid();
}

// Measure only on-screen cards, and finish reading layout before starting any motion.
function visibleCards(list) {
  const cards = new Map();
  for (const card of list.children) {
    const rect = card.getBoundingClientRect();
    if (rect.top >= window.innerHeight) break;
    if (rect.bottom > 0) cards.set(card.dataset.designId, { card, rect });
  }
  return cards;
}

function updateDesignGrid() {
  const list = document.getElementById('savedDesignsList');
  if (reducedMotion.matches || !list.animate) return renderFilteredDesigns();

  const before = visibleCards(list);
  renderFilteredDesigns();
  visibleCards(list).forEach(({ card, rect }, id) => {
    const previous = before.get(id)?.rect;
    const dx = previous ? previous.left - rect.left : 0;
    const dy = previous ? previous.top - rect.top : 8;
    if (!dx && !dy) return;
    // Fade in distant matches instead of sliding them across the entire screen.
    const nearby = previous && Math.abs(dx) <= rect.width + 16 && Math.abs(dy) <= rect.height + 16;
    card.animate([
      nearby ? { transform: `translate(${dx}px, ${dy}px)` } : { opacity: .35, transform: 'translateY(8px)' },
      { opacity: 1, transform: 'translate(0, 0)' }
    ], { duration: 240, easing: easeOut });
  });
}

function updateSelectionControls(visibleDesigns = []) {
  const countEl = document.getElementById('selectedDesignCount');
  const selectAllEl = document.getElementById('selectAllDesigns');
  const deleteButton = document.getElementById('deleteSelectedDesignsBtn');
  const selectedCount = selectedDesignIds.size;
  countEl.textContent = `${selectedCount} selected`;
  deleteButton.disabled = selectedCount === 0;

  const selectedVisibleCount = visibleDesigns.filter((item) => selectedDesignIds.has(item.id)).length;
  selectAllEl.checked = visibleDesigns.length > 0 && selectedVisibleCount === visibleDesigns.length;
  selectAllEl.indeterminate = selectedVisibleCount > 0 && selectedVisibleCount < visibleDesigns.length;
}

function escapeHTML(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderFilteredDesigns() {
  const listEl = document.getElementById('savedDesignsList');
  const searchQuery = document.getElementById('searchDesignInput').value.trim().toLowerCase();
  const pannoFilter = document.getElementById('filterPannoSelect').value;
  const sortBy = document.getElementById('sortDesignSelect').value;

  let filtered = allSavedDesignsCache.filter((item) => {
    const matchesName = item.designName.toLowerCase().includes(searchQuery);
    const matchesPanno = pannoFilter === 'all' || String(item.panno) === pannoFilter;
    return matchesName && matchesPanno;
  });

  filtered.sort((a, b) => {
    if (sortBy === 'oldest') return a.createdAt - b.createdAt;
    if (sortBy === 'costLow') return a.totalCost - b.totalCost;
    if (sortBy === 'costHigh') return b.totalCost - a.totalCost;
    if (sortBy === 'name') return a.designName.localeCompare(b.designName);
    return b.createdAt - a.createdAt; // newest
  });

  updateSelectionControls(filtered);

  if (filtered.length === 0) {
    listEl.innerHTML = '<p style="color:#666; text-align:center; grid-column:1/-1;">No saved designs found.</p>';
    return;
  }

  listEl.innerHTML = filtered.map((item) => {
    const dateStr = new Date(item.createdAt).toLocaleDateString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric'
    });

    const activeFeeders = (item.feeders || []).filter((f) => f.pick > 0);
    const feederRows = activeFeeders.length > 0
      ? activeFeeders.map((f) => `
          <tr>
            <td>F${f.feeder}</td>
            <td>${f.pick}</td>
            <td>${f.denier}D</td>
            <td>₹${f.rate}</td>
            <td>${f.cards}</td>
            <td>${f.weight}kg</td>
            <td>₹${f.cost}</td>
          </tr>`).join('')
      : '<tr><td colspan="7">No feeder picks entered</td></tr>';

    const photoHTML = item.photo
      ? `<img src="${item.photo}" class="design-thumb" alt="Design" onclick="openFullImage(this.src)">`
      : `<div class="design-no-photo">No Photo</div>`;

    return `
      <div class="design-card" data-design-id="${item.id}">
        <div class="design-card-header">
          <label class="design-select-label" aria-label="Select design">
            <input type="checkbox" class="design-select" data-design-id="${item.id}" ${selectedDesignIds.has(item.id) ? 'checked' : ''}>
          </label>
          ${photoHTML}
          <div>
            <h4 class="design-title">${escapeHTML(item.designName)}</h4>
            <div class="design-meta">${dateStr} • Panno: ${item.panno} • Pick: ${item.pick} • Len: ${item.length}</div>
            <div class="design-pills"><div class="design-cost-pill">Total Cost: ₹${item.totalCost.toFixed(2)}</div>${item.sellRate ? `<div class="design-cost-pill">Sell Rate: ₹${item.sellRate}</div>` : ''}</div>
          </div>
        </div>

        <details class="design-details">
          <summary>Costing Details</summary>
          <div class="details-body costing-body">
          <ul class="detail-list">
            <li><strong>Fabric Cut:</strong> ${item.cutMeters} m (${item.cutInches} in)</li>
            <li><strong>Warp:</strong> ${item.warpDenier}D | Tar: ${item.warpTar} | Rate: ₹${item.warpRate} → <strong>₹${item.warpCost}</strong></li>
            <li><strong>Total Cards:</strong> ${item.totalCards} | <strong>Avg Pick:</strong> ${item.avgPick}</li>
            <li><strong>Job Rate:</strong> ₹${item.jobRate} | <strong>Fixed Cost:</strong> ₹${item.fixedCost}</li>
            ${item.sellRate ? `<li><strong>Sell Job: ${item.sellJob != null ? '₹' + item.sellJob : '—'}</strong></li>` : ''}
          </ul>
          <table class="mini-table">
            <thead>
              <tr>
                <th>Fdr</th>
                <th>Pick</th>
                <th>Den</th>
                <th>Rate</th>
                <th>Cards</th>
                <th>Wt</th>
                <th>Cost</th>
              </tr>
            </thead>
            <tbody>${feederRows}</tbody>
          </table>
          ${item.description ? `
            <details class="description">
              <summary>Description</summary>
              <div class="details-body"><p>${escapeHTML(item.description)}</p></div>
            </details>` : ''}
          </div>
        </details>

        <div class="card-actions">
          <button type="button" class="btn-load" onclick="loadSavedDesign(${item.id})">Load into Calculator</button>
          <button type="button" class="btn-delete" onclick="removeSavedDesign(${item.id})">Delete</button>
        </div>
      </div>
    `;
  }).join('');
}

const imageModal = document.getElementById('imgModal');

function openFullImage(src) {
  document.getElementById('imgModalSrc').src = src;
  imageModal.classList.add('is-open');
}

function closeFullImage() {
  imageModal.classList.remove('is-open');
}

imageModal.addEventListener('click', closeFullImage);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeFullImage();
});

async function loadSavedDesign(id) {
  const item = allSavedDesignsCache.find((d) => d.id === id);
  if (!item) return;

  document.getElementById('pick').value = item.pick;
  document.getElementById('panno').value = item.panno;
  document.getElementById('length').value = item.length;
  document.getElementById('warpDenier').value = item.warpDenier;
  document.getElementById('warpTar').value = item.warpTar;
  document.getElementById('warpCostInput').value = item.warpRate;
  document.getElementById('jobRate').value = item.jobRate;
  document.getElementById('fixedCost').value = item.fixedCost;
  document.getElementById('sellRate').value = item.sellRate || '';

  for (let feeder = 1; feeder <= 8; feeder++) {
    document.getElementById(`pick${feeder}`).value = '';
  }
  (item.feeders || []).forEach((f) => {
    if (!Number.isInteger(Number(f.feeder)) || Number(f.feeder) < 1 || Number(f.feeder) > 8) return;
    document.getElementById(`pick${f.feeder}`).value = f.pick ?? '';
    document.getElementById(`feeder${f.feeder}Denier`).value = f.denier ?? '';
    document.getElementById(`feeder${f.feeder}Rate`).value = f.rate ?? '';
  });

  // Restore the editable design information.
  document.getElementById('designNameInput').value = item.designName || ''; photoRemoved = false;
  resetDescription(item.description || '');
  document.getElementById('designPhotoInput').value = '';
  setPreview(item.photo || null);
  const hintBox = document.getElementById('similarDesignsHint');
  if (hintBox) hintBox.style.display = 'none';
  setSaveBoxOpen(true);

  update();
  switchTab('calc');
}

async function removeSavedDesign(id) {
  if (!confirm('Delete this saved design?')) return;
  await deleteDesignFromDB(id);
  selectedDesignIds.delete(id);
  await refreshSavedDesigns();
}

document.getElementById('selectAllDesigns').addEventListener('change', (e) => {
  const visibleIds = new Set();
  document.querySelectorAll('#savedDesignsList .design-select').forEach((checkbox) => {
    const id = Number(checkbox.dataset.designId);
    visibleIds.add(id);
    checkbox.checked = e.target.checked;
    if (checkbox.checked) selectedDesignIds.add(id);
    else selectedDesignIds.delete(id);
  });
  updateSelectionControls(allSavedDesignsCache.filter(item => visibleIds.has(item.id)));
});

document.getElementById('savedDesignsList').addEventListener('change', (e) => {
  if (!e.target.matches('.design-select')) return;
  const id = Number(e.target.dataset.designId);
  if (e.target.checked) selectedDesignIds.add(id);
  else selectedDesignIds.delete(id);
  updateSelectionControls(Array.from(document.querySelectorAll('#savedDesignsList .design-select'))
    .map((checkbox) => allSavedDesignsCache.find((item) => item.id === Number(checkbox.dataset.designId)))
    .filter(Boolean));
});

document.getElementById('deleteSelectedDesignsBtn').addEventListener('click', async (e) => {
  const visibleIds = Array.from(document.querySelectorAll('#savedDesignsList .design-select')).map((cb) => Number(cb.dataset.designId)); const ids = visibleIds.filter((id) => selectedDesignIds.has(id));
  if (!ids.length || !confirm(`Delete all ${ids.length} selected designs? This cannot be undone.`)) return;

  const button = e.currentTarget;
  const status = document.getElementById('bulkDeleteStatus');
  button.disabled = true;
  button.textContent = 'Deleting…';
  status.textContent = '';
  try {
    await deleteDesignsFromDB(ids);
    ids.forEach((id) => selectedDesignIds.delete(id));
    await refreshSavedDesigns();
  } catch (err) {
    status.textContent = 'Could not delete the selected designs. Please try again.';
    renderFilteredDesigns();
  } finally {
    button.textContent = 'Delete Selected';
  }
});

// Search & Filter Event Listeners
document.getElementById('searchDesignInput').addEventListener('input', updateDesignGrid);
document.getElementById('filterPannoSelect').addEventListener('change', updateDesignGrid);
document.getElementById('sortDesignSelect').addEventListener('change', updateDesignGrid);

// Keep each disclosure open while its content is animating, including on Safari.
const detailsAnimations = new WeakMap();

function setDetailsOpen(details, open) {
  const running = detailsAnimations.get(details);
  if (running) {
    if (running.open !== open) {
      running.open = open;
      details.classList.toggle('is-closing', !open);
      running.animation.reverse();
    }
    return;
  }

  const body = details.querySelector(':scope > .details-body');
  if (!body?.animate || reducedMotion.matches) {
    details.open = open;
    return;
  }

  details.open = true;
  details.classList.add('is-animating');
  details.classList.toggle('is-closing', !open);
  const fullHeight = body.getBoundingClientRect().height + 'px';
  const animation = body.animate(
    { height: open ? ['0px', fullHeight] : [fullHeight, '0px'] },
    { duration: details.classList.contains('description') ? 260 : 340,
      easing: 'cubic-bezier(.3, .04, .2, 1)', fill: 'both' }
  );
  const state = { open, animation };
  detailsAnimations.set(details, state);
  animation.onfinish = () => {
    details.open = state.open;
    details.classList.remove('is-animating', 'is-closing');
    animation.cancel();
    detailsAnimations.delete(details);
  };
}

// Delegate clicks so newly saved, filtered and sorted cards work the same way.
document.addEventListener('click', (event) => {
  const summary = event.target.closest('#materialCostDetails > summary, .design-details > summary, .description > summary');
  if (!summary) return;
  event.preventDefault();
  const details = summary.parentElement;
  const opening = !(detailsAnimations.get(details)?.open ?? details.open);
  if (opening && details.classList.contains('design-details')) {
    document.querySelectorAll('#savedDesignsList .design-details[open]').forEach((other) => {
      if (other !== details) setDetailsOpen(other, false);
    });
  }
  setDetailsOpen(details, opening);
});

// Initialize on DOM load
window.addEventListener('DOMContentLoaded', async () => {
  loadInputs();

  document.querySelectorAll('#calculatorPage input[type="number"], #calculatorPage select').forEach((el) => {
    if (DIGIT_LIMITS[el.id]) limitDigits(el, DIGIT_LIMITS[el.id]);
    el.addEventListener('input', update);
    el.addEventListener('change', update);
  });

  update();
  await updateSavedBadge();

  if (getStoredValue('activeTab') === 'saved') {
    switchTab('saved');
  }
});

// Move focus to next input when pressing Enter
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.closest('#calculatorPage')) {
    const inputs = Array.from(document.querySelectorAll('#calculatorPage input[type="number"], #calculatorPage select')).filter((el) => !el.disabled && el.offsetParent !== null);
    const currentIndex = inputs.indexOf(e.target);

    if (currentIndex > -1 && currentIndex < inputs.length - 1) {
      e.preventDefault();
      const nextInput = inputs[currentIndex + 1];
      nextInput.focus();

      if (nextInput.setSelectionRange && nextInput.value.length) {
        const len = nextInput.value.length;
        nextInput.setSelectionRange(len, len);
      }
    }
  }
});

// ==========================================
// 4. AUTO-UPDATE + REMOTE ON/OFF SWITCH (controlled by status.json)
// ==========================================
(function () {
  const CHECK_EVERY_MS = 1 * 60 * 1000;
  let loadedVersion = getStoredValue('appVersion');
  let lockBox = null;

  function lockApp(message) {
    const text = message || 'This app is currently unavailable.';
    if (!lockBox) {
      lockBox = document.createElement('div');
      lockBox.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fff;color:#222;display:flex;align-items:center;justify-content:center;text-align:center;padding:24px;font-size:18px;font-weight:bold;';
      document.body.appendChild(lockBox);
    }
    lockBox.textContent = text;
    setStoredValue('appLocked', text);
  }

  function unlockApp() {
    if (lockBox) { lockBox.remove(); lockBox = null; }
    setStoredValue('appLocked', '');
  }

  // Only reload when the user is not in the middle of saving or selecting
  function isSafeToReload() {
    const nameInput = document.getElementById('designNameInput');
    const saveOpen = !saveBox.hasAttribute('inert');
    const typedName = nameInput && nameInput.value.trim() !== '';
    return !saveOpen && !typedName && !descriptionInput.value.trim() && !currentCompressedPhoto && selectedDesignIds.size === 0;
  }

  function refreshOfflineCopy() {
    const worker = navigator.serviceWorker?.controller;
    if (!worker) return Promise.resolve(true);
    return new Promise(resolve => {
      const channel = new MessageChannel();
      const finish = ok => {
        clearTimeout(timeout);
        channel.port1.close();
        resolve(ok);
      };
      const timeout = setTimeout(() => finish(false), 15000);
      channel.port1.onmessage = event => finish(event.data === true);
      worker.postMessage('refresh-calculator', [channel.port2]);
    });
  }

  async function checkStatus() {
    if (navigator.onLine === false) return;
    try {
      const res = await fetch('status.json', { cache: 'no-store' });
      if (!res.ok) return;
      const status = await res.json();

      if (status.enabled === false) { lockApp(status.message); return; }
      unlockApp();

      const version = String(status.version);
      if (loadedVersion === null) {
        loadedVersion = version;
        setStoredValue('appVersion', version);
        return;
      }

      if (version !== loadedVersion && isSafeToReload()) {
        if (!await refreshOfflineCopy() || !isSafeToReload()) return;
        loadedVersion = version;
        setStoredValue('appVersion', version);
        location.reload();
      }
    } catch (err) {
      // Offline or status.json missing: do nothing
    }
  }

  const savedLock = getStoredValue('appLocked');
  if (savedLock) lockApp(savedLock);

  checkStatus();
  window.addEventListener('online', checkStatus);
  setInterval(checkStatus, CHECK_EVERY_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkStatus();
  });
})();

// ==========================================
// 5. REMOVE PHOTO BUTTON (Save Design box)
// ==========================================
let photoRemoved = false;

document.getElementById('removePhotoBtn').addEventListener('click', () => {
  setPreview(null);
  photoRemoved = true;
  document.getElementById('designPhotoInput').value = '';
  document.getElementById('saveStatusMsg').textContent = '';
});

