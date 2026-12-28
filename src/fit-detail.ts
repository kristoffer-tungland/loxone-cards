/**
 * An overview opens a member's own card inside itself. When the overview has a
 * fixed height, the opened card gets the height that is left, and pages itself.
 */
export function fitDetail(host: HTMLElement, detail: HTMLElement | null): void {
  const card = host.shadowRoot?.querySelector<HTMLElement>("ha-card.full");
  if (!detail || !card || !detail.isConnected) return;
  const { minHeight } = card.style;
  card.style.minHeight = "";
  detail.style.display = "none";
  // Without the opened card the host only keeps its height when that is fixed.
  const fixed =
    host.offsetHeight > card.scrollHeight + 8 ||
    host.offsetHeight > (card.firstElementChild as HTMLElement).offsetHeight + 60;
  detail.style.display = "";
  if (fixed) {
    detail.style.height = `${Math.floor(host.getBoundingClientRect().bottom - detail.getBoundingClientRect().top - 1)}px`;
  } else {
    detail.style.height = "";
    card.style.minHeight = minHeight;
  }
  host.toggleAttribute("fixed-height", fixed);
}
