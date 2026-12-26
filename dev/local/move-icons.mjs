// The host calls CC 50 Note / Session, and CCs 55 and 54 Up and Down.
// Keep those accessible names and show all four directions on the pad.
const marks = new Map([
  ['Back', '<path d="m15 5-7 7 7 7"/>'],
  ['Note / Session', '<path d="M4 5h16M4 12h16M4 19h16" stroke-width="2.7"/>'],
  ['Play / Stop', '<path d="M5 3.5 20 12 5 20.5Z" stroke-linejoin="round" stroke-width="2.4"/>'],
  ['Record', '<circle cx="12" cy="12" r="8.5" stroke-width="2.4"/>'],
  ['Capture', '<path d="M9 4H4v5M15 4h5v5M4 15v5h5M20 15v5h-5"/>'],
  ['Sample', '<circle cx="12" cy="12" r="5.3" fill="currentColor" stroke="none"/>'],
  ['Loop', '<path d="M6.5 17A4.5 4.5 0 0 1 2 12.5V9.8A4.3 4.3 0 0 1 6.3 5.5h11.4A4.3 4.3 0 0 1 22 9.8v2.9a4.3 4.3 0 0 1-4.3 4.3H12m3.4-3.5L11.5 17l3.9 3.5"/>'],
  ['Mute', '<path d="M5.5 19V5H6l6 13 6-13h.5v14" stroke-linejoin="round"/>'],
  ['Delete', '<path d="m5 5 14 14M5 19 19 5"/>'],
  ['Copy', '<path d="M4 11h9v9H4zM11 4h9v9"/>'],
  ['Undo', '<path d="M7.5 5 3 9.5 7.5 14M4 9.5h11.5a5 5 0 0 1 5 5V18"/>'],
  ['Shift', '<g stroke="none" fill="currentColor"><circle cx="4.5" cy="12" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="19.5" cy="12" r="2.2"/></g>'],
  ['Left', '<path d="m15 5-7 7 7 7"/>'],
  ['Right', '<path d="m9 5 7 7-7 7"/>'],
  ['Up', '<path d="m5 15 7-7 7 7"/>'],
  ['Down', '<path d="m5 9 7 7 7-7"/>'],
]);

/** Return a decorative glyph for a named control, leaving button semantics to the host. */
export function iconFor(name) {
  const mark = marks.get(name);
  if (!mark) return '';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="move-icon" aria-hidden="true" focusable="false" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square" stroke-linejoin="miter">${mark}</svg>`;
}
