import type { ColorThemeId } from '../../types/aura';
import type { ColorPalette } from './types';

export const COLOR_PALETTES: Record<ColorThemeId, ColorPalette> = {
  'aura-cyan': {
    id: 'aura-cyan',
    name: 'Aura Cyan',
    primary: '#22d3ee',
    secondary: '#8b5cf6',
    highlight: '#93c5fd',
    background: '#030611',
    swatches: ['#22d3ee', '#8b5cf6', '#93c5fd'],
  },
  'deep-nebula': {
    id: 'deep-nebula',
    name: 'Deep Nebula',
    primary: '#a855f7',
    secondary: '#ec4899',
    highlight: '#38bdf8',
    background: '#060412',
    swatches: ['#a855f7', '#ec4899', '#38bdf8'],
  },
  'solar-pulse': {
    id: 'solar-pulse',
    name: 'Solar Pulse',
    primary: '#fbbf24',
    secondary: '#fb7185',
    highlight: '#fde68a',
    background: '#0a060b',
    swatches: ['#fbbf24', '#fb7185', '#fde68a'],
  },
  'glacial-ice': {
    id: 'glacial-ice',
    name: 'Glacial Ice',
    primary: '#7dd3fc',
    secondary: '#818cf8',
    highlight: '#f0f9ff',
    background: '#030814',
    swatches: ['#7dd3fc', '#818cf8', '#f0f9ff'],
  },
};

export const COLOR_PALETTE_LIST: readonly ColorPalette[] = [
  COLOR_PALETTES['aura-cyan'],
  COLOR_PALETTES['deep-nebula'],
  COLOR_PALETTES['solar-pulse'],
  COLOR_PALETTES['glacial-ice'],
];
