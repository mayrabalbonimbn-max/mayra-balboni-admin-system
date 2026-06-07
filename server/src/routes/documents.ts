import express from 'express';
import fs from 'fs/promises';
import { prisma } from '../lib/prisma.js';
import { authenticateToken } from '../middleware/auth.js';
import {
  generateContractApprovedPdf,
  generateQuotePdf,
  documentRecordNamingInclude,
  findPreferredContractPdf,
  getDocumentDownloadFileName,
  listDocuments,
  publicDocument,
  registerSignedContractDocument,
  resolveDocumentPath,
} from '../services/documents.js';
import { recordActivityEvent } from '../services/workflow.js';

const router = express.Router();
const db = prisma as any;

const numericQuery = (value: any) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : undefined;
};

const sanitizedError = (error: any, context: Record<string, any> = {}) => ({
  ...context,
  statusCode: Number(error?.statusCode || error?.status || 500),
  code: typeof error?.code === 'string' ? error.code : undefined,
  name: typeof error?.name === 'string' ? error.name : undefined,
});

const handleError = (res: express.Response, error: any, fallback = 'Erro interno no servidor.') => {
  const status = Number(error?.statusCode || error?.status || 500);
  res.status(status).json({ message: error?.message || fallback });
};

const findLatestContractPdf = async (contractId: number) => {
  return findPreferredContractPdf(db, contractId, documentRecordNamingInclude);
};

router.get('/', authenticateToken, async (req, res) => {
  try {
    const documents = await listDocuments(db, {
      leadId: numericQuery(req.query.leadId),
      clientId: numericQuery(req.query.clientId),
      quoteId: numericQuery(req.query.quoteId),
      contractId: numericQuery(req.query.contractId),
      galleryId: numericQuery(req.query.galleryId),
      paymentId: numericQuery(req.query.paymentId),
    });
    res.json({ documents: documents.map(publicDocument) });
  } catch (error) {
    console.error('List documents error:', sanitizedError(error));
    handleError(res, error);
  }
});

router.post('/quotes/:quoteId/pdf', authenticateToken, async (req, res) => {
  const quoteId = Number(req.params.quoteId);
  if (!Number.isFinite(quoteId)) return res.status(400).json({ message: 'ID de orçamento inválido.' });

  try {
    const document = await generateQuotePdf(db, quoteId);
    res.status(201).json({ document: publicDocument(document) });
  } catch (error) {
    console.error('Generate quote PDF error:', sanitizedError(error, { quoteId }));
    handleError(res, error, 'Erro ao gerar PDF do orçamento.');
  }
});

router.post('/contracts/:contractId/approved-pdf', authenticateToken, async (req, res) => {
  const contractId = Number(req.params.contractId);
  if (!Number.isFinite(contractId)) return res.status(400).json({ message: 'ID de contrato inválido.' });

  try {
    const document = await generateContractApprovedPdf(db, contractId);
    res.status(201).json({ document: publicDocument(document) });
  } catch (error) {
    console.error('Generate contract PDF error:', sanitizedError(error, { contractId }));
    handleError(res, error, 'Erro ao gerar PDF do contrato.');
  }
});

router.post('/contracts/:contractId/pdf', authenticateToken, async (req, res) => {
  const contractId = Number(req.params.contractId);
  if (!Number.isFinite(contractId)) return res.status(400).json({ message: 'ID de contrato inválido.' });

  try {
    const document = await generateContractApprovedPdf(db, contractId);
    res.status(201).json({ document: publicDocument(document) });
  } catch (error) {
    console.error('Generate contract PDF error:', sanitizedError(error, { contractId }));
    handleError(res, error, 'Erro ao gerar PDF do contrato.');
  }
});

router.get('/contracts/:contractId/pdf/download', authenticateToken, async (req, res) => {
  const contractId = Number(req.params.contractId);
  if (!Number.isFinite(contractId)) return res.status(400).json({ message: 'ID de contrato inválido.' });

  try {
    const document = await findLatestContractPdf(contractId);
    if (!document) return res.status(404).json({ message: 'Nenhum PDF de contrato disponível para download.' });

    const fullPath = resolveDocumentPath(document.storagePath);
    if (!fullPath) return res.status(409).json({ message: 'PDF registrado sem arquivo local para download protegido.' });

    await fs.access(fullPath);
    await recordActivityEvent(db, {
      type: 'DOCUMENT_DOWNLOADED',
      leadId: document.leadId ?? null,
      clientId: document.clientId ?? null,
      data: {
        documentId: document.id,
        kind: document.kind,
        quoteId: document.quoteId ?? null,
        contractId: document.contractId ?? null,
      },
    });

    res.setHeader('Content-Type', document.mimeType || 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${getDocumentDownloadFileName(document)}"`);
    return res.sendFile(fullPath);
  } catch (error) {
    console.error('Download contract PDF error:', sanitizedError(error, { contractId, documentKind: 'CONTRACT_PDF' }));
    handleError(res, error, 'Erro ao baixar PDF do contrato.');
  }
});

router.post('/contracts/:contractId/signed/register', authenticateToken, async (req, res) => {
  const contractId = Number(req.params.contractId);
  if (!Number.isFinite(contractId)) return res.status(400).json({ message: 'ID de contrato inválido.' });

  try {
    const document = await registerSignedContractDocument(db, contractId, {
      provider: typeof req.body?.provider === 'string' ? req.body.provider.slice(0, 80) : 'manual-admin',
      providerDocumentId: typeof req.body?.providerDocumentId === 'string' ? req.body.providerDocumentId.slice(0, 180) : null,
      signedPdfPath: typeof req.body?.signedPdfPath === 'string' ? req.body.signedPdfPath.slice(0, 300) : null,
    });
    res.status(201).json({ document: publicDocument(document) });
  } catch (error) {
    console.error('Register signed document error:', sanitizedError(error, { contractId, documentKind: 'CONTRACT_SIGNED_PDF' }));
    handleError(res, error, 'Erro ao registrar documento assinado.');
  }
});

router.get('/:id/download', authenticateToken, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ message: 'ID de documento inválido.' });

  try {
    const document = await db.documentRecord.findUnique({ where: { id }, include: documentRecordNamingInclude } as any);
    if (!document) return res.status(404).json({ message: 'Documento não encontrado.' });

    const fullPath = resolveDocumentPath(document.storagePath);
    if (!fullPath) {
      return res.status(409).json({ message: 'Documento registrado sem arquivo local para download protegido.' });
    }

    await fs.access(fullPath);
    await recordActivityEvent(db, {
      type: 'DOCUMENT_DOWNLOADED',
      leadId: document.leadId ?? null,
      clientId: document.clientId ?? null,
      data: {
        documentId: document.id,
        kind: document.kind,
        quoteId: document.quoteId ?? null,
        contractId: document.contractId ?? null,
      },
    });

    res.setHeader('Content-Type', document.mimeType || 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${getDocumentDownloadFileName(document)}"`);
    return res.sendFile(fullPath);
  } catch (error) {
    console.error('Download document error:', sanitizedError(error, { documentId: id }));
    handleError(res, error, 'Erro ao baixar documento.');
  }
});

export default router;
