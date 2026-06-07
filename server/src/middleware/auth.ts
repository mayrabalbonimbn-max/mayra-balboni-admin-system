import jwt from 'jsonwebtoken';
import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma.js';
import { getJwtSecret } from '../lib/env.js';

const allowedRoles = new Set(['ADMIN', 'STAFF']);

export const authenticateToken = async (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'Acesso negado. Token não fornecido.' });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret()) as any;
    const userId = Number(decoded?.id);
    if (!Number.isFinite(userId)) {
      return res.status(403).json({ message: 'Token inválido ou expirado.' });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, displayName: true, role: true } as any,
    });

    if (!user || !allowedRoles.has((user as any).role)) {
      return res.status(403).json({ message: 'Token inválido ou expirado.' });
    }

    (req as any).user = user;
    next();
  } catch {
    return res.status(403).json({ message: 'Token inválido ou expirado.' });
  }
};

export const requireRole = (roles: Array<'ADMIN' | 'STAFF'>) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = (req as any).user as any;
    const role = user?.role;
    if (!allowedRoles.has(role)) {
      return res.status(403).json({ message: 'Permissão insuficiente.' });
    }
    if (!roles.includes(role)) {
      return res.status(403).json({ message: 'Permissão insuficiente.' });
    }
    next();
  };
};
