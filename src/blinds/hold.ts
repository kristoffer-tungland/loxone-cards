/** A button that moves a blind: a tap is one step, held it moves until released. */

const HOLD_MS = 300;

export type HoldAction = "pulse" | "start" | "stop";

export class HoldToMove {
  private current?: { pointer: number; button: HTMLElement; timer: number; started: boolean; send: (action: HoldAction) => void };

  /** `send` must keep to the entity it was made for: "stop" goes where "start" went. */
  down(ev: PointerEvent, send: (action: HoldAction) => void): void {
    if (ev.button !== 0 || this.current) return;
    const hold = { pointer: ev.pointerId, button: ev.currentTarget as HTMLElement, timer: 0, started: false, send };
    hold.timer = window.setTimeout(() => {
      hold.started = true;
      send("start");
    }, HOLD_MS);
    this.current = hold;
    // On the window: the release counts wherever it happens, also when the button is gone or disabled.
    window.addEventListener("pointerup", this.up, true);
    window.addEventListener("pointercancel", this.cancelled, true);
    window.addEventListener("blur", this.end);
    document.addEventListener("visibilitychange", this.end);
  }

  private up = (ev: PointerEvent): void => {
    const hold = this.current;
    if (!hold || ev.pointerId !== hold.pointer) return;
    const box = hold.button.getBoundingClientRect();
    const inside =
      ev.clientX >= box.left && ev.clientX <= box.right && ev.clientY >= box.top && ev.clientY <= box.bottom;
    const tapped = !hold.started && inside;
    this.end();
    if (tapped) hold.send("pulse");
  };

  private cancelled = (ev: PointerEvent): void => {
    if (ev.pointerId === this.current?.pointer) this.end();
  };

  /** Lets go: stops what was started, and drops a tap that is not finished. */
  end = (): void => {
    const hold = this.current;
    if (!hold) return;
    this.current = undefined;
    window.clearTimeout(hold.timer);
    window.removeEventListener("pointerup", this.up, true);
    window.removeEventListener("pointercancel", this.cancelled, true);
    window.removeEventListener("blur", this.end);
    document.removeEventListener("visibilitychange", this.end);
    if (hold.started) hold.send("stop");
  };
}
