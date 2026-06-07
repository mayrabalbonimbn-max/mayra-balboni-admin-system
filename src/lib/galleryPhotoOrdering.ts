export type GalleryOrderablePhoto = {
  id?: number | null;
  order?: number | null;
  sortOrder?: number | null;
  reference?: string | number | null;
  referenceNumber?: string | number | null;
  number?: string | number | null;
  originalName?: string | null;
  originalFileName?: string | null;
  filename?: string | null;
  fileName?: string | null;
  displayName?: string | null;
  url?: string | null;
  path?: string | null;
};

export type GalleryOrderItemLike = {
  photoId?: number | null;
  name?: string | null;
  unitPriceCents?: number | null;
};

const cleanText = (value?: string | number | null) => String(value ?? "").trim();

export const galleryFileBaseName = (value?: string | null) => {
  const clean = String(value || "").split(/[?#]/)[0];
  return clean.split(/[\\/]/).filter(Boolean).pop() || "";
};

export const galleryPhotoDisplayName = (photo?: GalleryOrderablePhoto | null, item?: GalleryOrderItemLike | null) =>
  cleanText(photo?.originalName) ||
  cleanText(photo?.originalFileName) ||
  cleanText(photo?.filename) ||
  cleanText(photo?.fileName) ||
  cleanText(photo?.displayName) ||
  galleryFileBaseName(photo?.url) ||
  galleryFileBaseName(photo?.path) ||
  cleanText(item?.name) ||
  (photo?.id ? `Foto #${photo.id}` : item?.photoId ? `Foto #${item.photoId}` : "Foto sem ID");

const firstFiniteNumber = (...values: Array<string | number | null | undefined>) => {
  for (const value of values) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

const firstText = (...values: Array<string | number | null | undefined>) => {
  for (const value of values) {
    const text = cleanText(value);
    if (text) return text;
  }
  return "";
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
  return left.localeCompare(right, "pt-BR", { numeric: true, sensitivity: "base" });
};

export const compareGalleryPhotos = (left?: GalleryOrderablePhoto | null, right?: GalleryOrderablePhoto | null) => {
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

  const nameOrder = naturalCompare(galleryPhotoDisplayName(left), galleryPhotoDisplayName(right));
  if (nameOrder) return nameOrder;

  const galleryOrder = compareOptionalNumber(firstFiniteNumber(left?.order), firstFiniteNumber(right?.order));
  if (galleryOrder) return galleryOrder;

  return compareOptionalNumber(firstFiniteNumber(left?.id), firstFiniteNumber(right?.id));
};

export const sortSelectedGalleryPhotosForDisplay = <T extends { photo?: GalleryOrderablePhoto | null; item?: GalleryOrderItemLike | null }>(rows: T[]) =>
  [...rows].sort((left, right) => {
    const photoOrder = compareGalleryPhotos(left.photo, right.photo);
    if (photoOrder) return photoOrder;
    return compareOptionalNumber(firstFiniteNumber(left.item?.photoId), firstFiniteNumber(right.item?.photoId));
  });

export const sortGallerySelectionRows = sortSelectedGalleryPhotosForDisplay;

export const decorateGallerySelectionRowsForDisplay = <T extends { photo?: GalleryOrderablePhoto | null; item?: GalleryOrderItemLike | null }>(
  rows: T[],
  options: { includedPhotosCount?: number | null; extraPhotoPriceCents?: number | null },
) => {
  const includedLimit = Math.max(0, Number(options.includedPhotosCount ?? 0) || 0);
  const extraPriceCents = Math.max(0, Number(options.extraPhotoPriceCents ?? 0) || 0);
  return sortSelectedGalleryPhotosForDisplay(rows).map((row, index) => {
    const isExtra = index >= includedLimit;
    return {
      ...row,
      selectionIndex: index + 1,
      isExtra,
      displayUnitPriceCents: isExtra ? extraPriceCents : 0,
    };
  });
};
