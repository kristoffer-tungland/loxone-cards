/**
 * Swipe a sheet down to close it, as Home Assistant's own bottom sheet does
 * (`ha-bottom-sheet` and `SwipeGestureRecognizer` in home-assistant/frontend):
 * a quick swipe closes, a slow drag closes past half the height.
 */

/** px/ms */
const SWIPE_VELOCITY = 0.5;
/** A finger that rested this long before it left did not swipe. */
const REST_MS = 100;
/** Before this the direction is not known. */
const SLOP = 6;

/** Whether the sheet closes when the finger leaves after `delta` px down. */
export function closes(delta: number, elapsed: number, rested: number, height: number): boolean {
  const velocity = rested < REST_MS && elapsed > 0 ? delta / elapsed : 0;
  if (Math.abs(velocity) > SWIPE_VELOCITY) return velocity > 0;
  return height > 0 && delta > height * 0.5;
}

/** What drags, scrolls or is held on its own; a dialog or menu over the sheet is not the sheet. */
const LOCKED = "input, textarea, select, [role=slider], .slider, .step, dialog, [popover]";

function isLocked(path: EventTarget[], sheet: EventTarget): boolean {
  for (const node of path) {
    if (node === sheet) return false;
    if (!(node instanceof Element)) continue;
    if (node.scrollTop > 0 || node.matches(LOCKED) || getComputedStyle(node).touchAction === "none") return true;
  }
  return false;
}

export class SwipeDown {
  private startX = 0;
  private startY = 0;
  private startTime = 0;
  private lastTime = 0;
  private delta = 0;
  private dragging = false;

  constructor(
    private readonly sheet: () => HTMLElement | null | undefined,
    private readonly close: () => void,
  ) {}

  start = (ev: TouchEvent): void => {
    const sheet = this.sheet();
    if (!sheet) return;
    // A second finger makes it a pinch.
    if (ev.touches.length > 1) return this.cancel();
    if (isLocked(ev.composedPath(), sheet)) return;
    this.startX = ev.touches[0].clientX;
    this.startY = ev.touches[0].clientY;
    this.startTime = this.lastTime = ev.timeStamp;
    this.delta = 0;
    document.addEventListener("touchmove", this.move, { passive: false });
    document.addEventListener("touchend", this.end);
    document.addEventListener("touchcancel", this.cancel);
  };

  private move = (ev: TouchEvent): void => {
    if (ev.touches.length > 1) return this.cancel();
    const dx = ev.touches[0].clientX - this.startX;
    const dy = ev.touches[0].clientY - this.startY;
    if (!this.dragging) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) {
        // The browser would otherwise take a slow start for a scroll.
        if (dy > 0 && dy > Math.abs(dx) && ev.cancelable) ev.preventDefault();
        return;
      }
      // Up scrolls the content, sideways is a shelf's or the pages'.
      if (dy <= Math.abs(dx)) return this.stop();
      this.dragging = true;
    }
    if (ev.cancelable) ev.preventDefault();
    this.delta = Math.max(0, dy);
    this.lastTime = ev.timeStamp;
    const sheet = this.sheet();
    if (sheet) sheet.style.transform = `translateY(${this.delta}px)`;
  };

  private end = (ev: TouchEvent): void => {
    const { dragging, delta } = this;
    this.stop();
    if (!dragging) return;
    const height = this.sheet()?.offsetHeight ?? 0;
    if (closes(delta, this.lastTime - this.startTime, ev.timeStamp - this.lastTime, height)) this.close();
    else this.back();
  };

  cancel = (): void => {
    const { dragging } = this;
    this.stop();
    if (dragging) this.back();
  };

  /** Forgets the finger; the sheet stays where it is. */
  stop(): void {
    this.dragging = false;
    document.removeEventListener("touchmove", this.move);
    document.removeEventListener("touchend", this.end);
    document.removeEventListener("touchcancel", this.cancel);
  }

  private back(): void {
    const sheet = this.sheet();
    if (!sheet) return;
    const from = sheet.style.transform;
    sheet.style.transform = "";
    sheet.animate?.([{ transform: from }, { transform: "none" }], { duration: 300, easing: "ease-out" });
  }
}
