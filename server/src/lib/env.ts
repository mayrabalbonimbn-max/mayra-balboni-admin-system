import dotenv from 'dotenv';

dotenv.config({ quiet: true });

const strictEnvNames = new Set(['production', 'staging']);

export const nodeEnv = process.env.NODE_ENV || 'development';
export const isStrictEnv = strictEnvNames.has(nodeEnv);

export const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret && isStrictEnv) {
    throw new Error('JWT_SECRET is required in production/staging');
  }
  if (!secret) {
    throw new Error('JWT_SECRET is required');
  }
  return secret;
};

export const getAllowedCorsOrigins = () => {
  return (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
};
