export const paperDurations = {
  stream: 4600, recache: 3600, refine: 3500, memory: 4600,
  protocols: 6000, composition: 3650,
};

const benchmarkTransitionDuration = 1720;

function transitionBenchmarkProtocols({ paper, reverse }, animations) {
  const overlay = paper.querySelector('.benchmark-protocols');
  const source = overlay.querySelector('img');
  if (!source.naturalWidth) return;
  // Row bounds in Supplementary Figure S1, with the corresponding y centers in Figure 4.
  const rows = [[96, 233, 360], [244, 381, 404], [392, 578, 448], [590, 750, 492]];
  const scale = .34;
  const motion = [];
  const animate = (element, frames) => {
    const effect = element.animate(frames, {
      duration: benchmarkTransitionDuration, direction: reverse ? 'reverse' : 'normal',
      easing: 'cubic-bezier(.37,0,.22,1)', fill: 'both',
    });
    motion.push(effect);
    animations.push(effect);
    return effect;
  };
  paper.dataset.folding = reverse ? 'expand' : 'collapse';
  // The moving crops cover the rows. Fade only the header, rules and footer from the original image.
  const cutouts = rows.map(([start, end]) => {
    const top = 100 * start / 922;
    const bottom = 100 * end / 922;
    return `black ${top}%, transparent ${top}% ${bottom}%, black ${bottom}%`;
  });
  source.style.maskImage = `linear-gradient(black, ${cutouts.join(', ')}, black)`;
  animate(source, [{ opacity: 1 }, { opacity: 0, offset: .26 }, { opacity: 0 }]);
  const slices = rows.map(([start, end, target]) => {
    const slice = document.createElement('div');
    slice.className = 'benchmark-protocol-row';
    slice.setAttribute('aria-hidden', 'true');
    const height = end - start;
    Object.assign(slice.style, {
      top: `${100 * start / 922}%`,
      height: `${100 * height / 922}%`,
      backgroundImage: `url("${source.currentSrc || source.src}")`,
      backgroundSize: `100% ${100 * 922 / height}%`,
      backgroundPosition: `0 ${100 * start / (922 - height)}%`,
    });
    overlay.append(slice);
    const vertical = 100 * (1.5 * target - start - height * scale / 2) / height;
    const destination = `translate(61%, ${vertical}%) scale(${scale})`;
    animate(slice, [
      { transform: 'translate(0%, 0%) scale(1)', opacity: 1 },
      { transform: destination, opacity: 1, offset: .74 },
      { transform: destination, opacity: 0 },
    ]);
    return slice;
  });
  animate(paper.querySelector('#benchmark-vector'), [
    { opacity: 0 }, { opacity: 0, offset: .27 }, { opacity: .9, offset: .78 }, { opacity: 1 },
  ]);
  if (reverse) {
    animate(overlay.querySelector('.benchmark-protocol-vector'), [
      { opacity: 1 }, { opacity: 0, offset: .25 }, { opacity: 0 },
    ]);
  }
  const resize = animate(paper, [{ aspectRatio: '1500 / 922' }, { aspectRatio: '1000 / 565' }]);
  const finish = () => {
    delete paper.dataset.folding;
    source.style.removeProperty('mask-image');
    for (const slice of slices) slice.remove();
    for (const effect of motion) effect.cancel();
  };
  resize.onfinish = finish;
  return finish;
}

export async function loadPaperFigure(host, path, marker) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Figure SVG: HTTP ${response.status}`);
  const source = new DOMParser().parseFromString(await response.text(), 'image/svg+xml');
  if (source.documentElement.localName !== 'svg' || !source.querySelector(`[data-anim="${marker}"]`)) {
    throw new Error('Could not read the annotated figure SVG');
  }
  const svg = document.importNode(source.documentElement, true);
  svg.setAttribute('aria-hidden', 'true');
  host.replaceChildren(svg);
  return svg;
}

export function animatePaper(svg, step, onProgress, onEnd, transition) {
  const animations = [];
  const allowMotion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cleanTransition = allowMotion && transition && transitionBenchmarkProtocols(transition, animations);
  const showsComposition = cleanTransition && step === 'composition';
  const startDelay = cleanTransition && !showsComposition ? benchmarkTransitionDuration : 0;
  const find = (name) => [...svg.querySelectorAll(`[data-anim~="${name}"]`)];
  const tween = (node, frames, delay, duration, easing = 'cubic-bezier(.25,.65,.28,1)') => {
    animations.push(node.animate(frames, { delay: delay + startDelay, duration, easing, fill: 'backwards' }));
  };
  const reveal = (name, delay, duration = 520, move = '', filter = () => true) => {
    for (const node of find(name)) {
      if (!filter(node)) continue;
      const canMove = move && !node.hasAttribute('transform');
      tween(node, [
        { opacity: 0, ...(canMove ? { transform: move } : {}) },
        { opacity: node.getAttribute('opacity') ?? 1, ...(canMove ? { transform: 'translate(0, 0)' } : {}) },
      ], delay, duration);
    }
  };
  const trace = (name, delay, duration = 420, filter = () => true) => {
    for (const mark of find(name)) {
      if (!filter(mark)) continue;
      const paths = mark instanceof SVGGeometryElement ? [mark] : [...mark.querySelectorAll('line, path, polyline, polygon')];
      for (const path of paths) {
        const length = path.getTotalLength();
        if (length < 1) continue;
        if (path.hasAttribute('stroke-dasharray')) {
          tween(path, [{ opacity: 0, strokeDashoffset: 16 }, { opacity: 1, strokeDashoffset: 0 }], delay, duration);
        } else if (path.getAttribute('fill') === 'none' || ['line', 'polyline'].includes(path.localName)) {
          tween(path, [{ strokeDashoffset: length, strokeDasharray: length }, { strokeDashoffset: 0, strokeDasharray: length }], delay, duration, 'linear');
        } else {
          tween(path, [{ opacity: 0 }, { opacity: 1 }], delay + duration * .65, duration * .35);
        }
      }
    }
  };

  function stream() {
    for (const cell of find('grid')) {
      const color = cell.getAttribute('fill');
      if (['#FFFFFF', '#F7F8FA'].includes(color?.toUpperCase())) continue;
      tween(cell, [{ fill: '#f2f4f7' }, { fill: color }], 320 + 221 * Number(cell.dataset.row), 280);
    }
    for (let phase = 0; phase < 3; phase += 1) {
      const delay = phase * 1105;
      reveal(`stream-video-${phase}`, delay + 160, 580, 'translateY(8px)');
      if (phase === 0) continue;
      reveal(`stream-interaction-${phase}`, delay - 240, 430, 'translateX(12px)');
      trace(`stream-interaction-arrow-${phase}`, delay + 50);
      reveal(`stream-sink-${phase}`, delay + 300);
    }
    reveal('stream-window-before', 2900);
    trace('stream-window-arrow', 3390);
    reveal('stream-window-after', 3580, 720, 'translateX(-42px)');
  }

  function recache() {
    reveal('edit-input', 100, 600);
    trace('edit-arrow', 550);
    reveal('edit-endpoints', 850, 680, 'translateY(-10px)');
    reveal('edit-mask', 1390, 520);
    reveal('recache-input', 1770, 610, 'translateX(12px)');
    trace('recache-arrow', 2320, 430);
    reveal('recache-keys', 2560, 730);
  }

  function refine() {
    reveal('refine-mask', 430, 780);
    trace('refine-conditioning', 1020, 370, (arrow) => arrow.dataset.chunk === '1');
    trace('refine-denoise', 1150);
    reveal('refine-chunk-1', 1250, 740, 'translateX(-18px)');
    trace('refine-read', 1580, 780);
    trace('refine-conditioning', 1890, 370, (arrow) => arrow.dataset.chunk === '2');
    reveal('refine-chunk-2', 2090, 780, 'translateX(-18px)');
  }

  function memory() {
    reveal('memory-incoming', 160, 540, 'translateX(22px)');
    for (const mark of find('memory-oldest')) {
      tween(mark, [{ opacity: 1 }, { opacity: .14 }, { opacity: 1 }], 770, 1480);
    }
    trace('memory-update-arrows', 830, 510);
    reveal('memory-evicted', 1220, 620);
    reveal('memory-after', 1440, 730, 'translateY(-133px)');
    for (const bar of find('memory-after').filter((node) => node.hasAttribute('data-prev-width'))) {
      tween(bar, [{ width: `${bar.dataset.prevWidth}px` }, { width: `${bar.getAttribute('width')}px` }], 2170, 620);
    }
    trace('memory-read-arrows', 2720, 680);
    reveal('memory-output', 3330, 710, 'translateX(-16px)');
  }

  function protocols() {
    const leadIn = 260;
    const sweepTime = 4080;
    const at = (ms) => leadIn + sweepTime * Number(ms) / 60000;
    for (const cursor of find('protocol-playhead')) {
      tween(cursor, [
        { opacity: .45, transform: 'translateX(0px)' },
        { opacity: .45, transform: 'translateX(1162px)' },
      ], leadIn, sweepTime, 'linear');
    }
    const times = new Set(find('protocol-reference').map((node) => node.dataset.time));
    for (const time of times) {
      const matching = (node) => node.dataset.time === time;
      reveal('protocol-reference', at(time), 250, '', matching);
      trace('protocol-connector', at(time) + 60, 220, matching);
      reveal('protocol-dot', at(time) + 65, 230, '', matching);
    }
    for (const node of find('protocol-lifetime')) {
      const start = at(node.dataset.time);
      const duration = at(node.dataset.until) - start;
      if (node.localName === 'rect') {
        tween(node, [{ width: '0px' }, { width: `${node.getAttribute('width')}px` }], start, duration, 'linear');
      } else if (node.localName === 'line' && node.getAttribute('y1') === node.getAttribute('y2')) {
        const length = node.getTotalLength();
        tween(node, [{ strokeDashoffset: length, strokeDasharray: length },
          { strokeDashoffset: 0, strokeDasharray: length }], start, duration, 'linear');
      } else {
        tween(node, [{ opacity: 0 }, { opacity: 1 }], start, 250);
      }
    }
  }

  function composition() {
    for (const [ring, delay] of [['motion', 140], ['objects', 720], ['tasks', 1430]]) {
      for (const part of find(`bench-ring-${ring}`)) {
        tween(part, [{ opacity: 0 }, { opacity: 1 }], delay + 85 * (Number(part.dataset.segment) - 1), 480);
      }
    }
    for (const mark of find('bench-sequence')) {
      const sequence = Number(mark.dataset.sequence) - 1;
      const delay = 2220 + 190 * sequence + 120 * (Number(mark.dataset.event) - 1);
      tween(mark, [{ opacity: 0 }, { opacity: 1 }], delay, 300);
    }
  }

  if (allowMotion && !showsComposition) {
    ({ stream, recache, refine, memory, protocols, composition })[step]();
  }

  const duration = showsComposition ? benchmarkTransitionDuration : startDelay + paperDurations[step];
  const clock = svg.animate([], { duration });
  let frame;
  function tick() {
    onProgress(clock.currentTime / duration);
    if (clock.playState === 'running') frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
  clock.onfinish = () => {
    cancelAnimationFrame(frame);
    if (cleanTransition) cleanTransition();
    onProgress(1);
    onEnd();
  };

  return {
    pause() {
      cancelAnimationFrame(frame);
      animations.forEach((animation) => {
        if (animation.playState === 'running') animation.pause();
      });
      clock.pause();
    },
    resume() {
      animations.forEach((animation) => {
        if (animation.playState === 'paused') animation.play();
      });
      clock.play();
      frame = requestAnimationFrame(tick);
    },
    cancel() {
      cancelAnimationFrame(frame);
      clock.cancel();
      animations.forEach((animation) => animation.cancel());
      if (cleanTransition) cleanTransition();
    },
  };
}
