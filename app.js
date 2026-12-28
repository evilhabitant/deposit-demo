(() => {
  'use strict';

  const DESIGN_W = 390;
  const DESIGN_H = 848;
  const STORAGE_KEY = 'tbank-deposit-demo-v2';
  const CONTRACT = '3109269835';
  const TOP_UP_LINK = 'https://www.tbank-online.com/deposit/3109269835';
  const CARD_NAME = 'Black Premium';
  const INTEREST_RATE_PERCENT = 11.5;
  const ELAPSED_MONTHS = 2;

  const app = document.getElementById('app');
  const deviceShell = document.getElementById('deviceShell');
  const deskCaption = document.getElementById('deskCaption');
  const overviewBody = document.getElementById('overviewBody');
  const transactionsBody = document.getElementById('transactionsBody');
  const screenStack = document.getElementById('screenStack');
  const sheetLayer = document.getElementById('sheetLayer');
  const tabbar = document.querySelector('.tabbar');
  const toastEl = document.getElementById('toast');
  const statusTime = document.getElementById('statusTime');
  const statusBattery = document.getElementById('statusBattery');
  const batteryFill = document.getElementById('batteryFill');

  const screens = {};
  document.querySelectorAll('.screen[data-screen]').forEach((screen) => {
    screens[screen.dataset.screen] = screen;
  });

  const SCREEN_META = {
    overview: { title: () => `${state.depositName} — interactive demo`, tab: 'main', time: '03:08', battery: 51 },
    transactions: { title: () => 'Transactions — interactive demo', tab: 'main', time: '03:09', battery: 50 },
    products: { title: () => 'Products — interactive demo', tab: 'main', time: '03:09', battery: 50 },
    payments: { title: () => 'Payments — interactive demo', tab: 'payments', time: '03:09', battery: 50 },
    city: { title: () => 'City — interactive demo', tab: 'city', time: '03:09', battery: 50 },
    chat: { title: () => 'Chat — interactive demo', tab: 'chat', time: '03:09', battery: 50 },
    hub: { title: () => 'Hub — interactive demo', tab: 'hub', time: '03:09', battery: 50 },
  };

  /* ── State ───────────────────────────────────────────────── */

  function calculateInterestSchedule(balanceKopecks) {
    // The displayed balance already includes both monthly credits. Calculate
    // with full precision, then round only the amounts that are posted.
    const balance = Math.max(0, Number(balanceKopecks) || 0);
    const monthlyRate = INTEREST_RATE_PERCENT / 100 / 12;
    const openingBalance = balance / Math.pow(1 + monthlyRate, ELAPSED_MONTHS);
    let runningBalance = openingBalance;
    const credits = [];

    for (let month = 0; month < ELAPSED_MONTHS; month += 1) {
      const interest = runningBalance * monthlyRate;
      credits.push(Math.round(interest));
      runningBalance += interest;
    }

    return {
      credits,
      total: credits.reduce((sum, value) => sum + value, 0),
      nextMonthly: Math.round(balance * monthlyRate),
    };
  }

  function createInterestGroups(credits) {
    const novemberCredit = credits[0] ?? 0;
    const decemberCredit = credits[1] ?? novemberCredit;

    // The statement contains only the monthly interest credits on the 4th.
    // With "Keep on deposit" the December credit is larger than November:
    // interest from November is already part of the balance used in December.
    return [
      {
        date: '2026-12-04',
        label: '4 December',
        items: [
          {
            id: 'tx-04-interest',
            title: 'Проценты по вкладу',
            subtitle: 'Interest',
            amount: decemberCredit,
            kind: 'percent',
          },
        ],
      },
      {
        date: '2026-11-04',
        label: '4 November',
        items: [
          {
            id: 'tx-11-interest',
            title: 'Проценты по вкладу',
            subtitle: 'Interest',
            amount: novemberCredit,
            kind: 'percent',
          },
        ],
      },
    ];
  }

  function createDefaultState() {
    const balance = 122156780;
    const interest = calculateInterestSchedule(balance);
    return {
      version: 5,
      balance,
      cardBalance: 468992,
      profit: interest.total,
      analytics: interest.nextMonthly,
      depositName: 'Deposit',
      renewal: true,
      interestMode: 'keep',
      addedCurrency: null,
      people: [],
      txGroups: createInterestGroups(interest.credits),
    };
  }

  function loadState() {
    const fallback = createDefaultState();
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !Number.isFinite(parsed.balance) || !Array.isArray(parsed.txGroups)) {
        return fallback;
      }
      const storedVersion = Number(parsed.version) || 0;
      const merged = { ...fallback, ...parsed };
      if (!Array.isArray(merged.people)) merged.people = [];

      // v5 sets the final balance to 1 221 567,80 ₽ and rebuilds the
      // two-month capitalization schedule from 4 October at 11.5%
      // (November is smaller than December). Older withdrawal history is
      // replaced; user settings (name, people, details) stay intact.
      if (storedVersion < 5) {
        merged.balance = fallback.balance;
        merged.txGroups = fallback.txGroups;
        merged.profit = fallback.profit;
        merged.analytics = fallback.analytics;
        merged.version = 5;
      }

      return merged;
    } catch (error) {
      return fallback;
    }
  }

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      // The demo keeps working even if storage is unavailable.
    }
  }

  let state = loadState();
  let currentScreen = 'overview';
  let overviewScrollPosition = 0;
  let sheetPreviousFocus = null;
  let sheetCleanup = null;
  let sheetKeyHandler = null;
  let sheetCloseTimer = 0;
  let toastTimer = 0;
  let scrollFrame = 0;
  let deferredInstallPrompt = null;
  let installCompleted = false;

  /* ── Formatting ──────────────────────────────────────────── */

  const nfCache = new Map();

  function getNumberFormatter(min, max) {
    const key = `${min}:${max}`;
    if (!nfCache.has(key)) {
      nfCache.set(key, new Intl.NumberFormat('ru-RU', {
        minimumFractionDigits: min,
        maximumFractionDigits: max,
      }));
    }
    return nfCache.get(key);
  }

  function formatKopecks(kopecks, { alwaysDecimals = false, neverDecimals = false } = {}) {
    const abs = Math.abs(Number(kopecks) || 0);
    const hasDecimals = abs % 100 !== 0;
    let min = 0;
    let max = 2;
    if (alwaysDecimals) {
      min = 2;
      max = 2;
    } else if (neverDecimals) {
      min = 0;
      max = 0;
    } else {
      min = hasDecimals ? 2 : 0;
      max = 2;
    }
    const value = (Number(kopecks) || 0) / 100;
    let formatted = getNumberFormatter(min, max).format(value);
    formatted = formatted.replace('-', '−');
    return `${formatted}\u00A0₽`;
  }

  function formatSignedAmount(kopecks) {
    const number = Number(kopecks) || 0;
    const sign = number > 0 ? '+' : number < 0 ? '−' : '';
    return `${sign}${formatKopecks(Math.abs(number))}`;
  }

  function formatRubles(value) {
    return `${getNumberFormatter(0, 0).format(Number(value) || 0)}\u00A0₽`;
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[character]));
  }

  function toDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function dateFromKey(key) {
    const [year, month, day] = String(key).split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  function labelFromDateKey(key) {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' }).format(dateFromKey(key));
  }

  function longDateFromKey(key) {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(dateFromKey(key));
  }

  function initialsOf(name) {
    const text = String(name || '').trim();
    if (!text) return '?';
    const parts = text.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
    }
    return text.slice(0, 1).toUpperCase();
  }

  /* ── Rendering ───────────────────────────────────────────── */

  function updateOverviewNumbers() {
    const formatted = formatKopecks(state.balance, { alwaysDecimals: true });
    const profit = formatKopecks(state.profit, { alwaysDecimals: true });
    const analytics = formatKopecks(state.analytics, { alwaysDecimals: true });
    const balanceDigits = Math.floor(Math.abs(state.balance) / 100).toString().length;

    const heroBalance = document.getElementById('heroBalance');
    const topbarBalance = document.getElementById('topbarBalance');
    const productBalance = document.getElementById('productDepositBalance');

    if (heroBalance) {
      heroBalance.textContent = formatted;
      heroBalance.classList.toggle('balance--compact', balanceDigits > 7);
    }
    if (topbarBalance) topbarBalance.textContent = formatted;
    if (productBalance) productBalance.textContent = formatted;

    const profitPill = document.querySelector('.profit-pill');
    if (profitPill) profitPill.textContent = `+${profit}`;

    const analyticsChip = document.querySelector('.amount-chip');
    if (analyticsChip) analyticsChip.textContent = analytics;

    const interestDeposited = document.getElementById('interestDeposited');
    if (interestDeposited) {
      const decemberGroup = state.txGroups.find((group) => group.date === '2026-12-04');
      const decemberCredit = decemberGroup?.items?.[0]?.amount;
      const amount = Number.isFinite(decemberCredit) ? decemberCredit : state.analytics;
      interestDeposited.textContent = `${formatKopecks(amount, { alwaysDecimals: true })} deposited in December`;
    }

    const depositName = state.depositName || 'Deposit';
    ['heroDepositName', 'topbarDepositName', 'productDepositName'].forEach((id) => {
      const node = document.getElementById(id);
      if (node) node.textContent = depositName;
    });

    const heroTitle = document.querySelector('.hero__title');
    if (heroTitle) heroTitle.textContent = depositName;

    updatePeopleChips();
    updateDetailsUI();
  }

  function updatePeopleChips() {
    const container = document.getElementById('peopleChips');
    if (!container) return;
    if (!Array.isArray(state.people) || state.people.length === 0) {
      container.hidden = true;
      container.innerHTML = '';
      return;
    }
    container.hidden = false;
    container.innerHTML = state.people.map((person) => {
      const name = typeof person === 'string' ? person : person.name;
      return `<span class="person-chip"><span class="person-chip__avatar">${escapeHtml(initialsOf(name))}</span>${escapeHtml(name)}</span>`;
    }).join('');
  }

  function updateDetailsUI() {
    const renewalValue = document.getElementById('renewalValue');
    const interestValue = document.getElementById('interestValue');
    const currencyValue = document.getElementById('currencyValue');
    if (renewalValue) renewalValue.textContent = state.renewal ? 'Enabled' : 'Disabled';
    if (interestValue) interestValue.textContent = state.interestMode === 'card' ? 'Withdraw to card' : 'Keep on deposit';
    if (currencyValue) {
      const currency = state.addedCurrency || '';
      currencyValue.textContent = currency;
      currencyValue.hidden = !currency;
    }
  }

  function renderTransactions() {
    if (!transactionsBody) return;
    const groups = Array.isArray(state.txGroups) ? state.txGroups : [];
    if (!groups.length) {
      transactionsBody.innerHTML = '<div class="tab-body"><p class="page-lead">No operations yet.</p></div>';
      return;
    }

    transactionsBody.innerHTML = groups.map((group) => {
      const dateLabel = group.label || labelFromDateKey(group.date);
      const rows = (Array.isArray(group.items) ? group.items : []).map((item) => {
        const iconId = item.kind === 'percent' ? 'i-percent' : 'i-bank';
        const positiveClass = (Number(item.amount) || 0) > 0 ? ' tx-amount--positive' : '';
        const accessibleTitle = item.fullTitle || item.title;
        return `
          <button type="button" class="tx-row" data-action="open-transaction" data-tx-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(accessibleTitle)} ${escapeHtml(formatSignedAmount(item.amount))}">
            <span class="tx-icon"><svg class="icon" viewBox="0 0 24 24"><use href="#${iconId}"></use></svg></span>
            <span class="tx-main">
              <span class="tx-title">${escapeHtml(item.title)}</span>
              <span class="tx-sub">${escapeHtml(item.subtitle)}</span>
            </span>
            <span class="tx-side">
              <span class="tx-amount${positiveClass}">${escapeHtml(formatSignedAmount(item.amount))}</span>
              <span class="tx-kind">Deposit</span>
            </span>
          </button>`;
      }).join('');
      return `<div class="tx-group"><h2 class="tx-date">${escapeHtml(dateLabel)}</h2>${rows}</div>`;
    }).join('');

  }

  function updateTabbarForScreen(name) {
    const meta = SCREEN_META[name] || SCREEN_META.overview;
    const activeTab = meta.tab;
    document.querySelectorAll('.tab-item[data-tab]').forEach((item) => {
      const isActive = item.dataset.tab === activeTab;
      item.classList.toggle('is-active', isActive);
      if (isActive) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
  }

  function updateStatusForScreen(name) {
    const meta = SCREEN_META[name] || SCREEN_META.overview;
    if (statusTime) statusTime.textContent = meta.time;
    if (statusBattery) statusBattery.textContent = String(meta.battery);
    if (batteryFill) batteryFill.style.width = `${meta.battery}%`;
  }

  function updateDocumentTitle() {
    const meta = SCREEN_META[currentScreen] || SCREEN_META.overview;
    document.title = typeof meta.title === 'function' ? meta.title() : meta.title;
  }

  function refreshInterface() {
    updateOverviewNumbers();
    renderTransactions();
    updateDocumentTitle();
  }

  function bumpBalance() {
    const heroBalance = document.getElementById('heroBalance');
    if (!heroBalance) return;
    heroBalance.classList.remove('is-bumping');
    // Restart the keyframe even when two actions happen in quick succession.
    void heroBalance.offsetWidth;
    heroBalance.classList.add('is-bumping');
  }

  /* ── Status bar, screen transitions, scrolling ────────────── */

  function syncOverviewChrome() {
    const scrolled = currentScreen === 'overview' && overviewBody.scrollTop > 8;
    app.classList.toggle('is-scrolled', scrolled);
  }

  function handleOverviewScroll() {
    if (currentScreen !== 'overview') return;
    if (scrollFrame) return;
    scrollFrame = window.requestAnimationFrame(() => {
      scrollFrame = 0;
      syncOverviewChrome();
    });
  }

  function setScreen(name, { restoreOverview = false, overviewTop = false } = {}) {
    if (!screens[name]) return;

    if (name === 'overview' && currentScreen === 'overview') {
      if (overviewTop) {
        overviewBody.scrollTop = 0;
        syncOverviewChrome();
      }
      return;
    }

    if (name === currentScreen) {
      if (overviewTop) {
        const body = screens[name].querySelector('.screen-body');
        if (body) body.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }

    if (currentScreen === 'overview') {
      overviewScrollPosition = overviewBody.scrollTop;
    }

    app.classList.remove('is-scrolled');
    const previous = screens[currentScreen];
    const next = screens[name];
    if (previous) previous.classList.remove('is-active');
    if (next) next.classList.add('is-active');

    currentScreen = name;
    app.dataset.screen = name;

    if (name === 'overview') {
      overviewBody.scrollTop = restoreOverview ? overviewScrollPosition : 0;
    } else if (name === 'transactions') {
      transactionsBody.scrollTop = 0;
    }

    updateTabbarForScreen(name);
    updateStatusForScreen(name);
    updateDocumentTitle();

    if (name === 'overview') {
      window.requestAnimationFrame(syncOverviewChrome);
    } else {
      app.classList.remove('is-scrolled');
    }
  }

  function goHomeTop() {
    if (currentScreen === 'overview') {
      overviewBody.scrollTop = 0;
      syncOverviewChrome();
    } else {
      setScreen('overview', { overviewTop: true });
    }
  }

  function handleBack() {
    if (sheetLayer.classList.contains('is-open')) {
      closeSheet();
      return;
    }
    if (currentScreen === 'transactions' || currentScreen === 'products') {
      setScreen('overview', { restoreOverview: true });
    } else if (currentScreen === 'overview') {
      setScreen('products');
    }
  }

  function handleTab(tabName) {
    if (tabName === 'main') {
      if (currentScreen === 'overview') {
        overviewBody.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setScreen('overview', { overviewTop: true });
      }
      return;
    }

    if (!screens[tabName]) return;
    if (currentScreen === tabName) {
      const body = screens[tabName].querySelector('.screen-body');
      if (body) body.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      setScreen(tabName);
    }
  }

  /* ── Viewport scaling and phone frame ────────────────────── */

  function getLargeViewportHeight() {
    if (isStandaloneApp()) {
      const probe = document.getElementById('viewportProbe');
      const measured = probe ? probe.getBoundingClientRect().height : 0;
      if (measured > 0) return measured;
    }
    return window.innerHeight;
  }

  function layoutViewport() {
    const vw = window.innerWidth;
    const vh = getLargeViewportHeight();
    const ratio = vh / vw;

    // A phone-like portrait area gets the app edge-to-edge. Everything else
    // gets a framed handset so the design stays comfortable on a desktop.
    const fullBleed = vw <= 720 && ratio >= 1.65 && ratio <= 2.5;

    if (fullBleed) {
      const scale = vw / DESIGN_W;
      const logicalHeight = vh / scale;
      deviceShell.classList.add('is-fullbleed');
      deviceShell.classList.remove('is-framed');
      deviceShell.style.left = '0px';
      deviceShell.style.top = '0px';
      deviceShell.style.width = `${vw}px`;
      deviceShell.style.height = `${vh}px`;
      deviceShell.style.transform = 'none';
      app.style.height = `${logicalHeight}px`;
      app.style.transform = `scale(${scale})`;
      app.style.transformOrigin = 'top left';
      deskCaption.classList.add('is-hidden');
    } else {
      const scale = Math.min((vw - 40) / DESIGN_W, (vh - 40) / DESIGN_H, 1.15);
      const shellWidth = DESIGN_W * scale;
      const shellHeight = DESIGN_H * scale;
      const left = (vw - shellWidth) / 2;
      const top = (vh - shellHeight) / 2;

      deviceShell.classList.add('is-framed');
      deviceShell.classList.remove('is-fullbleed');
      deviceShell.style.left = `${left}px`;
      deviceShell.style.top = `${top}px`;
      deviceShell.style.width = `${shellWidth}px`;
      deviceShell.style.height = `${shellHeight}px`;
      deviceShell.style.transform = 'none';
      app.style.height = `${DESIGN_H}px`;
      app.style.transform = `scale(${scale})`;
      app.style.transformOrigin = 'top left';
      deskCaption.classList.toggle('is-hidden', vw < 860 || vh < 560);
    }
  }

  function queueLayout() {
    window.requestAnimationFrame(layoutViewport);
  }

  /* ── Toast & clipboard ───────────────────────────────────── */

  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add('is-visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove('is-visible');
    }, 2400);
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) {
      // Fall through to the legacy copy path.
    }

    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-1000px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const copied = document.execCommand('copy');
      area.remove();
      return copied;
    } catch (error) {
      return false;
    }
  }

  async function shareContract() {
    const text = `Contract number ${CONTRACT}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Bank details', text });
        return;
      } catch (error) {
        if (error && error.name === 'AbortError') return;
      }
    }
    const copied = await copyText(text);
    showToast(copied ? 'Contract number copied' : 'Couldn’t copy the contract number');
  }

  /* ── PWA ─────────────────────────────────────────────────── */

  function isStandaloneApp() {
    const standaloneDisplay = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
    const iosStandalone = window.navigator.standalone === true;
    return Boolean(standaloneDisplay || iosStandalone);
  }

  function updateInstallUI() {
    const card = document.getElementById('installCard');
    if (!card) return;
    card.hidden = isStandaloneApp() || installCompleted;
  }

  function openInstallInstructionsSheet() {
    openSheet({
      title: 'Install app',
      subtitle: 'Use your browser’s install option. The app opens without browser tabs.',
      body: `
        <div class="info-card">
          <div class="info-card__head">
            <span class="info-icon"><svg class="icon" viewBox="0 0 24 24"><use href="#i-share"></use></svg></span>
            <div>
              <span class="info-card__title">Install from your browser</span>
              <p class="info-card__desc">No store download is needed. The browser keeps the files on this device.</p>
            </div>
          </div>
        </div>
        <div class="article" style="margin-top:14px">
          <p><strong>Windows · Chrome / Edge</strong><br>Click the install icon in the address bar, or open the browser menu → Install app / Install this site as an app.</p>
          <p><strong>Android · Chrome</strong><br>Open the browser menu (three dots) → Install app (or Add to Home screen).</p>
          <p><strong>iPhone / iPad · Safari</strong><br>Tap Share → Add to Home Screen.</p>
          <p><strong>Яндекс Браузер</strong><br>Меню браузера → «Установить приложение».</p>
        </div>
        <p class="article__note">On this computer the demo can be installed from the current address. A phone needs the site over HTTPS (or localhost on that device) for the PWA to install.</p>
        <button class="primary-button" type="button" data-action="close-sheet">Got it</button>`,
    });
  }

  async function handleInstallApp() {
    if (isStandaloneApp()) {
      updateInstallUI();
      return;
    }

    if (!deferredInstallPrompt) {
      openInstallInstructionsSheet();
      return;
    }

    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;

    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice && choice.outcome === 'accepted') {
        installCompleted = true;
        showToast('App installed');
      } else {
        showToast('Installation cancelled');
      }
    } catch (error) {
      openInstallInstructionsSheet();
    }

    updateInstallUI();
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Installing the PWA is optional; the demo itself keeps working.
    });
  }

  /* ── Sheets ──────────────────────────────────────────────── */

  function getSheetFocusable(panel) {
    return Array.from(panel.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
    )).filter((element) => element.getClientRects().length > 0 || element === document.activeElement);
  }

  function handleSheetKeydown(event) {
    if (!sheetLayer.classList.contains('is-open')) return;
    const panel = sheetLayer.querySelector('.sheet-panel');
    if (!panel) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      closeSheet();
      return;
    }

    if (event.key === 'Tab') {
      const focusable = getSheetFocusable(panel);
      if (!focusable.length) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey) {
        if (document.activeElement === first || !panel.contains(document.activeElement)) {
          event.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  function presentOverlay(markup, onMount = null) {
    window.clearTimeout(sheetCloseTimer);
    const wasOpen = sheetLayer.classList.contains('is-open') && sheetLayer.innerHTML.trim() !== '';

    if (sheetCleanup) {
      sheetCleanup();
      sheetCleanup = null;
    }

    if (!wasOpen) {
      sheetPreviousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (screenStack) screenStack.inert = true;
      if (tabbar) tabbar.inert = true;
    }

    if (sheetKeyHandler) {
      document.removeEventListener('keydown', sheetKeyHandler);
      sheetKeyHandler = null;
    }

    sheetLayer.innerHTML = `<div class="sheet-backdrop" data-action="close-sheet" aria-hidden="true"></div>${markup}`;

    sheetKeyHandler = handleSheetKeydown;
    document.addEventListener('keydown', sheetKeyHandler);

    if (onMount) onMount(sheetLayer);

    window.requestAnimationFrame(() => {
      sheetLayer.classList.add('is-open');
      window.requestAnimationFrame(() => {
        const panel = sheetLayer.querySelector('.sheet-panel');
        if (!panel) return;
        const autofocus = panel.querySelector('[data-autofocus]');
        const closeButton = panel.querySelector('.sheet-close');
        const target = autofocus || closeButton || panel.querySelector('button');
        if (target && typeof target.focus === 'function') {
          target.focus({ preventScroll: true });
        }
      });
    });
  }

  function openSheet({ title, subtitle = '', body = '', onMount = null }) {
    const markup = `
      <section class="sheet-panel" role="dialog" aria-modal="true" aria-labelledby="sheetTitle">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <header class="sheet-header">
          <div>
            <h2 class="sheet-title" id="sheetTitle">${escapeHtml(title)}</h2>
            ${subtitle ? `<p class="sheet-subtitle">${escapeHtml(subtitle)}</p>` : ''}
          </div>
          <button class="sheet-close" type="button" data-action="close-sheet" aria-label="Close">
            <svg class="icon" viewBox="0 0 24 24"><use href="#i-close"></use></svg>
          </button>
        </header>
        <div class="sheet-body">${body}</div>
      </section>`;
    presentOverlay(markup, onMount);
  }

  function closeSheet() {
    if (!sheetLayer) return;
    const wasOpen = sheetLayer.classList.contains('is-open');
    sheetLayer.classList.remove('is-open');
    if (sheetKeyHandler) {
      document.removeEventListener('keydown', sheetKeyHandler);
      sheetKeyHandler = null;
    }
    if (sheetCleanup) {
      sheetCleanup();
      sheetCleanup = null;
    }
    if (screenStack) screenStack.inert = false;
    if (tabbar) tabbar.inert = false;

    if (wasOpen && sheetPreviousFocus && sheetPreviousFocus.isConnected) {
      sheetPreviousFocus.focus({ preventScroll: true });
    } else if (wasOpen) {
      const fallback = document.querySelector('.tab-item.is-active');
      if (fallback && typeof fallback.focus === 'function') fallback.focus({ preventScroll: true });
    }
    sheetPreviousFocus = null;

    window.clearTimeout(sheetCloseTimer);
    sheetCloseTimer = window.setTimeout(() => {
      if (!sheetLayer.classList.contains('is-open')) {
        sheetLayer.innerHTML = '';
      }
    }, 340);
  }

  /* ── Sheet content builders ──────────────────────────────── */

  function optionRow({ action, value, title, description, selected = false, symbol = '' }) {
    return `
      <button type="button" class="option-row${selected ? ' is-selected' : ''}" data-action="${escapeHtml(action)}" data-value="${escapeHtml(value)}">
        <span class="currency-select">
          ${symbol ? `<span class="currency-symbol">${escapeHtml(symbol)}</span>` : ''}
          <span class="option-row__copy">
            <span class="option-row__title">${escapeHtml(title)}</span>
            ${description ? `<span class="option-row__desc">${escapeHtml(description)}</span>` : ''}
          </span>
        </span>
        <span class="option-check" aria-hidden="true"><svg class="icon" viewBox="0 0 24 24"><use href="#i-check"></use></svg></span>
      </button>`;
  }

  function buildQrSvg() {
    const modules = 29;
    const quiet = 2;
    const total = modules + quiet * 2;
    const matrix = Array.from({ length: modules }, () => Array(modules).fill(false));

    const inFinderZone = (x, y) => (
      (x < 8 && y < 8) ||
      (x >= modules - 8 && y < 8) ||
      (x < 8 && y >= modules - 8)
    );

    const drawFinder = (originX, originY) => {
      for (let y = 0; y < 7; y += 1) {
        for (let x = 0; x < 7; x += 1) {
          const border = x === 0 || x === 6 || y === 0 || y === 6;
          const center = x >= 2 && x <= 4 && y >= 2 && y <= 4;
          matrix[originY + y][originX + x] = border || center;
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(modules - 7, 0);
    drawFinder(0, modules - 7);

    // A deterministic pattern gives the mark the right QR rhythm without
    // pretending that a scan can open a real bank page.
    let seed = 0x31092698;
    const nextRandom = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let y = 0; y < modules; y += 1) {
      for (let x = 0; x < modules; x += 1) {
        if (inFinderZone(x, y)) continue;
        matrix[y][x] = nextRandom() > 0.53;
      }
    }

    // Timing patterns make the decorative code read better at small sizes.
    for (let i = 8; i < modules - 8; i += 1) {
      matrix[6][i] = i % 2 === 0;
      matrix[i][6] = i % 2 === 0;
    }

    let rects = '';
    for (let y = 0; y < modules; y += 1) {
      for (let x = 0; x < modules; x += 1) {
        if (matrix[y][x]) {
          rects += `<rect x="${x + quiet}" y="${y + quiet}" width="1.04" height="1.04" fill="#111216"/>`;
        }
      }
    }

    return `<svg viewBox="0 0 ${total} ${total}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Demo QR code" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/>${rects}</svg>`;
  }

  function openTopupInfoSheet() {
    openSheet({
      title: 'Top-up',
      subtitle: 'Deposit terms',
      body: `
        <div class="info-card">
          <div class="info-card__head">
            <span class="info-icon"><svg class="icon" viewBox="0 0 24 24"><use href="#i-calendar"></use></svg></span>
            <div>
              <span class="info-card__title">Until 3 November 2026</span>
              <p class="info-card__desc">You can add money to this deposit until this date.</p>
            </div>
          </div>
        </div>
        <button class="primary-button" type="button" data-action="open-add-from-info">Top up now</button>
        <p class="sheet-note">Top-ups are simulated in this interactive prototype.</p>`,
    });
  }

  function openRenewalSheet() {
    openSheet({
      title: 'Renewal',
      subtitle: 'Choose what happens when the term ends.',
      body: `
        <div class="option-list">
          ${optionRow({
            action: 'set-renewal',
            value: 'on',
            title: 'Enabled',
            description: 'The deposit renews automatically on 4 April 2027.',
            selected: state.renewal,
          })}
          ${optionRow({
            action: 'set-renewal',
            value: 'off',
            title: 'Disabled',
            description: 'The money returns to your account on 4 April 2027.',
            selected: !state.renewal,
          })}
        </div>
        <p class="sheet-note sheet-note--left">Renewal settings are saved locally for this demo.</p>`,
    });
  }

  function openInterestSheet() {
    openSheet({
      title: 'Interest',
      subtitle: 'Choose how you want to receive your interest.',
      body: `
        <div class="option-list">
          ${optionRow({
            action: 'set-interest',
            value: 'keep',
            title: 'Keep on deposit',
            description: 'Interest is added to the deposit balance.',
            selected: state.interestMode !== 'card',
          })}
          ${optionRow({
            action: 'set-interest',
            value: 'card',
            title: 'Withdraw to card',
            description: 'Interest is paid out to your card.',
            selected: state.interestMode === 'card',
          })}
        </div>
        <p class="sheet-note sheet-note--left">This setting is simulated in the prototype.</p>`,
    });
  }

  function openCurrencySheet() {
    const currencies = [
      { code: 'CNY', symbol: '¥', title: 'Chinese yuan', description: 'Add a CNY balance to this deposit.' },
      { code: 'USD', symbol: '$', title: 'US dollar', description: 'Add a USD balance to this deposit.' },
      { code: 'EUR', symbol: '€', title: 'Euro', description: 'Add an EUR balance to this deposit.' },
    ];
    openSheet({
      title: 'Add currency',
      subtitle: 'Store part of the deposit in another currency.',
      body: `
        <div class="option-list">
          ${currencies.map((currency) => optionRow({
            action: 'select-currency',
            value: currency.code,
            title: currency.title,
            description: currency.description,
            selected: state.addedCurrency === currency.code,
            symbol: currency.symbol,
          })).join('')}
        </div>
        <p class="sheet-note sheet-note--left">Currency features are simulated in this prototype.</p>`,
    });
  }

  function openCertificateSheet() {
    openSheet({
      title: 'Order a certificate',
      subtitle: 'We’ll prepare a PDF with the deposit details.',
      body: `
        <div class="info-card">
          <div class="info-card__head">
            <span class="info-icon"><svg class="icon" viewBox="0 0 24 24"><use href="#i-doc"></use></svg></span>
            <div>
              <span class="info-card__title">Deposit certificate</span>
              <p class="info-card__desc">It will include the contract number, current balance and rate.</p>
            </div>
          </div>
        </div>
        <div class="sheet-actions">
          <button class="secondary-button" type="button" data-action="close-sheet">Cancel</button>
          <button class="primary-button" type="button" data-action="order-certificate">Order</button>
        </div>
        <p class="sheet-note">Demo request — no document is generated.</p>`,
    });
  }

  function openRenameSheet() {
    openSheet({
      title: 'Rename deposit',
      subtitle: 'The name is shown on the overview and in products.',
      body: `
        <form data-form="rename">
          <label class="field-label" for="renameInput">Deposit name</label>
          <input class="text-input" id="renameInput" name="depositName" type="text" maxlength="26" autocomplete="off" required data-autofocus value="${escapeHtml(state.depositName)}">
          <button class="primary-button" type="submit">Save name</button>
        </form>
        <p class="sheet-note">This changes the label only. All data stays local.</p>`,
    });
  }

  function openAddPersonSheet() {
    openSheet({
      title: 'Save together',
      subtitle: 'Invite someone to add money and track the balance together.',
      body: `
        <form data-form="person">
          <label class="field-label" for="personInput">Name or phone</label>
          <input class="text-input" id="personInput" name="personName" type="text" maxlength="32" autocomplete="off" required data-autofocus placeholder="e.g. Alex or +7 900 000-00-00">
          <button class="primary-button" type="submit">Send invite</button>
        </form>
        <p class="sheet-note">Demo only. Nothing is sent to anyone.</p>`,
    });
  }

  function openQrSheet() {
    openSheet({
      title: 'QR code',
      subtitle: 'For top-ups',
      body: `
        <div class="qr-badge">Demo QR code</div>
        <div class="qr-wrap">${buildQrSvg()}</div>
        <p class="qr-caption">Scan to top up this deposit</p>
        <div class="sheet-actions">
          <button class="secondary-button" type="button" data-action="close-sheet">Close</button>
          <button class="primary-button" type="button" data-action="copy-topup-link">Copy link</button>
        </div>
        <p class="sheet-note">This code is simulated and isn’t linked to a real bank.</p>`,
    });
  }

  function openLinkSheet() {
    openSheet({
      title: 'Link',
      subtitle: 'For top-ups',
      body: `
        <div class="link-box">
          <span class="link-box__label">Top-up link</span>
          <span class="link-box__url">${escapeHtml(TOP_UP_LINK)}</span>
        </div>
        <div class="sheet-actions">
          <button class="secondary-button" type="button" data-action="close-sheet">Close</button>
          <button class="primary-button" type="button" data-action="copy-topup-link">Copy link</button>
        </div>
        <p class="sheet-note">Demo link — nothing is sent and no real top-up is created.</p>`,
    });
  }

  function openTaxSheet() {
    openSheet({
      title: 'Налог с дохода по вкладам',
      subtitle: 'Что изменится в 2027 году',
      body: `
        <div class="article">
          <p><strong>С 2027 года</strong> доходы по вкладам учитываются по новым правилам. В приложении налог рассчитывается автоматически — подавать декларацию не нужно.</p>
          <ul>
            <li>Налог удерживается только с процентов, а не с суммы вклада.</li>
            <li>Необлагаемый минимум зависит от ключевой ставки и рассчитывается банком.</li>
            <li>Если доход ниже минимума, налог не появляется.</li>
          </ul>
          <p class="article__note">Демо-текст для макета. Он не является налоговой консультацией. В реальном приложении итоговую сумму покажет банк.</p>
        </div>
        <button class="primary-button" type="button" data-action="close-sheet">Понятно</button>`,
    });
  }

  function openAnalyticsSheet() {
    const balance = formatKopecks(state.balance, { alwaysDecimals: true });
    const profit = formatKopecks(state.profit, { alwaysDecimals: true });
    const analytics = formatKopecks(state.analytics, { alwaysDecimals: true });
    openSheet({
      title: 'Analytics',
      subtitle: 'How your deposit is growing',
      body: `
        <div class="analytics-summary">
          <div class="stat-card">
            <span class="stat-card__label">Current balance</span>
            <strong class="stat-card__value">${escapeHtml(balance)}</strong>
          </div>
          <div class="stat-card">
            <span class="stat-card__label">Interest earned</span>
            <strong class="stat-card__value stat-card__value--green">+${escapeHtml(profit)}</strong>
          </div>
        </div>
        <div class="chart-card">
          <div class="chart-card__head">
            <span class="chart-card__title">Balance forecast</span>
            <span class="chart-card__tag">to 4 April</span>
          </div>
          <svg viewBox="0 0 320 132" role="img" aria-label="Illustrative balance growth chart">
            <defs>
              <linearGradient id="chartArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stop-color="#5b9fff" stop-opacity=".28"/>
                <stop offset="1" stop-color="#5b9fff" stop-opacity="0"/>
              </linearGradient>
            </defs>
            <path d="M10 108H310M10 80H310M10 52H310M10 24H310" fill="none" stroke="rgba(255,255,255,.055)" stroke-width="1"/>
            <path d="M10 108L60 101L110 92L160 82L210 68L260 47L310 24L310 125L10 125Z" fill="url(#chartArea)"/>
            <polyline points="10,108 60,101 110,92 160,82 210,68 260,47 310,24" fill="none" stroke="#5b9fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
            <circle cx="210" cy="68" r="4" fill="#17181b" stroke="#5b9fff" stroke-width="2.4"/>
          </svg>
          <div class="chart-legend">
            <span>Oct</span><span>Nov</span><span>Dec</span><span>Jan</span><span>Feb</span><span>Mar</span><span>Apr</span>
          </div>
        </div>
        <div class="info-card" style="margin-top:10px">
          <div class="info-card__head">
            <span class="info-icon"><svg class="icon" viewBox="0 0 24 24"><use href="#i-calendar"></use></svg></span>
            <div>
              <span class="info-card__title">${escapeHtml(analytics)} on 4 January</span>
              <p class="info-card__desc">Next interest credit · illustration</p>
            </div>
          </div>
        </div>
        <button class="primary-button" type="button" data-action="close-sheet">Done</button>
        <p class="sheet-note">The chart and forecast are illustrative only.</p>`,
    });
  }

  function findTransaction(id) {
    for (const group of state.txGroups) {
      for (const item of group.items) {
        if (item.id === id) return { group, item };
      }
    }
    return null;
  }

  function openTransactionSheet(id) {
    const found = findTransaction(id);
    if (!found) return;
    const { group, item } = found;
    const positiveClass = item.amount > 0 ? ' receipt__amount--positive' : '';
    const iconId = item.kind === 'percent' ? 'i-percent' : 'i-bank';
    openSheet({
      title: 'Transaction',
      subtitle: group.label || labelFromDateKey(group.date),
      body: `
        <div class="receipt">
          <div class="receipt__top">
            <span class="receipt__icon"><svg class="icon" viewBox="0 0 24 24"><use href="#${iconId}"></use></svg></span>
            <h3 class="receipt__title">${escapeHtml(item.fullTitle || item.title)}</h3>
            <p class="receipt__date">${escapeHtml(longDateFromKey(group.date))}</p>
            <p class="receipt__amount${positiveClass}">${escapeHtml(formatSignedAmount(item.amount))}</p>
          </div>
          <div class="receipt__split"></div>
          <div class="info-row">
            <span class="info-row__label">Status</span>
            <span class="info-row__value">Completed</span>
          </div>
          <div class="info-row">
            <span class="info-row__label">Type</span>
            <span class="info-row__value">${escapeHtml(item.subtitle)}</span>
          </div>
          <div class="info-row">
            <span class="info-row__label">Deposit</span>
            <span class="info-row__value">${escapeHtml(state.depositName)}</span>
          </div>
          <div class="info-row">
            <span class="info-row__label">Contract</span>
            <span class="info-row__value">${CONTRACT}</span>
          </div>
        </div>
        <button class="primary-button" type="button" data-action="close-sheet">Done</button>`,
    });
  }

  function openDemoFeatureSheet({ title, note }) {
    openSheet({
      title: title || 'Demo section',
      subtitle: 'Interactive prototype',
      body: `
        <div class="info-card">
          <div class="info-card__head">
            <span class="info-icon"><svg class="icon" viewBox="0 0 24 24"><use href="#i-support"></use></svg></span>
            <div>
              <span class="info-card__title">${escapeHtml(title || 'Demo section')}</span>
              <p class="info-card__desc">${escapeHtml(note || 'This flow is simulated for the interactive prototype.')}</p>
            </div>
          </div>
        </div>
        <button class="primary-button" type="button" data-action="close-sheet">Done</button>
        <p class="sheet-note">No real operation is performed.</p>`,
    });
  }

  function openResetSheet() {
    openSheet({
      title: 'Reset demo data?',
      subtitle: 'This restores the original balance, transactions and settings.',
      body: `
        <div class="info-card">
          <div class="info-card__head">
            <span class="info-icon"><svg class="icon" viewBox="0 0 24 24"><use href="#i-reset"></use></svg></span>
            <div>
              <span class="info-card__title">Back to the starting state</span>
              <p class="info-card__desc">Balance, transactions, people and deposit details will be reset.</p>
            </div>
          </div>
        </div>
        <div class="sheet-actions">
          <button class="secondary-button" type="button" data-action="close-sheet">Cancel</button>
          <button class="primary-button" type="button" data-action="confirm-reset">Reset</button>
        </div>
        <p class="sheet-note">This only affects the local demo in this browser.</p>`,
    });
  }

  function openAlertDialog({ title, body, actions }) {
    const actionsMarkup = actions.map(({ label, action, tone = 'primary', autofocus = false }) => `
      <button
        class="alert-dialog__button alert-dialog__button--${escapeHtml(tone)}"
        type="button"
        data-action="${escapeHtml(action)}"
        ${autofocus ? 'data-autofocus' : ''}
      >${escapeHtml(label)}</button>`).join('');

    presentOverlay(`
      <section class="sheet-panel sheet-panel--alert" role="alertdialog" aria-modal="true" aria-labelledby="alertTitle" aria-describedby="alertBody">
        <div class="alert-dialog">
          <h2 class="alert-dialog__title" id="alertTitle">${escapeHtml(title)}</h2>
          <p class="alert-dialog__body" id="alertBody">${escapeHtml(body)}</p>
          <div class="alert-dialog__actions${actions.length > 1 ? ' alert-dialog__actions--split' : ''}">${actionsMarkup}</div>
        </div>
      </section>`);
  }

  function openAddMoneyBlockedDialog() {
    openAlertDialog({
      title: "Can't add money to deposit",
      body: 'This is an increased rate condition — 30 days since the first deposit have already passed',
      actions: [{ label: 'Got it', action: 'close-sheet', autofocus: true }],
    });
  }

  function getCardBalanceKopecks() {
    const value = Number(state.cardBalance);
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  }

  function openWithdrawActionSheet() {
    presentOverlay(`
      <section class="sheet-panel sheet-panel--actions" role="dialog" aria-modal="true" aria-label="Withdraw">
        <div class="action-sheet">
          <div class="action-sheet__group">
            <button class="action-sheet__button action-sheet__button--primary" type="button" data-action="withdraw-partial" data-autofocus>Withdraw partially</button>
            <button class="action-sheet__button action-sheet__button--danger" type="button" data-action="withdraw-all">Withdraw everything and close deposit</button>
          </div>
          <button class="action-sheet__cancel" type="button" data-action="close-sheet">Cancel</button>
        </div>
      </section>`);
  }

  function buildWithdrawKeypad() {
    const digitRows = [
      [['1', ''], ['2', 'ABC'], ['3', 'DEF']],
      [['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO']],
      [['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ']],
    ].map((row) => `
      <div class="withdraw-keypad__row">
        ${row.map(([digit, letters]) => `
          <button class="wd-key" type="button" data-key="${digit}" aria-label="${digit}">
            <span class="wd-key__digit">${digit}</span>
            <span class="wd-key__letters" aria-hidden="true">${letters || '&nbsp;'}</span>
          </button>`).join('')}
      </div>`).join('');

    return `${digitRows}
      <div class="withdraw-keypad__row withdraw-keypad__row--bottom">
        <button class="wd-key wd-key--ghost" type="button" data-key="," aria-label="Decimal comma">,</button>
        <button class="wd-key wd-key--zero" type="button" data-key="0" aria-label="0"><span class="wd-key__digit">0</span></button>
        <button class="wd-key wd-key--ghost" type="button" data-key="backspace" aria-label="Backspace"><svg class="icon" viewBox="0 0 24 24"><use href="#i-backspace"></use></svg></button>
      </div>`;
  }

  function openWithdrawScreen() {
    const markup = `
      <section class="sheet-panel sheet-panel--withdraw" role="dialog" aria-modal="true" aria-labelledby="withdrawTitle">
        <header class="withdraw-header">
          <button class="withdraw-close" type="button" data-action="close-sheet" data-autofocus>Close</button>
          <h2 class="withdraw-title" id="withdrawTitle">Withdraw partially</h2>
          <span class="withdraw-header__spacer" aria-hidden="true"></span>
        </header>
        <div class="withdraw-body">
          <div class="withdraw-card withdraw-card--from">
            <span class="withdraw-card__label">from ${escapeHtml(state.depositName || 'Deposit')}</span>
            <span class="withdraw-card__amount">${escapeHtml(formatKopecks(state.balance, { alwaysDecimals: true }))}</span>
          </div>
          <div class="withdraw-card withdraw-card--to">
            <span class="withdraw-card__label">to ${escapeHtml(CARD_NAME)}</span>
            <span class="withdraw-card__amount">${escapeHtml(formatKopecks(getCardBalanceKopecks(), { alwaysDecimals: true }))}</span>
          </div>
          <div class="withdraw-amount" id="withdrawAmount" aria-live="polite">0 ₽</div>
          <div class="withdraw-warning" id="withdrawWarning" aria-live="polite">You'll lose part of the accrued interest</div>
          <button class="primary-button withdraw-submit" type="button" id="withdrawSubmit">Withdraw</button>
        </div>
        <div class="withdraw-keypad" id="withdrawKeypad" role="group" aria-label="Amount keypad">
          ${buildWithdrawKeypad()}
        </div>
      </section>`;

    presentOverlay(markup, (layer) => setupWithdrawScreen(layer));
  }

  function setupWithdrawScreen(layer) {
    const display = layer.querySelector('#withdrawAmount');
    const warning = layer.querySelector('#withdrawWarning');
    const submit = layer.querySelector('#withdrawSubmit');
    const keypad = layer.querySelector('#withdrawKeypad');
    if (!display || !warning || !submit || !keypad) return;

    const availableKopecks = Math.max(0, Math.floor(Number(state.balance) || 0));
    const maxWholeDigits = Math.max(1, String(Math.floor(availableKopecks / 100)).length);
    const defaultWarning = warning.textContent;
    let raw = '';

    function valueInKopecks() {
      if (!raw) return 0;
      const [wholeRaw = '0', fractionRaw = ''] = raw.split(',');
      const whole = Number(wholeRaw) || 0;
      const fraction = Number(`${fractionRaw}00`.slice(0, 2)) || 0;
      return whole * 100 + fraction;
    }

    function displayValue() {
      if (!raw) return '0 ₽';
      const [wholeRaw = '0', fractionRaw] = raw.split(',');
      const whole = wholeRaw.replace(/^0+(?=\d)/, '') || '0';
      let text = getNumberFormatter(0, 0).format(Number(whole));
      if (raw.includes(',')) text += `,${fractionRaw || ''}`;
      return `${text} ₽`;
    }

    function render() {
      const kopecks = valueInKopecks();
      const tooMuch = kopecks > availableKopecks;
      display.textContent = displayValue();
      display.classList.toggle('is-error', tooMuch);
      warning.textContent = tooMuch ? 'Not enough funds' : defaultWarning;
      warning.classList.toggle('is-error', tooMuch);
    }

    function appendKey(key) {
      if (key === 'backspace') {
        raw = raw.slice(0, -1);
      } else if (key === ',') {
        if (raw.includes(',')) return;
        raw = raw ? `${raw},` : '0,';
      } else if (key >= '0' && key <= '9') {
        if (raw.includes(',')) {
          const [, fraction = ''] = raw.split(',');
          if (fraction.length >= 2) return;
          raw += key;
        } else {
          if (raw === '0') raw = '';
          if (raw.length >= maxWholeDigits) return;
          raw += key;
        }
      }
      render();
    }

    keypad.addEventListener('click', (event) => {
      const key = event.target.closest('[data-key]');
      if (!key) return;
      appendKey(key.dataset.key);
    });

    submit.addEventListener('click', () => {
      const kopecks = valueInKopecks();
      if (kopecks <= 0) {
        warning.textContent = 'Enter the withdrawal amount';
        warning.classList.add('is-error');
        return;
      }
      if (kopecks > availableKopecks) {
        warning.textContent = 'Not enough funds';
        warning.classList.add('is-error');
        return;
      }

      state.balance -= kopecks;
      state.cardBalance = getCardBalanceKopecks() + kopecks;
      addTransaction({
        title: 'Частичный вывод денег со счета',
        subtitle: 'Deposits',
        amount: -kopecks,
        kind: 'bank',
      });
      saveState();
      updateOverviewNumbers();
      closeSheet();
      bumpBalance();
      showToast('Withdrawal complete');
    });

    render();
  }

  function openFullWithdrawConfirm() {
    const amount = Math.max(0, Math.floor(Number(state.balance) || 0));
    if (amount <= 0) {
      showToast('Nothing to withdraw');
      return;
    }

    openAlertDialog({
      title: 'Withdraw everything and close deposit?',
      body: `${formatKopecks(amount, { alwaysDecimals: true })} will be transferred to ${CARD_NAME}. You'll lose part of the accrued interest.`,
      actions: [
        { label: 'Cancel', action: 'close-sheet', autofocus: true },
        { label: 'Withdraw', action: 'confirm-withdraw-all', tone: 'danger' },
      ],
    });
  }

  function finishFullWithdrawal() {
    const amount = Math.max(0, Math.floor(Number(state.balance) || 0));
    if (amount <= 0) {
      closeSheet();
      showToast('Nothing to withdraw');
      return;
    }

    state.balance = 0;
    state.cardBalance = getCardBalanceKopecks() + amount;
    state.analytics = 0;
    addTransaction({
      title: 'Закрытие вклада',
      subtitle: 'Deposits',
      amount: -amount,
      kind: 'bank',
    });
    saveState();
    updateOverviewNumbers();
    closeSheet();
    bumpBalance();
    showToast('Deposit closed (demo)');
  }

  function addTransaction({ title, subtitle, amount, kind }) {
    const now = new Date();
    const dateKey = toDateKey(now);
    const groupLabel = labelFromDateKey(dateKey);
    let group = state.txGroups.find((entry) => entry.date === dateKey);

    if (!group) {
      group = { date: dateKey, label: groupLabel, items: [] };
      state.txGroups.push(group);
    }

    group.items.unshift({
      id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      title,
      subtitle,
      amount,
      kind,
    });

    state.txGroups.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    saveState();
    renderTransactions();
    updateDocumentTitle();
  }

  function finishReset() {
    state = createDefaultState();
    saveState();
    closeSheet();
    refreshInterface();
    if (currentScreen === 'overview') {
      overviewBody.scrollTop = 0;
      syncOverviewChrome();
    } else {
      setScreen('overview', { overviewTop: true });
    }
    showToast('Demo data reset');
  }

  /* ── Event handling ──────────────────────────────────────── */

  function handleAction(action, target) {
    switch (action) {
      case 'close-sheet':
        closeSheet();
        break;
      case 'back':
        handleBack();
        break;
      case 'open-transactions':
        setScreen('transactions');
        break;
      case 'open-analytics':
        openAnalyticsSheet();
        break;
      case 'share-contract':
        shareContract();
        break;
      case 'open-qr':
        openQrSheet();
        break;
      case 'open-link':
        openLinkSheet();
        break;
      case 'open-add-person':
        openAddPersonSheet();
        break;
      case 'open-tax':
        openTaxSheet();
        break;
      case 'open-rename':
        openRenameSheet();
        break;
      case 'open-topup-info':
        openTopupInfoSheet();
        break;
      case 'open-renewal':
        openRenewalSheet();
        break;
      case 'open-currency':
        openCurrencySheet();
        break;
      case 'open-interest':
        openInterestSheet();
        break;
      case 'open-certificate':
        openCertificateSheet();
        break;
      case 'open-reset':
        openResetSheet();
        break;
      case 'install-app':
        handleInstallApp();
        break;
      case 'add-money':
        openAddMoneyBlockedDialog();
        break;
      case 'withdraw-money':
        openWithdrawActionSheet();
        break;
      case 'open-add-from-info':
        openAddMoneyBlockedDialog();
        break;
      case 'withdraw-partial':
        openWithdrawScreen();
        break;
      case 'withdraw-all':
        openFullWithdrawConfirm();
        break;
      case 'confirm-withdraw-all':
        finishFullWithdrawal();
        break;
      case 'set-renewal':
        state.renewal = target.dataset.value === 'on';
        saveState();
        updateDetailsUI();
        closeSheet();
        showToast(state.renewal ? 'Renewal enabled' : 'Renewal disabled');
        break;
      case 'set-interest':
        state.interestMode = target.dataset.value === 'card' ? 'card' : 'keep';
        saveState();
        updateDetailsUI();
        closeSheet();
        showToast(state.interestMode === 'keep' ? 'Interest stays on deposit' : 'Interest will go to card');
        break;
      case 'select-currency': {
        const currency = target.dataset.value || null;
        state.addedCurrency = currency;
        saveState();
        updateDetailsUI();
        closeSheet();
        showToast(currency ? `${currency} added` : 'Currency updated');
        break;
      }
      case 'order-certificate':
        closeSheet();
        showToast('Certificate ordered in the demo');
        break;
      case 'copy-topup-link':
        copyText(TOP_UP_LINK).then((copied) => {
          showToast(copied ? 'Link copied' : 'Couldn’t copy the link');
        });
        break;
      case 'open-transaction':
        openTransactionSheet(target.dataset.txId);
        break;
      case 'go-overview':
        setScreen('overview', { restoreOverview: true });
        break;
      case 'confirm-reset':
        finishReset();
        break;
      case 'demo-feature':
        openDemoFeatureSheet({ title: target.dataset.title, note: target.dataset.note });
        break;
      default:
        break;
    }
  }

  function handleClick(event) {
    const tabButton = event.target.closest('[data-tab]');
    if (tabButton) {
      event.preventDefault();
      handleTab(tabButton.dataset.tab);
      return;
    }

    const actionTarget = event.target.closest('[data-action]');
    if (!actionTarget) return;

    const action = actionTarget.dataset.action;
    if (action === 'open-add-from-info') {
      event.preventDefault();
      handleAction(action, actionTarget);
      return;
    }

    event.preventDefault();
    handleAction(action, actionTarget);
  }

  function handleSubmit(event) {
    const form = event.target.closest('form[data-form]');
    if (!form) return;
    event.preventDefault();

    if (form.dataset.form === 'rename') {
      const input = form.querySelector('#renameInput');
      const nextName = input ? input.value.trim() : '';
      if (!nextName) {
        if (input) input.focus();
        return;
      }
      state.depositName = nextName.slice(0, 26);
      saveState();
      updateOverviewNumbers();
      updateDocumentTitle();
      closeSheet();
      showToast('Deposit renamed');
      return;
    }

    if (form.dataset.form === 'person') {
      const input = form.querySelector('#personInput');
      const name = input ? input.value.trim() : '';
      if (!name) {
        if (input) input.focus();
        return;
      }
      state.people.push({ name: name.slice(0, 32) });
      saveState();
      updatePeopleChips();
      closeSheet();
      showToast('Person added to the demo');
    }
  }

  /* ── Boot ────────────────────────────────────────────────── */

  function init() {
    refreshInterface();
    updateStatusForScreen('overview');
    updateTabbarForScreen('overview');
    updateDocumentTitle();
    layoutViewport();
    // Persist a migration or a fresh default statement after the boot render.
    saveState();

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      installCompleted = false;
      updateInstallUI();
    });
    window.addEventListener('appinstalled', () => {
      const firstNotice = !installCompleted;
      deferredInstallPrompt = null;
      installCompleted = true;
      updateInstallUI();
      if (firstNotice) showToast('App installed');
    });
    updateInstallUI();
    registerServiceWorker();

    document.addEventListener('click', handleClick);
    document.addEventListener('submit', handleSubmit);
    overviewBody.addEventListener('scroll', handleOverviewScroll, { passive: true });
    window.addEventListener('resize', queueLayout);
    window.addEventListener('orientationchange', queueLayout);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', queueLayout);
    }
    window.addEventListener('pageshow', queueLayout);

    syncOverviewChrome();
  }

  init();
})();
