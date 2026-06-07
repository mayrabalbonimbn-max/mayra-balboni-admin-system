export type EditorialShuffleOptions<T> = {
  seed?: string;
  avoidCategoryRepeats?: boolean;
  getId?: (item: T) => string | number | null | undefined;
  getProjectKey?: (item: T) => string | number | null | undefined;
  getBatchKey?: (item: T) => string | number | null | undefined;
  getCategoryKey?: (item: T) => string | number | null | undefined;
  getFeatured?: (item: T) => boolean;
};

type DecoratedItem<T> = {
  item: T;
  id: string;
  projectKey: string;
  batchKey: string;
  categoryKey: string;
  featured: boolean;
  score: number;
};

export const buildDailyEditorialSeed = (scope = 'public-gallery', date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${scope}:${year}-${month}-${day}`;
};

export const hashToUnit = (value: string) => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967295;
};

const valueToKey = (value: unknown) => {
  if (value === null || value === undefined || value === '') return '';
  return String(value);
};

const dateClusterKey = (value: unknown) => {
  if (!value) return '';
  const time = new Date(value as any).getTime();
  if (!Number.isFinite(time)) return '';
  return String(Math.floor(time / (1000 * 60 * 10)));
};

export const inferUploadBatchKey = (item: any, fallback = '') => {
  const explicitBatch = valueToKey(item?.uploadBatchId ?? item?.batchId);
  if (explicitBatch) return explicitBatch;

  const createdCluster = dateClusterKey(item?.uploadedAt ?? item?.createdAt);
  if (createdCluster) return createdCluster;

  const timestamp = String(item?.url ?? '').match(/\/(\d{10,})-/)?.[1];
  if (timestamp) return String(Math.floor(Number(timestamp) / (1000 * 60 * 10)));

  return fallback;
};

const defaultCategoryKey = (item: any) => {
  const directCategory = valueToKey(item?.category ?? item?.tag);
  if (directCategory) return directCategory;

  const tagNames = Array.isArray(item?.tags)
    ? item.tags.map((tag: any) => valueToKey(tag?.name ?? tag)).filter(Boolean)
    : [];

  return tagNames[0] || '';
};

const decorateItems = <T>(items: T[], options: EditorialShuffleOptions<T>): DecoratedItem<T>[] => {
  const seed = options.seed || buildDailyEditorialSeed();

  return items
    .map((item, index) => {
      const anyItem = item as any;
      const id = valueToKey(options.getId?.(item) ?? anyItem?.id ?? anyItem?.url ?? index) || String(index);
      const projectKey = valueToKey(options.getProjectKey?.(item) ?? anyItem?.projectId ?? anyItem?.projectSlug);
      const batchKey = valueToKey(options.getBatchKey?.(item) ?? inferUploadBatchKey(anyItem, id));
      const categoryKey = valueToKey(options.getCategoryKey?.(item) ?? defaultCategoryKey(anyItem));
      const featured = Boolean(options.getFeatured?.(item) ?? anyItem?.isFeatured ?? anyItem?.featured);

      return {
        item,
        id,
        projectKey,
        batchKey,
        categoryKey,
        featured,
        score: hashToUnit(`${seed}:${id}:${anyItem?.url ?? ''}`),
      };
    })
    .sort((a, b) => {
      if (a.featured !== b.featured) return a.featured ? -1 : 1;
      return a.score - b.score;
    });
};

const repetitionPenalty = <T>(
  candidate: DecoratedItem<T>,
  result: DecoratedItem<T>[],
  options: EditorialShuffleOptions<T>
) => {
  let penalty = 0;
  const last = result[result.length - 1];
  const recentTwo = result.slice(-2);
  const recentThree = result.slice(-3);
  const recentSix = result.slice(-6).reverse();

  if (last?.projectKey && candidate.projectKey && last.projectKey === candidate.projectKey) penalty += 120;
  if (last?.batchKey && candidate.batchKey && last.batchKey === candidate.batchKey) penalty += 95;
  if (options.avoidCategoryRepeats && last?.categoryKey && candidate.categoryKey && last.categoryKey === candidate.categoryKey) {
    penalty += 28;
  }

  if (candidate.projectKey && recentTwo.some((photo) => photo.projectKey === candidate.projectKey)) penalty += 45;
  if (candidate.batchKey && recentThree.some((photo) => photo.batchKey === candidate.batchKey)) penalty += 38;
  if (
    options.avoidCategoryRepeats &&
    candidate.categoryKey &&
    recentTwo.some((photo) => photo.categoryKey === candidate.categoryKey)
  ) {
    penalty += 8;
  }

  recentSix.forEach((photo, distance) => {
    if (candidate.projectKey && photo.projectKey === candidate.projectKey) {
      penalty += Math.max(8, 54 - distance * 8);
    }

    if (candidate.batchKey && photo.batchKey === candidate.batchKey) {
      penalty += Math.max(6, 44 - distance * 7);
    }

    if (options.avoidCategoryRepeats && candidate.categoryKey && photo.categoryKey === candidate.categoryKey) {
      penalty += Math.max(2, 14 - distance * 3);
    }
  });

  if (candidate.featured && result.length < 8) penalty -= 5;

  return penalty;
};

export const buildEditorialShuffle = <T>(items: T[], options: EditorialShuffleOptions<T> = {}) => {
  const remaining = decorateItems(items, options);
  const result: DecoratedItem<T>[] = [];

  while (remaining.length) {
    let bestIndex = 0;
    let bestValue = Number.POSITIVE_INFINITY;

    for (let index = 0; index < remaining.length; index += 1) {
      const candidate = remaining[index];
      const value = repetitionPenalty(candidate, result, options) + candidate.score;

      if (value < bestValue) {
        bestValue = value;
        bestIndex = index;
      }
    }

    result.push(remaining.splice(bestIndex, 1)[0]);
  }

  return result.map((entry) => entry.item);
};
