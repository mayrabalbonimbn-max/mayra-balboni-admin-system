import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../lib/prisma.js';
import { authenticateToken } from '../middleware/auth.js';
import { getJwtSecret } from '../lib/env.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { cleanString } from '../lib/validation.js';

const router = express.Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, keyPrefix: 'auth-login' });

router.post('/login', loginLimiter, async (req, res) => {
  const username = cleanString(req.body?.username, 80);
  const password = cleanString(req.body?.password, 200);

  if (!username || !password) {
    return res.status(400).json({ message: 'Nome de usuário e senha são obrigatórios.' });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { username },
    });

    if (!user) {
      return res.status(401).json({ message: 'Usuário ou senha inválidos.' });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      return res.status(401).json({ message: 'Usuário ou senha inválidos.' });
    }

    const token = jwt.sign({ id: user.id, username: user.username, role: (user as any).role }, getJwtSecret(), {
      expiresIn: '7d',
    });

    res.json({ token, user: { id: user.id, username: user.username, displayName: (user as any).displayName, role: (user as any).role } });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/me', authenticateToken, async (req, res) => {
  const authUser = (req as any).user as any;
  const userId = Number(authUser?.id);
  if (!Number.isFinite(userId)) {
    return res.status(401).json({ message: 'Token inválido ou expirado.' });
  }
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, displayName: true, role: true, createdAt: true } as any,
    });

    if (!user) {
      return res.status(404).json({ message: 'Usuário não encontrado.' });
    }

    res.json({ user });
  } catch (error) {
    console.error('Me error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

export default router;
