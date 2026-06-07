import path from 'path';
import multer from 'multer';

const imageMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
const imageExtensions = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);
const videoMimeTypes = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
const videoExtensions = new Set(['.mp4', '.webm', '.mov']);

const isAllowed = (file: Express.Multer.File, mimeTypes: Set<string>, extensions: Set<string>) => {
  const extension = path.extname(file.originalname || '').toLowerCase();
  return mimeTypes.has(file.mimetype) && extensions.has(extension);
};

const isHeicLike = (file: Express.Multer.File) => {
  const extension = path.extname(file.originalname || '').toLowerCase();
  return ['.heic', '.heif'].includes(extension) || ['image/heic', 'image/heif'].includes(file.mimetype);
};

export const imageFileFilter: multer.Options['fileFilter'] = (req, file, cb) => {
  if (isAllowed(file, imageMimeTypes, imageExtensions)) return cb(null, true);
  if (isHeicLike(file)) {
    const error = new multer.MulterError('LIMIT_UNEXPECTED_FILE', file.fieldname);
    error.message = 'Formato HEIC/HEIF ainda não é aceito no upload direto. Exporte a foto como JPG, PNG ou WebP e tente novamente.';
    return cb(error);
  }
  const error = new multer.MulterError('LIMIT_UNEXPECTED_FILE', file.fieldname);
  error.message = 'Tipo de arquivo inválido. Envie imagens em JPG, PNG ou WebP.';
  cb(error);
};

export const imageOrVideoFileFilter: multer.Options['fileFilter'] = (req, file, cb) => {
  if (
    isAllowed(file, imageMimeTypes, imageExtensions) ||
    isAllowed(file, videoMimeTypes, videoExtensions)
  ) {
    return cb(null, true);
  }
  const error = new multer.MulterError('LIMIT_UNEXPECTED_FILE', file.fieldname);
  error.message = isHeicLike(file)
    ? 'Formato HEIC/HEIF ainda não é aceito no upload direto. Exporte a foto como JPG, PNG ou WebP e tente novamente.'
    : 'Tipo de arquivo inválido. Envie imagens em JPG, PNG, WebP, MP4, WebM ou MOV.';
  cb(error);
};
