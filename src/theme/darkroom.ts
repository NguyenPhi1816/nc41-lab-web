/**
 * NC41 Lab Monochrome Darkroom Design Tokens (Web).
 *
 * Rules:
 * - Pure monochrome surfaces and borders.
 * - Colored 35mm Fujifilm canister PNGs are the sole color accent on screens.
 * - Destructive red (#D93F3F) is reserved strictly for delete confirmation actions.
 */
export const DarkroomColors = {
  pureBlack: '#000000',
  pureWhite: '#FFFFFF',
  surfaceLow: '#121212',
  surfaceSheet: '#141414',
  surfaceHigh: '#1A1A1A',
  outline: '#262626',
  outlineSheet: '#2A2A2A',
  muted: '#7A7A7A',

  destructive: '#D93F3F',
  destructiveText: '#FF6B6B',
  mutedLight: '#B8B8B8',
  scrim: 'rgba(0, 0, 0, 0.65)',

  background: '#000000',
  canvas: '#000000',
  surface: '#121212',
  surfaceCard: '#121212',
  surfaceControl: '#1A1A1A',
  border: '#262626',
  borderSheet: '#2A2A2A',
  primary: '#FFFFFF',
  onPrimary: '#000000',
  textPrimary: '#FFFFFF',
  textSecondary: '#7A7A7A',
  white70: 'rgba(255, 255, 255, 0.7)',
  white72: 'rgba(255, 255, 255, 0.72)',
  white75: 'rgba(255, 255, 255, 0.75)',
  white80: 'rgba(255, 255, 255, 0.8)',
  black75: 'rgba(0, 0, 0, 0.75)',
} as const;

export const DarkroomFonts = {
  ui: '"Inter", system-ui, -apple-system, sans-serif',
  mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
} as const;
