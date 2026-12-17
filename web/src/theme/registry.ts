/**
 * Theme registry (T0 F-05). A theme is a set of CSS custom properties applied to :root,
 * so switching is instant (no reload) and components only ever read var(--token).
 *
 * - "Seamless" is the original look (light), plus a matching dark variant.
 * - "Rolltop" follows Planning/Rolltop UI/design.md (classic + classic dark): warm paper
 *   neutrals, one terracotta accent, serif display face. Layout/feel only — no Rolltop
 *   name or logo ships with it.
 * - "Simply Seamless" is the content-first light theme.
 */
export type Mode = 'light' | 'dark';
export type Tokens = Record<string, string>;

export interface ThemeDef {
  id: string;
  name: string;
  description: string;
  tokens: { light?: Tokens; dark?: Tokens };   // a theme may support one mode only
  bundledFont?: string;                          // name of a locally bundled default font
  systemFont?: boolean;                        // use the platform font at the default font setting
  fonts?: string[];                              // Google font families to load (display faces)
  swatch: [string, string, string];              // preview chips in Settings → Appearance
}

/** Every token every theme must define (the list the CSS reads). */
export const TOKEN_NAMES = [
  '--color-bg', '--color-surface', '--color-surface-2', '--color-border', '--color-border-strong',
  '--color-text', '--color-text-strong', '--color-text-soft', '--color-text-muted',
  '--color-accent', '--color-accent-strong', '--color-accent-soft', '--color-accent-contrast', '--color-accent-warm',
  '--color-hover', '--color-selected', '--color-selected-rule', '--color-checked',
  '--color-header-bg', '--color-header-text', '--color-header-search-bg', '--color-header-search-text', '--color-header-rule',
  '--color-sidebar-bg', '--color-sidebar-icon', '--color-ink', '--color-ink-hover', '--color-ink-text',
  '--color-danger', '--color-danger-soft', '--color-critical', '--color-critical-soft', '--color-critical-text', '--color-warning', '--color-warning-soft', '--color-success', '--color-success-soft',
  '--color-unread', '--color-star', '--color-note-bg', '--color-note-border', '--color-note-text',
  '--color-toast-bg', '--color-toast-text', '--color-overlay', '--color-login-bg', '--color-highlight', '--color-focus',
  '--radius-sm', '--radius-md', '--radius-lg', '--shadow-1', '--shadow-2',
  '--font-sans', '--font-display', '--font-mono', '--display-weight',
  '--header-height', '--sidebar-width',
] as const;

const SYSTEM_SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

const seamlessLight: Tokens = {
  '--color-bg': '#f4f6f8', '--color-surface': '#ffffff', '--color-surface-2': '#f7f9fb',
  '--color-border': '#e2e6ea', '--color-border-strong': '#bac2c9',
  '--color-text': '#434654', '--color-text-strong': '#191c1e', '--color-text-soft': '#5b6570', '--color-text-muted': '#8a939c',
  '--color-accent': '#1867c0', '--color-accent-strong': '#12508f', '--color-accent-soft': '#e8f1fb', '--color-accent-contrast': '#ffffff', '--color-accent-warm': '#1867c0',
  '--color-hover': '#eef2f6', '--color-selected': '#dcebfb', '--color-selected-rule': 'transparent', '--color-checked': '#fdf3d6',
  '--color-header-bg': '#1b314e', '--color-header-text': '#ffffff', '--color-header-search-bg': 'rgba(255, 255, 255, 0.16)',
  '--color-header-search-text': '#ffffff', '--color-header-rule': 'transparent',
  '--color-sidebar-bg': '#ffffff', '--color-sidebar-icon': '#243959', '--color-ink': '#243959', '--color-ink-hover': '#1b2c47', '--color-ink-text': '#ffffff',
  '--color-critical': '#c8102e', '--color-critical-soft': '#fde7ea', '--color-critical-text': '#ffffff',
  '--color-danger': '#d64541', '--color-danger-soft': '#fdeaea', '--color-warning': '#b26a00', '--color-warning-soft': '#fff8e6',
  '--color-success': '#2f7d4a', '--color-success-soft': '#e3f2e6',
  '--color-unread': '#1e88e5', '--color-star': '#f4b400',
  '--color-note-bg': '#fff8d6', '--color-note-border': '#ecdc94', '--color-note-text': '#4a3d00',
  '--color-toast-bg': '#2c3540', '--color-toast-text': '#ffffff', '--color-overlay': 'rgba(20, 28, 38, 0.45)',
  '--color-login-bg': 'linear-gradient(160deg, #1867c0, #12508f)', '--color-highlight': 'rgba(229, 169, 40, 0.30)', '--color-focus': '#1867c0',
  '--radius-sm': '5px', '--radius-md': '8px', '--radius-lg': '12px',
  '--shadow-1': '0 1px 3px rgba(20, 30, 40, 0.10), 0 4px 14px rgba(20, 30, 40, 0.08)',
  '--shadow-2': '0 6px 18px rgba(20, 30, 40, 0.18), 0 18px 48px rgba(20, 30, 40, 0.16)',
  '--font-sans': SYSTEM_SANS, '--font-display': SYSTEM_SANS, '--font-mono': MONO, '--display-weight': '700',
  '--header-height': '60px', '--sidebar-width': '232px',
};

const seamlessDark: Tokens = {
  ...seamlessLight,
  '--color-bg': '#11161d', '--color-surface': '#18202a', '--color-surface-2': '#1d2631',
  '--color-border': '#2a3441', '--color-border-strong': '#465262',
  '--color-text': '#d6dce4', '--color-text-strong': '#f3f6f9', '--color-text-soft': '#a7b1bd', '--color-text-muted': '#7f8b98',
  '--color-accent': '#3d8de0', '--color-accent-strong': '#9cc8f5', '--color-accent-soft': '#1b3150', '--color-accent-contrast': '#ffffff', '--color-accent-warm': '#3d8de0',
  '--color-hover': '#212b37', '--color-selected': '#1f3858', '--color-checked': '#3a3322',
  '--color-header-bg': '#162236', '--color-header-search-bg': 'rgba(255, 255, 255, 0.10)',
  '--color-sidebar-bg': '#18202a', '--color-sidebar-icon': '#a7b1bd', '--color-ink': '#2a4a78', '--color-ink-hover': '#335a90',
  '--color-critical': '#ff5d6c', '--color-critical-soft': '#4a1820', '--color-critical-text': '#1a0508',
  '--color-danger': '#f07470', '--color-danger-soft': '#3a1f22', '--color-warning': '#f0b45a', '--color-warning-soft': '#342a17',
  '--color-success': '#6ccc8c', '--color-success-soft': '#1b3324',
  '--color-unread': '#5aa9f0', '--color-star': '#f6c343',
  '--color-note-bg': '#3a3418', '--color-note-border': '#5e5426', '--color-note-text': '#f3e7b0',
  '--color-toast-bg': '#e6ebf1', '--color-toast-text': '#11161d', '--color-overlay': 'rgba(0, 0, 0, 0.55)',
  '--color-login-bg': 'linear-gradient(160deg, #162236, #0d1420)', '--color-highlight': 'rgba(224, 182, 77, 0.30)', '--color-focus': '#5aa9f0',
  '--shadow-1': '0 1px 3px rgba(0, 0, 0, 0.40), 0 4px 14px rgba(0, 0, 0, 0.30)',
  '--shadow-2': '0 6px 18px rgba(0, 0, 0, 0.45), 0 18px 48px rgba(0, 0, 0, 0.40)',
};

// Rolltop classic — values from design.md §4.2, button fill darkened to #a85d24 for AA contrast (§10)
const rolltopLight: Tokens = {
  '--color-bg': '#f2f0eb', '--color-surface': '#ffffff', '--color-surface-2': '#f8f6f2',
  '--color-border': '#ded8d1', '--color-border-strong': '#b7b3aa',
  '--color-text': '#202426', '--color-text-strong': '#151f2e', '--color-text-soft': '#4d5652', '--color-text-muted': '#66716d',
  '--color-accent': '#a85d24', '--color-accent-strong': '#151f2e', '--color-accent-soft': '#f6e3da', '--color-accent-contrast': '#ffffff', '--color-accent-warm': '#c46b44',
  '--color-hover': '#efe7e0', '--color-selected': '#e7d8ce', '--color-selected-rule': '#c46b44', '--color-checked': '#f6e3da',
  '--color-header-bg': '#ffffff', '--color-header-text': '#202426', '--color-header-search-bg': '#ece7df',
  '--color-header-search-text': '#202426', '--color-header-rule': 'rgba(196, 107, 68, 0.46)',
  '--color-sidebar-bg': '#f8f6f2', '--color-sidebar-icon': '#66716d', '--color-ink': '#151f2e', '--color-ink-hover': '#24324a', '--color-ink-text': '#ffffff',
  '--color-critical': '#c8102e', '--color-critical-soft': '#fbe3e0', '--color-critical-text': '#ffffff',
  '--color-danger': '#b14532', '--color-danger-soft': '#f8e4df', '--color-warning': '#93482c', '--color-warning-soft': '#f6e3da',
  '--color-success': '#17795f', '--color-success-soft': '#dff1ea',
  '--color-unread': '#c46b44', '--color-star': '#c9962b',
  '--color-note-bg': '#fbf2d9', '--color-note-border': '#e6d3a0', '--color-note-text': '#4a3d00',
  '--color-toast-bg': '#151f2e', '--color-toast-text': '#f1eee9', '--color-overlay': 'rgba(21, 31, 46, 0.45)',
  '--color-login-bg': 'linear-gradient(180deg, #f2f0eb 0%, #e7d8ce 100%)', '--color-highlight': 'rgba(229, 169, 40, 0.26)', '--color-focus': '#c46b44',
  '--radius-sm': '6px', '--radius-md': '8px', '--radius-lg': '12px',
  '--shadow-1': '0 1px 2px rgba(21, 31, 46, 0.13), 0 8px 20px rgba(21, 31, 46, 0.07)',
  '--shadow-2': '0 1px 2px rgba(21, 31, 46, 0.13), 0 14px 34px rgba(21, 31, 46, 0.14)',
  '--font-sans': `system-ui, ${SYSTEM_SANS}`, '--font-display': '"Fraunces", Georgia, "Times New Roman", serif', '--font-mono': MONO, '--display-weight': '700',
  '--header-height': '64px', '--sidebar-width': '256px',
};

// Rolltop classic dark — design.md §4.3
const rolltopDark: Tokens = {
  ...rolltopLight,
  '--color-bg': 'radial-gradient(circle at 16% -10%, rgba(196, 107, 68, 0.20), transparent 34rem), linear-gradient(180deg, #151f2e 0%, #0e1521 100%)',
  '--color-surface': '#182331', '--color-surface-2': '#202d3b',
  '--color-border': 'rgba(183, 179, 170, 0.24)', '--color-border-strong': 'rgba(183, 179, 170, 0.44)',
  '--color-text': '#f1eee9', '--color-text-strong': '#ffffff', '--color-text-soft': '#cfc8c0', '--color-text-muted': '#b2aaa2',
  '--color-accent': '#c46b44', '--color-accent-strong': '#f0b89d', '--color-accent-soft': 'rgba(196, 107, 68, 0.22)', '--color-accent-contrast': '#151f2e', '--color-accent-warm': '#c46b44',
  '--color-hover': 'rgba(196, 107, 68, 0.18)', '--color-selected': 'rgba(196, 107, 68, 0.25)', '--color-selected-rule': '#c46b44', '--color-checked': 'rgba(196, 107, 68, 0.22)',
  '--color-header-bg': 'rgba(21, 31, 46, 0.94)', '--color-header-text': '#f1eee9', '--color-header-search-bg': 'rgba(255, 255, 255, 0.07)',
  '--color-header-search-text': '#f1eee9', '--color-header-rule': 'rgba(196, 107, 68, 0.60)',
  '--color-sidebar-bg': 'rgba(21, 31, 46, 0.94)', '--color-sidebar-icon': '#b2aaa2', '--color-ink': '#c46b44', '--color-ink-hover': '#d07d58', '--color-ink-text': '#151f2e',
  '--color-critical': '#ff6a6a', '--color-critical-soft': 'rgba(255, 106, 106, 0.18)', '--color-critical-text': '#1a0508',
  '--color-danger': '#e18773', '--color-danger-soft': 'rgba(225, 135, 115, 0.16)', '--color-warning': '#f0b89d', '--color-warning-soft': 'rgba(196, 107, 68, 0.18)',
  '--color-success': '#5ec7a7', '--color-success-soft': 'rgba(94, 199, 167, 0.14)',
  '--color-unread': '#f0b89d', '--color-star': '#e0b64d',
  '--color-note-bg': 'rgba(224, 182, 77, 0.14)', '--color-note-border': 'rgba(224, 182, 77, 0.35)', '--color-note-text': '#f3e7b0',
  '--color-toast-bg': '#f1eee9', '--color-toast-text': '#151f2e', '--color-overlay': 'rgba(5, 9, 15, 0.60)',
  '--color-login-bg': 'linear-gradient(180deg, #151f2e 0%, #0e1521 100%)', '--color-highlight': 'rgba(224, 182, 77, 0.28)',
  '--shadow-1': '0 1px 2px rgba(0, 0, 0, 0.38), 0 14px 34px rgba(0, 0, 0, 0.26)',
  '--shadow-2': '0 1px 2px rgba(0, 0, 0, 0.38), 0 18px 44px rgba(0, 0, 0, 0.36)',
};

// "Simply Seamless": content-first. Slate-navy chrome, soft-stone sidebar, white sheet for the list.
// The structural bits (hover-only row controls, inset dividers, outline nav icons, quick-filter
// pills, framed list) live in app.css under :root[data-theme="simply"].
const simplyLight: Tokens = {
  ...seamlessLight,
  '--color-bg': '#f8fafc', '--color-surface': '#ffffff', '--color-surface-2': '#f8fafc',
  '--color-border': '#e2e8f0', '--color-border-strong': '#cbd5e1',
  '--color-text': '#475569', '--color-text-strong': '#0f172a', '--color-text-soft': '#64748b', '--color-text-muted': '#94a3b8',
  '--color-accent': '#2563eb', '--color-accent-strong': '#1e324e', '--color-accent-soft': '#eff6ff', '--color-accent-warm': '#2563eb',
  '--color-hover': '#f1f5f9', '--color-selected': '#eff6ff', '--color-selected-rule': '#1e324e', '--color-checked': '#eff6ff',
  '--color-header-bg': '#1e324e', '--color-header-search-bg': 'rgba(255, 255, 255, 0.12)',
  '--color-sidebar-bg': '#f8fafc', '--color-sidebar-icon': '#64748b',
  '--color-ink': '#2b4c7e', '--color-ink-hover': '#34598f', '--color-ink-text': '#ffffff',
  '--color-unread': '#2563eb', '--color-focus': '#2563eb',
  '--color-login-bg': 'radial-gradient(circle at 50% 45%, #243b5a 0%, #111e32 100%)',
  '--radius-sm': '6px', '--radius-md': '8px', '--radius-lg': '12px',
  '--shadow-1': '0 1px 2px rgba(15, 23, 42, 0.06), 0 4px 12px rgba(15, 23, 42, 0.06)',
  '--shadow-2': '0 6px 18px rgba(15, 23, 42, 0.16), 0 18px 48px rgba(15, 23, 42, 0.14)',
};

const mistLight: Tokens = {
  ...seamlessLight,
  '--color-bg': 'linear-gradient(145deg, #e6edf7, #f2f5f9 55%, #e8eff7)',
  '--color-surface': '#ffffff', '--color-surface-2': '#f5f8fc', '--color-border': '#d4deeb', '--color-border-strong': '#7b8ba2',
  '--color-text': '#253349', '--color-text-strong': '#112137', '--color-text-soft': '#435572', '--color-text-muted': '#526681',
  '--color-accent': '#185bb5', '--color-accent-strong': '#164d91', '--color-accent-soft': '#e5effd', '--color-accent-warm': '#185bb5',
  '--color-hover': '#edf3fb', '--color-selected': '#dae9fd', '--color-selected-rule': '#2469c4', '--color-checked': '#e4eefb',
  '--color-header-bg': '#f2f6fc', '--color-header-text': '#20324e', '--color-header-search-bg': '#e6eef9',
  '--color-header-search-text': '#20324e', '--color-header-rule': 'transparent',
  '--color-sidebar-bg': '#eaf0f8', '--color-sidebar-icon': '#49607f',
  '--color-ink': '#e3ecf8', '--color-ink-hover': '#d7e5f6', '--color-ink-text': '#20324e',
  '--color-unread': '#2469c4', '--color-focus': '#185bb5',
  '--color-login-bg': 'linear-gradient(145deg, #d7e6fa, #f2f5fa 60%, #dfeaf7)',
  '--radius-sm': '9px', '--radius-md': '14px', '--radius-lg': '20px',
  '--header-height': '64px', '--sidebar-width': '232px', '--display-weight': '650',
  '--shadow-1': '0 1px 2px #172c5012, 0 7px 22px #172c5012',
  '--shadow-2': '0 5px 20px #172c5026, 0 20px 48px #172c5020',
};

const mistDark: Tokens = {
  ...seamlessDark,
  '--color-bg': 'linear-gradient(145deg, #192639, #121a28 55%, #182137)',
  '--color-surface': '#202c3e', '--color-surface-2': '#233146', '--color-border': '#38485f', '--color-border-strong': '#8395b0',
  '--color-text': '#e2eaf6', '--color-text-strong': '#f5f8fd', '--color-text-soft': '#bdcce1', '--color-text-muted': '#a0b2cd',
  '--color-accent': '#8cbbff', '--color-accent-strong': '#b5d2ff', '--color-accent-soft': '#273f63', '--color-accent-contrast': '#102039', '--color-accent-warm': '#8cbbff',
  '--color-hover': '#2a3b54', '--color-selected': '#304a70', '--color-selected-rule': '#9ac5ff', '--color-checked': '#2d4568',
  '--color-header-bg': '#1d293b', '--color-header-text': '#e2eaf6', '--color-header-search-bg': '#2a3b54',
  '--color-header-search-text': '#e2eaf6', '--color-header-rule': 'transparent',
  '--color-sidebar-bg': '#1a2739', '--color-sidebar-icon': '#b4c6df',
  '--color-ink': '#283951', '--color-ink-hover': '#344964', '--color-ink-text': '#e8effb',
  '--color-unread': '#9ac5ff', '--color-focus': '#9ac5ff',
  '--color-login-bg': 'linear-gradient(145deg, #233450, #121a28 60%, #18263d)',
  '--radius-sm': mistLight['--radius-sm'], '--radius-md': mistLight['--radius-md'], '--radius-lg': mistLight['--radius-lg'],
  '--header-height': mistLight['--header-height'], '--sidebar-width': mistLight['--sidebar-width'], '--display-weight': mistLight['--display-weight'],
};

const graphiteLight: Tokens = {
  ...seamlessLight,
  '--color-bg': '#eeedf0', '--color-surface': '#fdfcfe', '--color-surface-2': '#f5f4f7',
  '--color-border': '#d4d0da', '--color-border-strong': '#817889',
  '--color-text': '#302b35', '--color-text-strong': '#211e25', '--color-text-soft': '#544a5e', '--color-text-muted': '#62586b',
  '--color-accent': '#604494', '--color-accent-strong': '#4d327f', '--color-accent-soft': '#eee7f7', '--color-accent-warm': '#604494',
  '--color-hover': '#efecf1', '--color-selected': '#eae0f6', '--color-selected-rule': '#694d9f', '--color-checked': '#ece5f4',
  '--color-header-bg': '#eae8ed', '--color-header-text': '#302b35', '--color-header-search-bg': '#f9f8fb',
  '--color-header-search-text': '#302b35', '--color-header-rule': 'transparent',
  '--color-sidebar-bg': '#e8e5ec', '--color-sidebar-icon': '#5c5168',
  '--color-ink': '#dcd6e4', '--color-ink-hover': '#d3c9e0', '--color-ink-text': '#302b35',
  '--color-unread': '#694d9f', '--color-focus': '#604494',
  '--color-login-bg': 'linear-gradient(155deg, #e6e1ec, #f7f5f9)',
  '--radius-sm': '5px', '--radius-md': '8px', '--radius-lg': '12px',
  '--header-height': '54px', '--sidebar-width': '216px', '--display-weight': '650',
  '--shadow-1': '0 1px 3px #352b401c, 0 5px 14px #352b400c',
};

const graphiteDark: Tokens = {
  ...seamlessDark,
  '--color-bg': '#19171c', '--color-surface': '#242128', '--color-surface-2': '#2a2630',
  '--color-border': '#413947', '--color-border-strong': '#94869e',
  '--color-text': '#e7e0eb', '--color-text-strong': '#fbf6fd', '--color-text-soft': '#c6bacf', '--color-text-muted': '#b4a6bf',
  '--color-accent': '#c9aafe', '--color-accent-strong': '#dfc9ff', '--color-accent-soft': '#3a2c4b', '--color-accent-contrast': '#271a36', '--color-accent-warm': '#c9aafe',
  '--color-hover': '#332e3a', '--color-selected': '#463458', '--color-selected-rule': '#c9aafe', '--color-checked': '#3d304a',
  '--color-header-bg': '#211e26', '--color-header-text': '#eee7f3', '--color-header-search-bg': '#2a2630',
  '--color-header-search-text': '#eee7f3', '--color-header-rule': 'transparent',
  '--color-sidebar-bg': '#201d24', '--color-sidebar-icon': '#bcafc7',
  '--color-ink': '#382e42', '--color-ink-hover': '#493a57', '--color-ink-text': '#eee7f3',
  '--color-unread': '#c9aafe', '--color-focus': '#c9aafe',
  '--color-login-bg': 'linear-gradient(155deg, #2b2335, #19171c)',
  '--radius-sm': graphiteLight['--radius-sm'], '--radius-md': graphiteLight['--radius-md'], '--radius-lg': graphiteLight['--radius-lg'],
  '--header-height': graphiteLight['--header-height'], '--sidebar-width': graphiteLight['--sidebar-width'], '--display-weight': graphiteLight['--display-weight'],
};

const ansaSans = '"Inter Variable", "Inter", system-ui, -apple-system, "Segoe UI", sans-serif';

const ansaLight: Tokens = {
  ...seamlessLight,
  '--color-bg': '#f5f5f7', '--color-surface': '#ffffff', '--color-surface-2': '#f1f1f4',
  '--color-border': '#e7e7ec', '--color-border-strong': '#d6d6de',
  '--color-text': '#18181d', '--color-text-strong': '#18181d', '--color-text-soft': '#55555f', '--color-text-muted': '#71717c',
  '--color-accent': '#5448e2', '--color-accent-strong': '#4336c9', '--color-accent-soft': '#eeedfd', '--color-accent-warm': '#5448e2',
  '--color-hover': '#ececf0', '--color-selected': '#eeedfd', '--color-selected-rule': 'transparent', '--color-checked': '#eeedfd',
  '--color-header-bg': '#221f5c', '--color-header-text': '#f8f7ff', '--color-header-search-bg': '#39366d',
  '--color-header-search-text': '#f8f7ff', '--color-header-rule': 'transparent',
  '--color-sidebar-bg': '#f5f5f7', '--color-sidebar-icon': '#71717c',
  '--color-ink': '#5448e2', '--color-ink-hover': '#4639cf', '--color-ink-text': '#ffffff',
  '--color-danger': '#c9302c', '--color-danger-soft': '#fdecec',
  '--color-warning': '#a15c00', '--color-warning-soft': '#fdf1dc',
  '--color-success': '#17803d', '--color-success-soft': '#e4f6ea',
  '--color-note-bg': '#fff8e1', '--color-note-border': '#f3e3a8', '--color-note-text': '#7a5a00',
  '--color-unread': '#5448e2', '--color-focus': '#5448e2',
  '--color-login-bg': 'linear-gradient(150deg, #282561, #161536)',
  '--radius-sm': '6px', '--radius-md': '9px', '--radius-lg': '12px',
  '--shadow-1': '0 1px 2px rgba(20, 20, 30, 0.06)',
  '--shadow-2': '0 8px 24px rgba(20, 20, 30, 0.16), 0 1px 3px rgba(20, 20, 30, 0.08)',
  '--font-sans': ansaSans, '--font-display': ansaSans, '--display-weight': '650',
  '--header-height': '48px',
};

const ansaDark: Tokens = {
  ...seamlessDark,
  '--color-bg': '#0f0f12', '--color-surface': '#17171b', '--color-surface-2': '#1e1e24',
  '--color-border': '#27272e', '--color-border-strong': '#36363f',
  '--color-text': '#ededf1', '--color-text-strong': '#faf9ff', '--color-text-soft': '#b1b1bc', '--color-text-muted': '#8d8d99',
  '--color-accent': '#7b70f5', '--color-accent-strong': '#b3acff', '--color-accent-soft': '#24223f',
  '--color-accent-contrast': '#17132c', '--color-accent-warm': '#7b70f5',
  '--color-hover': '#26262d', '--color-selected': '#292646', '--color-selected-rule': 'transparent', '--color-checked': '#302b51',
  '--color-header-bg': '#1a1938', '--color-header-text': '#efedff', '--color-header-search-bg': '#29274a',
  '--color-header-search-text': '#efedff', '--color-header-rule': 'transparent',
  '--color-sidebar-bg': '#141418', '--color-sidebar-icon': '#8d8d99',
  '--color-ink': '#7b70f5', '--color-ink-hover': '#8d83f8', '--color-ink-text': '#17132c',
  '--color-danger': '#f0716c', '--color-danger-soft': '#331818',
  '--color-warning': '#e3a44a', '--color-warning-soft': '#2e2212',
  '--color-success': '#4cc27a', '--color-success-soft': '#13291c',
  '--color-note-bg': '#2a2413', '--color-note-border': '#4a3f1c', '--color-note-text': '#e9c765',
  '--color-unread': '#a69bff', '--color-focus': '#a69bff',
  '--color-login-bg': 'linear-gradient(150deg, #1a1938, #0f0f12)',
  '--radius-sm': ansaLight['--radius-sm'], '--radius-md': ansaLight['--radius-md'], '--radius-lg': ansaLight['--radius-lg'],
  '--font-sans': ansaSans, '--font-display': ansaSans, '--display-weight': ansaLight['--display-weight'],
  '--header-height': ansaLight['--header-height'],
};

export const THEMES: ThemeDef[] = [
  {
    id: 'seamless', name: 'Seamless', description: 'The original look: navy header, blue accent.',
    tokens: { light: seamlessLight, dark: seamlessDark }, swatch: ['#243959', '#1867c0', '#f4f6f8'],
  },
  {
    id: 'simply', name: 'Simply Seamless', description: 'Content-first: quiet rows, tinted labels, outline icons. Light only.',
    tokens: { light: simplyLight }, fonts: ['Fraunces'], swatch: ['#1e324e', '#2563eb', '#f8fafc'],
  },
  {
    id: 'rolltop', name: 'Rolltop', description: 'Warm paper neutrals, terracotta accent, serif titles.',
    tokens: { light: rolltopLight, dark: rolltopDark }, fonts: ['Fraunces'], swatch: ['#151f2e', '#c46b44', '#f2f0eb'],
  },
  {
    id: 'mist', name: 'Mist', description: 'Layered navigation, soft blue accents and rounded panes.',
    tokens: { light: mistLight, dark: mistDark }, systemFont: true, swatch: ['#eaf0f8', '#185bb5', '#ffffff'],
  },
  {
    id: 'graphite', name: 'Graphite', description: 'Crisp dividers, subdued violet accents and a structured inbox.',
    tokens: { light: graphiteLight, dark: graphiteDark }, systemFont: true, swatch: ['#201d24', '#694d9f', '#f5f4f7'],
  },
  {
    id: 'ansa', name: 'Ansa', description: 'Inter typography, an indigo header, and compact outline navigation.',
    tokens: { light: ansaLight, dark: ansaDark }, bundledFont: 'Inter Variable', swatch: ['#221f5c', '#5448e2', '#f5f5f7'],
  },
];

export const DEFAULT_THEME = 'seamless';

export function getTheme(id: string | undefined): ThemeDef {
  return THEMES.find((t) => t.id === id) ?? THEMES.find((t) => t.id === DEFAULT_THEME)!;
}

/** The mode a theme can actually show: a dark-only theme is always dark. */
export function effectiveMode(theme: ThemeDef, wanted: 'light' | 'dark' | 'system', systemDark: boolean): Mode {
  const want: Mode = wanted === 'system' ? (systemDark ? 'dark' : 'light') : wanted;
  if (theme.tokens[want]) return want;
  return theme.tokens.light ? 'light' : 'dark';
}

export const DENSITY = {
  comfortable: { split: 84, table: 44 },
  compact: { split: 66, table: 34 },
} as const;
