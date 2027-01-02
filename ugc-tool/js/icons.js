const P = {
  head: '<path d="M4 17c4 2.6 12 2.6 16 0-1.6-1-3-1.6-3.6-2.6L13 4.5 7.6 14.4C7 15.400 5.600 16 4 17Z"/>',
  face: '<circle cx="12" cy="12" r="8"/><path d="M9 10v1M15 10v1M9 15c2 1.600 4 1.600 6 0"/>',
  body: '<path d="M8 4 3.500 7l2 4L8 10v10h8V10l2.500 1 2-4L16 4c-1.500 2.600-6.500 2.600-8 0Z"/>',
  leg: '<path d="M8 3v12l-2.500 3v3H11V9M16 3v12l2.500 3v3H13V9M8 3h8"/>',
  rhand: '<path d="M20 4 9.500 14.500M20 4l-1 4-7.500 8.500M20 4l-4 1-8.500 7.500M6 12l6 6M8.500 15.500 4 20"/>',
  lhand: '<path d="M12 3.500 19.500 6v6c0 4.500-3.500 7-7.500 8.500C8 19 4.500 16.500 4.500 12V6ZM12 8v8M8.500 11.500h7"/>',
  shoulder: '<path d="M4 18c0-7 3-11 8-11s8 4 8 11M4 18c2-2 4-2.500 5.500-2M20 18c-2-2-4-2.500-5.500-2"/><circle cx="12" cy="4.500" r="1.800"/>',
  acc: '<path d="M12 10C9 5 4 5 4 9s5 4 8 1ZM12 10c3-5 8-5 8-1s-5 4-8 1ZM11 11l-3.500 8M13 11l3.500 8"/>',
  back: '<path d="M12 8C10 4 5 4 3 6c1 6 4 9 9 9M12 8c2-4 7-4 9-2-1 6-4 9-9 9M12 8v11"/>',
};
export const icon = (id) => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[id]}</svg>`;
export const eye = (on) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12Z"/><circle cx="12" cy="12" r="2.800"/>${on ? '' : '<path d="M4 4l16 16"/>'}</svg>`;
// 形の選び方
const W = {
  tpl: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
  file: '<path d="M12 3.500 19.500 7.500v9L12 20.500 4.500 16.500v-9ZM4.500 7.500 12 11.500l7.500-4M12 11.500v9"/>',
  shared: '<path d="M4 19V6.500h6l2 2.500h8v10ZM8.500 14h7M12 10.500v7"/>',
  service: '<path d="M11 4l1.800 5.200L18 11l-5.200 1.800L11 18l-1.800-5.200L4 11l5.200-1.800ZM18.500 15.500v5M16 18h5"/>',
  split: '<rect x="4" y="4" width="16" height="16" rx="1.500" stroke-dasharray="2.500 2"/><path d="M12 2v20M2 12h20"/>',
  effect: '<path d="M13.500 3 6 13.500h5L10 21l8-11h-5.500Z"/><path d="M4 5v3M2.500 6.500h3M19.500 15.500v3M18 17h3"/>',
  flat: '<rect x="4" y="5" width="16" height="14" rx="1.500"/><path d="m4 16 5-5 4 4 3-3 4 4"/><circle cx="15.500" cy="9" r="1.300"/>',
  tone: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16M12 8h6.900M12 12h8M12 16h6.900"/>',
  ref: '<rect x="3.500" y="4" width="8" height="10" rx="1.200"/><rect x="12.500" y="10" width="8" height="10" rx="1.200"/><path d="M14.500 6h3v2M9.500 18h-3v-2"/>',
};
export const wayIcon = (id) => `<svg viewBox="0 0 24 24" aria-hidden="true">${W[id]}</svg>`;
