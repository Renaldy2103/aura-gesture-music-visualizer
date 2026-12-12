import type { ColorThemeId } from '../../types/aura';

export interface ColorPalette {
  id: ColorThemeId;
  name: string;
  primary: string;
  secondary: string;
  highlight: string;
  background: string;
  swatches: readonly [string, string, string];
}
