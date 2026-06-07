import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { prisma } from '../lib/prisma.js';
import { authenticateToken } from '../middleware/auth.js';
import { hasLocalUpload } from '../lib/media.js';

const router = express.Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../../uploads');

const projectInclude: any = {
  images: { orderBy: { order: 'asc' } },
  tags: true,
};

const getSettings = async () => {
  let settings = await prisma.siteSettings.findUnique({ where: { id: 1 } } as any);
  if (!settings) {
    settings = await prisma.siteSettings.create({
      data: { id: 1, bioText: '', bioTitle: 'Sobre', heroProjectIds: [] },
    } as any);
  }
  return settings as any;
};

const normalizeSlides = (items: any, projects: any[]) => {
  const byId = new Map(projects.map((project) => [project.id, project]));
  if (!Array.isArray(items)) return [];

  return items
    .map((item, index) => {
      const project = byId.get(Number(item?.projectId));
      if (!project) return null;

      const imageUrl = String(item?.imageUrl || project.coverImage || '');
      const imageExists =
        imageUrl === project.coverImage
          ? hasLocalUpload(project.coverImage, uploadsDir)
          : project.images?.some((image: any) => image.url === imageUrl && hasLocalUpload(image.url, uploadsDir));

      return {
        id: String(item?.id || `${project.id}-cover-${index}`),
        projectId: project.id,
        imageUrl,
        photoId: item?.photoId ?? null,
        title: String(item?.title || project.title),
        subtitle: String(item?.subtitle || `${project.category} · ${project.year}`),
        link: String(item?.link || `/project/${project.slug}`),
        active: Boolean(item?.active),
        order: index,
        imageExists,
        project: {
          id: project.id,
          slug: project.slug,
          title: project.title,
          category: project.category,
          year: project.year,
          status: project.status,
          coverImage: project.coverImage,
          coverExists: hasLocalUpload(project.coverImage, uploadsDir),
        },
      };
    })
    .filter(Boolean);
};

const publishedProjectsPayload = (projects: any[]) =>
  projects
    .filter((project) => project.status === 'published')
    .filter((project) => hasLocalUpload(project.coverImage, uploadsDir))
    .map((project) => ({
      ...project,
      coverExists: true,
      images: (project.images ?? []).map((image: any) => ({
        ...image,
        fileExists: hasLocalUpload(image.url, uploadsDir),
      })),
    }));

router.get('/admin/hero', authenticateToken, async (_req, res) => {
  try {
    const [settings, projects] = await Promise.all([
      getSettings(),
      (prisma as any).project.findMany({
        include: projectInclude,
        orderBy: [{ order: 'asc' }, { createdAt: 'desc' }],
      }),
    ]);

    res.json({
      slides: normalizeSlides(settings.heroItems, projects),
      projects: publishedProjectsPayload(projects),
    });
  } catch (error) {
    console.error('Get admin hero error:', error);
    res.status(500).json({ message: 'Erro ao carregar Hero.' });
  }
});

router.put('/admin/hero', authenticateToken, async (req, res) => {
  const slides = Array.isArray(req.body?.slides) ? req.body.slides : null;
  if (!slides) return res.status(400).json({ message: 'slides deve ser uma lista ordenada.' });

  try {
    const projectIds = Array.from(new Set(slides.map((slide: any) => Number(slide.projectId)).filter(Number.isFinite)));
    const projects = await (prisma as any).project.findMany({
      where: { id: { in: projectIds } },
      include: projectInclude,
    });
    const byId = new Map(projects.map((project: any) => [project.id, project]));

    const normalized = slides.map((slide: any, index: number) => {
      const project = byId.get(Number(slide.projectId)) as any;
      if (!project) throw new Error(`Projeto ${slide.projectId} não encontrado.`);
      if (project.status !== 'published') throw new Error(`Projeto "${project.title}" não está publicado.`);

      const imageUrl = String(slide.imageUrl || project.coverImage || '');
      const imageExists =
        imageUrl === project.coverImage
          ? hasLocalUpload(project.coverImage, uploadsDir)
          : project.images?.some((image: any) => image.url === imageUrl && hasLocalUpload(image.url, uploadsDir));

      if (!imageExists) throw new Error(`Imagem do Hero ausente para "${project.title}".`);

      return {
        id: String(slide.id || `${project.id}-cover-${index}`),
        projectId: project.id,
        imageUrl,
        photoId: slide.photoId ?? null,
        title: String(slide.title || project.title).trim(),
        subtitle: String(slide.subtitle || `${project.category} · ${project.year}`).trim(),
        link: String(slide.link || `/project/${project.slug}`).trim(),
        active: slide.active !== false,
        order: index,
      };
    });

    const updated = await prisma.siteSettings.update({
      where: { id: 1 },
      data: {
        heroItems: normalized,
        heroProjectIds: normalized.filter((slide) => slide.active).map((slide) => slide.projectId),
      },
    } as any);

    res.json({ slides: normalized, settings: updated });
  } catch (error: any) {
    console.error('Save admin hero error:', error);
    res.status(400).json({ message: error?.message || 'Erro ao salvar Hero.' });
  }
});

router.get('/hero', async (_req, res) => {
  try {
    const [settings, projects] = await Promise.all([
      getSettings(),
      (prisma as any).project.findMany({
        where: { status: 'published' },
        include: projectInclude,
        orderBy: { order: 'asc' },
      }),
    ]);

    const configuredSlides = normalizeSlides(settings.heroItems, projects)
      .filter((slide: any) => slide.active && slide.imageExists && slide.project?.status === 'published');

    const fallbackSlides = publishedProjectsPayload(projects).slice(0, 4).map((project: any, index: number) => ({
      id: `fallback-${project.id}`,
      projectId: project.id,
      imageUrl: project.coverImage,
      photoId: null,
      title: project.title,
      subtitle: `${project.category} · ${project.year}`,
      link: `/project/${project.slug}`,
      active: true,
      order: index,
      imageExists: true,
      project: {
        id: project.id,
        slug: project.slug,
        title: project.title,
        category: project.category,
        year: project.year,
        status: project.status,
      },
    }));

    res.json({ slides: configuredSlides.length ? configuredSlides : fallbackSlides });
  } catch (error) {
    console.error('Get public hero error:', error);
    res.status(500).json({ message: 'Erro ao carregar Hero.' });
  }
});

export default router;
