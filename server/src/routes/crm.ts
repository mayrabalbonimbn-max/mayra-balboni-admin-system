import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import { prisma } from '../lib/prisma.js';

const router = express.Router();

router.get('/insights', authenticateToken, async (req, res) => {
  const days = Number.isFinite(Number(req.query.days)) ? Math.max(7, Math.min(365, Number(req.query.days))) : 90;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  try {
    const [leadsTotal, leadsByStatus, paymentsPaid, quotesAccepted, quotesTotal] = await Promise.all([
      prisma.lead.count({ where: { createdAt: { gte: since } } } as any),
      prisma.lead.groupBy({ by: ['status'], _count: { _all: true }, where: { createdAt: { gte: since } } } as any),
      prisma.payment.findMany({
        where: { status: 'PAID', createdAt: { gte: since } },
        select: { amountCents: true, currency: true, contractId: true } as any,
        take: 1000,
      } as any),
      prisma.quote.count({ where: { status: 'ACCEPTED', createdAt: { gte: since } } } as any),
      prisma.quote.count({ where: { createdAt: { gte: since } } } as any),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const row of leadsByStatus ?? []) {
      statusCounts[row.status] = row._count?._all ?? 0;
    }

    const booked = statusCounts.BOOKED ?? 0;
    const qualified = statusCounts.QUALIFIED ?? 0;
    const contacted = statusCounts.CONTACTED ?? 0;
    const newLeads = statusCounts.NEW ?? 0;
    const lost = statusCounts.LOST ?? 0;

    const conversionBooked = leadsTotal ? booked / leadsTotal : 0;
    const conversionQualified = leadsTotal ? qualified / leadsTotal : 0;

    const paidAmounts = (paymentsPaid ?? []).filter((p: any) => (p.currency ?? 'BRL') === 'BRL').map((p: any) => Number(p.amountCents || 0));
    const paidTotalCents = paidAmounts.reduce((a: number, b: number) => a + b, 0);
    const avgTicketCents = paidAmounts.length ? Math.round(paidTotalCents / paidAmounts.length) : 0;

    const acceptanceRate = quotesTotal ? quotesAccepted / quotesTotal : 0;

    const topSources = await prisma.lead.groupBy({
      by: ['source'],
      _count: { _all: true },
      where: { createdAt: { gte: since } } as any,
    } as any);

    const sortedTopSources = (topSources ?? [])
      .map((s: any) => ({ source: s.source ?? '—', count: s._count?._all ?? 0 }))
      .sort((a: any, b: any) => b.count - a.count)
      .slice(0, 8);

    res.json({
      insights: {
        rangeDays: days,
        leads: {
          total: leadsTotal,
          byStatus: statusCounts,
          conversionBooked,
          conversionQualified,
          funnel: { new: newLeads, contacted, qualified, booked, lost },
          topSources: sortedTopSources,
        },
        revenue: {
          paidCount: paidAmounts.length,
          paidTotalCents,
          avgTicketCents,
          currency: 'BRL',
        },
        quotes: {
          total: quotesTotal,
          accepted: quotesAccepted,
          acceptanceRate,
        },
      },
    });
  } catch (error) {
    console.error('CRM insights error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/dashboard', authenticateToken, async (req, res) => {
  const lastMonth = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  try {
    const [
      leadsTotal,
      quotesTotal,
      projectsTotal,
      paymentsLastMonth,
      latestLeads,
      latestQuotes,
      recentPayments,
      leadsBooked,
    ] = await Promise.all([
      prisma.lead.count() as any,
      prisma.quote.count() as any,
      prisma.project.count() as any,
      prisma.payment.aggregate({
        where: { status: 'PAID', paidAt: { gte: lastMonth } },
        _sum: { amountCents: true }
      }) as any,
      prisma.lead.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5,
        include: { quotes: { select: { totalCents: true } } }
      }) as any,
      prisma.quote.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5,
        include: { lead: { select: { name: true } } }
      }) as any,
      prisma.payment.findMany({
        where: { status: 'PAID' },
        orderBy: { paidAt: 'desc' },
        take: 5,
        include: { contract: { include: { quote: { include: { lead: { select: { name: true } } } } } } }
      }) as any,
      prisma.lead.count({ where: { status: 'BOOKED' } }) as any
    ]);

    const revenueLastMonth = paymentsLastMonth._sum.amountCents || 0;
    const conversionRate = leadsTotal ? (leadsBooked / leadsTotal) * 100 : 0;

    res.json({
      stats: {
        leadsTotal,
        quotesTotal,
        projectsTotal,
        revenueLastMonth,
        conversionRate,
      },
      latestLeads: latestLeads.map((l: any) => ({
        id: l.id,
        name: l.name,
        source: l.source || 'Site',
        status: l.status,
        estimatedBudget: l.quotes?.[0]?.totalCents || 0
      })),
      latestQuotes: latestQuotes.map((q: any) => ({
        id: q.id,
        leadName: q.lead?.name || 'Cliente',
        totalCents: q.totalCents,
        status: q.status
      })),
      recentPayments: recentPayments.map((p: any) => ({
        id: p.id,
        leadName: p.contract?.quote?.lead?.name || 'Cliente',
        amountCents: p.amountCents,
        paidAt: p.paidAt
      }))
    });
  } catch (error) {
    console.error('CRM dashboard error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/tasks', authenticateToken, async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : 'PENDING';
  const dueBefore = req.query.dueBefore ? new Date(String(req.query.dueBefore)) : null;

  try {
    const tasks = await prisma.automationTask.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(dueBefore ? { dueAt: { lte: dueBefore } } : {}),
      } as any,
      include: { lead: true, client: true } as any,
      orderBy: { dueAt: 'asc' } as any,
      take: 200,
    });
    res.json({ tasks });
  } catch (error) {
    console.error('List tasks error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/tasks/:id/done', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID inválido.' });

  try {
    const task = await prisma.automationTask.update({ where: { id }, data: { status: 'DONE' } } as any);
    res.json({ task });
  } catch (error) {
    console.error('Complete task error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

export default router;
