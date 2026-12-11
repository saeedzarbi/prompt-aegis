/** Kill the event before any site handler (bubble or later capture) can submit raw text. */
export function killEvent(event: Event): void {
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
}
