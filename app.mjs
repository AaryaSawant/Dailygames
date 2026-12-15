import {
  GAMES, LABELS, PLAYERS, ROLES, TIMED, clockText, dayKey,
  elapsed, metricLabel, parseShare, stampMillis, statistics, tally, validate
} from './games.mjs';
import { firebaseConfig } from './config.mjs';
import { demo } from './demo.mjs';

const app = document.querySelector('#app');
const dialog = document.querySelector('#game-dialog');
const confirmation = document.querySelector('#submit-dialog');
const toast = document.querySelector('#toast');
const dateLabel = (date, options = { weekday: 'long', month: 'long', day: 'numeric' }) =>
  new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'));
const number = value => new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 }).format(value);
let backend, cloudBackend, stopWatch, toastTimer;
let role, date = dayKey(), mode = 'login', loginRole = 'aarya', view = 'today';
let current, rounds = [], historyDate, statsGame = 'overall', historyLoading, historyError;
let session = 0, historyRequest = 0;

function alertUser(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add('show');
  toastTimer = setTimeout(() => toast.classList.remove('show'), 4800);
}

function errorMessage(error) {
  if (error?.code?.includes('permission-denied')) return 'This account could not access the round. Check its membership in Firebase.';
  if (error?.code?.includes('network') || error?.code === 'unavailable') return 'Could not connect. Check your connection and try again.';
  if (error?.code?.startsWith('auth/')) return 'Sign-in failed. Check your email and password, or reset your password.';
  return error?.message || 'Something went wrong. Please try again.';
}

function logo() {
  return '<span class="brand-mark" aria-hidden="true"><i></i><i></i></span><span>Daily<span class="brand-light"> Duel</span></span>';
}

function renderLogin(message = '') {
  app.innerHTML = `<main class="login-layout">
    <section class="login-art">
      <div class="brand">${logo()}</div>
      <div class="login-hero"><div class="hero-pattern" aria-hidden="true"></div>
        <p class="eyebrow"><span class="date-dot"></span> THE DAILY PUZZLE CLUB</p>
        <h1>Ready for<br>a rematch<span class="period">?</span></h1>
        <p>Twelve puzzles. Two players. One scoreboard.</p>
        <div class="login-colors"><span class="aarya">Aarya</span><span class="ananya">Ananya</span></div>
      </div>
    </section>
    <section class="login-panel">
      <div class="login-content">
        <p class="eyebrow">PLAYER SIGN-IN</p>
        <h2>Welcome back.</h2>
        <div class="player-picker" aria-label="Choose your player">
          ${ROLES.map(player => `<button class="player-choice ${player}" data-login-role="${player}" aria-pressed="${loginRole === player}"><span class="player-dot"></span>${PLAYERS[player]}</button>`).join('')}
        </div>
        <form id="login-form">
          <label>Email<input id="email" type="email" name="email" autocomplete="username" placeholder="you@example.com" required></label>
          <label>Password<input type="password" name="password" autocomplete="current-password" placeholder="Your Daily Duel password" required></label>
          <button class="button primary" type="submit">Sign in as ${PLAYERS[loginRole]} <span aria-hidden="true">→</span></button>
          <button class="link-button" type="button" id="reset">Forgot password?</button>
          <p class="form-note" id="auth-message" role="status"></p>
        </form>
        <div class="demo-entry"><button class="button subtle" type="button" id="demo">Try the preview</button>${firebaseConfig ? '' : '<span>Cloud sign-in is awaiting setup.</span>'}</div>
      </div>
    </section>
  </main>`;
  document.querySelector('#auth-message').textContent = message;
  app.querySelectorAll('[data-login-role]').forEach(button => button.addEventListener('click', () => {
    loginRole = button.dataset.loginRole;
    app.querySelectorAll('[data-login-role]').forEach(option => option.setAttribute('aria-pressed', String(option === button)));
    app.querySelector('#login-form button[type=submit]').innerHTML = 'Sign in as ' + PLAYERS[loginRole] + ' <span aria-hidden="true">→</span>';
  }));
  app.querySelector('#demo').addEventListener('click', () => {
    openDashboard(demo(), loginRole, 'preview');
  });
  app.querySelector('#login-form').addEventListener('submit', async event => {
    event.preventDefault();
    const output = app.querySelector('#auth-message');
    if (!cloudBackend) { output.textContent = 'Cloud sign-in is awaiting Firebase setup. You can try the preview now.'; return; }
    const form = event.currentTarget;
    const values = new FormData(form);
    const submit = form.querySelector('button[type=submit]');
    submit.disabled = true;
    sessionStorage.setItem('daily-duel-signin-player', loginRole);
    try {
      await cloudBackend.login(values.get('email').trim(), values.get('password'));
    } catch (error) {
      sessionStorage.removeItem('daily-duel-signin-player');
      output.textContent = errorMessage(error);
      submit.disabled = false;
    }
  });
  app.querySelector('#reset').addEventListener('click', async () => {
    const email = app.querySelector('#email');
    const output = app.querySelector('#auth-message');
    if (!email.reportValidity()) return;
    if (!cloudBackend) { output.textContent = 'Cloud sign-in is awaiting Firebase setup.'; return; }
    try {
      await cloudBackend.reset(email.value.trim());
      output.textContent = 'If this address has an account, check its inbox for a reset link.';
    } catch (error) {
      output.textContent = error?.code === 'auth/user-not-found' ?
        'If this address has an account, check its inbox for a reset link.' : errorMessage(error);
    }
  });
}

const otherPlayer = () => ROLES.find(player => player !== role);
const count = () => GAMES.filter(game => current?.own[game.id]?.metric !== undefined).length;
const statusFlag = player => Boolean(current?.status[player]);

function openDashboard(store, player, dashboardMode) {
  session++;
  stopWatch?.();
  backend = store;
  role = player;
  mode = dashboardMode;
  view = 'today';
  date = dayKey();
  rounds = [];
  historyDate = undefined;
  subscribeDay();
  refreshHistory();
}

function subscribeDay() {
  stopWatch?.();
  current = undefined;
  renderDashboard();
  const watchSession = session;
  const watchedDate = date;
  stopWatch = backend.watch(date, role, update => {
    if (watchSession !== session || watchedDate !== date) return;
    const justRevealed = !current?.partner && update.partner;
    current = update;
    if (view === 'today') renderDashboard();
    if (dialog.open) refreshDialog();
    if (justRevealed) refreshHistory();
  }, error => {
    if (watchSession !== session || watchedDate !== date) return;
    alertUser(errorMessage(error));
    if (!current) app.querySelector('.day-loading')?.replaceChildren(document.createTextNode('Could not load the round. Refresh to try again.'));
  });
}

async function refreshHistory() {
  const request = ++historyRequest;
  const watchSession = session;
  historyLoading = true;
  historyError = false;
  if (view === 'history') renderDashboard();
  try {
    const data = await backend.history();
    if (request !== historyRequest || watchSession !== session) return;
    rounds = data.map(round => tally(round.date, round.aarya, round.ananya)).sort((a, b) => b.date.localeCompare(a.date));
  } catch {
    if (request !== historyRequest || watchSession !== session) return;
    historyError = true;
  } finally {
    if (request === historyRequest && watchSession === session) {
      historyLoading = false;
      renderDashboard();
    }
  }
}

function playerTag(player, extra = '') {
  return `<span class="player-tag ${player}"><span class="player-dot"></span>${PLAYERS[player]}${extra}</span>`;
}

function renderDashboard() {
  const oldFocus = document.activeElement?.dataset.focus;
  app.innerHTML = `<header class="site-header">
    <div class="head-inner">
      <button class="brand" data-view="today" aria-label="Daily Duel home">${logo()}</button>
      <nav aria-label="Main navigation">
        <button data-view="today" data-focus="today" ${view === 'today' ? 'aria-current="page"' : ''}>Today</button>
        <button data-view="history" data-focus="history" ${view === 'history' ? 'aria-current="page"' : ''}>History</button>
      </nav>
      <div class="account">${playerTag(role)}<button class="link-button" id="exit">${mode === 'preview' ? 'Exit preview' : 'Sign out'}</button></div>
    </div>
  </header>
  ${mode === 'preview' ? `<div class="preview-bar"><span>Preview · Sample results stay in this browser</span><button id="switch">Switch to ${PLAYERS[otherPlayer()]} <span aria-hidden="true">⇄</span></button></div>` : ''}
  <main class="layout">${view === 'today' ? todayView() : historyView()}</main>
  <footer class="site-footer"><span>Aarya <b>×</b> Ananya</span><span>Daily Duel · India Standard Time</span></footer>`;
  app.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => {
    view = button.dataset.view;
    renderDashboard();
    app.querySelector('[data-focus="' + view + '"]')?.focus();
    if (view === 'history') refreshHistory();
  }));
  app.querySelector('#switch')?.addEventListener('click', () => openDashboard(backend, otherPlayer(), mode));
  app.querySelector('#exit').addEventListener('click', leaveDashboard);
  app.querySelectorAll('[data-game]').forEach(button => button.addEventListener('click', () => showGame(button.dataset.game)));
  app.querySelector('#history-round')?.addEventListener('change', event => { historyDate = event.target.value; renderDashboard(); });
  app.querySelector('#stats-game')?.addEventListener('change', event => { statsGame = event.target.value; renderDashboard(); });
  app.querySelector('#retry-history')?.addEventListener('click', refreshHistory);
  app.querySelector('#submit-round')?.addEventListener('click', showSubmit);
  if (oldFocus && !dialog.open && !confirmation.open) app.querySelector('[data-focus="' + CSS.escape(oldFocus) + '"]')?.focus();
  updateClocks();
}

function todayView() {
  const percent = count() / GAMES.length * 100;
  const revealed = current?.partner;
  const round = revealed ? (role === 'aarya' ? tally(date, current.own, revealed) : tally(date, revealed, current.own)) : null;
  const both = ROLES.every(statusFlag);
  const myStatus = statusFlag(role) ? 'Submitted' : count() + ' / ' + GAMES.length + ' saved';
  const rivalStatus = statusFlag(otherPlayer()) ? 'Submitted' : 'Still playing';
  return `
    <section class="daily-hero">
      <div class="hero-pattern" aria-hidden="true"></div>
      <div class="hero-content"><p class="eyebrow"><span class="date-dot"></span> ${dateLabel(date)} <span class="date-year">· ${date.slice(0, 4)}</span></p>
        <h1>The Daily Duel<span class="period">.</span></h1>
        <p>${GAMES.length} puzzles for Aarya and Ananya.</p>
      </div>
      <div class="hero-players" aria-label="Aarya versus Ananya">
        <span class="hero-player aarya"><strong>A</strong><span>Aarya</span></span>
        <span class="versus">VS</span>
        <span class="hero-player ananya"><strong>A</strong><span>Ananya</span></span>
      </div>
    </section>
    ${!current ? '<p class="day-loading">Loading the round…</p>' : `
      <section class="round-bar ${round ? 'revealed' : ''}" aria-label="Round status">
        <div class="round-symbol" aria-hidden="true">${round ? '✦' : statusFlag(role) ? '✓' : '◷'}</div>
        <div class="round-copy"><strong>${round ? (round.won === 'tie' ? 'Today’s duel is a draw' : PLAYERS[round.won] + ' wins today’s duel') : both ? 'Revealing scores…' : statusFlag(role) ? 'Waiting for ' + PLAYERS[otherPlayer()] : 'Today’s progress'}</strong>
          <span>${round ? 'Final round results are below.' : statusFlag(role) ? 'Scores unlock when both rounds are submitted.' : 'Save each result, then submit your round.'}</span></div>
        <div class="round-progress">${round ? ROLES.map(player => playerTag(player, ' <b>' + round.totals[player] + '</b>')).join('') :
          `<div class="progress-info"><span>${playerTag(role)} <b>${myStatus}</b></span><span>${playerTag(otherPlayer())} <b>${rivalStatus}</b></span></div>
           <div class="progress-track" role="progressbar" aria-label="Your saved games" aria-valuemin="0" aria-valuemax="${GAMES.length}" aria-valuenow="${count()}"><span class="${role}" style="width:${percent}%"></span></div>`}
        </div>
      </section>
      ${round ? `<section class="revealed-results"><div class="section-head"><h2>Today’s results</h2><span>1 point per win</span></div>${scoreTable(round)}</section>` : ''}
      <section aria-labelledby="lineup-title">
        <div class="section-head"><h2 id="lineup-title">The lineup</h2><span>${GAMES.length} daily games</span></div>
        <div class="game-grid">${GAMES.map(gameCard).join('')}</div>
      </section>
      ${statusFlag(role) ? '' : `<div class="submit-bar"><div><strong>Submit your round</strong><span>${count() === GAMES.length ? 'Your results are ready to lock in.' : (GAMES.length - count()) + ' results left to save.'}</span></div><button class="button primary" id="submit-round" ${count() === GAMES.length ? '' : 'disabled'}>Submit round <span aria-hidden="true">→</span></button></div>`}
    `}`;
}

function gameCard(game) {
  const entry = current.own[game.id] ?? {};
  const saved = entry.metric !== undefined;
  const running = entry.startedAt && !entry.finishedAt;
  return `<article class="game-card">
     <div class="game-card-top"><span class="game-icon" style="--game-color:${game.color}" aria-hidden="true">${game.icon}</span>
       <div class="card-title"><h3>${game.name}</h3><span>${LABELS[game.type]}</span></div>
       ${saved ? '<span class="saved" title="Result saved" aria-label="Result saved">✓</span>' : running ? `<span class="running" data-clock="${game.id}">00:00</span>` : ''}
     </div>
     <p>${game.description}</p>
     <div class="card-actions">
       <a class="button play" href="${game.url}" target="_blank" rel="noopener noreferrer" data-launch="${game.id}">Play <span aria-hidden="true">↗</span></a>
       <button class="button subtle" data-game="${game.id}" data-focus="${game.id}">${statusFlag(role) ? 'View result' : saved ? 'Edit result' : running ? 'Timer / result' : 'Log result'}</button>
     </div>
  </article>`;
}

function scoreValue(game, entry) {
  if (!entry.solved) return 'Didn’t solve';
  const n = number(entry.metric);
  if (game.type === 'tries') return n + (entry.metric === 1 ? ' try' : ' tries');
  if (game.type === 'hints') return n + (entry.metric === 1 ? ' hint' : ' hints') + ' · ' + clockText(elapsed(entry));
  if (game.type === 'percent') return n + '%';
  return n;
}

function resultDetail(game, entry) {
  if (game.type === 'tries' && entry.solved && entry.finishedAt) {
    const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, hour12: false }).format(stampMillis(entry.finishedAt));
    return '<small>Finished ' + time + ' IST</small>';
  }
  if (game.parts) return '<small>' + game.parts.map((label, index) => label + ' ' + number(entry.parts[index])).join(' · ') + '</small>';
  return '';
}

function scoreTable(round) {
  return `<div class="table-wrap"><table><thead><tr><th scope="col">Game</th><th scope="col" class="aarya">Aarya</th><th scope="col" class="ananya">Ananya</th><th scope="col">Point</th></tr></thead><tbody>
    ${round.rows.map(({ game, aarya, ananya, won }) => `<tr><th scope="row">${game.name}</th>
    <td>${scoreValue(game, aarya)}${resultDetail(game, aarya)}</td><td>${scoreValue(game, ananya)}${resultDetail(game, ananya)}</td>
    <td>${won === 'tie' ? 'Draw' : playerTag(won, ' +1')}</td></tr>`).join('')}
    </tbody><tfoot><tr><th scope="row">Total</th><td class="aarya">${round.totals.aarya}</td><td class="ananya">${round.totals.ananya}</td><td>${round.won === 'tie' ? 'Draw' : PLAYERS[round.won]}</td></tr></tfoot></table></div>`;
}

function historyView() {
  const stats = statistics(rounds, date)[statsGame];
  const selected = rounds.find(round => round.date === historyDate) ?? rounds[0];
  return `<section class="history-intro"><p class="eyebrow"><span class="date-dot"></span> AARYA × ANANYA</p><h1>Match history<span class="period">.</span></h1></section>
    ${historyLoading && !rounds.length ? '<p class="empty">Loading history…</p>' :
      historyError ? '<p class="empty">Could not load history. <button class="link-button" id="retry-history">Try again</button></p>' :
      !rounds.length ? '<p class="empty">Your first finished duel will show up here.</p>' : `
      <section class="history-stats">
        <div class="section-head"><h2>Wins & streaks</h2>
          <label><span class="sr-only">Streak category</span><select id="stats-game" data-focus="stats-select">
            <option value="overall">Overall</option>
            ${GAMES.map(game => `<option value="${game.id}" ${statsGame === game.id ? 'selected' : ''}>${game.name}</option>`).join('')}
          </select></label>
        </div>
        <div class="stat-grid">${ROLES.map(player => `<article>${playerTag(player)}<dl><div><dt>Wins</dt><dd>${stats[player].wins}</dd></div><div><dt>Current streak</dt><dd>${stats[player].current}</dd></div><div><dt>Best streak</dt><dd>${stats[player].best}</dd></div></dl></article>`).join('')}</div>
      </section>
      <section><div class="section-head"><h2>Round results</h2><label><span class="sr-only">Round date</span>
        <select id="history-round" data-focus="date-select">${rounds.map(round => `<option value="${round.date}" ${round.date === selected.date ? 'selected' : ''}>${dateLabel(round.date, { month: 'short', day: 'numeric', year: 'numeric' })}</option>`).join('')}</select>
      </label></div>${scoreTable(selected)}</section>
      `}`;
}

async function leaveDashboard() {
  const previous = mode;
  session++;
  stopWatch?.();
  if (previous === 'cloud') {
    try { await cloudBackend.logout(); } catch (error) { alertUser(errorMessage(error)); }
  }
  mode = 'login';
  renderLogin();
}

function showGame(id) {
  const game = GAMES.find(row => row.id === id);
  const entry = current.own[id] ?? {};
  const timed = TIMED.has(game.type);
  const locked = statusFlag(role);
  const value = entry.metric ?? '';
  dialog.dataset.game = game.id;
  dialog.innerHTML = `
    <div class="modal-head"><span class="game-icon" style="--game-color:${game.color}" aria-hidden="true">${game.icon}</span><div><h2 id="game-title">${game.name}</h2><span>${LABELS[game.type]}</span></div><button type="button" class="close" aria-label="Close">×</button></div>
    <p class="modal-copy">${game.description} ${game.type === 'tries' ? 'Equal tries go to the earlier finish.' : game.type === 'hints' ? 'Equal hints go to the faster solve.' : 'Equal scores draw.'}</p>
    ${timed ? `<div class="timer-panel"><div><span class="timer-label">Timer</span><strong data-clock="${game.id}">00:00</strong></div>
      <div class="timer-controls"><button class="button subtle" id="timer-start">Start & open game ↗</button>
      <a class="button subtle" id="timer-reopen" href="${game.url}" target="_blank" rel="noopener noreferrer">Open game ↗</a>
      <button class="button play" id="timer-stop">Mark finished</button></div></div>
      <p class="modal-copy timer-help">Start before your first move, then mark finished as soon as the game ends.</p>` : ''}
    ${locked ? `<p class="locked-value">${scoreValue(game, entry)}${resultDetail(game, entry)}</p>` : `
    <form id="game-form">
      ${game.importable ? `<details><summary>Paste a share result</summary><div class="share-row"><textarea id="share-text" rows="3" aria-label="Game share text" placeholder="Paste the copied result here"></textarea><button type="button" class="button subtle" id="import-result">Read result</button></div></details>` : ''}
      ${game.type === 'tries' ? `<label class="check"><input type="checkbox" name="did-not-solve" ${entry.solved === false ? 'checked' : ''}> Didn’t solve</label>` : ''}
      ${game.parts ? `<div class="part-grid">${game.parts.map((part, i) => `<label>${part}<input type="number" name="part-${i}" inputmode="decimal" min="0" max="1000000" step="any" value="${entry.parts?.[i] ?? ''}" required></label>`).join('')}</div><p class="parts-total" id="parts-total" aria-live="polite"></p>` :
        `<label id="metric-field">${metricLabel(game.type)}<input type="number" name="metric" inputmode="${timed ? 'numeric' : 'decimal'}" min="${game.type === 'tries' ? 1 : 0}" max="${game.max ?? 1000000}" step="${timed ? 1 : 'any'}" value="${entry.solved === false ? '' : value}" required></label>`}
      <p id="game-message" class="form-note" role="status"></p>
      <button class="button primary" id="save-result" type="submit">Save result <span aria-hidden="true">→</span></button>
    </form>`}`;
  dialog.querySelector('.close').onclick = () => dialog.close();
  dialog.querySelector('#timer-start')?.addEventListener('click', () => startGame(game));
  dialog.querySelector('#timer-stop')?.addEventListener('click', () => changeGame(game, 'stop'));
  dialog.querySelector('#import-result')?.addEventListener('click', () => {
    const output = dialog.querySelector('#game-message');
    const parsed = parseShare(game, dialog.querySelector('#share-text').value);
    if (!parsed) { output.textContent = 'This share format could not be read. Enter the result below.'; return; }
    if (game.type === 'tries') dialog.querySelector('[name=did-not-solve]').checked = !parsed.solved;
    dialog.querySelector('[name=metric]').value = parsed.solved ? parsed.metric : '';
    output.textContent = 'Result filled in. Check it before saving.';
    refreshDialog();
  });
  dialog.querySelector('[name=did-not-solve]')?.addEventListener('change', refreshDialog);
  dialog.querySelector('#game-form')?.addEventListener('input', refreshDialog);
  dialog.querySelector('#game-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const output = dialog.querySelector('#game-message');
    try {
      const value = validate(game, { metric: form.get('metric'), solved: !form.has('did-not-solve'), parts: game.parts?.map((_, i) => form.get('part-' + i)) });
      if (await changeGame(game, 'save', value)) { dialog.close(); alertUser(game.name + ' result saved.'); }
    } catch (error) { output.textContent = errorMessage(error); }
  });
  if (!dialog.open) dialog.showModal();
  refreshDialog();
}

function refreshDialog() {
  if (!dialog.open || !current) return;
  const game = GAMES.find(row => row.id === dialog.dataset.game);
  const entry = current.own[game.id] ?? {};
  const busy = dialog.dataset.busy === 'true';
  const locked = statusFlag(role);
  const start = dialog.querySelector('#timer-start');
  if (start) {
    start.hidden = locked || Boolean(entry.startedAt);
    start.disabled = busy;
    dialog.querySelector('#timer-reopen').hidden = !entry.startedAt;
    const stop = dialog.querySelector('#timer-stop');
    stop.hidden = locked || !entry.startedAt || Boolean(entry.finishedAt);
    stop.disabled = busy;
  }
  const save = dialog.querySelector('#save-result');
  if (save) {
    save.disabled = busy || locked || (TIMED.has(game.type) && !entry.finishedAt);
    const failed = dialog.querySelector('[name=did-not-solve]')?.checked;
    const metric = dialog.querySelector('#metric-field');
    if (metric) {
      metric.hidden = Boolean(failed);
      metric.querySelector('input').disabled = Boolean(failed);
    }
    if (game.parts) {
      const values = [...dialog.querySelectorAll('[name^=part-]')].map(input => input.value);
      dialog.querySelector('#parts-total').textContent = values.every(value => value !== '') ?
        'Total · ' + number(values.reduce((sum, value) => sum + Number(value), 0)) : '';
    }
  }
  updateClocks();
}

async function changeGame(game, action, data) {
  if (dialog.dataset.busy === 'true') return false;
  if (date !== dayKey()) { alertUser('The daily round has changed. Open the new round to continue.'); return false; }
  dialog.dataset.busy = 'true';
  refreshDialog();
  try {
    await backend.change(date, role, game, action, data);
    return true;
  } catch (error) {
    alertUser(errorMessage(error));
    return false;
  } finally {
    dialog.dataset.busy = '';
    refreshDialog();
  }
}

async function startGame(game) {
  // The placeholder is opened during the click, then pointed at the game after the timer is saved.
  const tab = window.open('about:blank', '_blank');
  if (tab) tab.opener = null;
  if (await changeGame(game, 'start')) {
    if (tab) tab.location.replace(game.url);
    else alertUser('Timer started. Use Open game to continue.');
  } else tab?.close();
}

function showSubmit() {
  confirmation.innerHTML = `<div class="modal-head"><div><h2 id="submit-title">Lock in your round?</h2></div><button class="close" aria-label="Close">×</button></div>
    <p class="modal-copy">Your saved results will be locked. Scores appear after ${PLAYERS[otherPlayer()]} also submits.</p>
    <div class="confirm-actions"><button class="button subtle" id="cancel-submit">Keep editing</button><button class="button primary" id="confirm-submit">Lock in results</button></div>`;
  const close = () => confirmation.close();
  confirmation.querySelector('.close').onclick = close;
  confirmation.querySelector('#cancel-submit').onclick = close;
  confirmation.querySelector('#confirm-submit').onclick = async event => {
    if (date !== dayKey()) { close(); return; }
    const button = event.currentTarget;
    button.disabled = true;
    try { await backend.submit(date, role); close(); alertUser('Your round is submitted.'); }
    catch (error) { alertUser(errorMessage(error)); button.disabled = false; }
  };
  confirmation.showModal();
}

app.addEventListener('click', event => {
  const link = event.target.closest('[data-launch]');
  if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const game = GAMES.find(item => item.id === link.dataset.launch);
  const entry = current?.own[game.id];
  if (!TIMED.has(game.type) || entry?.startedAt || statusFlag(role)) return;
  event.preventDefault();
  showGame(game.id);
  startGame(game);
});

function updateClocks() {
  for (const item of document.querySelectorAll('[data-clock]')) {
    const entry = current?.own[item.dataset.clock];
    item.textContent = entry?.startedAt ? clockText(elapsed(entry)) : '00:00';
  }
}

setInterval(() => {
  if (mode === 'login') return;
  const next = dayKey();
  if (next !== date) {
    if (dialog.open) dialog.close();
    if (confirmation.open) confirmation.close();
    date = next;
    subscribeDay();
    refreshHistory();
    alertUser('A new daily round is open.');
  }
  updateClocks();
}, 1000);

renderLogin();
if (firebaseConfig) {
  import('./cloud.mjs').then(({ cloud }) => {
    cloudBackend = cloud(firebaseConfig);
    cloudBackend.auth(async user => {
      if (!user) return;
      const requested = sessionStorage.getItem('daily-duel-signin-player');
      sessionStorage.removeItem('daily-duel-signin-player');
      try {
        const player = await cloudBackend.identify(user.uid);
        if (!ROLES.includes(player) || (requested && requested !== player)) {
          await cloudBackend.logout();
          if (mode === 'login') renderLogin('This account does not match the selected player.');
          return;
        }
        loginRole = player;
        openDashboard(cloudBackend, player, 'cloud');
      } catch (error) {
        await cloudBackend.logout().catch(() => {});
        if (mode === 'login') renderLogin(errorMessage(error));
      }
    });
  }).catch(() => alertUser('Could not load the sign-in service.'));
}

