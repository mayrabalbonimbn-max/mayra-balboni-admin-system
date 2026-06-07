export const cleanString = (value: unknown, maxLength: number) => {
  if (typeof value !== 'string') return '';
  return value.replace(/\0/g, '').trim().slice(0, maxLength);
};

export const optionalString = (value: unknown, maxLength: number) => {
  const cleaned = cleanString(value, maxLength);
  return cleaned || null;
};

export const cleanToken = (value: unknown) => cleanString(value, 128);

const publicLeadDataKeys = new Set([
  'tipoEnsaio',
  'comoSeEnxergar',
  'expectativa',
  'inseguranca',
  'qtdFotos',
  'fezEnsaioAntes',
  'referencias',
  'dataPretendida',
  'investimento',
  'objetivo',
  'estiloPreferido',
  'localPreferencia',
  'localPreferencial',
  'local',
  'acompanhada',
  'consentimentoContato',
  'consentimentoUsoImagem',
]);

export const cleanPublicLeadData = (value: unknown) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  const cleaned: Record<string, string | boolean> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!publicLeadDataKeys.has(key)) continue;
    if (typeof raw === 'boolean') {
      cleaned[key] = raw;
      continue;
    }
    if (typeof raw === 'string') {
      const text = cleanString(raw, 1000);
      if (text) cleaned[key] = text;
    }
  }

  return Object.keys(cleaned).length ? cleaned : null;
};

