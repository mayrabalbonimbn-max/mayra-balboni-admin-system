import { officialPackages } from '../config/packages.js';

type PrismaLike = any;

export const defaultExtras = [
  { key: 'extra_photo', name: 'Foto adicional', priceCents: 4000, unit: 'foto' },
  { key: 'extra_hour', name: 'Hora extra', priceCents: 20000, unit: 'hora' },
];

export const defaultConditions = {
  reservationPercent: 50,
  paymentMethods: 'Pix, transferência ou cartão',
  quoteValidityDays: 15,
  deliveryDeadline: 'até 5 dias úteis após seleção',
  quoteBaseText: 'Base interna gerada pelo formulário de briefing. Revisar antes de enviar ao cliente.',
  contractBaseText: 'Contrato gerado a partir do pacote aprovado e dados preenchidos no formulário privado.',
  conditions: [
    'Reserva/sinal: 50% no ato da assinatura do contrato',
    'Valor restante: 50% até 24h antes do ensaio',
    'Pagamento: Pix, transferência ou cartão',
    'Entrega: até 5 dias úteis após seleção',
    'Fotos entregues em alta qualidade via galeria online/link',
  ],
};

export const normalizeCommercialConditions = (conditions: any = {}) => {
  const merged = { ...defaultConditions, ...(conditions && typeof conditions === 'object' ? conditions : {}) };
  const validityDays = Number(merged.quoteValidityDays);
  const normalizedValidityDays = !Number.isFinite(validityDays) || validityDays <= 0 || validityDays === 7
    ? defaultConditions.quoteValidityDays
    : validityDays;
  return {
    ...merged,
    quoteValidityDays: normalizedValidityDays,
  };
};

const toPackageRecord = (pkg: any, index = 0) => ({
  packageKey: pkg.packageKey ?? pkg.id,
  name: pkg.name,
  serviceType: pkg.serviceType,
  category: pkg.category,
  priceCents: Number(pkg.priceCents ?? Math.round(Number(pkg.price || 0) * 100)),
  installments: pkg.installments ?? null,
  photosIncluded: Number(pkg.photosIncluded || 0),
  duration: pkg.duration || '',
  description: pkg.description || '',
  includes: pkg.includes ?? pkg.includedItems ?? [],
  extras: pkg.extras ?? [],
  conditions: pkg.conditions ?? defaultConditions.conditions,
  recommendedFor: pkg.recommendedFor ?? null,
  active: pkg.active !== false,
  sortOrder: Number(pkg.sortOrder ?? index),
});

export const packageSnapshot = (pkg: any) => ({
  packageId: pkg.packageKey ?? String(pkg.id ?? ''),
  id: pkg.packageKey ?? String(pkg.id ?? ''),
  packageName: pkg.name,
  name: pkg.name,
  serviceType: pkg.serviceType,
  category: pkg.category,
  price: Math.round(Number(pkg.priceCents || 0) / 100),
  priceCents: Number(pkg.priceCents || 0),
  installments: pkg.installments ?? null,
  photosIncluded: Number(pkg.photosIncluded || 0),
  duration: pkg.duration || '',
  description: pkg.description || '',
  includes: Array.isArray(pkg.includes) ? pkg.includes : [],
  includedItems: Array.isArray(pkg.includes) ? pkg.includes : [],
  extras: Array.isArray(pkg.extras) ? pkg.extras : [],
  conditions: Array.isArray(pkg.conditions) ? pkg.conditions : defaultConditions.conditions,
  recommendedFor: pkg.recommendedFor ?? null,
  snapshotAt: new Date().toISOString(),
});

export const publicPackagePayload = (pkg: any) => ({
  id: String(pkg.id),
  packageKey: pkg.packageKey,
  name: pkg.name,
  category: pkg.category,
  serviceType: pkg.serviceType,
  description: pkg.description,
  priceCents: Number(pkg.priceCents || 0),
  price: Math.round(Number(pkg.priceCents || 0) / 100),
  photosIncluded: Number(pkg.photosIncluded || 0),
  duration: pkg.duration || '',
  isActive: pkg.active !== false,
  sortOrder: Number(pkg.sortOrder || 0),
  paymentRules: Array.isArray(pkg.conditions) ? pkg.conditions : [],
  inclusions: Array.isArray(pkg.includes) ? pkg.includes : [],
  includes: Array.isArray(pkg.includes) ? pkg.includes : [],
  conditions: Array.isArray(pkg.conditions) ? pkg.conditions : [],
  extras: Array.isArray(pkg.extras) ? pkg.extras : [],
  installments: pkg.installments ?? null,
});

export const ensureCommercialDefaults = async (prisma: PrismaLike) => {
  const packageCount = await prisma.commercialPackage.count();
  if (!packageCount) {
    for (const [index, pkg] of officialPackages.entries()) {
      await prisma.commercialPackage.upsert({
        where: { packageKey: pkg.id },
        create: toPackageRecord(pkg, index),
        update: {},
      } as any);
    }
  }
  await prisma.commercialSetting.upsert({
    where: { key: 'extras' },
    create: { key: 'extras', value: defaultExtras },
    update: {},
  } as any);
  await prisma.commercialSetting.upsert({
    where: { key: 'conditions' },
    create: { key: 'conditions', value: defaultConditions },
    update: {},
  } as any);
};

export const listCommercialPackages = async (prisma: PrismaLike, includeInactive = false) => {
  await ensureCommercialDefaults(prisma);
  const packages = await prisma.commercialPackage.findMany({
    where: includeInactive ? {} : { active: true },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  } as any);
  return packages.map((pkg: any) => ({
    ...pkg,
    price: Math.round(Number(pkg.priceCents || 0) / 100),
    includes: Array.isArray(pkg.includes) ? pkg.includes : [],
    extras: Array.isArray(pkg.extras) ? pkg.extras : [],
    conditions: Array.isArray(pkg.conditions) ? pkg.conditions : [],
  }));
};

export const getCommercialPackageByKey = async (prisma: PrismaLike, key?: string | null) => {
  if (!key) return null;
  await ensureCommercialDefaults(prisma);
  return prisma.commercialPackage.findUnique({ where: { packageKey: key } } as any);
};

export const getActiveCommercialPackageByIdOrKey = async (prisma: PrismaLike, idOrKey?: string | number | null) => {
  if (idOrKey === null || idOrKey === undefined || String(idOrKey).trim() === '') return null;
  await ensureCommercialDefaults(prisma);
  const value = String(idOrKey).trim();
  const numericId = Number(value);
  return prisma.commercialPackage.findFirst({
    where: {
      active: true,
      OR: [
        ...(Number.isFinite(numericId) ? [{ id: numericId }] : []),
        { packageKey: value },
      ],
    },
  } as any);
};

export const getCommercialSettings = async (prisma: PrismaLike) => {
  await ensureCommercialDefaults(prisma);
  const rows = await prisma.commercialSetting.findMany();
  const map = new Map(rows.map((row: any) => [row.key, row.value]));
  return {
    extras: map.get('extras') ?? defaultExtras,
    conditions: normalizeCommercialConditions(map.get('conditions')),
  };
};

export const commercialSnapshot = async (prisma: PrismaLike) => {
  const settings = await getCommercialSettings(prisma);
  return {
    extras: settings.extras,
    conditions: settings.conditions,
    snapshotAt: new Date().toISOString(),
  };
};

export const normalizeCommercialPackageInput = (body: any, fallback: any = {}) => ({
  packageKey: String(body.packageKey ?? fallback.packageKey ?? '').trim(),
  name: String(body.name ?? fallback.name ?? '').trim(),
  serviceType: String(body.serviceType ?? fallback.serviceType ?? 'external').trim(),
  category: String(body.category ?? fallback.category ?? 'Ensaio').trim(),
  priceCents: Math.max(0, Math.round(Number(body.priceCents ?? fallback.priceCents ?? 0))),
  installments: body.installments === null ? null : String(body.installments ?? fallback.installments ?? '').trim() || null,
  photosIncluded: Math.max(0, Math.round(Number(body.photosIncluded ?? fallback.photosIncluded ?? 0))),
  duration: String(body.duration ?? fallback.duration ?? '').trim(),
  description: String(body.description ?? fallback.description ?? '').trim(),
  includes: Array.isArray(body.includes) ? body.includes.map((item: any) => String(item).trim()).filter(Boolean) : fallback.includes ?? [],
  extras: Array.isArray(body.extras) ? body.extras.map((item: any) => String(item).trim()).filter(Boolean) : fallback.extras ?? [],
  conditions: Array.isArray(body.conditions) ? body.conditions.map((item: any) => String(item).trim()).filter(Boolean) : fallback.conditions ?? defaultConditions.conditions,
  recommendedFor: body.recommendedFor === null ? null : String(body.recommendedFor ?? fallback.recommendedFor ?? '').trim() || null,
  active: body.active === undefined ? fallback.active !== false : Boolean(body.active),
  sortOrder: Math.round(Number(body.sortOrder ?? fallback.sortOrder ?? 0)),
});
