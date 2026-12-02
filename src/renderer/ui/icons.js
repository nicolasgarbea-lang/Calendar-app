// Inline SVG icons (Fluent-style outlines), sized by the surrounding font.

import { logoSvg } from './logo.js';

const svg = (body, vb = '0 0 20 20') =>
  `<svg class="icon" viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icons = {
  menu: svg('<path d="M3 5.5h14M3 10h14M3 14.5h14"/>'),
  add: svg('<path d="M10 4v12M4 10h12"/>'),
  chevronLeft: svg('<path d="M12 4.5 6.5 10l5.5 5.5"/>'),
  chevronRight: svg('<path d="M8 4.5 13.5 10 8 15.5"/>'),
  chevronDown: svg('<path d="M5 7.5 10 12.5l5-5"/>'),
  search: svg('<circle cx="8.5" cy="8.5" r="5"/><path d="m12.2 12.2 4.3 4.3"/>'),
  settings: svg(
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    '0 0 24 24',
  ),
  close: svg('<path d="M5 5l10 10M15 5 5 15"/>'),
  edit: svg('<path d="M12.8 3.7a1.8 1.8 0 0 1 2.5 2.5L7 14.5l-3.3.8.8-3.3z"/><path d="m11.5 5 2.5 2.5"/>'),
  delete: svg(
    '<path d="M4 5.5h12M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M5.5 5.5l.7 10a1.5 1.5 0 0 0 1.5 1.4h4.6a1.5 1.5 0 0 0 1.5-1.4l.7-10"/><path d="M8.5 8.5v5M11.5 8.5v5"/>',
  ),
  clock: svg('<circle cx="10" cy="10" r="7"/><path d="M10 6v4l2.5 2"/>'),
  location: svg('<path d="M10 17.5s5.5-5 5.5-9.3a5.5 5.5 0 0 0-11 0c0 4.3 5.5 9.3 5.5 9.3z"/><circle cx="10" cy="8.2" r="2"/>'),
  repeat: svg('<path d="M4 9V8a3 3 0 0 1 3-3h9l-2.5-2.5M16 11v1a3 3 0 0 1-3 3H4l2.5 2.5"/>'),
  bell: svg('<path d="M5.5 13.5V9a4.5 4.5 0 0 1 9 0v4.5l1.5 1.5H4z"/><path d="M8.3 17a1.8 1.8 0 0 0 3.4 0"/>'),
  coffee: svg('<path d="M3.5 8h10v3.5a4.5 4.5 0 0 1-4.5 4.5H8a4.5 4.5 0 0 1-4.5-4.5z"/><path d="M13.5 9h1a2.25 2.25 0 0 1 0 4.5h-1.2"/><path d="M7 2.5c-.6.8.6 1.7 0 2.7M10 2.5c-.6.8.6 1.7 0 2.7"/>'),
  play: svg('<path d="M6.5 4.5v11l9-5.5z"/>'),
  calendar: svg('<rect x="3" y="4" width="14" height="13" rx="2"/><path d="M3 8h14M7 2.5v3M13 2.5v3"/>'),
  notes: svg('<path d="M4 5h12M4 9h12M4 13h8"/>'),
  more: svg('<circle cx="5" cy="10" r=".9" fill="currentColor"/><circle cx="10" cy="10" r=".9" fill="currentColor"/><circle cx="15" cy="10" r=".9" fill="currentColor"/>'),
  import: svg('<path d="M10 3v9M6.5 8.5 10 12l3.5-3.5M4 14v1.5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5V14"/>'),
  export: svg('<path d="M10 12V3M6.5 6.5 10 3l3.5 3.5M4 14v1.5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5V14"/>'),
  status: svg('<rect x="3.5" y="3.5" width="13" height="13" rx="3"/>'),
  check: svg('<path d="m4.5 10.5 3.5 3.5 7.5-8"/>'),
  open: svg('<path d="M8 4H5.5A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16h9a1.5 1.5 0 0 0 1.5-1.5V12M11 4h5v5M16 4l-7 7"/>'),
  checklist: svg('<path d="M3.5 5.5 5 7l2.5-2.5M3.5 11.5 5 13l2.5-2.5"/><path d="M10 6h6.5M10 12h6.5M10 16h6.5"/>'),
  todo: svg('<rect x="3" y="3" width="14" height="14" rx="3"/><path d="m6.5 10 2.5 2.5 4.5-5"/>'),
  image: svg('<rect x="2.5" y="4" width="15" height="12" rx="2"/><circle cx="7" cy="8" r="1.5"/><path d="m3 14.5 4-4 3 3 2.5-2.5 4.5 4.5"/>'),
  play: svg('<path d="M6.5 4.5v11l9-5.5z" fill="currentColor"/>'),
  pause: svg('<path d="M7 4.5v11M13 4.5v11" stroke-width="2.4"/>'),
  stop: svg('<rect x="5" y="5" width="10" height="10" rx="1.5" fill="currentColor"/>'),
  skip: svg('<path d="M5 4.5v11l7.5-5.5z" fill="currentColor"/><path d="M15 4.5v11" stroke-width="1.8"/>'),
  timer: svg('<circle cx="10" cy="11" r="6.5"/><path d="M10 7.5V11l2.5 1.5M8 2.5h4M15.5 5.5l1-1"/>'),
  chart: svg('<path d="M3 16.5h14"/><path d="M5.5 13.5v-4M9 13.5V5M12.5 13.5V8M16 13.5v-6" stroke-width="2"/>'),
  tag: svg('<path d="M3 4.5V10l6.5 6.5L16 10 9.5 3.5H4A1 1 0 0 0 3 4.5z"/><circle cx="6.5" cy="7" r="1.2"/>'),
  logo: logoSvg(),
};
