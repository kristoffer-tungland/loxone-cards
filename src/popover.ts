/**
 * Lets a button close the popover it opened.
 *
 * The browser closes an open `popover="auto"` on any press outside it, the
 * button included, before the button's click arrives; the click would open it
 * again.
 */

/** The button whose press is just closing the popover. */
const closing = new WeakMap<HTMLElement, HTMLElement>();

/** Call first in the button's click: true when it was open, and is closed now. */
export function closedByButton(button: HTMLElement, popover: HTMLElement | null | undefined): boolean {
  if (!popover) return false;
  if (closing.get(popover) === button) {
    closing.delete(popover);
    popover.hidePopover?.();
    return true;
  }
  return false;
}

/** Show the popover, opened by this button. */
export function showFrom(button: HTMLElement, popover: HTMLElement): void {
  popover.showPopover();
  const press = (ev: Event) => {
    if (ev.composedPath().includes(button)) closing.set(popover, button);
  };
  // The click follows its press; a press that ends elsewhere has none.
  const release = () => window.setTimeout(() => closing.delete(popover), 400);
  // The keyboard presses the button without a pointer.
  const key = (ev: KeyboardEvent) => {
    if (ev.key === "Enter" || ev.key === " ") press(ev);
  };
  document.addEventListener("pointerdown", press, true);
  document.addEventListener("pointerup", release, true);
  document.addEventListener("pointercancel", release, true);
  document.addEventListener("keydown", key, true);
  const closed = (ev: Event) => {
    if ((ev as ToggleEvent).newState !== "closed") return;
    popover.removeEventListener("toggle", closed);
    document.removeEventListener("pointerdown", press, true);
    document.removeEventListener("keydown", key, true);
    // Closing may come before the pointer is released.
    window.setTimeout(() => {
      document.removeEventListener("pointerup", release, true);
      document.removeEventListener("pointercancel", release, true);
      closing.delete(popover);
    }, 1000);
  };
  popover.addEventListener("toggle", closed);
}
