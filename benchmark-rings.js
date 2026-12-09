const layerNames = { motion: 'Motion', objects: 'Object category', tasks: 'Task' };

export async function installBenchmarkRings(svg) {
  const response = await fetch('benchmark-rings.json');
  if (!response.ok) throw new Error(`Benchmark composition: HTTP ${response.status}`);
  const { total, rings } = await response.json();
  const canvas = document.getElementById('benchmark-canvas');
  const tooltip = document.getElementById('benchmark-ring-tooltip');
  const detail = document.getElementById('benchmark-ring-detail');
  const selection = document.getElementById('benchmark-ring-selection');
  const openTask = document.getElementById('benchmark-ring-open');
  const segments = [...svg.querySelectorAll('path[data-anim^="bench-ring-"][data-segment]')].map((path) => {
    const layer = path.dataset.anim.slice('bench-ring-'.length);
    const value = rings[layer][Number(path.dataset.segment) - 1];
    return { path, layer, ...value, share: Number((100 * value.count / total).toFixed(2)) };
  });
  let hovered;
  let focused;
  let pinned;

  const amount = (segment) => `${segment.count} of ${total} scripts · ${segment.share}%`;
  function updateHighlight() {
    const active = hovered ?? focused ?? pinned;
    for (const segment of segments) {
      segment.path.classList.toggle('ring-inspected', segment === active);
      segment.path.classList.toggle('ring-muted', segment !== active && segment.layer === active?.layer);
    }
  }

  function positionTooltip(point) {
    const canvasBox = canvas.getBoundingClientRect();
    const x = point.x - canvasBox.left + 12;
    const y = point.y - canvasBox.top + 13;
    tooltip.style.left = `${Math.max(8, Math.min(x, canvasBox.width - tooltip.offsetWidth - 8))}px`;
    tooltip.style.top = `${Math.max(8, Math.min(y, canvasBox.height - tooltip.offsetHeight - 8))}px`;
  }

  function showTooltip(segment, point) {
    const heading = document.createElement('strong');
    heading.textContent = segment.label;
    const value = document.createElement('span');
    value.textContent = amount(segment);
    tooltip.replaceChildren(heading, value);
    tooltip.hidden = false;
    positionTooltip(point);
  }

  function showFocusTooltip(segment) {
    const box = segment.path.getBoundingClientRect();
    showTooltip(segment, { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 });
  }

  function pin(segment) {
    pinned = pinned === segment ? undefined : segment;
    for (const item of segments) item.path.setAttribute('aria-pressed', String(item === pinned));
    detail.hidden = !pinned;
    if (pinned) {
      selection.textContent = `${pinned.label} · ${amount(pinned)}`;
      openTask.hidden = !pinned.task;
    }
    updateHighlight();
  }

  svg.removeAttribute('aria-hidden');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', 'Interactive benchmark composition and edit sequences');
  svg.parentElement.removeAttribute('role');
  svg.parentElement.removeAttribute('aria-label');
  for (const segment of segments) {
    const { path } = segment;
    path.setAttribute('role', 'button');
    path.setAttribute('tabindex', '0');
    path.setAttribute('aria-label', `${layerNames[segment.layer]}: ${segment.label}, ${amount(segment)}`);
    path.setAttribute('aria-pressed', 'false');
    path.classList.add('ring-sector');
    path.addEventListener('pointerenter', (event) => {
      if (Number(getComputedStyle(path).opacity) < .13) return;
      hovered = segment;
      showTooltip(segment, { x: event.clientX, y: event.clientY });
      updateHighlight();
    });
    path.addEventListener('pointermove', (event) => {
      if (hovered === segment) positionTooltip({ x: event.clientX, y: event.clientY });
    });
    path.addEventListener('pointerleave', () => {
      hovered = undefined;
      if (focused) showFocusTooltip(focused);
      else tooltip.hidden = true;
      updateHighlight();
    });
    path.addEventListener('focus', () => {
      if (!path.matches(':focus-visible')) return;
      focused = segment;
      if (!hovered) showFocusTooltip(segment);
      updateHighlight();
    });
    path.addEventListener('blur', () => {
      focused = undefined;
      if (!hovered) tooltip.hidden = true;
      updateHighlight();
    });
    path.addEventListener('click', () => {
      if (Number(getComputedStyle(path).opacity) >= .13) pin(segment);
    });
    path.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        pin(segment);
      } else if (event.key === 'Escape' && pinned) {
        pin(undefined);
      }
    });
  }

  openTask.addEventListener('click', () => {
    if (!pinned?.task) return;
    const task = document.getElementById('bench-tasks').querySelector(`[data-task="${pinned.task}"]`);
    if (!task) return;
    task.click();
    task.focus({ preventScroll: true });
    task.parentElement.scrollIntoView({ block: 'start' });
  });
}
