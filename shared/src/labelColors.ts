// Shared label palette (Synology-style: 14 hues x palest/paler/light/mid/dark). Used by
// the settings label editor and the inline color dots in the settings list + sidebar.
export const LABEL_COLORS = [
  // palest
  '#eef0f2', '#fbe6e5', '#fcece3', '#fcf2e1', '#faf7e1', '#f0f7e2', '#e5f4e6',
  '#e3f4f1', '#e3f3f7', '#e4f0f9', '#e7ebf8', '#ece8f7', '#f3e7f5', '#fbe6ee',
  // paler
  '#e0e3e6', '#f8d0ce', '#fadbca', '#fae7c7', '#f5f0c6', '#e2f0c8', '#ceebd0',
  '#caebe5', '#cbe8f0', '#cde3f4', '#d1d9f1', '#dbd3f0', '#e9d1ec', '#f7d0df',
  // light
  '#cbd0d6', '#f3b0ad', '#f6c3a6', '#f7d7a1', '#efe6a0', '#cfe6a4', '#aeddb0',
  '#a6ddd3', '#a9d8e6', '#abd0ec', '#b3bfe8', '#c3b6e6', '#dbb3e0', '#f2b0c9',
  // mid
  '#8a939c', '#ef5a56', '#f0754a', '#f0a838', '#dcc02a', '#8cbf3f', '#4fae54',
  '#2fae9e', '#2aa9d0', '#2f8ed8', '#3a63d0', '#7a5fd0', '#b04fc0', '#e05a8e',
  // dark
  '#3a4149', '#c0392b', '#d15828', '#cf7a10', '#a89a10', '#5f8f2a', '#2f8f3a',
  '#1f8f80', '#1a89b0', '#1f6ec0', '#2a45b0', '#5a3fb0', '#8a2f9c', '#b02f6e',
];

// Prefer the mid and dark shades across all hues before using the pastels.
export const AUTOMATIC_LABEL_COLORS = [...LABEL_COLORS.slice(42), ...LABEL_COLORS.slice(0, 42)];
