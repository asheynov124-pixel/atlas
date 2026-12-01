/** Slide themes, shared by the browser renderer, the print view and the PPTX exporter. */
export interface SlideTheme {
  id: string;
  label: string;
  bg: string;
  surface: string;
  ink: string;
  mute: string;
  accent: string;
  accent2: string;
  grid: string;
  titleFont: string;
  bodyFont: string;
  /** Font names that exist in PowerPoint. */
  pptTitleFont: string;
  pptBodyFont: string;
  chart: string[];
}

export const THEMES: Record<string, SlideTheme> = {
  midnight: {
    id: 'midnight',
    label: 'Midnight',
    bg: '#0f1117',
    surface: '#171a24',
    ink: '#f1f3f8',
    mute: '#9aa1b4',
    accent: '#8b6cff',
    accent2: '#22d3ee',
    grid: '#2a2f40',
    titleFont: 'Inter, system-ui, sans-serif',
    bodyFont: 'Inter, system-ui, sans-serif',
    pptTitleFont: 'Segoe UI Semibold',
    pptBodyFont: 'Segoe UI',
    chart: ['#8b6cff', '#22d3ee', '#f472b6', '#fbbf24', '#34d399', '#f87171'],
  },
  paper: {
    id: 'paper',
    label: 'Paper',
    bg: '#fbfaf7',
    surface: '#ffffff',
    ink: '#1c1b19',
    mute: '#6b6760',
    accent: '#c2410c',
    accent2: '#1d4ed8',
    grid: '#e7e3da',
    titleFont: 'Georgia, "Times New Roman", serif',
    bodyFont: 'Inter, system-ui, sans-serif',
    pptTitleFont: 'Georgia',
    pptBodyFont: 'Calibri',
    chart: ['#c2410c', '#1d4ed8', '#15803d', '#a16207', '#7c3aed', '#be123c'],
  },
  ocean: {
    id: 'ocean',
    label: 'Ocean',
    bg: '#062a3a',
    surface: '#0b3a4f',
    ink: '#e6f6fb',
    mute: '#9cc6d4',
    accent: '#38bdf8',
    accent2: '#34d399',
    grid: '#16526b',
    titleFont: 'Inter, system-ui, sans-serif',
    bodyFont: 'Inter, system-ui, sans-serif',
    pptTitleFont: 'Calibri Light',
    pptBodyFont: 'Calibri',
    chart: ['#38bdf8', '#34d399', '#fbbf24', '#f472b6', '#a78bfa', '#fb7185'],
  },
  ember: {
    id: 'ember',
    label: 'Ember',
    bg: '#1a0f0c',
    surface: '#26150f',
    ink: '#fdf1ea',
    mute: '#c9a99a',
    accent: '#fb923c',
    accent2: '#facc15',
    grid: '#3b2219',
    titleFont: 'Inter, system-ui, sans-serif',
    bodyFont: 'Inter, system-ui, sans-serif',
    pptTitleFont: 'Segoe UI Semibold',
    pptBodyFont: 'Segoe UI',
    chart: ['#fb923c', '#facc15', '#f87171', '#a3e635', '#60a5fa', '#e879f9'],
  },
  forest: {
    id: 'forest',
    label: 'Forest',
    bg: '#f3f6f1',
    surface: '#ffffff',
    ink: '#14231a',
    mute: '#5b6b60',
    accent: '#15803d',
    accent2: '#0e7490',
    grid: '#dbe4d8',
    titleFont: 'Inter, system-ui, sans-serif',
    bodyFont: 'Inter, system-ui, sans-serif',
    pptTitleFont: 'Calibri Light',
    pptBodyFont: 'Calibri',
    chart: ['#15803d', '#0e7490', '#ca8a04', '#b91c1c', '#7c3aed', '#c2410c'],
  },
  mono: {
    id: 'mono',
    label: 'Mono',
    bg: '#ffffff',
    surface: '#f5f5f5',
    ink: '#111111',
    mute: '#666666',
    accent: '#111111',
    accent2: '#555555',
    grid: '#e5e5e5',
    titleFont: 'Inter, system-ui, sans-serif',
    bodyFont: 'Inter, system-ui, sans-serif',
    pptTitleFont: 'Arial',
    pptBodyFont: 'Arial',
    chart: ['#111111', '#555555', '#999999', '#333333', '#777777', '#bbbbbb'],
  },
  legal: {
    id: 'legal',
    label: 'Courtroom',
    bg: '#fdfcf8',
    surface: '#ffffff',
    ink: '#14213d',
    mute: '#5c6680',
    accent: '#14213d',
    accent2: '#9a7b2f',
    grid: '#e3e0d5',
    titleFont: '"Times New Roman", Georgia, serif',
    bodyFont: 'Georgia, "Times New Roman", serif',
    pptTitleFont: 'Times New Roman',
    pptBodyFont: 'Georgia',
    chart: ['#14213d', '#9a7b2f', '#6b7280', '#7f1d1d', '#065f46', '#4338ca'],
  },
};

export const theme = (id?: string) => THEMES[id ?? 'midnight'] ?? THEMES.midnight;
