import { animatePaper, loadPaperFigure, paperDurations } from './paper-motion.js';
import { installBenchmarkRings } from './benchmark-rings.js';

const byId = (id) => document.getElementById(id);
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const formatNumber = new Intl.NumberFormat('en-US');
const count = (value) => formatNumber.format(value);
const seconds = (value) => `${Number(value.toFixed(2))}s`;
const pressed = (container, key, value) => {
  for (const button of container.querySelectorAll(`button[data-${key}]`)) {
    button.setAttribute('aria-pressed', String(button.dataset[key] === String(value)));
  }
};

async function getData(url, fallback, setup) {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    setup(await response.json());
  } catch (err) {
    console.error(err);
    fallback.textContent = 'This section could not load. Reload to try again.';
  }
}

function figure(src, label, className = '') {
  return `<figure class="research-figure ${className}">
    <img src="${escape(src)}" alt="${escape(label)}" decoding="async">
    <figcaption>${escape(label)}</figcaption>
  </figure>`;
}

function attachPaperPlayer({
  steps, tabs, paper, host, play, progress, source, marker, view, onStep, onLoad,
  autoplayUntil, autoplayThreshold = .5, protocolSource,
}) {
  const totalDuration = steps.reduce((sum, step) => sum + paperDurations[step], 0);
  let activeStep;
  let svg;
  let protocolSvg;
  let clip;
  let playback = 'idle';
  let manuallyControlled = false;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  function setPlayback(mode) {
    playback = mode;
    play.setAttribute('aria-pressed', String(mode === 'playing'));
    const labels = {
      idle: '▶ <span>Play figure</span>',
      playing: 'Ⅱ <span>Pause figure</span>',
      paused: '▶ <span>Resume figure</span>',
    };
    play.innerHTML = labels[mode];
  }

  function showStep(index) {
    activeStep = index;
    const step = steps[index];
    pressed(tabs, 'step', step);
    pressed(paper, 'step', step);
    paper.dataset.active = step;
    onStep?.(index);
  }

  function startStep(index, lastIndex = index) {
    clip?.cancel();
    clip = undefined;
    delete paper.dataset.protocolPending;
    const previous = steps[activeStep];
    if (index !== activeStep) showStep(index);
    const step = steps[index];
    const offset = steps.slice(0, index).reduce((sum, prior) => sum + paperDurations[prior], 0);
    const updateProgress = (portion) => {
      progress.value = (offset + portion * paperDurations[step]) / totalDuration;
    };
    updateProgress(0);
    if (!svg || (step === 'protocols' && index === lastIndex && (!protocolSvg || reducedMotion.matches))) return;
    const transition = previous !== step && (step === 'protocols' || previous === 'protocols')
      ? { paper, reverse: step === 'protocols' } : undefined;
    const figure = step === 'protocols' && protocolSvg ? protocolSvg : svg;
    clip = animatePaper(figure, step, updateProgress, () => {
      clip = undefined;
      if (index < lastIndex) startStep(index + 1, lastIndex);
      else setPlayback('idle');
    }, transition);
  }

  function selectStep(event) {
    const button = event.target.closest('button[data-step]');
    if (!button) return;
    manuallyControlled = true;
    const step = button.dataset.step;
    startStep(steps.indexOf(step));
    setPlayback(protocolSource && clip ? 'playing' : 'idle');
  }

  tabs.addEventListener('click', selectStep);
  paper.addEventListener('click', selectStep);

  play.addEventListener('click', () => {
    manuallyControlled = true;
    if (playback === 'playing') {
      clip.pause();
      setPlayback('paused');
    } else if (playback === 'paused') {
      clip.resume();
      setPlayback('playing');
    } else {
      setPlayback('playing');
      startStep(0, steps.length - 1);
    }
  });
  function pauseOnInspect() {
    if (playback === 'playing') {
      clip.pause();
      setPlayback('paused');
    }
  }
  view?.addEventListener('pointerdown', pauseOnInspect);
  view?.addEventListener('focusin', pauseOnInspect);

  const nearFigure = new IntersectionObserver(async (entries) => {
    const entry = entries.at(-1);
    if (!entry.isIntersecting) return;
    nearFigure.disconnect();
    const loadProtocols = protocolSource && loadPaperFigure(
      paper.querySelector('.benchmark-protocol-vector'), protocolSource, 'protocol-reference',
    ).then((result) => {
      protocolSvg = result;
      if (!manuallyControlled && !reducedMotion.matches) paper.dataset.protocolPending = 'true';
      paper.dataset.protocolVector = 'ready';
    }).catch((error) => console.warn(error));
    try {
      svg = await loadPaperFigure(host, source, marker);
      paper.dataset.vector = 'ready';
      await loadProtocols;
      play.disabled = false;
    } catch (error) {
      console.error(error);
      await loadProtocols;
      delete paper.dataset.protocolPending;
      play.textContent = 'Animation unavailable';
      return;
    }
    if (onLoad) await onLoad(svg).catch((error) => console.error(error));
    if (manuallyControlled && !protocolSource) startStep(activeStep);
    if (autoplayUntil && !manuallyControlled && !reducedMotion.matches) {
      const preview = new IntersectionObserver(async (entries) => {
        const entry = entries.at(-1);
        if (!entry.isIntersecting || entry.intersectionRatio < autoplayThreshold) return;
        preview.disconnect();
        const image = protocolSource ? paper.querySelector('.benchmark-protocols img') : null;
        if (image) await image.decode().catch(() => {});
        if (manuallyControlled || (image && !image.naturalWidth) || reducedMotion.matches) {
          delete paper.dataset.protocolPending;
          return;
        }
        setPlayback('playing');
        startStep(0, steps.indexOf(autoplayUntil));
      }, { threshold: autoplayThreshold });
      preview.observe(paper);
    }
  }, { rootMargin: '600px 0px' });
  nearFigure.observe(paper);
  showStep(0);
}

const methodTabs = byId('method-steps');
let linkedMethodButton;
byId('motivation').addEventListener('click', (event) => {
  const link = event.target.closest('a[data-method-stage]');
  if (!link) return;
  linkedMethodButton = [...methodTabs.querySelectorAll('button[data-step]')]
    .find((button) => button.dataset.step === link.dataset.methodStage);
  linkedMethodButton?.click();
});

function setupMethod(data) {
  const view = byId('method-view');

  function stream() {
    view.innerHTML = `<div class="method-note"><h3>Update an active stream</h3>
        <p>Each interaction brings a reference image and two prompts. The new chunk reads the recent window and the enabled memory banks as generation continues.</p></div>
      <div class="stream-inputs">
        ${figure(data.images.reference, 'Reference image', 'reference-thumb')}
        <dl><div><dt>Edit prompt</dt><dd>${escape(data.editPrompt)}</dd></div>
        <div><dt>Video prompt</dt><dd>${escape(data.videoPrompt)}</dd></div></dl>
      </div>`;
  }

  function recache() {
    const { before, edited, reference, recached, continued } = data.images;
    view.innerHTML = `<div class="method-note"><h3>Write the edited tail</h3>
        <p>The image editor applies the reference to the retained video tail. The generator encodes that frame and rebuilds the local KV cache using the updated video prompt.</p></div>
      <div class="method-recache">
        <div class="compare-panel">
          <div class="compare-frames" style="--split: 78%">
            <img src="${escape(before)}" alt="Retained frame before the station replacement">
            <img class="compare-edited" src="${escape(edited)}" alt="Image edit with the wooden cottage">
            <span class="frame-label before-label">Before</span><span class="frame-label edit-label">Edited tail</span>
            <span class="compare-divider" aria-hidden="true"><span>↔</span></span>
            <input type="range" min="0" max="100" value="78" aria-label="Reveal edited tail">
          </div>
          <div class="image-caption">Drag to compare the retained frame and the image edit.</div>
        </div>
        <div class="recache-outputs">
          ${figure(reference, 'Reference image', 'reference-thumb')}
          ${figure(recached, 'Reconstructed tail')}
          ${figure(continued, `Continuation · ${seconds(data.continuationTime)}`)}
        </div>
      </div>
      <ol class="pipeline-strip" aria-label="Recache flow">
        <li><strong>1</strong> Encode edited tail</li>
        <li><strong>2</strong> Rebuild local KV</li>
        <li><strong>3</strong> Generate next chunk</li>
      </ol>
      <details class="method-prompts">
        <summary>Prompt summaries · Edit at ${seconds(data.editTime)}</summary>
        <dl><div><dt>Edit prompt</dt><dd>${escape(data.editPrompt)}</dd></div>
        <div><dt>Video prompt</dt><dd>${escape(data.videoPrompt)}</dd></div></dl>
      </details>`;
    const divider = view.querySelector('input');
    divider.addEventListener('input', () => divider.parentElement.style.setProperty('--split', `${divider.value}%`));
  }

  function refine() {
    view.innerHTML = `<div class="method-note"><h3>Limit reads of the old appearance</h3>
        <p>Before-and-after changes at both ends of the window define a soft spatial prior. Confident changes receive stronger attenuation when later chunks read the cache.</p></div>
      <div class="refine-layout">
        <div>
          <div class="prior-view">
            <img src="${escape(data.images.history)}" alt="A retained historical frame with the pre-edit station">
            <img id="prior-layer" class="prior-layer" src="${escape(data.images.prior)}" alt="Amber shows the regions downweighted by the saved spatial prior">
            <button type="button" class="frame-label prior-toggle" aria-pressed="true">Read prior on</button>
          </div>
          <div class="image-caption">Recorded prior on an earlier position in the retained window.</div>
        </div>
        <aside class="refine-summary" aria-label="Attention weights">
          <div><span class="legend-dot amber"></span><h4>Affected history</h4><p>Weights go down to ${data.prior.minimumWeight.toFixed(2)} in this example.</p></div>
          <div><span class="legend-dot sage"></span><h4>Surrounding context</h4><p>Unmasked regions keep weight 1.</p></div>
          <div>${figure(data.images.edited, 'Edited anchor · weight 1')}</div>
        </aside>
      </div>`;
    const button = view.querySelector('.prior-toggle');
    const overlay = byId('prior-layer');
    button.addEventListener('click', () => {
      const on = button.getAttribute('aria-pressed') === 'false';
      button.setAttribute('aria-pressed', String(on));
      button.textContent = on ? 'Read prior on' : 'Read prior off';
      overlay.classList.toggle('off', !on);
      overlay.setAttribute('aria-hidden', String(!on));
    });
  }

  function memory() {
    view.innerHTML = `<div class="method-note"><h3>Reuse the parts of memory that still apply</h3>
        <p>A stored chunk can contain both current objects and superseded appearances. The station edit advances its version. Reads from the older sink can keep the train and robot cues while suppressing the old station.</p></div>
      <div class="memory-layout">
        <div class="memory-photo">
          ${figure(data.images.olderSink, 'Tail of the older sink · Locomotive edit')}
          <p class="image-caption">Read rule illustrated for this temporal position. Earlier positions also retain their own version annotations.</p>
        </div>
        <div class="memory-read">
          <div class="segmented small" role="group" aria-label="Memory state">
            <button type="button" data-memory="before" aria-pressed="false">Before update</button>
            <button type="button" data-memory="after" aria-pressed="true">After update</button>
          </div>
          <table class="memory-table">
            <thead><tr><th scope="col">Stored object</th><th scope="col">Current version</th><th scope="col">Older sink read</th></tr></thead>
            <tbody></tbody>
          </table>
        </div>
      </div>`;
    const toggles = view.querySelector('.segmented');
    function showRead(phase) {
      pressed(toggles, 'memory', phase);
      view.querySelector('tbody').innerHTML = data.memory.map((row) => {
        const stale = row[phase] > row.stored;
        return `<tr><th scope="row">${escape(row.object)} <small>v${row.stored}</small></th><td>v${row[phase]}</td>
          <td><span class="read-state ${stale ? 'outdated' : 'valid'}">${stale ? 'Suppressed' : 'Retained'}</span></td></tr>`;
      }).join('');
    }
    toggles.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-memory]');
      if (button) showRead(button.dataset.memory);
    });
    showRead('after');
  }

  attachPaperPlayer({
    steps: ['stream', 'recache', 'refine', 'memory'],
    tabs: methodTabs, paper: byId('paper-canvas'), host: byId('paper-vector'),
    play: byId('method-play'), progress: byId('paper-progress'),
    source: 'media/method/paper-overview.svg', marker: 'grid', view,
    autoplayUntil: 'memory', autoplayThreshold: .2,
    onStep(index) {
      [stream, recache, refine, memory][index]();
      view.firstElementChild.classList.add('step-enter');
    },
  });
  linkedMethodButton?.click();
}

function setupBenchmark(data) {
  const tasks = byId('bench-tasks');
  const view = byId('benchmark-view');
  let taskId = data.tasks[0].id;
  let selected = 0;
  let promptType = 'edit';
  const task = () => data.tasks.find((entry) => entry.id === taskId);
  const longerDuration = data.duration * 2;
  const pairedTime = (time) => `${seconds(time)} / ${seconds(time * 2)}`;
  const describeTime = (time) => `${seconds(time)} in a ${seconds(data.duration)} clip or ${seconds(time * 2)} in a ${seconds(longerDuration)} clip`;

  byId('bench-stats').innerHTML = [
    [count(data.caseCount), 'Scripts'], [count(data.referenceCount), 'Reference images'],
    [`${seconds(data.duration)} or ${seconds(longerDuration)}`, 'Per script'],
  ].map(([value, label]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
  tasks.innerHTML = data.tasks.map(({ id, title }) => (
    `<button type="button" data-task="${escape(id)}" aria-pressed="false">${escape(title)}</button>`
  )).join('');

  function renderState() {
    const { objects, events, initialPrompt } = task().example;
    const edit = events[selected];
    const active = new Map();
    for (let index = 0; index <= selected; index += 1) {
      active.set(events[index].target, events[index]);
    }
    pressed(view, 'event', selected);
    view.querySelector('.bench-time-fill').style.width = `${edit ? edit.time / data.duration * 100 : 0}%`;
    const details = view.querySelector('.bench-event-detail');
    details.innerHTML = `<div class="bench-prompts">
        <div class="bench-prompt-head">
          <h4>${edit ? escape(edit.title) : 'Initial scene'}</h4>
          ${edit ? `<div class="segmented small" role="group" aria-label="Prompt type">
            <button type="button" data-prompt="edit" aria-pressed="${promptType === 'edit'}">Edit prompt</button>
            <button type="button" data-prompt="video" aria-pressed="${promptType === 'video'}">Video prompt</button>
          </div>` : ''}
        </div>
        ${edit ? `<p class="valid-until" aria-describedby="bench-time-legend">Scheduled at ${pairedTime(edit.time)} · Reference valid until ${pairedTime(edit.validUntil)}</p>` : ''}
        <p class="prompt-text">${escape(edit ? (promptType === 'edit' ? edit.editPrompt : edit.videoPrompt) : initialPrompt)}</p>
      </div>
      <div class="bench-object-state">
        <h4>Active object appearances</h4>
        <ul>${objects.map((object) => {
          const latest = active.get(object.id);
          const appearance = latest?.appearance || object.appearance;
          const style = edit?.target === object.id ? ' updated' : '';
          return `<li class="object-state${style}"><span>${escape(object.label)}</span><strong>${escape(appearance || 'Not yet introduced')}</strong></li>`;
        }).join('')}</ul>
      </div>`;
  }

  function renderTask() {
    const current = task();
    const { title, description } = current;
    const { motion, scene, events } = current.example;
    pressed(tasks, 'task', taskId);
    view.innerHTML = `<div class="bench-heading">
        <div><h3>${escape(title)}</h3><p>${escape(description)}</p></div>
        <div class="motion-summary" aria-label="${current.motion.low} low-motion and ${current.motion.high} high-motion scripts">
          <div class="motion-bar" aria-hidden="true"><span style="width:${current.motion.low / current.caseCount * 100}%"></span></div>
          <div><span>${current.motion.low} low motion</span><span>${current.motion.high} high motion</span></div>
        </div>
      </div>
      <div class="bench-example-meta"><span>Example · ${escape(motion)} motion</span><span>${current.caseCount} scripts · ${current.eventsPerCase} ${current.eventsPerCase === 1 ? 'interaction' : 'interactions'} per script</span></div>
      <p class="bench-scene">${escape(scene.charAt(0).toUpperCase() + scene.slice(1))}${/[.!?]$/.test(scene) ? '' : '.'}</p>
      <div class="bench-timeline">
        <p class="bench-time-legend" id="bench-time-legend">Times for ${seconds(data.duration)} clips / ${seconds(longerDuration)} clips</p>
        <div class="bench-time-track" aria-hidden="true"><div class="bench-time-fill"></div>
          ${events.map(({ time }) => `<i style="left: ${time / data.duration * 100}%"></i>`).join('')}
        </div>
        <div class="bench-axis"><span>0s</span><span>${pairedTime(data.duration)}</span></div>
        <div class="bench-event-buttons" role="group" aria-label="Interaction timeline">
          <button class="bench-event setup" type="button" data-event="-1" aria-pressed="false"><span class="bench-time">0s</span><strong>Initial scene</strong></button>
          ${events.map(({ image, time, title }, index) => `<button class="bench-event" type="button" data-event="${index}" aria-label="${escape(title)}, ${describeTime(time)}" aria-pressed="false">
            <img src="${escape(image)}" alt="" decoding="async">
            <span><span class="bench-time">${pairedTime(time)}</span><strong>${escape(title)}</strong></span>
          </button>`).join('')}
        </div>
      </div>
      <div class="bench-event-detail"></div>`;
    renderState();
  }

  tasks.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-task]');
    if (!button || button.dataset.task === taskId) return;
    taskId = button.dataset.task;
    selected = 0;
    renderTask();
  });
  view.addEventListener('click', (event) => {
    const marker = event.target.closest('button[data-event]');
    if (marker) {
      selected = Number(marker.dataset.event);
      renderState();
      return;
    }
    const button = event.target.closest('button[data-prompt]');
    if (!button) return;
    promptType = button.dataset.prompt;
    pressed(view, 'prompt', promptType);
    const edit = task().example.events[selected];
    view.querySelector('.prompt-text').textContent = promptType === 'edit' ? edit.editPrompt : edit.videoPrompt;
  });

  renderTask();
}

getData('method.json', byId('method-view'), setupMethod);
getData('benchmark.json', byId('benchmark-view'), setupBenchmark);
attachPaperPlayer({
  steps: ['protocols', 'composition'],
  tabs: byId('benchmark-figure-steps'), paper: byId('benchmark-canvas'), host: byId('benchmark-vector'),
  play: byId('benchmark-play'), progress: byId('benchmark-progress'),
  source: 'media/benchmark/paper-benchmark.svg', marker: 'bench-ring-motion',
  protocolSource: 'media/benchmark/paper-protocols.svg',
  onLoad: installBenchmarkRings,
  autoplayUntil: 'composition',
  onStep: (index) => {
    byId('benchmark-full-size').href = index === 0
      ? 'media/benchmark/paper-protocols.webp' : 'media/benchmark/paper-benchmark.svg';
  },
});
