/**
 * Screen-reader announcements. index.html holds exactly two persistent live regions outside the
 * re-rendered #app: a polite status region (progress, completion, loaded views) and an assertive
 * alert region (errors). They must exist before their text changes to be announced, so they are
 * never re-created by a render. Text is set with textContent only.
 */
function region(id: string): HTMLElement | null {
  return document.getElementById(id);
}
const timers = new Map<string, ReturnType<typeof setTimeout>>();
function speak(id: string, text: string) {
  const target = region(id);
  if (!target) return;
  clearTimeout(timers.get(id));
  // Clearing first lets an identical message be announced again.
  target.textContent = '';
  timers.set(
    id,
    setTimeout(() => {
      target.textContent = text;
    }, 50),
  );
}
export function announce(text: string) {
  speak('status-region', text);
}
export function alertError(text: string) {
  speak('alert-region', text);
}
/** Empties both regions, e.g. after sign-out so no prior account's message lingers. */
export function clearAnnouncements() {
  for (const id of ['status-region', 'alert-region']) {
    clearTimeout(timers.get(id));
    const target = region(id);
    if (target) target.textContent = '';
  }
}
