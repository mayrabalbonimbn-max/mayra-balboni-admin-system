import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { imageOrVideoFileFilter } from '../lib/uploadValidation.js';
import { hasLocalUpload } from '../lib/media.js';
import { prisma } from '../lib/prisma.js';
import { recordActivityEvent } from '../services/workflow.js';

const router = express.Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../../uploads');

// Configure multer
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadPath = uploadsDir;
    if (!fs.existsSync(uploadPath)) fs.mkdirSync(uploadPath, { recursive: true });
    cb(null, uploadPath);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  },
});

const upload = multer({
  storage,
  fileFilter: imageOrVideoFileFilter,
  limits: { fileSize: 50 * 1024 * 1024, files: 10 },
});

// GET Backstage
router.get('/', async (req, res) => {
  const includeArchived = req.query.archived === 'true' || req.query.includeArchived === 'true';
  try {
    const backstage = await prisma.backstage.findMany({
      where: includeArchived ? undefined : { archivedAt: null },
      orderBy: { order: 'asc' }
    });
    res.json(backstage.filter((item) => hasLocalUpload(item.url, uploadsDir)));
  } catch (error) {
    console.error('Error fetching backstage:', error);
    res.status(500).json({ message: 'Erro ao buscar bastidores.' });
  }
});

// CREATE Backstage
router.post('/', authenticateToken, upload.array('files', 10), async (req, res) => {
  const files = req.files as Express.Multer.File[];
  
  if (!files || files.length === 0) {
    return res.status(400).json({ message: 'Nenhum arquivo enviado.' });
  }

  try {
    const lastContent = await prisma.backstage.findFirst({
        orderBy: { order: 'desc' }
    });
    const lastOrder = lastContent ? lastContent.order : -1;

    const contents = await Promise.all(
        files.map((file, index) => {
            const isVideo = file.mimetype.startsWith('video');
            return prisma.backstage.create({
                data: {
                    url: `/uploads/${file.filename}`,
                    type: isVideo ? 'video' : 'image',
                    order: lastOrder + index + 1
                }
            });
        })
    );

    res.status(201).json(contents);
  } catch (error) {
    console.error('Error creating backstage content:', error);
    res.status(500).json({ message: 'Erro ao carregar bastidores.' });
  }
});

// REORDER Backstage
router.patch('/reorder', authenticateToken, async (req, res) => {
  const { ids } = req.body;
  try {
    await Promise.all(
      ids.map((id: number, index: number) =>
        prisma.backstage.update({
          where: { id },
          data: { order: index }
        })
      )
    );
    res.json({ message: 'Bastidores reordenados.' });
  } catch (error) {
    console.error('Error reordering backstage:', error);
    res.status(500).json({ message: 'Erro ao reordenar bastidores.' });
  }
});

router.post('/:id/archive', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  try {
    const content = await prisma.backstage.update({ where: { id }, data: { archivedAt: new Date() } });
    await recordActivityEvent(prisma as any, { type: 'BACKSTAGE_ARCHIVED', data: { backstageId: content.id } });
    res.json(content);
  } catch (error) {
    console.error('Error archiving backstage:', error);
    res.status(500).json({ message: 'Erro ao arquivar bastidores.' });
  }
});

router.post('/:id/restore', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  try {
    const content = await prisma.backstage.update({ where: { id }, data: { archivedAt: null } });
    await recordActivityEvent(prisma as any, { type: 'BACKSTAGE_RESTORED', data: { backstageId: content.id } });
    res.json(content);
  } catch (error) {
    console.error('Error restoring backstage:', error);
    res.status(500).json({ message: 'Erro ao restaurar bastidores.' });
  }
});

// DELETE Backstage
router.delete('/:id', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });
  try {
    if (req.body?.confirmation !== 'EXCLUIR') {
      return res.status(400).json({ message: 'Confirme digitando EXCLUIR para excluir permanentemente.' });
    }
    const content = await prisma.backstage.findUnique({ where: { id } });
    
    if (content) {
      const filePath = path.resolve(uploadsDir, String(content.url || '').replace(/^\/uploads\//, ''));
      if (!filePath.startsWith(`${uploadsDir}${path.sep}`)) {
        return res.status(400).json({ message: 'Caminho de arquivo inválido.' });
      }
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

      await recordActivityEvent(prisma as any, { type: 'RECORD_DELETED_BY_ADMIN', data: { entity: 'Backstage', id } });
      await prisma.backstage.delete({ where: { id } });
      res.json({ message: 'Conteúdo excluído.' });
    } else {
      res.status(404).json({ message: 'Não encontrado.' });
    }
  } catch (error) {
    console.error('Error deleting backstage:', error);
    res.status(500).json({ message: 'Erro ao excluir bastidores.' });
  }
});

export default router;
