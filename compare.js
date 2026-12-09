const byId = (id) => document.getElementById(id);
const view = byId('compare-view');
const tabs = byId('compare-cases');
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const time = (value) => `${Number(value.toFixed(2))}s`;

function installComparisons(cases) {
  let index = 0;
  let comparison = cases[index].defaultComparison;
  let releasePlayers = () => {};

  tabs.innerHTML = cases.map((item, i) => (
    `<button type="button" data-compare-case="${i}" aria-controls="compare-view" aria-pressed="false">${escape(item.title)}</button>`
  )).join('');

  function render() {
    releasePlayers();
    const item = cases[index];
    const methods = item.methods.filter(({ id }) => id !== 'referenceforcing');
    const reference = item.reference;
    const editTime = item.methods.find(({ id }) => id === 'referenceforcing').eventTime;
    for (const button of tabs.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.compareCase) === index));
    }
    view.innerHTML = `<div class="compare-heading">
        <div><p>Interaction ${item.event} at ${time(editTime)}</p>
          <h3>${escape(item.description)}</h3></div>
        <div class="segmented small compare-methods" role="group" aria-label="Comparison method">
          ${methods.map(method => `<button data-compare-method="${escape(method.id)}" type="button" aria-pressed="false">${escape(method.label)}</button>`).join('')}
        </div>
      </div>
      <div class="compare-condition">
        <figure class="compare-reference">
          <a href="${escape(reference.image)}" target="_blank" rel="noopener">
            <img src="${escape(reference.image)}" alt="${escape(reference.alt)}" decoding="async">
          </a>
          <figcaption>Reference image</figcaption>
        </figure>
        <details class="compare-prompts">
          <summary>Interaction prompts</summary>
          <dl><div><dt>Edit prompt</dt><dd>${escape(reference.edit)}</dd></div>
          <div><dt>Video prompt</dt><dd>${escape(reference.motion)}</dd></div></dl>
        </details>
      </div>
      <div class="comparison-players" id="comparison-players"></div>
      <div class="comparison-controls">
        <button class="quiet-button compare-play" id="compare-play" type="button" aria-pressed="false">▶ Play both</button>
        <div class="compare-scrub">
          <input id="compare-seek" type="range" min="0" max="${item.duration}" step="any" value="${item.defaultStart}" aria-label="Seek both clips">
          <div class="compare-edit-markers">
            <button type="button" id="compare-jump-edit" style="left:${100 * item.editOffset / item.duration}%" aria-label="Jump to reference interaction">Interaction</button>
          </div>
        </div>
        <output id="compare-time" for="compare-seek">0s / ${time(item.duration)}</output>
      </div>
      <div class="compare-notes">
        <p class="compare-focus"><strong>Look for</strong> ${escape(item.focus)}</p>
        <span class="compare-phase" id="compare-phase"></span>
      </div>
      <p id="compare-status" class="compare-status" role="status" hidden></p>`;

    const methodButtons = view.querySelectorAll('[data-compare-method]');
    for (const button of methodButtons) {
      button.addEventListener('click', () => {
        if (button.dataset.compareMethod === comparison) return;
        comparison = button.dataset.compareMethod;
        const visibleTime = byId('compare-phase').dataset.preview === 'true' ? null : byId('compare-seek').valueAsNumber;
        showPlayers(item, methodButtons, visibleTime);
      });
    }
    showPlayers(item, methodButtons);
  }

  function showPlayers(item, methodButtons, initialTime = null) {
    releasePlayers();
    for (const button of methodButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.compareMethod === comparison));
    }
    const selected = ['referenceforcing', comparison].map(id => item.methods.find(method => method.id === id));
    byId('comparison-players').innerHTML = selected.map((method, i) => `
      <figure class="${i === 0 ? 'ours' : ''}">
        <figcaption>${escape(method.label)}</figcaption>
        <video playsinline muted preload="none" poster="${escape(method.poster)}" aria-label="${escape(method.label)} · ${escape(item.title)}"></video>
      </figure>`).join('');
    const videos = [...byId('comparison-players').querySelectorAll('video')];
    const play = byId('compare-play');
    const slider = byId('compare-seek');
    const status = byId('compare-status');
    const phase = byId('compare-phase');
    let position = 0;
    let showingPoster = initialTime === null;
    let playing = false;
    let revision = 0;
    function setPlaying(value) {
      playing = value;
      play.setAttribute('aria-pressed', String(value));
      play.textContent = value ? 'Ⅱ Pause both' : '▶ Play both';
    }
    function setTime(next) {
      position = Math.max(0, Math.min(next, item.duration));
      slider.value = String(position);
      byId('compare-time').textContent = `${time(position)} / ${time(item.duration)}`;
      phase.dataset.preview = String(showingPoster);
      phase.textContent = showingPoster ? 'Post-interaction preview' :
        (position < item.editOffset ? 'Before interaction' : 'After interaction');
    }
    function pause() {
      revision += 1;
      videos.forEach(video => video.pause());
      setPlaying(false);
    }
    function loadAndSeek() {
      if (showingPoster) {
        showingPoster = false;
        setTime(position);
      }
      for (const [i, video] of videos.entries()) {
        if (!video.hasAttribute('src')) {
          video.preload = 'metadata';
          video.src = selected[i].clip;
        }
        if (video.readyState >= 1) video.currentTime = Math.min(position, video.duration);
      }
    }
    async function toggle() {
      if (playing) {
        pause();
        return;
      }
      if (position > item.duration - .075) setTime(0);
      status.hidden = true;
      const request = ++revision;
      loadAndSeek();
      setPlaying(true);
      try {
        await Promise.all(videos.map(video => video.play()));
      } catch {
        if (request !== revision) return;
        pause();
        status.textContent = 'Playback could not start. Try again.';
        status.hidden = false;
      }
    }

    setPlaying(false);
    setTime(initialTime ?? item.defaultStart);
    status.hidden = true;
    play.onclick = toggle;
    slider.oninput = () => {
      setTime(slider.valueAsNumber);
      loadAndSeek();
    };
    byId('compare-jump-edit').onclick = () => {
      setTime(item.editOffset);
      loadAndSeek();
    };
    for (const video of videos) {
      video.muted = true;
      video.addEventListener('click', toggle);
      video.addEventListener('loadedmetadata', () => { video.currentTime = Math.min(position, video.duration); });
      video.addEventListener('ended', () => {
        pause();
        setTime(item.duration);
      });
    }
    videos[0].addEventListener('timeupdate', () => {
      if (!playing || videos[0].seeking || videos[1].seeking) return;
      const current = videos[0].currentTime;
      setTime(current);
      if (videos[1].readyState >= 2 && Math.abs(videos[1].currentTime - current) > .16) {
        videos[1].currentTime = Math.min(current, videos[1].duration);
      }
    });
    if (initialTime !== null) loadAndSeek();
    releasePlayers = () => {
      pause();
      for (const video of videos) {
        if (!video.hasAttribute('src')) continue;
        video.removeAttribute('src');
        video.load();
      }
    };
  }

  tabs.addEventListener('click', (event) => {
    const button = event.target.closest('[data-compare-case]');
    if (!button || Number(button.dataset.compareCase) === index) return;
    index = Number(button.dataset.compareCase);
    comparison = cases[index].defaultComparison;
    render();
  });
  render();
}

fetch('comparisons.json')
  .then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  })
  .then(({ cases }) => installComparisons(cases))
  .catch((error) => {
    console.error(error);
    view.textContent = 'Comparisons could not load. Reload to try again.';
  });
