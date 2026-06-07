import path from 'path';

type SelectionItem = {
  photoId?: number | null;
  unitPriceCents?: number | null;
  photo?: any;
};

const cleanText = (value: unknown) => String(value ?? '').trim();

const basename = (value: unknown) => {
  const clean = String(value || '').split(/[?#]/)[0];
  return path.basename(clean);
};

export const galleryPhotoDisplayNameForSort = (photo: any, item?: SelectionItem | null) =>
  cleanText(photo?.originalName) ||
  cleanText(photo?.originalFileName) ||
  cleanText(photo?.filename) ||
  cleanText(photo?.fileName) ||
  cleanText(photo?.displayName) ||
  basename(photo?.url) ||
  basename(photo?.path) ||
  cleanText((item as any)?.name) ||
  (photo?.id ? `Foto #${photo.id}` : item?.photoId ? `Foto #${item.photoId}` : 'Foto sem ID');

const firstFiniteNumber = (...values: unknown[]) => {
  for (const value of values) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

const firstText = (...values: unknown[]) => {
  for (const value of values) {
    const text = cleanText(value);
    if (text) return text;
  }
  return '';
};

const compareOptionalNumber = (left: number | null, right: number | null) => {
  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left - right;
};

const naturalCompare = (left: string, right: string) => {
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  return left.localeCompare(right, 'pt-BR', { numeric: true, sensitivity: 'base' });
};

export const compareSelectedGalleryPhotosForDisplay = (left?: any, right?: any) => {
  if (left && !right) return -1;
  if (!left && right) return 1;
  if (!left && !right) return 0;

  const explicitSortOrder = compareOptionalNumber(firstFiniteNumber(left?.sortOrder), firstFiniteNumber(right?.sortOrder));
  if (explicitSortOrder) return explicitSortOrder;

  const referenceOrder = naturalCompare(
    firstText(left?.reference, left?.referenceNumber, left?.number),
    firstText(right?.reference, right?.referenceNumber, right?.number),
  );
  if (referenceOrder) return referenceOrder;

  const fileNameOrder = naturalCompare(galleryPhotoDisplayNameForSort(left), galleryPhotoDisplayNameForSort(right));
  if (fileNameOrder) return fileNameOrder;

  const galleryOrder = compareOptionalNumber(firstFiniteNumber(left?.order), firstFiniteNumber(right?.order));
  if (galleryOrder) return galleryOrder;

  return compareOptionalNumber(firstFiniteNumber(left?.id), firstFiniteNumber(right?.id));
};

export const sortSelectedGalleryPhotosForDisplay = <T extends SelectionItem>(items: T[]) =>
  [...items].sort((left, right) => {
    const photoOrder = compareSelectedGalleryPhotosForDisplay(left?.photo, right?.photo);
    if (photoOrder) return photoOrder;
    return compareOptionalNumber(firstFiniteNumber(left?.photoId), firstFiniteNumber(right?.photoId));
  });

export const decorateSelectedGalleryPhotosForDisplay = <T extends SelectionItem>(
  items: T[],
  gallery: { includedPhotosCount?: number | null; extraPhotoPriceCents?: number | null },
) => {
  const includedLimit = Math.max(0, Number(gallery?.includedPhotosCount ?? 0) || 0);
  const extraPriceCents = Math.max(0, Number(gallery?.extraPhotoPriceCents ?? 0) || 0);
  return sortSelectedGalleryPhotosForDisplay(items).map((item, index) => {
    const isExtra = index >= includedLimit;
    return {
      item,
      index: index + 1,
      isExtra,
      unitPriceCents: isExtra ? extraPriceCents : 0,
    };
  });
};
