import { describe, expect, it } from 'vitest';
import { buildDailyEditorialSeed, buildEditorialShuffle } from './editorialShuffle';

type Photo = {
  id: string;
  projectId: string;
  uploadBatchId: string;
  category: string;
};

const countAdjacentRepeats = (photos: Photo[], key: keyof Photo) =>
  photos.reduce((count, photo, index) => {
    if (index === 0) return count;
    return count + (photos[index - 1][key] === photo[key] ? 1 : 0);
  }, 0);

describe('buildEditorialShuffle', () => {
  it('is deterministic for the same seed', () => {
    const photos = Array.from({ length: 12 }, (_, index) => ({
      id: `photo-${index}`,
      projectId: `project-${index % 3}`,
      uploadBatchId: `batch-${Math.floor(index / 3)}`,
      category: ['Editorial', 'Externa', 'Retrato'][index % 3],
    }));

    const first = buildEditorialShuffle(photos, { seed: 'same-day' }).map((photo) => photo.id);
    const second = buildEditorialShuffle(photos, { seed: 'same-day' }).map((photo) => photo.id);

    expect(second).toEqual(first);
  });

  it('changes order when the seed changes', () => {
    const photos = Array.from({ length: 14 }, (_, index) => ({
      id: `photo-${index}`,
      projectId: `project-${index % 4}`,
      uploadBatchId: `batch-${Math.floor(index / 2)}`,
      category: ['Editorial', 'Externa', 'Retrato', 'Studio'][index % 4],
    }));

    const daily = buildEditorialShuffle(photos, { seed: '2026-05-10' }).map((photo) => photo.id);
    const nextDay = buildEditorialShuffle(photos, { seed: '2026-05-11' }).map((photo) => photo.id);

    expect(nextDay).not.toEqual(daily);
  });

  it('spreads project and upload batches when alternatives are available', () => {
    const photos: Photo[] = [
      ...Array.from({ length: 4 }, (_, index) => ({
        id: `a-${index}`,
        projectId: 'a',
        uploadBatchId: 'a-upload',
        category: 'Editorial',
      })),
      ...Array.from({ length: 4 }, (_, index) => ({
        id: `b-${index}`,
        projectId: 'b',
        uploadBatchId: 'b-upload',
        category: 'Externa',
      })),
      ...Array.from({ length: 4 }, (_, index) => ({
        id: `c-${index}`,
        projectId: 'c',
        uploadBatchId: 'c-upload',
        category: 'Retrato',
      })),
    ];

    const shuffled = buildEditorialShuffle(photos, {
      seed: 'balanced-gallery',
      avoidCategoryRepeats: true,
    });

    expect(countAdjacentRepeats(shuffled, 'projectId')).toBe(0);
    expect(countAdjacentRepeats(shuffled, 'uploadBatchId')).toBe(0);
    expect(countAdjacentRepeats(shuffled, 'category')).toBe(0);
  });

  it('builds one stable seed per calendar day and scope', () => {
    expect(buildDailyEditorialSeed('categorias', new Date('2026-05-10T15:30:00'))).toBe('categorias:2026-05-10');
  });
});
