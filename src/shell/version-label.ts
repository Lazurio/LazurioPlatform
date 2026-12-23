// The hosted page and a kit-supplied DEV shell draw inside the document.
// Keep the preferred top centre when free. If a toolbar occupies that
// space, try beside its controls and then below it. Never move the app.
const controls =
  'a[href],button,input,select,textarea,summary,[contenteditable="true"],[role="button"],[role="link"],[role="tab"],[role="menuitem"],[tabindex]:not([tabindex="-1"])';

export function placeVersionLabel(target: Document, label: HTMLElement) {
  const view = target.defaultView;
  if (!view) return () => {};
  const place = () => {
    const { width, height } = label.getBoundingClientRect();
    const viewport = target.documentElement.clientWidth;
    const center = viewport / 2;
    const gap = 6;
    // Do not scan an entire page of controls on every scroll. Check only
    // the strip the label would occupy. The help link lives in its own
    // shadow tree and must not count as a control of the underlying app.
    function obstacle(x: number, y: number) {
      for (let dy = 1; dy < height; dy += 6) {
        for (let dx = 1; dx < width; dx += 8) {
          const element = target
            .elementsFromPoint(x - width / 2 + dx, y + dy)
            .find((item) => item.closest(controls));
          if (element)
            return element.closest(controls)?.getBoundingClientRect();
        }
      }
      return null;
    }
    let x = center;
    let y = 0;
    for (let row = 0; row < 3; row++) {
      const box = obstacle(center, y);
      if (!box) break;
      const beside = [
        box.right + gap + width / 2,
        box.left - gap - width / 2,
      ].find(
        (left) =>
          left >= width / 2 + gap &&
          left <= viewport - width / 2 - gap &&
          !obstacle(left, y),
      );
      if (beside !== undefined) {
        x = beside;
        break;
      }
      if (box.bottom + gap + height > view.innerHeight) break;
      y = box.bottom + gap;
    }
    label.style.left = `${x - 3}px`;
    label.style.top = `${y - 3}px`;
  };
  let pending = 0;
  function refresh() {
    if (!pending)
      pending = requestAnimationFrame(() => {
        pending = 0;
        place();
      });
  }
  const resize = new ResizeObserver(refresh);
  resize.observe(label);
  resize.observe(target.documentElement);
  const changes = new MutationObserver(refresh);
  changes.observe(target.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["style", "class", "hidden"],
  });
  target.addEventListener("scroll", refresh, true);
  place();
  return () => {
    resize.disconnect();
    changes.disconnect();
    target.removeEventListener("scroll", refresh, true);
    cancelAnimationFrame(pending);
  };
}
