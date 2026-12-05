import { CONTENT, CONTENT_VERSION } from '../../shared/generated/content';

export { CONTENT, CONTENT_VERSION };

export const WEEKS = CONTENT.curriculum.weeks;
export const PALETTE = CONTENT.cast.palette;

export function paletteHex(key: string): string {
  return PALETTE.find((p) => p.key === key)?.hex ?? '#8A9BB4';
}

export function characterInfo(id: string) {
  return CONTENT.cast.characters.find((c) => c.id === id) ?? CONTENT.cast.characters[0];
}
