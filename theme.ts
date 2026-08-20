export type ThemeMode = 'light' | 'dark';

export interface ColorTokens {
  // Base
  bg: string;

  // Structural glass
  sidebar: string; // bottom tab bar
  glassDark: string; // floating chrome over the globe (search pill + panel)
  glassLight: string; // subtle fill for chips / small buttons / text inputs
  glassBorder: string; // border for glassLight surfaces
  cardBg: string; // list cards (contacts, trips) + analytics stat cards
  panelSecondary: string; // country detail sheet
  modalBg: string; // Add Person / Add Trip sheet
  inputBg: string;
  inputBorder: string;
  scrim: string; // full-screen dim behind overlays

  // Text
  textPrimary: string;
  textSecondary: string;
  textMuted: string;

  // Accents — identical across themes
  visited: string;
  visitedTint: string;
  want: string;
  wantTint: string;
  route: string;
  routeTint: string;
  contacts: string;
  contactsTint: string;

  // Misc UI
  hairline: string;
  wash: string; // subtle ink/white wash for tracks, muted fills, press feedback
  danger: string;

  /**
   * Basemap tints for the trip hero's route map. Deliberately low-contrast and
   * close to the page: the map is a backdrop for the route, so the line and its
   * stops are the only things meant to carry colour.
   */
  mapLand: string;
  mapWater: string;
  mapRoad: string;
  mapBorder: string;
  mapLabel: string;
  mapLabelStroke: string;
}

// Accents are the same in both themes.
const accents = {
  visited: '#10B981',
  visitedTint: 'rgba(16,185,129,0.32)',
  want: '#F59E0B',
  wantTint: 'rgba(245,158,11,0.38)',
  route: '#EC4899',
  routeTint: 'rgba(236,72,153,0.2)',
  contacts: '#3B82F6',
  contactsTint: 'rgba(59,130,246,0.2)',
  danger: '#ef4444',
};

export const darkColors: ColorTokens = {
  bg: '#0B0F19',

  sidebar: '#0a1628',
  glassDark: 'rgba(13,21,32,0.92)',
  glassLight: 'rgba(255,255,255,0.06)',
  glassBorder: 'rgba(255,255,255,0.12)',
  cardBg: 'rgba(255,255,255,0.04)',
  panelSecondary: 'rgba(13,21,32,0.97)',
  modalBg: 'rgba(13,21,32,0.98)',
  inputBg: 'rgba(255,255,255,0.06)',
  inputBorder: 'rgba(255,255,255,0.12)',
  scrim: 'rgba(4,8,15,0.75)',

  textPrimary: '#f8fafc',
  textSecondary: '#cbd5e1',
  textMuted: '#64748b',

  ...accents,

  hairline: 'rgba(255,255,255,0.1)',
  wash: 'rgba(255,255,255,0.06)',

  // Google's map styler only accepts opaque colours, so these are flat hexes
  // rather than the translucent washes used elsewhere.
  mapLand: '#131a2a',
  mapWater: '#0a1120',
  mapRoad: '#1b2438',
  mapBorder: '#233049',
  mapLabel: '#64748b',
  mapLabelStroke: '#0b0f19',
};

export const lightColors: ColorTokens = {
  bg: '#eef1f6',

  sidebar: 'rgba(226,232,240,0.75)',
  glassDark: 'rgba(255,255,255,0.4)',
  glassLight: 'rgba(15,23,42,0.05)',
  glassBorder: 'rgba(15,23,42,0.14)',
  cardBg: 'rgba(255,255,255,0.72)',
  panelSecondary: 'rgba(255,255,255,0.72)',
  modalBg: 'rgba(255,255,255,0.96)',
  inputBg: 'rgba(15,23,42,0.05)',
  inputBorder: 'rgba(15,23,42,0.14)',
  scrim: 'rgba(15,23,42,0.35)',

  textPrimary: '#0f172a',
  textSecondary: '#334155',
  textMuted: '#64748b',

  ...accents,

  hairline: 'rgba(15,23,42,0.1)',
  wash: 'rgba(15,23,42,0.06)',

  mapLand: '#eef1f6',
  mapWater: '#d8e2ee',
  mapRoad: '#e4e9f1',
  mapBorder: '#cdd6e3',
  mapLabel: '#64748b',
  mapLabelStroke: '#ffffff',
};

export const themes: Record<ThemeMode, ColorTokens> = {
  dark: darkColors,
  light: lightColors,
};

// Primary action buttons use this gradient in both themes.
export const gradientColors = ['#3B82F6', '#EC4899'] as const;

export const fonts = {
  heading: 'PlusJakartaSans_700Bold',
  headingMedium: 'PlusJakartaSans_600SemiBold',
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodyBold: 'Inter_700Bold',
};

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  full: 999,
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
};
