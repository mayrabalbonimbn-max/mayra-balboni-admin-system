import fs from 'fs';
import path from 'path';

export const hasLocalUpload = (value?: string | null, uploadsDir?: string) => {
  if (!value) return false;
  if (/^(https?:|data:|blob:)/i.test(value)) return true;
  if (!uploadsDir) return false;

  const cleanPath = value
    .replace(/^\/api\/uploads\//, '')
    .replace(/^\/uploads\//, '')
    .replace(/^uploads\//, '');

  if (!cleanPath || cleanPath.includes('\0')) return false;

  const filePath = path.resolve(uploadsDir, cleanPath);
  return filePath.startsWith(`${uploadsDir}${path.sep}`) && fs.existsSync(filePath);
};

export const filterProjectMedia = <T extends { coverImage?: string | null; images?: Array<{ url?: string | null }> }>(
  projects: T[],
  uploadsDir: string,
) =>
  projects
    .map((project) => ({
      ...project,
      images: (project.images ?? []).filter((image) => hasLocalUpload(image.url, uploadsDir)),
    }))
    .filter((project) => hasLocalUpload(project.coverImage, uploadsDir));
