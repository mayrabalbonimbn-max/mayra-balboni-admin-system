export type PublicGridSize = 'S' | 'M' | 'L';
export type VisitorGallerySize = 'P' | 'M' | 'G';

export const gallerySizeStorageKey = 'portfolioGallerySize';

export const visitorSizeToGridSize = (value: unknown): PublicGridSize => {
  if (value === 'P') return 'S';
  if (value === 'M') return 'M';
  if (value === 'G') return 'L';
  return 'S';
};

export const gridSizeToVisitorSize = (value: PublicGridSize): VisitorGallerySize => {
  if (value === 'S') return 'P';
  if (value === 'L') return 'G';
  return 'M';
};

export const readStoredGridSize = (): PublicGridSize => {
  if (typeof window === 'undefined') return 'S';
  try {
    return visitorSizeToGridSize(window.localStorage.getItem(gallerySizeStorageKey));
  } catch {
    return 'S';
  }
};

export const saveStoredGridSize = (value: PublicGridSize) => {
  try {
    window.localStorage.setItem(gallerySizeStorageKey, gridSizeToVisitorSize(value));
  } catch {
    // Optional visitor preference. The gallery still works with in-memory state.
  }
};
