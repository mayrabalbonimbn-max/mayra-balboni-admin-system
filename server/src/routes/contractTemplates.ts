import express from 'express';
import { authenticateToken } from '../middleware/auth.js';
import { prisma } from '../lib/prisma.js';
import {
  CONTRACT_TEMPLATE_PORTFOLIO,
  CONTRACT_TEMPLATE_SERVICE,
  CONTRACT_TEMPLATE_SERVICE_MINOR,
  ContractTemplateType,
  contractTemplateLabels,
  contractTemplatePlaceholders,
  contractTemplateTypes,
  ensureDefaultContractTemplates,
  getActiveContractTemplate,
  publicContractTemplate,
  renderTemplatePreview,
  resetContractTemplateToDefault,
  updateContractTemplate,
  validateContractTemplateContent,
} from '../services/contractTemplates.js';

const router = express.Router();

const parseTemplateType = (value: any): ContractTemplateType | null => {
  const type = String(value || '').trim().toUpperCase();
  if (type === 'SERVICE' || type === 'SERVICE_PHOTOGRAPHY' || type === 'SERVICE_CONTRACT') return CONTRACT_TEMPLATE_SERVICE;
  if (type === 'SERVICE_MINOR' || type === 'MINOR' || type === 'SERVICE_CONTRACT_MINOR') return CONTRACT_TEMPLATE_SERVICE_MINOR;
  if (type === 'PORTFOLIO' || type === 'PORTFOLIO_SESSION' || type === 'PORTFOLIO_SESSION_CONTRACT') return CONTRACT_TEMPLATE_PORTFOLIO;
  return contractTemplateTypes.includes(type as ContractTemplateType) ? type as ContractTemplateType : null;
};

router.get('/', authenticateToken, async (req, res) => {
  try {
    const templates = await ensureDefaultContractTemplates(prisma);
    res.json({
      templates: templates.map(publicContractTemplate),
      placeholders: contractTemplatePlaceholders,
      labels: contractTemplateLabels,
    });
  } catch (error) {
    console.error('List contract templates error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.get('/:type', authenticateToken, async (req, res) => {
  const type = parseTemplateType(req.params.type);
  if (!type) return res.status(404).json({ message: 'Modelo de contrato não encontrado.' });

  try {
    const template = await getActiveContractTemplate(prisma, type);
    res.json({
      template: publicContractTemplate(template),
      placeholders: contractTemplatePlaceholders,
      validation: validateContractTemplateContent(template.content),
    });
  } catch (error) {
    console.error('Get contract template error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.put('/:type', authenticateToken, async (req, res) => {
  const type = parseTemplateType(req.params.type);
  if (!type) return res.status(404).json({ message: 'Modelo de contrato não encontrado.' });
  if (typeof req.body?.content !== 'string') return res.status(400).json({ message: 'Informe o conteúdo do modelo.' });

  try {
    const user = (req as any).user ?? null;
    const result = await updateContractTemplate(prisma, type, {
      content: req.body.content,
      updatedBy: user?.id ?? null,
    });
    res.json({
      template: publicContractTemplate(result.template),
      validation: result.validation,
      message: result.validation.unknownPlaceholders.length
        ? 'Modelo salvo com placeholders não reconhecidos. Revise o preview antes de usar.'
        : 'Modelo salvo.',
    });
  } catch (error: any) {
    const statusCode = Number(error?.statusCode || 500);
    if (statusCode >= 500) console.error('Update contract template error:', error);
    res.status(statusCode).json({
      message: error?.message || 'Erro interno no servidor.',
      validation: error?.validation ?? null,
    });
  }
});

router.post('/:type/preview', authenticateToken, async (req, res) => {
  const type = parseTemplateType(req.params.type);
  if (!type) return res.status(404).json({ message: 'Modelo de contrato não encontrado.' });

  try {
    const content = typeof req.body?.content === 'string' ? req.body.content : undefined;
    const preview = await renderTemplatePreview(prisma, type, content);
    res.json({
      html: preview.html,
      unresolvedPlaceholders: preview.unresolvedPlaceholders,
      validation: validateContractTemplateContent(content ?? preview.html),
    });
  } catch (error) {
    console.error('Preview contract template error:', error);
    res.status(500).json({ message: 'Erro interno no servidor.' });
  }
});

router.post('/:type/reset-default', authenticateToken, async (req, res) => {
  const type = parseTemplateType(req.params.type);
  if (!type) return res.status(404).json({ message: 'Modelo de contrato não encontrado.' });

  try {
    const user = (req as any).user ?? null;
    const result = await resetContractTemplateToDefault(prisma, type, user?.id ?? null);
    res.json({
      template: publicContractTemplate(result.template),
      validation: result.validation,
      message: 'Modelo padrão restaurado.',
    });
  } catch (error: any) {
    const statusCode = Number(error?.statusCode || 500);
    if (statusCode >= 500) console.error('Reset contract template error:', error);
    res.status(statusCode).json({ message: error?.message || 'Erro interno no servidor.' });
  }
});

export default router;
