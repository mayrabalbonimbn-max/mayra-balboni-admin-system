import express from 'express';
import bcrypt from 'bcryptjs';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { prisma } from '../lib/prisma.js';

const router = express.Router();

const allowedRoles = ['ADMIN', 'STAFF'] as const;
type RoleValue = (typeof allowedRoles)[number];

const parseRole = (value: any): RoleValue | undefined => {
  if (!value || typeof value !== 'string') return;
  const upper = value.toUpperCase();
  if ((allowedRoles as readonly string[]).includes(upper)) return upper as RoleValue;
  return;
};

router.get('/', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      select: { id: true, username: true, displayName: true, role: true, createdAt: true } as any,
      orderBy: { createdAt: 'asc' },
      take: 200,
    });

    res.json({ users });
  } catch (error) {
    console.error('List users error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  const { username, password, displayName, role } = req.body ?? {};
  const u = typeof username === 'string' ? username.trim() : '';
  const p = typeof password === 'string' ? password : '';
  if (!u || !p) {
    return res.status(400).json({ message: 'username e password são obrigatórios.' });
  }

  try {
    const hash = await bcrypt.hash(p, 10);
    const user = await prisma.user.create({
      data: {
        username: u,
        password: hash,
        displayName: typeof displayName === 'string' && displayName.trim() ? displayName.trim() : null,
        role: parseRole(role) ?? 'STAFF',
      } as any,
      select: { id: true, username: true, displayName: true, role: true, createdAt: true } as any,
    });

    res.json({ user });
  } catch (error) {
    console.error('Create user error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.patch('/:id', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  const { username, displayName, role } = req.body ?? {};

  try {
    const user = await prisma.user.update({
      where: { id },
      data: {
        ...(typeof username === 'string' ? { username: username.trim() } : {}),
        ...(typeof displayName === 'string' ? { displayName: displayName.trim() || null } : {}),
        ...(role ? { role: parseRole(role) ?? undefined } : {}),
      } as any,
      select: { id: true, username: true, displayName: true, role: true, createdAt: true } as any,
    });

    res.json({ user });
  } catch (error) {
    console.error('Update user error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:id/reset-password', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  const { newPassword } = req.body ?? {};
  const p = typeof newPassword === 'string' ? newPassword : '';
  if (!p) return res.status(400).json({ message: 'newPassword é obrigatório.' });

  try {
    const hash = await bcrypt.hash(p, 10);
    await prisma.user.update({ where: { id }, data: { password: hash } });
    res.json({ ok: true });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.delete('/:id', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  const authUser = (req as any).user as any;
  if (authUser?.id === id) {
    return res.status(400).json({ message: 'Você não pode excluir seu próprio usuário.' });
  }

  try {
    await prisma.user.delete({ where: { id } });
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

export default router;
