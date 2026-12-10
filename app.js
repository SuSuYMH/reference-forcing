'use strict';

const node = id => document.getElementById(id);
const methods = {
  longlive: 'LongLive (recache)',
  memflow: 'MemFlow',
  iamflow: 'IAMFlow',
  referenceforcing: 'Reference Forcing',
};
const state = {cases: [], index: 0, quality: 'preview'};
const example = () => state.cases[state.index];
const timeLabel = seconds => `${Number(seconds).toFixed(2)}s`;
let players = [];
let round = -1;
let seekOperation;

function element(tag, className, text) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
}

function status(message = '', loading = false) {
  const label = node('status');
  label.textContent = message;
  label.hidden = !message;
  label.classList.toggle('rollout-loading', loading);
}

function isPlaying({video}) {
  return !video.paused && !video.ended;
}

function updateControls() {
  node('play').textContent = players.some(isPlaying) ? 'Pause all' : 'Play all';
  const disabled = !!seekOperation || !players.length;
  node('play').disabled = disabled;
  node('reset').disabled = disabled;
  for (const button of node('quality').querySelectorAll('button')) {
    button.disabled = disabled;
    button.setAttribute('aria-pressed', String(button.dataset.quality === state.quality));
  }
  for (const {playButton} of players) playButton.disabled = disabled;
}

function editImage(src, label) {
  const figure = element('figure');
  const image = element('img');
  image.src = src;
  image.alt = label;
  image.loading = 'lazy';
  image.decoding = 'async';
  figure.append(image, element('figcaption', '', label));
  return figure;
}

function showRound(next) {
  if (round === next) return;
  round = next;
  for (const button of node('events').querySelectorAll('button')) {
    const active = Number(button.dataset.round) === next;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
  const interaction = example().events.find(event => event.round === next);
  node('rollout-edit-title').textContent = interaction ? `Round ${next} · ${interaction.label}` : 'Initial scene';
  node('rollout-edit-time').textContent = interaction ? `Requested at ${timeLabel(interaction.requestedTime)}` : '';
  node('rollout-video-prompt').textContent = interaction ? interaction.videoPrompt : example().initialPrompt;
  node('rollout-edit-prompt').textContent = interaction ? interaction.editPrompt : '';
  node('rollout-edit-details').hidden = !interaction;
  const images = node('rollout-edit-images');
  images.hidden = !interaction;
  images.replaceChildren();
  if (interaction) {
    const reference = editImage(interaction.image, 'Reference');
    reference.className = 'rollout-reference-image';
    const comparisons = element('div', 'rollout-edit-pairs');
    for (const {id, model} of players) {
      const edit = model.events.find(event => event.round === next);
      if (!edit) continue;
      const card = element('article', 'rollout-edit-pair');
      card.dataset.method = id;
      const pair = element('div', 'rollout-frame-pair');
      pair.append(editImage(edit.before, 'Before editing'), editImage(edit.edited, 'Edited frame'));
      card.append(element('h4', '', `${methods[id]} · ${timeLabel(edit.time)}`), pair);
      comparisons.append(card);
    }
    images.append(reference, comparisons);
  }
  node('rollout-edit').hidden = false;
}

function followPlayback() {
  if (seekOperation) return;
  const playing = players.filter(isPlaying);
  const lead = playing.find(player => player.id === 'referenceforcing') || playing[0];
  if (!lead) return;
  const edit = lead.model.events.findLast(event => event.time <= lead.video.currentTime + 0.01);
  showRound(edit?.round ?? 0);
}

function loadPlayer({video, model}) {
  if (video.hasAttribute('src')) return;
  video.preload = 'metadata';
  video.src = model[state.quality];
  video.controls = true;
}

function playPlayers(requested) {
  status();
  for (const player of requested) {
    loadPlayer(player);
    player.video.play().catch(error => {
      if (error.name !== 'AbortError' && player.video.isConnected) status(`Could not play ${methods[player.id]}.`);
    });
  }
  updateControls();
}

function detachPlayer({video, playButton}) {
  video.pause();
  video.controls = false;
  playButton.hidden = false;
  if (video.hasAttribute('src')) {
    video.removeAttribute('src');
    video.load();
  }
}

function waitForVideo(video, event, ready, signal, start) {
  if (signal.aborted) return Promise.reject(signal.reason);
  if (ready()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error('Video loading timed out. Select the round again to retry.')), 20_000);
    const abort = () => finish(signal.reason);
    const fail = () => finish(new Error('Could not load a comparison video.'));
    const done = () => { if (ready()) finish(); };
    function finish(error) {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      video.removeEventListener(event, done);
      video.removeEventListener('error', fail);
      if (error) reject(error);
      else resolve();
    }
    signal.addEventListener('abort', abort, {once: true});
    video.addEventListener(event, done);
    video.addEventListener('error', fail, {once: true});
    try {
      start();
    } catch (error) {
      finish(error);
    }
  });
}

async function seekPlayer(player, target, signal) {
  const {video, model} = player;
  if (!target && !video.hasAttribute('src')) return;
  await waitForVideo(video, 'loadedmetadata', () => video.readyState >= 1, signal, () => loadPlayer(player));
  const time = Math.max(0, Math.min(target, model.duration - 1 / model.fps));
  const ready = () => !video.seeking && Math.abs(video.currentTime - time) < 0.015;
  await waitForVideo(video, 'seeked', ready, signal, () => { video.currentTime = time; });
  player.playButton.hidden = true;
}

function cancelSeek() {
  seekOperation?.controller.abort();
  seekOperation = undefined;
}

async function seekGroup(target, resume = seekOperation?.resume ?? players.filter(isPlaying)) {
  cancelSeek();
  const operation = {controller: new AbortController(), resume};
  seekOperation = operation;
  players.forEach(({video}) => video.pause());
  updateControls();
  status('Loading the matching video frames…', true);
  try {
    await Promise.all(players.map(player => seekPlayer(player, target(player), operation.controller.signal)));
    if (seekOperation === operation) {
      if (resume.length) playPlayers(resume);
      else status();
    }
  } catch (error) {
    if (seekOperation === operation) {
      operation.controller.abort();
      status(error.message);
    }
  } finally {
    if (seekOperation === operation) {
      seekOperation = undefined;
      updateControls();
    }
  }
}

function jump(next) {
  showRound(next);
  return seekGroup(({model}) => model.events.find(event => event.round === next)?.time ?? 0);
}

function makePlayer(id, model) {
  const card = element('article', 'rollout-player');
  card.dataset.method = id;
  const title = element('h4', '', methods[id]);
  const video = element('video');
  video.playsInline = true;
  video.muted = true;
  video.preload = 'none';
  video.poster = model.poster;
  video.setAttribute('aria-label', `${example().title} · ${methods[id]}`);
  const screen = element('div', 'rollout-screen');
  const playButton = element('button', 'play', '▶');
  playButton.type = 'button';
  playButton.setAttribute('aria-label', `Play ${methods[id]}`);
  const player = {id, model, video, playButton};
  playButton.addEventListener('click', () => playPlayers([player]));
  video.addEventListener('play', () => {
    playButton.hidden = true;
    updateControls();
  });
  for (const event of ['pause', 'ended']) video.addEventListener(event, updateControls);
  video.addEventListener('timeupdate', followPlayback);
  screen.append(video, playButton);
  card.append(title, screen);
  players.push(player);
  return card;
}

function showScene() {
  cancelSeek();
  for (const player of players) detachPlayer(player);
  players = [];
  round = -1;
  status();
  const data = example();
  node('scene-title').textContent = data.title;
  node('scene-description').textContent = data.description;
  for (const button of node('examples').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.case === data.id));
  }
  node('rollout-videos').replaceChildren(...Object.keys(methods).map(id => makePlayer(id, data.methods[id])));
  node('events').replaceChildren(...data.events.map(interaction => {
    const button = element('button', 'event');
    button.type = 'button';
    button.dataset.round = interaction.round;
    const image = element('img');
    image.src = interaction.image;
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    const detail = element('span');
    detail.append(element('span', 'event-time', `Round ${interaction.round} · ${timeLabel(interaction.requestedTime)}`),
      element('span', 'event-name', interaction.label));
    button.append(image, detail);
    button.addEventListener('click', () => jump(interaction.round));
    const item = element('li');
    item.append(button);
    return item;
  }));
  showRound(0);
  updateControls();
}

function createGallery() {
  node('examples').replaceChildren(...state.cases.map((scene, index) => {
    const button = element('button', 'scene-option');
    button.type = 'button';
    button.dataset.case = scene.id;
    const image = element('img');
    image.src = scene.methods.referenceforcing.poster;
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    const label = element('span', 'option-text', scene.title);
    const arrow = element('span', 'option-arrow', '↗');
    arrow.setAttribute('aria-hidden', 'true');
    label.append(arrow);
    button.append(image, label);
    button.addEventListener('click', () => {
      if (state.index !== index) {
        state.index = index;
        showScene();
      }
    });
    return button;
  }));
}

node('play').addEventListener('click', () => {
  if (players.some(isPlaying)) players.forEach(({video}) => video.pause());
  else if (players.some(({video}) => video.ended)) {
    showRound(0);
    seekGroup(() => 0, players);
  } else playPlayers(players);
  updateControls();
});
node('reset').addEventListener('click', () => jump(0));
node('quality').addEventListener('click', event => {
  const button = event.target.closest('button[data-quality]');
  if (!button || button.dataset.quality === state.quality) return;
  const offsets = new Map(players.map(player => [player.id, player.video.currentTime]));
  const resume = players.filter(isPlaying);
  for (const player of players) detachPlayer(player);
  state.quality = button.dataset.quality;
  seekGroup(player => offsets.get(player.id), resume);
});

const ablationTabs = [...node('ablation-tabs').querySelectorAll('[role="tab"]')];

function selectAblation(selectedTab) {
  for (const tab of ablationTabs) {
    const active = tab === selectedTab;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    node(tab.getAttribute('aria-controls')).hidden = !active;
  }
}

for (const [index, tab] of ablationTabs.entries()) {
  tab.addEventListener('click', () => selectAblation(tab));
  tab.addEventListener('keydown', event => {
    const last = ablationTabs.length - 1;
    const next = {
      ArrowLeft: index === 0 ? last : index - 1,
      ArrowRight: index === last ? 0 : index + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (!Number.isInteger(next)) return;
    event.preventDefault();
    selectAblation(ablationTabs[next]);
    ablationTabs[next].focus();
  });
}

const bibtexCopy = node('bibtex-copy');
const bibtexEntry = node('bibtex-entry');
bibtexCopy.hidden = false;
bibtexCopy.addEventListener('click', async () => {
  const feedback = node('bibtex-status');
  try {
    await navigator.clipboard.writeText(bibtexEntry.textContent + '\n');
    feedback.textContent = 'Copied.';
  } catch {
    const range = document.createRange();
    range.selectNodeContents(bibtexEntry);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    feedback.textContent = 'Citation selected. Use your keyboard to copy.';
  }
});

fetch('examples-v3.json')
  .then(response => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  })
  .then(cases => {
    if (!cases.length) throw new Error('Empty gallery');
    state.cases = cases;
    node('quality').hidden = !cases.every(scene => Object.values(scene.methods).every(model => model.original));
    createGallery();
    showScene();
  })
  .catch(error => {
    console.error(error);
    status('The example gallery could not load. Reload this page to try again.');
  });
