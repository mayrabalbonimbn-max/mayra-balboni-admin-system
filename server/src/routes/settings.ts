import express from 'express';
import { prisma } from '../lib/prisma.js';
import { authenticateToken } from '../middleware/auth.js';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { imageFileFilter } from '../lib/uploadValidation.js';
import { hasLocalUpload } from '../lib/media.js';
import { publicContactEmail } from '../config/officialContacts.js';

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
  fileFilter: imageFileFilter,
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});

const parseJsonField = (value: unknown, fallback: unknown) => {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') return value;
  if (!value.trim()) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
};

// GET Settings
router.get('/', async (req, res) => {
  try {
    let settings = await prisma.siteSettings.findUnique({ where: { id: 1 } });
    if (!settings) {
      settings = await prisma.siteSettings.create({
        data: { id: 1, bioText: '', bioTitle: 'Sobre', heroProjectIds: [] }
      });
    }
    res.json({
      ...settings,
      email: publicContactEmail(settings.email),
      bioImage: hasLocalUpload(settings.bioImage, uploadsDir) ? settings.bioImage : null,
    });
  } catch (error) {
    console.error('Error fetching settings:', error);
    res.status(500).json({ message: 'Erro ao buscar configurações.' });
  }
});

// UPDATE Settings
router.put('/', authenticateToken, upload.single('bioImage'), async (req, res) => {
  const { bioTitle, bioText, email, whatsapp, instagram, formLink, heroProjectIds, heroItems } = req.body;
  
  try {
    const updateData: any = {
      ...(bioTitle !== undefined ? { bioTitle } : {}),
      ...(bioText !== undefined ? { bioText } : {}),
      ...(email !== undefined ? { email } : {}),
      ...(whatsapp !== undefined ? { whatsapp } : {}),
      ...(instagram !== undefined ? { instagram } : {}),
      ...(formLink !== undefined ? { formLink } : {}),
      ...(heroProjectIds !== undefined ? { heroProjectIds: parseJsonField(heroProjectIds, []) } : {}),
      ...(heroItems !== undefined ? { heroItems: parseJsonField(heroItems, []) } : {}),
    };

    if (req.file) {
      updateData.bioImage = `/uploads/${req.file.filename}`;
    }

    const updated = await prisma.siteSettings.update({
      where: { id: 1 },
      data: updateData
    });

    res.json(updated);
  } catch (error) {
    console.error('Error updating settings:', error);
    res.status(500).json({ message: 'Erro ao atualizar configurações. Verifique os dados enviados.' });
  }
});

export default router;
