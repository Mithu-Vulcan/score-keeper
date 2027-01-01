'use strict';

const $ = selector => document.querySelector(selector);
const setup = $('#setup');
const game = $('#game');
const historyPanel = $('#history');
const tableHead = $('thead');
const tableBody = $('tbody');
const dialog = $('dialog');
const entry = $('#entry');
const entryStatus = $('#entry-status');
const message = $('#message');
const warning = $('#warning');
const saveStatus = $('#status');
const statusText = $('#status span');
const leaderLabel = $('#leader-label');
const leaderNames = $('#leader-names');
const leaderScore = $('#leader-score');
const suits = ['spade', 'heart', 'club', 'diamond'];
const gameKey = 'scorekeeper.game.v1';
const themeKey = 'scorekeeper.theme';
const systemTheme = matchMedia('(prefers-color-scheme: dark)');

function newId() {
  // randomUUID is restricted to secure contexts. Also support local HTTP on a LAN.
  return crypto.getRandomValues(new Uint32Array(4)).join('-');
}

function newPlayer() {
  return { id: newId(), name: '' };
}

function newRound() {
  return { id: newId(), scores: {} };
}

function emptyGame() {
  return { phase: 'setup', players: [newPlayer(), newPlayer()], rounds: [] };
}

function addRound() {
  const round = newRound();
  state.rounds.push(round);
  saveGame();
  tableBody.append(roundRow(round, state.rounds.length));
  message.textContent = '';
  historyPanel.scrollTop = historyPanel.scrollHeight;
  focusScore(tableBody.lastElementChild.querySelector('input'));
}

// A score is stored as entered, so clearing a cell and typing zero are distinct.
// Keep drafts such as "-" across reloads but exclude them from totals.
const scoreDraft = /^-?\d*(?:\.\d*)?$/;
function entered(value) {
  return /\d/.test(value);
}

function standings() {
  const totals = new Map(state.players.map(player => [player.id, 0n]));
  let places = 0;
  let recorded = 0;

  // Scale to integers so decimal scores such as 0.1 + 0.2 tie exactly with 0.3.
  for (const round of state.rounds) {
    for (const value of Object.values(round.scores)) {
      if (entered(value)) {
        const point = value.indexOf('.');
        if (point !== -1) places = Math.max(places, value.length - point - 1);
        recorded++;
      }
    }
  }
  for (const round of state.rounds) {
    for (const [id, value] of Object.entries(round.scores)) {
      if (!entered(value)) continue;
      let units;
      if (places === 0) {
        units = BigInt(value.replace('.', ''));
      } else {
        const [whole, fraction = ''] = value.split('.');
        units = BigInt(whole + fraction.padEnd(places, '0'));
      }
      totals.set(id, totals.get(id) + units);
    }
  }
  const lowest = [...totals.values()].reduce((a, b) => a < b ? a : b);
  const leaders = recorded ? state.players.filter(player => totals.get(player.id) === lowest) : [];
  return { totals, places, lowest, leaders };
}

function displayScore(units, places) {
  if (!places) return String(units);
  const digits = String(units < 0 ? -units : units).padStart(places + 1, '0');
  const fraction = digits.slice(-places).replace(/0+$/, '');
  return (units < 0 ? '-' : '') + digits.slice(0, -places) + (fraction ? '.' + fraction : '');
}

// Persistence
function validGame(data) {
  if (!data || !['setup', 'playing', 'finished'].includes(data.phase)) return false;
  if (!Array.isArray(data.players) || !Array.isArray(data.rounds)) return false;
  const settingUp = data.phase === 'setup';
  if (!data.players.length) return false;
  if (settingUp && data.rounds.length) return false;
  if (data.phase === 'finished' && !data.rounds.length) return false;

  const ids = new Set();
  function uniqueId(item) {
    if (!item || typeof item.id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(item.id) || ids.has(item.id)) return false;
    ids.add(item.id);
    return true;
  }
  for (const player of data.players) {
    if (!uniqueId(player) || typeof player.name !== 'string' || (!settingUp && !player.name.trim())) return false;
  }
  const playerIds = new Set(ids);
  for (const round of data.rounds) {
    if (!uniqueId(round) || !round.scores || typeof round.scores !== 'object' || Array.isArray(round.scores)) return false;
    for (const [id, value] of Object.entries(round.scores)) {
      if (!playerIds.has(id) || typeof value !== 'string' || !scoreDraft.test(value)) return false;
    }
    if (data.phase === 'finished' && data.players.some(player => !entered(round.scores[player.id]))) return false;
  }
  return true;
}

let lastSaved = null;
let blocked = false;

function warn(text, allowReset = false) {
  warning.hidden = false;
  $('#warning-text').textContent = text;
  $('#recover').hidden = !allowReset;
  saveStatus.hidden = true;
}

function restoreGame() {
  try {
    lastSaved = localStorage.getItem(gameKey);
    if (lastSaved === null) return emptyGame();
    const data = JSON.parse(lastSaved);
    if (validGame(data)) return data;
  } catch {
    if (lastSaved === null) {
      warn('Storage unavailable. Changes will only last until you close or reload this page.');
      return emptyGame();
    }
  }
  blocked = true;
  warn('The saved game could not be read. Saving is paused to protect the original data.', true);
  return emptyGame();
}

function saveGame(feedback = 'Saved on this device') {
  if (blocked) return;
  try {
    // An older tab must not overwrite a newer game or a reset in another tab.
    if (localStorage.getItem(gameKey) !== lastSaved) {
      blocked = true;
      warn('The game changed in another tab. Saving paused. Reload to see the saved version.');
      return;
    }
    const data = JSON.stringify(state);
    localStorage.setItem(gameKey, data);
    lastSaved = data;
    if (!warning.hidden) {
      warning.hidden = true;
      saveStatus.hidden = false;
    }
    if (statusText.textContent !== feedback) statusText.textContent = feedback;
  } catch {
    warn('Unable to save. Keep this page open to preserve your changes.');
  }
}

let state = restoreGame();

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#theme').setAttribute('aria-label', 'Switch to ' + (theme === 'dark' ? 'light' : 'dark') + ' theme');
}

function followSystem() {
  applyTheme(preferredTheme || (systemTheme.matches ? 'dark' : 'light'));
}
followSystem();
systemTheme.addEventListener('change', followSystem);
$('#theme').onclick = () => {
  preferredTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(preferredTheme);
  try {
    localStorage.setItem(themeKey, preferredTheme);
  } catch {
    message.textContent = 'Could not save your theme preference.';
  }
};

// Rendering. Player names enter the document through textContent or input.value.
function element(tag, className = '', text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', '#' + name);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

function suit(index) {
  const name = suits[index % suits.length];
  const badge = element('span', 'suit ' + name);
  badge.append(icon(name));
  return badge;
}

function iconButton(name, label) {
  const button = element('button', 'icon');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.append(icon(name));
  return button;
}

function renderNames(container, players) {
  const rows = players.map((player, index) => {
    const row = element('div', 'name-row');
    const input = element('input');
    input.placeholder = 'Player ' + (index + 1);
    input.setAttribute('aria-label', input.placeholder + ' name');
    input.autocomplete = 'off';
    input.enterKeyHint = index === players.length - 1 ? 'done' : 'next';
    input.value = player.name;
    input.oninput = () => {
      input.setCustomValidity('');
      player.name = input.value;
      if (container === $('#names')) saveGame();
    };
    input.onkeydown = event => {
      if (event.key === 'Enter' && !event.isComposing && row.nextElementSibling) {
        event.preventDefault();
        row.nextElementSibling.querySelector('input').focus();
      }
    };
    const remove = iconButton('remove', 'Remove player ' + (index + 1));
    remove.disabled = players.length === 1;
    remove.onclick = () => {
      players.splice(index, 1);
      if (container === $('#names')) saveGame();
      renderNames(container, players);
    };
    row.append(suit(index), input, remove);
    return row;
  });
  container.replaceChildren(...rows);
  if (container === $('#names')) $('#count').textContent = players.length;
}

function appendName(container, players) {
  players.push(newPlayer());
  if (container === $('#names')) saveGame();
  renderNames(container, players);
  container.lastElementChild.querySelector('input').focus();
}

function validateNames(container, players) {
  const empty = players.findIndex(player => !player.name.trim());
  if (empty !== -1) {
    const input = container.children[empty].querySelector('input');
    input.setCustomValidity('Enter a player name.');
    input.reportValidity();
    input.focus();
    return false;
  }
  for (const player of players) player.name = player.name.trim();
  return true;
}

function renderTableHead() {
  const row = element('tr');
  const label = element('th', '', 'Round');
  label.scope = 'col';
  label.append(element('div', '', 'Total'));
  row.append(label);
  state.players.forEach((player, index) => {
    const cell = element('th');
    cell.scope = 'col';
    cell.append(suit(index), element('span', 'name', player.name), element('span', 'total'));
    cell.title = player.name;
    row.append(cell);
  });
  tableHead.replaceChildren(row);
}

function roundRow(round, number) {
  const row = element('tr');
  const label = element('th');
  label.scope = 'row';
  const content = element('span', '', number);
  if (state.phase === 'playing') {
    const remove = iconButton('trash', 'Delete round ' + number);
    remove.onclick = () => deleteRound(round, number);
    content.append(remove);
  }
  label.append(content);
  row.append(label);
  for (const player of state.players) {
    const cell = element('td');
    const input = element('input', 'score');
    input.setAttribute('aria-label', player.name + ', round ' + number);
    input.placeholder = '–';
    input.size = 1;
    input.inputMode = 'decimal';
    input.enterKeyHint = 'next';
    input.autocomplete = 'off';
    input.readOnly = state.phase === 'finished';
    input.value = round.scores[player.id] ?? '';
    cell.append(input);
    row.append(cell);
  }
  return row;
}

function renderTotals() {
  const { totals, places, lowest, leaders } = standings();
  const finished = state.phase === 'finished';
  const cells = tableHead.rows[0].cells;
  state.players.forEach((player, index) => {
    const cell = cells[index + 1];
    const total = totals.get(player.id);
    const value = displayScore(total, places);
    cell.classList.toggle('leading', leaders.length > 0 && total === lowest);
    if (cell.lastChild.textContent !== value) cell.lastChild.textContent = value;
  });
  const label = finished ? 'Winner' : 'Current leader';
  leaderLabel.textContent = leaders.length > 1 ? label + 's · Tie' : label;
  leaderNames.textContent = leaders.length ? leaders.map(player => player.name).join(', ') : 'No scores yet';
  leaderScore.textContent = leaders.length ? displayScore(lowest, places) : '';
}

function render() {
  message.textContent = '';
  const settingUp = state.phase === 'setup';
  const finished = state.phase === 'finished';
  setup.hidden = !settingUp;
  game.hidden = settingUp;
  $('#new-game').hidden = settingUp;
  entry.hidden = true;
  if (settingUp) {
    renderNames($('#names'), state.players);
    tableBody.replaceChildren();
    tableHead.replaceChildren();
    return;
  }
  $('#game-title').textContent = finished ? 'Final results' : 'Scoreboard';
  $('#finish').hidden = $('#add-round').hidden = $('#players').hidden = finished;
  $('#resume').hidden = !finished;
  renderTableHead();
  const rows = document.createDocumentFragment();
  state.rounds.forEach((round, index) => rows.append(roundRow(round, index + 1)));
  tableBody.replaceChildren(rows);
  renderTotals();
}

function commit() {
  saveGame();
  render();
}

// Confirmation and player management
function openDialog(title, detail, action, onConfirm, editing = false) {
  $('#dialog-title').textContent = title;
  $('#detail').textContent = detail;
  $('#roster').hidden = $('#more').hidden = !editing;
  $('#confirm').textContent = action;
  $('#confirm').classList.toggle('danger', !editing);
  $('#dialog-form').onsubmit = event => {
    event.preventDefault();
    if (onConfirm() !== false) dialog.close();
  };
  if (!dialog.open) dialog.showModal();
  if (!editing) $('#cancel').focus();
}

$('#cancel').onclick = () => dialog.close();
$('#add-player').onclick = () => appendName($('#names'), state.players);
$('#setup-form').onsubmit = event => {
  event.preventDefault();
  if (!validateNames($('#names'), state.players)) return;
  state.phase = 'playing';
  state.rounds.push(newRound());
  commit();
  window.scrollTo(0, 0);
};

$('#players').onclick = () => {
  // Stage edits until Save so Cancel also undoes removals.
  const draft = state.players.map(player => ({ ...player }));
  const roster = $('#roster');
  renderNames(roster, draft);
  $('#more').onclick = () => appendName(roster, draft);
  openDialog('Players', 'Enter earlier scores for new players before finishing.', 'Save', () => {
    if (!validateNames(roster, draft)) return false;
    const retained = new Set(draft.map(player => player.id));
    const removed = state.players.filter(player => !retained.has(player.id));
    const scored = removed.filter(player => state.rounds.some(round => entered(round.scores[player.id])));
    function savePlayers() {
      for (const round of state.rounds) {
        for (const player of removed) delete round.scores[player.id];
      }
      state.players = draft;
      commit();
    }
    if (scored.length) {
      openDialog('Remove players?', 'This deletes all scores for ' + scored.map(player => player.name).join(', ') + '.', 'Remove', savePlayers);
      return false;
    }
    savePlayers();
  }, true);
};

function deleteRound(round, number) {
  openDialog('Delete round ' + number + '?', 'All scores in this round will be lost.', 'Delete', () => {
    state.rounds.splice(state.rounds.indexOf(round), 1);
    commit();
  });
}

$('#new-game').onclick = () => {
  openDialog('Start a new game?', 'This clears all players, rounds and scores from this game.', 'New game', () => {
    state = emptyGame();
    commit();
    window.scrollTo(0, 0);
  });
};

$('#recover').onclick = () => {
  openDialog('Replace saved game?', 'This permanently replaces the unreadable data with the game on this page.', 'Replace', () => {
    blocked = false;
    saveGame();
  });
};

$('#add-round').onclick = addRound;
$('#finish').onclick = () => {
  if (!state.rounds.length) {
    message.textContent = 'Add a round before finishing.';
    return;
  }
  for (const [index, round] of state.rounds.entries()) {
    const missing = state.players.findIndex(player => !entered(round.scores[player.id]));
    if (missing !== -1) {
      message.textContent = 'Enter a score for ' + state.players[missing].name + ' in round ' + (index + 1) + '.';
      focusScore(tableBody.rows[index].cells[missing + 1].firstChild);
      return;
    }
  }
  state.phase = 'finished';
  commit();
  window.scrollTo(0, 0);
};
$('#resume').onclick = () => {
  state.phase = 'playing';
  commit();
};

// Score entry uses delegated events so the active input survives each calculation.
function scorePosition(input) {
  const cell = input.parentElement;
  return { row: cell.parentElement.sectionRowIndex, column: cell.cellIndex - 1 };
}

function focusScore(input) {
  input.focus({ preventScroll: true });
  input.select();
  input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

tableBody.oninput = event => {
  const input = event.target;
  const { row, column } = scorePosition(input);
  const scores = state.rounds[row].scores;
  const id = state.players[column].id;
  const value = input.value.replace(',', '.').replace('−', '-');
  if (!scoreDraft.test(value)) {
    input.value = scores[id] ?? '';
    entryStatus.classList.add('error');
    entryStatus.textContent = 'Invalid score';
    message.textContent = 'Use a number, for example 0, 12 or -5.';
    return;
  }
  if (input.value !== value) input.value = value;
  if (value === '') delete scores[id];
  else scores[id] = value;
  message.textContent = '';
  saveGame('Scores saved on this device');
  entryStatus.classList.toggle('error', saveStatus.hidden);
  entryStatus.textContent = saveStatus.hidden ? 'Unsaved' : 'Saved';
  renderTotals();
};

function nextScore() {
  const input = document.activeElement;
  const { row, column } = scorePosition(input);
  const cells = tableBody.rows[row].cells;
  if (column + 1 < state.players.length) focusScore(cells[column + 2].firstChild);
  else if (tableBody.rows[row + 1]) focusScore(tableBody.rows[row + 1].cells[1].firstChild);
  else input.blur();
}

tableBody.onkeydown = event => {
  if (event.key === 'Enter' && state.phase === 'playing') {
    event.preventDefault();
    nextScore();
  }
};

function positionEntry() {
  if (entry.hidden) return;
  const viewport = window.visualViewport;
  const bottom = viewport ? viewport.height + viewport.offsetTop : window.innerHeight;
  entry.style.setProperty('--keyboard', Math.max(0, window.innerHeight - bottom) + 'px');
  const active = document.activeElement;
  if (!tableBody.contains(active)) return;
  const bounds = active.getBoundingClientRect();
  const overlap = bounds.bottom - entry.getBoundingClientRect().top + 6;
  if (overlap > 0) window.scrollBy(0, overlap);
}

tableBody.addEventListener('focusin', event => {
  if (state.phase !== 'playing') return;
  const input = event.target;
  const { row, column } = scorePosition(input);
  input.select();
  entry.hidden = false;
  entryStatus.textContent = '';
  $('#entry-label').textContent = 'Round ' + (row + 1) + ' · ' + state.players[column].name;
  $('#next').textContent = row === state.rounds.length - 1 && column === state.players.length - 1 ? 'Done' : 'Next';
  requestAnimationFrame(positionEntry);
});
tableBody.addEventListener('focusout', () => { entry.hidden = true; });
window.visualViewport?.addEventListener('resize', positionEntry);

// Keep the numeric keyboard open while tapping either accessory button.
entry.onpointerdown = event => event.preventDefault();
$('#next').onclick = nextScore;
$('#sign').onclick = () => {
  const input = document.activeElement;
  input.value = input.value.startsWith('-') ? input.value.slice(1) : '-' + input.value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.setSelectionRange(input.value.length, input.value.length);
};

render();
