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

/** Whether the finger is on something that a drag down scrolls back. */
function isScrolled(path: EventTarget[], sheet: EventTarget): boolean {
  return path.slice(0, path.indexOf(sheet)).some((node) => node instanceof Element && node.scrollTop > 0);
}

function isLocked(path: EventTarget[], sheet: EventTarget): boolean {
  for (const node of path) {
    if (node === sheet) return false;
    if (!(node instanceof Element)) continue;
    if (node.matches(LOCKED) || getComputedStyle(node).touchAction === "none") return true;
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
  /** One finger is down, and a drag down is not the content's. */
  private holding = false;
  /** The sheet follows it; else, as on a slider, only the page is kept still. */
  private follows = false;

  constructor(
    private readonly sheet: () => HTMLElement | null | undefined,
    private readonly close: () => void,
  ) {}

  start = (ev: TouchEvent): void => {
    // A second finger makes it a pinch.
    if (ev.touches.length > 1) return this.cancel();
    const path = ev.composedPath();
    const dialog = ev.currentTarget!;
    if (isScrolled(path, dialog)) return this.stop();
    const sheet = this.sheet();
    this.holding = true;
    this.follows = !!sheet && !isLocked(path, sheet);
    this.startX = ev.touches[0].clientX;
    this.startY = ev.touches[0].clientY;
    this.startTime = this.lastTime = ev.timeStamp;
    this.delta = 0;
  };

  /**
   * Must be on the dialog from the start, and not passive: Safari on iOS lets
   * no listener that is added during the touch stop its pull to refresh.
   */
  move = (ev: TouchEvent): void => {
    if (ev.touches.length > 1) return this.cancel();
    if (!this.holding) return;
    const dx = ev.touches[0].clientX - this.startX;
    const dy = ev.touches[0].clientY - this.startY;
    if (!this.dragging) {
      const down = dy > Math.abs(dx);
      // From the first move, or the browser takes it for a scroll of the page.
      if (down && ev.cancelable) ev.preventDefault();
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return;
      // Up scrolls the content, sideways is a shelf's or the pages'.
      if (!down) return this.stop();
      if (!this.follows) return;
      this.dragging = true;
    }
    if (ev.cancelable) ev.preventDefault();
    this.delta = Math.max(0, dy);
    this.lastTime = ev.timeStamp;
    const sheet = this.sheet();
    if (sheet) sheet.style.transform = `translateY(${this.delta}px)`;
  };

  end = (ev: TouchEvent): void => {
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
    this.holding = false;
  }

  private back(): void {
    const sheet = this.sheet();
    if (!sheet) return;
    const from = sheet.style.transform;
    sheet.style.transform = "";
    sheet.animate?.([{ transform: from }, { transform: "none" }], { duration: 300, easing: "ease-out" });
  }
}
