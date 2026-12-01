/* Small view lifecycle helpers. */
import { bus } from '../lib/bus.js';

export function simpleView({ title, eyebrow, render, after, tickInterval = 1 }) {
  let container = null;
  let frame = 0;
  let onTick = null;
  return {
    title, eyebrow,
    mount(el) {
      container = el;
      this.paint();
      onTick = () => {
        frame++;
        if (tickInterval > 1 && frame % tickInterval) return;
        this.paint();
      };
      bus.addEventListener('tick', onTick);
    },
    paint() {
      if (!container) return;
      const y = container.scrollTop;
      const y2 = document.scrollingElement?.scrollTop || 0;
      container.innerHTML = render(container);
      container.scrollTop = y;
      if (y2) document.scrollingElement.scrollTop = y2;
      if (after) after(container);
    },
    destroy() {
      if (onTick) bus.removeEventListener('tick', onTick);
      onTick = null;
      container = null;
    },
  };
}

export function navTo(name) {
  const btn = document.querySelector(`.nav-item[data-nav="${name}"]`);
  if (btn) btn.click();
}
