import express from 'express';
import { prisma } from '../lib/prisma.js';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { authenticateToken } from '../middleware/auth.js';
import fs from 'fs';
import crypto from 'crypto';
import { imageFileFilter } from '../lib/uploadValidation.js';
import { filterProjectMedia, hasLocalUpload } from '../lib/media.js';
import { recordActivityEvent } from '../services/workflow.js';

const router = express.Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../../uploads');
const dataDir = path.resolve(__dirname, '../../data');
const galleryLayoutPath = path.join(dataDir, 'gallery-layout-sizes.json');
const MAX_UPLOAD_FILES = 200;

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadPath = uploadsDir;
    if (!fs.existsSync(uploadPath)) {
      fs.mkdirSync(uploadPath, { recursive: true });
    }
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  },
});

const upload = multer({ 
  storage,
  fileFilter: imageFileFilter,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB per file
    files: MAX_UPLOAD_FILES + 1,
  }
});

const VALID_PROJECT_ASPECTS = new Set(['portrait', 'landscape', 'square']);
const VALID_PROJECT_STATUSES = new Set(['published', 'draft', 'archived']);

const getRequiredString = (value: unknown) => {
  return typeof value === 'string' ? value.trim() : '';
};

const parseProjectId = (id: unknown) => {
  if (Array.isArray(id)) return null;
  const projectId = Number(id);
  return Number.isInteger(projectId) && projectId > 0 ? projectId : null;
};

const parseTagNames = (rawTags: unknown) => {
  if (rawTags === undefined) return null;

  let parsed = rawTags;
  if (typeof rawTags === 'string') {
    try {
      parsed = rawTags.trim() ? JSON.parse(rawTags) : [];
    } catch {
      throw new Error('As categorias/tags enviadas estão em formato inválido.');
    }
  }

  if (!Array.isArray(parsed)) {
    throw new Error('As categorias/tags devem ser uma lista.');
  }

  return Array.from(
    new Set(
      parsed
        .map((tag) => (typeof tag === 'string' ? tag.trim() : ''))
        .filter(Boolean)
    )
  );
};

const parseRemovedPhotoIds = (rawRemovedPhotos: unknown) => {
  if (!rawRemovedPhotos) return [];
  const values = Array.isArray(rawRemovedPhotos) ? rawRemovedPhotos : [rawRemovedPhotos];
  return values
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0);
};

const includeProjectMedia: any = {
  images: {
    orderBy: { order: 'asc' }
  },
  tags: true
};

const getNextProjectOrder = async (_prisma: any) => {
  const aggregate = await _prisma.project.aggregate({ _max: { order: true } });
  return Number(aggregate?._max?.order ?? -1) + 1;
};

const getProjectPayloadError = (body: any) => {
  if (!getRequiredString(body.title)) return 'Título é obrigatório.';
  if (!getRequiredString(body.slug)) return 'Slug é obrigatório.';
  if (!getRequiredString(body.category)) return 'Categoria é obrigatória.';
  if (!getRequiredString(body.year)) return 'Ano é obrigatório.';
  if (!getRequiredString(body.description)) return 'Descrição é obrigatória.';
  if (body.aspect && !VALID_PROJECT_ASPECTS.has(String(body.aspect))) return 'Formato visual do projeto inválido.';
  if (body.status && !VALID_PROJECT_STATUSES.has(String(body.status))) return 'Status do projeto inválido.';
  return null;
};

const getGalleryOrder = (item: any) => {
  const order = Number(item?.homeOrder);
  return Number.isFinite(order) ? order : Number.MAX_SAFE_INTEGER;
};

const getGalleryTypeRank = (type: string) => {
  if (type === 'cover') return 0;
  if (type === 'photo') return 1;
  return 2;
};

const VALID_GALLERY_LAYOUT_SIZES = new Set(['S', 'M', 'L']);
const DEFAULT_GALLERY_LAYOUT_PATTERN = ['L', 'M', 'M', 'S', 'M', 'L', 'S', 'M', 'S', 'L', 'M', 'S'];

const compareGalleryItems = (a: any, b: any) => {
  const orderDiff = getGalleryOrder(a) - getGalleryOrder(b);
  if (orderDiff !== 0) return orderDiff;

  const typeDiff = getGalleryTypeRank(a.type) - getGalleryTypeRank(b.type);
  if (typeDiff !== 0) return typeDiff;

  return Number(a.id) - Number(b.id);
};

const normalizeGalleryLayoutSize = (value: unknown, index = 0) => {
  const size = String(value || '').toUpperCase();
  if (VALID_GALLERY_LAYOUT_SIZES.has(size)) return size;
  return DEFAULT_GALLERY_LAYOUT_PATTERN[index % DEFAULT_GALLERY_LAYOUT_PATTERN.length];
};

const getGalleryItemKey = (item: any) => `${item?.type}-${item?.id}`;

const readGalleryLayoutSizes = () => {
  try {
    if (!fs.existsSync(galleryLayoutPath)) return {};
    const parsed = JSON.parse(fs.readFileSync(galleryLayoutPath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (error) {
    console.error('Error reading gallery layout sizes:', error);
    return {};
  }
};

const writeGalleryLayoutSizes = (sizes: Record<string, string>) => {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(galleryLayoutPath, `${JSON.stringify(sizes, null, 2)}\n`, 'utf8');
};

const applyGalleryLayoutSizes = (items: any[]) => {
  const savedSizes = readGalleryLayoutSizes() as Record<string, string>;
  return items.map((item, index) => ({
    ...item,
    layoutSize: normalizeGalleryLayoutSize(savedSizes[getGalleryItemKey(item)] ?? item.layoutSize, index),
  }));
};

const persistGalleryLayoutSizes = (items: any[]) => {
  const savedSizes = readGalleryLayoutSizes() as Record<string, string>;
  items.forEach((item: any) => {
    if (!item?.id || !item?.type) return;
    if (!VALID_GALLERY_LAYOUT_SIZES.has(String(item.layoutSize || '').toUpperCase())) return;
    savedSizes[getGalleryItemKey(item)] = String(item.layoutSize).toUpperCase();
  });
  writeGalleryLayoutSizes(savedSizes);
};

const hashToUnit = (value: string) => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967295;
};

const getDateClusterKey = (value: unknown) => {
  if (!value) return '';
  const time = new Date(value as any).getTime();
  if (!Number.isFinite(time)) return '';
  return String(Math.floor(time / (1000 * 60 * 10)));
};

const getGalleryBatchKey = (item: any) => {
  const explicitBatch = item?.uploadBatchId ?? item?.batchId;
  if (explicitBatch) return String(explicitBatch);

  const createdCluster = getDateClusterKey(item?.uploadedAt ?? item?.createdAt);
  if (createdCluster) return `${item?.projectId ?? item?.type ?? 'mural'}:${createdCluster}`;

  const timestamp = String(item?.url ?? '').match(/\/(\d{10,})-/)?.[1];
  if (timestamp) return `${item?.projectId ?? item?.type ?? 'mural'}:${Math.floor(Number(timestamp) / (1000 * 60 * 10))}`;

  return `${item?.type ?? 'item'}:${item?.id ?? ''}`;
};

const getGalleryCategoryKey = (item: any) => {
  if (item?.category) return String(item.category);
  const firstTag = Array.isArray(item?.tags) ? item.tags[0] : null;
  return firstTag ? String(firstTag?.name ?? firstTag) : '';
};

const buildPersistentGalleryShuffle = (items: any[]) => {
  const seed = crypto.randomUUID();
  const remaining = items
    .map((item) => ({
      item,
      projectKey: item.projectId ? `project:${item.projectId}` : '',
      batchKey: getGalleryBatchKey(item),
      categoryKey: getGalleryCategoryKey(item),
      score: hashToUnit(`${seed}:${item.type}:${item.id}:${item.url ?? ''}`),
    }))
    .sort((a, b) => a.score - b.score);
  const result: typeof remaining = [];

  while (remaining.length) {
    let bestIndex = 0;
    let bestValue = Number.POSITIVE_INFINITY;

    for (let index = 0; index < remaining.length; index += 1) {
      const candidate = remaining[index];
      const last = result[result.length - 1];
      const recentTwo = result.slice(-2);
      const recentThree = result.slice(-3);
      let penalty = candidate.score;

      if (last?.projectKey && candidate.projectKey && last.projectKey === candidate.projectKey) penalty += 120;
      if (last?.batchKey && candidate.batchKey && last.batchKey === candidate.batchKey) penalty += 95;
      if (last?.categoryKey && candidate.categoryKey && last.categoryKey === candidate.categoryKey) penalty += 28;
      if (candidate.projectKey && recentTwo.some((photo) => photo.projectKey === candidate.projectKey)) penalty += 45;
      if (candidate.batchKey && recentThree.some((photo) => photo.batchKey === candidate.batchKey)) penalty += 38;
      if (candidate.categoryKey && recentTwo.some((photo) => photo.categoryKey === candidate.categoryKey)) penalty += 8;

      if (penalty < bestValue) {
        bestValue = penalty;
        bestIndex = index;
      }
    }

    result.push(remaining.splice(bestIndex, 1)[0]);
  }

  return result.map((entry) => entry.item);
};

const persistGalleryOrder = async (_prisma: any, items: any[]) => {
  await Promise.all(
    items.map((item: any, index: number) => {
      if (item.type === 'cover') {
        return _prisma.project.update({
          where: { id: item.id },
          data: { homeOrder: index }
        });
      }
      if (item.type === 'photo') {
        return _prisma.photo.update({
          where: { id: item.id },
          data: { homeOrder: index }
        });
      }
      if (item.type === 'mural') {
        return _prisma.muralPhoto.update({
          where: { id: item.id },
          data: { order: index }
        });
      }
      return Promise.resolve();
    })
  );
};

const getNextHomeGalleryOrder = async (_prisma: any) => {
  const [projectOrder, photoOrder, muralOrder] = await Promise.all([
    _prisma.project.aggregate({ _max: { homeOrder: true } }),
    _prisma.photo.aggregate({ _max: { homeOrder: true } }),
    _prisma.muralPhoto.aggregate({ _max: { order: true } }),
  ]);

  return Math.max(
    Number(projectOrder?._max?.homeOrder ?? -1),
    Number(photoOrder?._max?.homeOrder ?? -1),
    Number(muralOrder?._max?.order ?? -1)
  ) + 1;
};

const applyGalleryOrderNumbers = (items: any[]) =>
  items.map((item, index) => ({
    ...item,
    homeOrder: index,
    ...(item.type === 'mural' ? { order: index } : {}),
  }));

const applyPublicGalleryLayoutSizes = (projects: any[], muralPhotos: any[]) => {
  const savedSizes = readGalleryLayoutSizes() as Record<string, string>;
  const layoutEntries: any[] = [];

  projects.forEach((project: any) => {
    if (project.isCoverVisible) {
      layoutEntries.push({
        id: project.id,
        type: 'cover',
        homeOrder: project.homeOrder || 0,
      });
    }

    (project.images ?? []).forEach((image: any) => {
      if (!image.isHomeVisible) return;
      layoutEntries.push({
        id: image.id,
        type: 'photo',
        homeOrder: image.homeOrder || 0,
      });
    });
  });

  muralPhotos.forEach((photo: any) => {
    if (!photo.visible) return;
    layoutEntries.push({
      id: photo.id,
      type: 'mural',
      homeOrder: photo.order || 0,
    });
  });

  const layoutByKey = new Map(
    layoutEntries
      .sort(compareGalleryItems)
      .map((entry, index) => [
        getGalleryItemKey(entry),
        normalizeGalleryLayoutSize(savedSizes[getGalleryItemKey(entry)], index),
      ])
  );

  return {
    projects: projects.map((project: any) => ({
      ...project,
      layoutSize: layoutByKey.get(`cover-${project.id}`) ?? normalizeGalleryLayoutSize(undefined, project.homeOrder || 0),
      images: (project.images ?? []).map((image: any) => ({
        ...image,
        layoutSize: layoutByKey.get(`photo-${image.id}`) ?? normalizeGalleryLayoutSize(undefined, image.homeOrder || 0),
      })),
    })),
    muralPhotos: muralPhotos.map((photo: any) => ({
      ...photo,
      layoutSize: layoutByKey.get(`mural-${photo.id}`) ?? normalizeGalleryLayoutSize(undefined, photo.order || 0),
    })),
  };
};

const getAdminGalleryItems = async (_prisma: any) => {
  const projects = await _prisma.project.findMany({
    where: { status: 'published' },
    include: { 
      images: {
        orderBy: { order: 'asc' }
      },
      tags: true 
    },
    orderBy: { order: 'asc' }
  });
  const publicProjects = filterProjectMedia(projects, uploadsDir);

  const muralPhotos = await _prisma.muralPhoto.findMany({
    include: { tags: true },
    orderBy: { order: 'asc' },
  });

  const projectPhotos = publicProjects.flatMap((p: any) => 
    p.images.map((img: any) => ({
      ...img,
      type: 'photo',
      projectId: p.id,
      projectTitle: p.title,
      category: p.category,
      visible: img.isHomeVisible,
      tags: img.tags,
      homeOrder: img.homeOrder || 0
    }))
  );

  const projectCovers = publicProjects.map((p: any) => ({
    id: p.id,
    url: p.coverImage,
    type: 'cover',
    projectId: p.id,
    projectTitle: p.title,
    category: p.category,
    visible: p.isCoverVisible,
    order: p.order,
    tags: p.tags,
    createdAt: p.createdAt,
    homeOrder: p.homeOrder || 0
  }));

  const standaloneMural = muralPhotos.filter((p: any) => hasLocalUpload(p.url, uploadsDir)).map((p: any) => ({
    ...p,
    type: 'mural',
    projectId: null,
    projectTitle: 'Mural',
    category: getGalleryCategoryKey(p),
    visible: p.visible,
    tags: p.tags,
    homeOrder: p.order || 0
  }));

  return applyGalleryLayoutSizes(
    [...projectCovers, ...projectPhotos, ...standaloneMural]
      .sort(compareGalleryItems)
  );
};

// PUBLIC ROUTES

// Get all projects
router.get('/', async (req, res) => {
  try {
    const _prisma = prisma as any;
    const projects = await _prisma.project.findMany({
      where: { status: 'published' },
      include: includeProjectMedia,
      orderBy: { order: 'asc' },
    });
    
    const muralPhotos = await _prisma.muralPhoto.findMany({
      where: { visible: true },
      include: { tags: true },
      orderBy: { order: 'asc' },
    });

    const publicProjects = filterProjectMedia(projects, uploadsDir);
    const publicMuralPhotos = muralPhotos.filter((photo: any) => hasLocalUpload(photo.url, uploadsDir));
    res.json(applyPublicGalleryLayoutSizes(publicProjects, publicMuralPhotos));
  } catch (error) {
    console.error('Error fetching projects and mural:', error);
    res.status(500).json({ message: 'Erro ao buscar projetos e mural.' });
  }
});

// Get project by ID
router.get('/by-id/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const project = await prisma.project.findUnique({
      where: { id: parseInt(id) },
      include: includeProjectMedia,
    });
    if (!project) {
      return res.status(404).json({ message: 'Projeto não encontrado.' });
    }
    if (!hasLocalUpload(project.coverImage, uploadsDir)) {
      return res.status(404).json({ message: 'Projeto não encontrado.' });
    }
    res.json({
      ...project,
      images: project.images.filter((image: any) => hasLocalUpload(image.url, uploadsDir)),
    });
  } catch (error) {
    console.error('Error fetching project by ID:', error);
    res.status(500).json({ message: 'Erro ao buscar projeto.' });
  }
});

// Get all tags (public)
router.get('/tags', async (req, res) => {
  try {
    const tags = await prisma.tag.findMany({
      where: { archivedAt: null },
      orderBy: { name: 'asc' }
    });
    res.json(tags);
  } catch (error) {
    console.error('Error fetching tags:', error);
    res.status(500).json({ message: 'Erro ao buscar tags.' });
  }
});

// Get a single project by slug
router.get('/:slug', async (req, res) => {
  const { slug } = req.params;
  try {
    const project = await prisma.project.findFirst({
      where: { slug, status: 'published' },
      include: includeProjectMedia,
    });
    if (!project) {
      return res.status(404).json({ message: 'Projeto não encontrado.' });
    }
    if (!hasLocalUpload(project.coverImage, uploadsDir)) {
      return res.status(404).json({ message: 'Projeto não encontrado.' });
    }
    res.json({
      ...project,
      images: project.images.filter((image: any) => hasLocalUpload(image.url, uploadsDir)),
    });
  } catch (error) {
    console.error('Error fetching project:', error);
    res.status(500).json({ message: 'Erro ao buscar projeto.' });
  }
});

// PROTECTED ROUTES (Admin only)

router.get('/admin/list', authenticateToken, async (req, res) => {
  try {
    const _prisma = prisma as any;
    const projects = await _prisma.project.findMany({
      where: req.query.includeArchived === 'false' ? { status: { not: 'archived' } } : undefined,
      include: includeProjectMedia,
      orderBy: [{ order: 'asc' }, { createdAt: 'desc' }],
    });

    res.json({
      projects: projects.map((project: any) => ({
        ...project,
        coverExists: hasLocalUpload(project.coverImage, uploadsDir),
        images: (project.images ?? []).map((image: any) => ({
          ...image,
          fileExists: hasLocalUpload(image.url, uploadsDir),
        })),
      })),
    });
  } catch (error) {
    console.error('Error fetching admin projects:', error);
    res.status(500).json({ message: 'Erro ao buscar projetos do admin.' });
  }
});

router.get('/admin/by-id/:id', authenticateToken, async (req, res) => {
  const projectId = parseProjectId(req.params.id);
  if (!projectId) return res.status(400).json({ message: 'ID do projeto inválido.' });

  try {
    const project = await (prisma as any).project.findUnique({
      where: { id: projectId },
      include: includeProjectMedia,
    });

    if (!project) return res.status(404).json({ message: 'Projeto não encontrado.' });

    res.json({
      ...project,
      coverExists: hasLocalUpload(project.coverImage, uploadsDir),
      images: (project.images ?? []).map((image: any) => ({
        ...image,
        fileExists: hasLocalUpload(image.url, uploadsDir),
      })),
    });
  } catch (error) {
    console.error('Error fetching admin project:', error);
    res.status(500).json({ message: 'Erro ao buscar projeto no admin.' });
  }
});

// Get all images from all projects for management
router.get('/admin/all-images', authenticateToken, async (req, res) => {
  try {
    const _prisma = prisma as any;
    res.json(await getAdminGalleryItems(_prisma));
  } catch (error) {
    console.error('Error fetching all images:', error);
    res.status(500).json({ message: 'Erro ao buscar imagens.' });
  }
});

router.post('/admin/gallery/shuffle', authenticateToken, async (req, res) => {
  try {
    const _prisma = prisma as any;
    const currentItems = await getAdminGalleryItems(_prisma);
    const activeItems = currentItems.filter((item: any) => item.visible);
    const inactiveItems = currentItems.filter((item: any) => !item.visible);

    const shuffledActiveItems = buildPersistentGalleryShuffle(activeItems);
    const orderedItems = applyGalleryOrderNumbers([...shuffledActiveItems, ...inactiveItems]);

    await persistGalleryOrder(_prisma, orderedItems);

    res.json({
      message: 'Mural embaralhado e salvo com sucesso.',
      items: orderedItems,
    });
  } catch (error) {
    console.error('Error shuffling gallery:', error);
    res.status(500).json({ message: 'Erro ao embaralhar mural.' });
  }
});

// Unified gallery reorder
router.patch('/admin/gallery/reorder', authenticateToken, async (req, res) => {
  const { items } = req.body; // Array of { id: number, type: 'cover' | 'photo' | 'mural' }
  try {
    const _prisma = prisma as any;
    await persistGalleryOrder(_prisma, items);
    persistGalleryLayoutSizes(items);
    res.json({ message: 'Galeria reordenada com sucesso.' });
  } catch (error) {
    console.error('Error reordering gallery:', error);
    res.status(500).json({ message: 'Erro ao reordenar galeria.' });
  }
});

router.patch('/:id/status', authenticateToken, async (req, res) => {
  const projectId = parseProjectId(req.params.id);
  const status = String(req.body?.status ?? '');

  if (!projectId) return res.status(400).json({ message: 'ID do projeto inválido.' });
  if (!VALID_PROJECT_STATUSES.has(status)) return res.status(400).json({ message: 'Status do projeto inválido.' });

  try {
    const project = await prisma.project.update({
      where: { id: projectId },
      data: { status },
      include: includeProjectMedia,
    } as any);
    await recordActivityEvent(prisma as any, { type: 'PROJECT_STATUS_CHANGED', data: { projectId, status } });
    res.json(project);
  } catch (error: any) {
    console.error('Error updating project status:', error);
    if (error?.code === 'P2025') return res.status(404).json({ message: 'Projeto não encontrado.' });
    res.status(500).json({ message: 'Erro ao atualizar status do projeto.' });
  }
});

// Get all tags
router.get('/admin/tags', authenticateToken, async (req, res) => {
  try {
    const includeArchived = req.query.archived === 'true' || req.query.includeArchived === 'true';
    const tags = await prisma.tag.findMany({
      where: includeArchived ? undefined : { archivedAt: null },
      include: {
        _count: {
          select: { projects: true, photos: true, muralPhotos: true }
        }
      },
      orderBy: { name: 'asc' }
    });
    res.json(tags);
  } catch (error) {
    console.error('Error fetching tags:', error);
    res.status(500).json({ message: 'Erro ao buscar tags.' });
  }
});

// Delete a tag
router.delete('/admin/tags/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  try {
    const tagId = parseInt(id as string);
    const tag = await prisma.tag.findUnique({
      where: { id: tagId },
      include: { _count: { select: { projects: true, photos: true, muralPhotos: true } } },
    });
    if (!tag) return res.status(404).json({ message: 'Categoria não encontrada.' });
    const usage = tag._count.projects + tag._count.photos + tag._count.muralPhotos;
    if (usage > 0) return res.status(409).json({ message: 'Categoria em uso deve ser arquivada, não excluída.' });
    if (req.body?.confirmation !== 'EXCLUIR') {
      return res.status(400).json({ message: 'Confirme digitando EXCLUIR para excluir permanentemente.' });
    }
    await recordActivityEvent(prisma as any, { type: 'RECORD_DELETED_BY_ADMIN', data: { entity: 'Tag', id: tagId } });
    await prisma.tag.delete({ where: { id: tagId } });
    res.json({ message: 'Tag excluída com sucesso.' });
  } catch (error) {
    console.error('Error deleting tag:', error);
    res.status(500).json({ message: 'Erro ao excluir tag.' });
  }
});

router.post('/admin/tags/:id/archive', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  try {
    const tag = await prisma.tag.update({ where: { id }, data: { archivedAt: new Date() } });
    await recordActivityEvent(prisma as any, { type: 'CATEGORY_ARCHIVED', data: { tagId: tag.id } });
    res.json(tag);
  } catch (error) {
    console.error('Archive tag error:', error);
    res.status(500).json({ message: 'Erro ao arquivar categoria.' });
  }
});

router.post('/admin/tags/:id/restore', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  try {
    const tag = await prisma.tag.update({ where: { id }, data: { archivedAt: null } });
    await recordActivityEvent(prisma as any, { type: 'CATEGORY_RESTORED', data: { tagId: tag.id } });
    res.json(tag);
  } catch (error) {
    console.error('Restore tag error:', error);
    res.status(500).json({ message: 'Erro ao restaurar categoria.' });
  }
});

// Create a tag
router.post('/admin/tags', authenticateToken, async (req, res) => {
  const { name } = req.body;
  try {
    const tag = await prisma.tag.upsert({
      where: { name },
      update: {},
      create: { name }
    });
    res.json(tag);
  } catch (error) {
    console.error('Error creating tag:', error);
    res.status(500).json({ message: 'Erro ao criar tag.' });
  }
});

// Upload to Mural
router.post('/mural', authenticateToken, upload.array('photos', MAX_UPLOAD_FILES), async (req, res) => {
  try {
    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) {
      return res.status(400).json({ message: 'Nenhuma foto enviada.' });
    }

    const _prisma = prisma as any;
    const nextOrder = await getNextHomeGalleryOrder(_prisma);
    const photos = await Promise.all(
      files.map((file, index) => 
        _prisma.muralPhoto.create({
          data: { 
            url: `/uploads/${file.filename}`,
            order: nextOrder + index
          }
        })
      )
    );

    res.status(201).json(photos);
  } catch (error) {
    console.error('Error uploading mural photos:', error);
    res.status(500).json({ message: 'Erro ao carregar fotos no mural.' });
  }
});

// Reorder mural photos
router.patch('/mural/reorder', authenticateToken, async (req, res) => {
  const { photoIds } = req.body; 
  try {
    await Promise.all(
      photoIds.map((id: number, index: number) =>
        prisma.muralPhoto.update({
          where: { id },
          data: { order: index }
        })
      )
    );
    res.json({ message: 'Mural reordenado com sucesso.' });
  } catch (error) {
    console.error('Error reordering mural:', error);
    res.status(500).json({ message: 'Erro ao reordenar mural.' });
  }
});

// Toggle mural photo visibility
router.patch('/mural/:id/visibility', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { visible } = req.body;
  try {
    const updated = await prisma.muralPhoto.update({
      where: { id: parseInt(id as string) },
      data: { visible }
    });
    res.json(updated);
  } catch (error) {
    console.error('Error toggling mural visibility:', error);
    res.status(500).json({ message: 'Erro ao atualizar visibilidade.' });
  }
});

// Update mural photo tags
router.patch('/mural/:id/tags', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { tags } = req.body;
  try {
    const updated = await prisma.muralPhoto.update({
      where: { id: parseInt(id as string) },
      data: {
        tags: {
          set: [],
          connectOrCreate: tags.map((name: string) => ({
            where: { name },
            create: { name }
          }))
        }
      },
      include: { tags: true }
    });
    res.json(updated);
  } catch (error) {
    console.error('Error updating mural photo tags:', error);
    res.status(500).json({ message: 'Erro ao atualizar tags do mural.' });
  }
});

// Delete mural photo
router.delete('/mural/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  try {
    const photoId = parseInt(id as string);
    const photo = await prisma.muralPhoto.findUnique({ where: { id: photoId } });
    if (photo) {
      const filePath = path.resolve(uploadsDir, String(photo.url || '').replace(/^\/uploads\//, ''));
      if (!filePath.startsWith(`${uploadsDir}${path.sep}`)) {
        return res.status(400).json({ message: 'Caminho de arquivo inválido.' });
      }
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
    await prisma.muralPhoto.delete({ where: { id: photoId } });
    res.json({ message: 'Foto do mural excluída.' });
  } catch (error) {
    console.error('Error deleting mural photo:', error);
    res.status(500).json({ message: 'Erro ao excluir foto do mural.' });
  }
});

// Toggle photo visibility
router.patch('/photos/:id/visibility', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { visible } = req.body;
  try {
    const updatedPhoto = await prisma.photo.update({
      where: { id: parseInt(id as string) },
      data: { isHomeVisible: visible },
    });
    res.json(updatedPhoto);
  } catch (error) {
    console.error('Error toggling photo visibility:', error);
    res.status(500).json({ message: 'Erro ao atualizar visibilidade.' });
  }
});

// Update project tags
router.patch('/:id/tags', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { tags } = req.body;
  try {
    const updated = await prisma.project.update({
      where: { id: parseInt(id as string) },
      data: {
        tags: {
          set: [],
          connectOrCreate: tags.map((name: string) => ({
            where: { name },
            create: { name }
          }))
        }
      },
      include: { tags: true }
    });
    res.json(updated);
  } catch (error) {
    console.error('Error updating project tags:', error);
    res.status(500).json({ message: 'Erro ao atualizar tags do projeto.' });
  }
});

// Update photo tags
router.patch('/photos/:id/tags', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { tags } = req.body;
  try {
    const updated = await prisma.photo.update({
      where: { id: parseInt(id as string) },
      data: {
        tags: {
          set: [],
          connectOrCreate: tags.map((name: string) => ({
            where: { name },
            create: { name }
          }))
        }
      },
      include: { tags: true }
    });
    res.json(updated);
  } catch (error) {
    console.error('Error updating photo tags:', error);
    res.status(500).json({ message: 'Erro ao atualizar tags da foto.' });
  }
});

// Toggle project cover visibility
router.patch('/:id/cover-visibility', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { visible } = req.body;
  try {
    const updatedProject = await prisma.project.update({
      where: { id: parseInt(id as string) },
      data: { isCoverVisible: visible },
    });
    res.json(updatedProject);
  } catch (error) {
    console.error('Error toggling cover visibility:', error);
    res.status(500).json({ message: 'Erro ao atualizar visibilidade da capa.' });
  }
});

// Reorder projects
router.patch('/reorder', authenticateToken, async (req, res) => {
  const { projectIds } = req.body;
  try {
    await Promise.all(
      projectIds.map((id: number, index: number) =>
        prisma.project.update({
          where: { id },
          data: { order: index }
        })
      )
    );
    res.json({ message: 'Projetos reordenados com sucesso.' });
  } catch (error) {
    console.error('Error reordering projects:', error);
    res.status(500).json({ message: 'Erro ao reordenar projetos.' });
  }
});

// Reorder photos within a project
// Reorder project photos
router.patch('/:id/photos/reorder', authenticateToken, async (req, res) => {
  const { photoIds } = req.body;
  try {
    const _prisma = prisma as any;
    if (!Array.isArray(photoIds)) {
      return res.status(400).json({ message: 'photoIds deve ser um array.' });
    }
    await Promise.all(
      photoIds.map((pid: number, index: number) =>
        _prisma.photo.update({
          where: { id: pid },
          data: { order: index }
        })
      )
    );
    res.json({ message: 'Fotos reordenadas com sucesso.' });
  } catch (error) {
    console.error('Error reordering photos:', error);
    res.status(500).json({ message: 'Erro ao reordenar fotos.' });
  }
});

// Create a new project
router.post('/', authenticateToken, upload.fields([
  { name: 'coverImage', maxCount: 1 },
  { name: 'photos', maxCount: MAX_UPLOAD_FILES }
]), async (req, res) => {
  const { title, slug, category, year, description, aspect } = req.body;
  const files = req.files as { [fieldname: string]: Express.Multer.File[] };

  if (!files?.coverImage) {
    return res.status(400).json({ message: 'Capa do projeto é obrigatória.' });
  }

  const coverImageUrl = `/uploads/${files.coverImage[0].filename}`;
  const photoUrls = files.photos?.map(file => `/uploads/${file.filename}`) || [];
  const status = req.body.status || 'published';
  const tagNames = req.body.tags ? JSON.parse(req.body.tags) : [];

  try {
    const _prisma = prisma as any;
    const nextOrder = await getNextProjectOrder(_prisma);
    const project = await _prisma.project.create({
      data: {
        title,
        slug,
        category,
        year,
        description,
        status,
        aspect: aspect || 'portrait',
        coverImage: coverImageUrl,
        images: {
          create: photoUrls.map((url, index) => ({ url, order: index, homeOrder: 9999 })),
        },
        tags: {
          connectOrCreate: tagNames.map((name: string) => ({
            where: { name },
            create: { name }
          }))
        },
        order: nextOrder,
        homeOrder: 9999
      },
      include: { images: true, tags: true },
    });
    res.status(201).json(project);
  } catch (error: any) {
    console.error('Error creating project:', error);
    if (error.code === 'P2002') {
      return res.status(400).json({ message: 'Já existe um projeto com este slug.' });
    }
    res.status(500).json({ message: 'Erro ao criar projeto.' });
  }
});

// Update a project
router.put('/:id', authenticateToken, upload.fields([
  { name: 'coverImage', maxCount: 1 },
  { name: 'photos', maxCount: MAX_UPLOAD_FILES }
]), async (req, res) => {
  const { id } = req.params;
  const { title, slug, category, year, description, aspect, removedPhotos } = req.body;
  const files = req.files as { [fieldname: string]: Express.Multer.File[] };

  try {
    const projectId = parseProjectId(id);
    if (!projectId) {
      return res.status(400).json({ message: 'ID do projeto inválido.' });
    }

    const payloadError = getProjectPayloadError(req.body);
    if (payloadError) {
      return res.status(400).json({ message: payloadError });
    }

    const existingProject = await prisma.project.findUnique({ 
      where: { id: projectId },
      include: { images: true }
    });
    
    if (!existingProject) {
      return res.status(404).json({ message: 'Projeto não encontrado.' });
    }

    let coverImageUrl = existingProject.coverImage;
    if (files?.coverImage) {
      coverImageUrl = `/uploads/${files.coverImage[0].filename}`;
    }

    const newPhotoUrls = files.photos?.map(file => `/uploads/${file.filename}`) || [];
    const status = req.body.status || existingProject.status;
    const tagNames = parseTagNames(req.body.tags);
    const photoIdsToRemove = parseRemovedPhotoIds(removedPhotos);
    const maxExistingOrder = existingProject.images.reduce((max, image) => Math.max(max, image.order ?? 0), -1);

    const updateData: any = {
      title: getRequiredString(title),
      slug: getRequiredString(slug),
      category: getRequiredString(category),
      year: getRequiredString(year),
      description: getRequiredString(description),
      aspect: aspect || existingProject.aspect,
      status,
      coverImage: coverImageUrl,
    };

    if (newPhotoUrls.length > 0) {
      updateData.images = {
        create: newPhotoUrls.map((url, index) => ({
          url,
          order: maxExistingOrder + index + 1,
          homeOrder: 9999,
        })),
      };
    }

    if (tagNames) {
      updateData.tags = {
        set: [],
        connectOrCreate: tagNames.map((name: string) => ({
          where: { name },
          create: { name }
        }))
      };
    }

    const updatedProject = await prisma.$transaction(async (tx) => {
      if (photoIdsToRemove.length > 0) {
        await tx.photo.deleteMany({
          where: {
            id: { in: photoIdsToRemove },
            projectId,
          }
        });
      }

      return tx.project.update({
        where: { id: projectId },
        data: updateData,
        include: {
          images: {
            orderBy: { order: 'asc' }
          },
          tags: true
        },
      });
    });

    res.json(updatedProject);
  } catch (error: any) {
    console.error('Error updating project:', error);
    if (error?.message === 'As categorias/tags enviadas estão em formato inválido.' || error?.message === 'As categorias/tags devem ser uma lista.') {
      return res.status(400).json({ message: error.message });
    }
    if (error?.code === 'P2002') {
      return res.status(400).json({ message: 'Já existe outro projeto com este slug.' });
    }
    if (error?.code === 'P2025') {
      return res.status(404).json({ message: 'Projeto não encontrado.' });
    }
    res.status(500).json({ message: 'Erro ao atualizar projeto.' });
  }
});

// Delete a project
router.delete('/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  try {
    const projectId = parseInt(id as string);
    if (req.body?.confirmation !== 'EXCLUIR') {
      return res.status(400).json({ message: 'Confirme digitando EXCLUIR para excluir permanentemente.' });
    }
    const project = await prisma.project.findUnique({ where: { id: projectId }, include: { images: true } });
    if (!project) return res.status(404).json({ message: 'Projeto não encontrado.' });
    if (req.body?.deleteFiles === true) {
      const urls = [project.coverImage, ...project.images.map((image) => image.url)];
      for (const url of urls) {
        const filePath = path.resolve(uploadsDir, String(url || '').replace(/^\/uploads\//, ''));
        if (filePath.startsWith(`${uploadsDir}${path.sep}`) && fs.existsSync(filePath)) fs.unlinkSync(filePath);
      }
    }
    await recordActivityEvent(prisma as any, { type: 'RECORD_DELETED_BY_ADMIN', data: { entity: 'Project', id: projectId, deleteFiles: req.body?.deleteFiles === true } });
    await prisma.photo.deleteMany({ where: { projectId } });
    await prisma.project.delete({ where: { id: projectId } });
    res.json({ message: 'Projeto excluído com sucesso.' });
  } catch (error) {
    console.error('Error deleting project:', error);
    res.status(500).json({ message: 'Erro ao excluir projeto.' });
  }
});

router.post('/:id/archive', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  try {
    const project = await prisma.project.update({ where: { id }, data: { status: 'archived' } });
    await recordActivityEvent(prisma as any, { type: 'PROJECT_ARCHIVED', data: { projectId: project.id } });
    res.json(project);
  } catch (error) {
    console.error('Archive project error:', error);
    res.status(500).json({ message: 'Erro ao arquivar projeto.' });
  }
});

router.post('/:id/restore', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  try {
    const project = await prisma.project.update({ where: { id }, data: { status: 'published' } });
    await recordActivityEvent(prisma as any, { type: 'PROJECT_RESTORED', data: { projectId: project.id } });
    res.json(project);
  } catch (error) {
    console.error('Restore project error:', error);
    res.status(500).json({ message: 'Erro ao restaurar projeto.' });
  }
});

export default router;
