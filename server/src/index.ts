import express from 'express';
import cors from 'cors';
import { prisma } from './lib/prisma.js';
import { getAllowedCorsOrigins, getJwtSecret, isStrictEnv } from './lib/env.js';
import { securityHeaders } from './middleware/security.js';
import authRoutes from './routes/auth.js';
import projectRoutes from './routes/projects.js';
import settingsRoutes from './routes/settings.js';
import backstageRoutes from './routes/backstage.js';
import leadsRoutes from './routes/leads.js';
import clientsRoutes from './routes/clients.js';
import appointmentsRoutes from './routes/appointments.js';
import usersRoutes from './routes/users.js';
import quotesRoutes from './routes/quotes.js';
import contractsRoutes from './routes/contracts.js';
import paymentsRoutes from './routes/payments.js';
import galleriesRoutes from './routes/galleries.js';
import crmRoutes from './routes/crm.js';
import automationRoutes from './routes/automation.js';
import commercialRoutes from './routes/commercial.js';
import contractTemplatesRoutes from './routes/contractTemplates.js';
import documentsRoutes from './routes/documents.js';
import portalRoutes from './routes/portal.js';
import webhookRoutes from './routes/webhooks.js';
import heroRoutes from './routes/hero.js';
import googleCalendarRoutes from './routes/googleCalendar.js';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';
import fs from 'fs';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 4008;
const allowedCorsOrigins = getAllowedCorsOrigins();
const uploadsDir = path.resolve(__dirname, '../uploads');

if (isStrictEnv) {
  getJwtSecret();
}

// Aumentando limites do express para uploads grandes
app.disable('x-powered-by');
app.use(securityHeaders);
app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (allowedCorsOrigins.includes(origin)) return callback(null, true);
    return callback(null, false);
  },
}));
app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ extended: true, limit: '100mb' }));

// Serve uploaded files statically
app.use('/uploads', express.static(uploadsDir));

// Image Optimization Endpoint (Thumbnails)
app.get('/api/images/thumbnail', async (req, res) => {
  const { path: imagePath, width } = req.query;
  
  if (!imagePath || typeof imagePath !== 'string') {
    return res.status(400).send('Caminho da imagem é obrigatório');
  }

  const targetWidth = parseInt(width as string) || 800;
  const cleanPath = imagePath.replace(/^\/uploads\//, '').replace(/^uploads\//, '');
  const fullPath = path.resolve(uploadsDir, cleanPath);

  if (!fullPath.startsWith(`${uploadsDir}${path.sep}`)) {
    return res.status(400).send('Caminho da imagem inválido');
  }
  
  if (!fs.existsSync(fullPath)) {
    return res.status(404).send('Imagem original não encontrada');
  }

  // Caminho do Cache
  const cacheDir = path.resolve(uploadsDir, 'cache', targetWidth.toString());
  if (!fs.existsSync(cacheDir)) {
    fs.mkdirSync(cacheDir, { recursive: true });
  }

  const cacheFileName = path.basename(cleanPath, path.extname(cleanPath)) + '.webp';
  const cachePath = path.resolve(cacheDir, cacheFileName);

  // Se já existe no cache, retorna imediatamente
  if (fs.existsSync(cachePath)) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.sendFile(cachePath);
  }

  try {
    // Gera thumbnail usando SHARP (formato WebP para máxima leveza)
    await sharp(fullPath)
      .resize({ width: targetWidth, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(cachePath);

    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(cachePath);
  } catch (error) {
    console.error('Erro ao processar imagem:', error);
    // Em caso de erro, retorna a original como fallback
    res.sendFile(fullPath);
  }
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/backstage', backstageRoutes);
app.use('/api/leads', leadsRoutes);
app.use('/api/clients', clientsRoutes);
app.use('/api/appointments', appointmentsRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/quotes', quotesRoutes);
app.use('/api/contracts', contractsRoutes);
app.use('/api/payments', paymentsRoutes);
app.use('/api/galleries', galleriesRoutes);
app.use('/api/crm', crmRoutes);
app.use('/api/automation', automationRoutes);
app.use('/api/commercial', commercialRoutes);
app.use('/api/admin/contract-templates', contractTemplatesRoutes);
app.use('/api/documents', documentsRoutes);
app.use('/api/portal', portalRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/google-calendar', googleCalendarRoutes);
app.use('/api', heroRoutes);

// Global Error Handler for Multer
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'Arquivo muito grande (Máx: 50MB por arquivo).' });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ message: 'Muitas fotos de uma vez. Envie menos arquivos e tente novamente.' });
    }
    if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ message: err.message || 'Arquivo inválido para este upload.' });
    }
    return res.status(400).json({ message: err.message || 'Falha ao processar upload.' });
  }

  console.error('Unhandled error:', {
    method: req.method,
    path: req.path,
    message: err?.message || 'unknown_error',
    code: err?.code || null,
  });
  res.status(500).json({ message: 'Um erro interno ocorreu no servidor.' });
});

app.get('/', (req, res) => {
  res.send('Mayra Balboni API is running');
});

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
