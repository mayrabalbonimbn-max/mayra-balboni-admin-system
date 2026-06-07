export type OfficialPackage = {
  id: string;
  name: string;
  serviceType: "external" | "studio" | "studio_halfday" | "studio_fullday";
  category: string;
  price: number;
  installments: string | null;
  photosIncluded: number;
  duration: string;
  description: string;
  includes: string[];
  extras: string[];
  conditions: string[];
  recommendedFor?: string;
};

const generalExtras: string[] = [];

const generalConditions = [
  "Reserva/sinal: 50% no ato da assinatura do contrato",
  "Valor restante: 50% até 24h antes do ensaio",
  "Pagamento: Pix, transferência ou cartão",
  "Entrega: até 5 dias úteis após seleção",
  "Fotos entregues em alta qualidade via galeria online/link",
];

export const officialPackages: OfficialPackage[] = [
  {
    id: "street_essencial",
    name: "Essencial Street",
    serviceType: "external",
    category: "Ensaio Externo",
    photosIncluded: 15,
    duration: "Até 2 horas",
    price: 600,
    installments: "3x de R$ 200",
    description: "Ensaio externo essencial para quem quer uma experiência editorial leve, com direção e fotos em locação.",
    includes: [
      "15 fotos editadas",
      "Até 2 horas de ensaio",
      "Locação externa escolhida de acordo com a proposta",
      "Direção criativa e curadoria de poses",
      "Entrega em alta qualidade via link",
    ],
    extras: generalExtras,
    conditions: generalConditions,
    recommendedFor: "Experiência editorial leve em ambiente externo.",
  },
  {
    id: "street_editorial",
    name: "Editorial Street",
    serviceType: "external",
    category: "Ensaio Externo",
    photosIncluded: 20,
    duration: "Até 2 horas",
    price: 800,
    installments: "3x de R$ 266,70",
    description: "Ensaio externo com mais imagens finais, ideal para criar uma narrativa visual mais completa.",
    includes: [
      "20 fotos editadas",
      "Até 2 horas de ensaio",
      "Locação externa escolhida de acordo com a proposta",
      "Direção criativa e curadoria de poses",
      "Entrega em alta qualidade via link",
    ],
    extras: generalExtras,
    conditions: generalConditions,
    recommendedFor: "Narrativa visual externa mais completa.",
  },
  {
    id: "street_premium",
    name: "Premium Street",
    serviceType: "external",
    category: "Ensaio Externo",
    photosIncluded: 25,
    duration: "Até 2 horas",
    price: 1000,
    installments: "3x de R$ 333,40",
    description: "Experiência externa mais completa, com maior quantidade de fotos editadas e construção visual mais ampla.",
    includes: [
      "25 fotos editadas",
      "Até 2 horas de ensaio",
      "Locação externa escolhida de acordo com a proposta",
      "Direção criativa e curadoria de poses",
      "Entrega em alta qualidade via link",
    ],
    extras: generalExtras,
    conditions: generalConditions,
    recommendedFor: "Construção visual externa mais ampla.",
  },
  {
    id: "studio_essencial",
    name: "Essencial Studio",
    serviceType: "studio",
    category: "Ensaio Studio",
    photosIncluded: 15,
    duration: "Até 2 horas",
    price: 750,
    installments: "3x de R$ 250",
    description: "Ensaio em estúdio essencial para retratos editoriais com direção, estética e presença.",
    includes: [
      "15 fotos editadas",
      "Até 2 horas de ensaio",
      "Direção completa durante todo o ensaio",
      "Seleção das fotos após o ensaio",
      "Edição profissional",
      "Entrega em alta qualidade via galeria online",
    ],
    extras: generalExtras,
    conditions: generalConditions,
    recommendedFor: "Retratos editoriais com estética de estúdio.",
  },
  {
    id: "studio_editorial",
    name: "Editorial Studio",
    serviceType: "studio",
    category: "Ensaio Studio",
    photosIncluded: 20,
    duration: "Até 2 horas",
    price: 950,
    installments: "3x de R$ 316,70",
    description: "Ensaio em estúdio com narrativa visual mais completa, ideal para quem busca presença e estética editorial.",
    includes: [
      "20 fotos editadas",
      "Até 2 horas de ensaio",
      "Direção completa durante todo o ensaio",
      "Seleção das fotos após o ensaio",
      "Edição profissional",
      "Entrega em alta qualidade via galeria online",
    ],
    extras: generalExtras,
    conditions: generalConditions,
    recommendedFor: "Presença e narrativa editorial em estúdio.",
  },
  {
    id: "studio_premium",
    name: "Premium Studio",
    serviceType: "studio",
    category: "Ensaio Studio",
    photosIncluded: 25,
    duration: "Até 2 horas",
    price: 1150,
    installments: "3x de R$ 383,40",
    description: "Experiência em estúdio mais completa, com maior quantidade de fotos e construção visual mais refinada.",
    includes: [
      "25 fotos editadas",
      "Até 2 horas de ensaio",
      "Direção completa durante todo o ensaio",
      "Seleção das fotos após o ensaio",
      "Edição profissional",
      "Entrega em alta qualidade via galeria online",
    ],
    extras: generalExtras,
    conditions: generalConditions,
    recommendedFor: "Construção visual refinada em estúdio.",
  },
  {
    id: "studio_halfday_editorial",
    name: "Meia Diária Editorial",
    serviceType: "studio_halfday",
    category: "Meia Diária Estúdio",
    photosIncluded: 30,
    duration: "4 horas",
    price: 1600,
    installments: null,
    description: "Perfeito para explorar mais variações, looks e conceitos em uma produção editorial mais completa.",
    includes: [
      "30 fotos editadas",
      "4 horas de ensaio",
      "Direção completa",
      "Ideal para projetos maiores, marcas ou produções mais completas",
      "Entrega em alta qualidade via galeria online",
    ],
    extras: generalExtras,
    conditions: generalConditions,
    recommendedFor: "Mais variações, looks e conceitos.",
  },
  {
    id: "studio_halfday_premium",
    name: "Meia Diária Premium",
    serviceType: "studio_halfday",
    category: "Meia Diária Estúdio",
    photosIncluded: 40,
    duration: "4 horas",
    price: 1800,
    installments: null,
    description: "Meia diária premium para produções com mais variações, looks e profundidade visual.",
    includes: [
      "40 fotos editadas",
      "4 horas de ensaio",
      "Direção completa",
      "Ideal para projetos maiores, marcas ou produções mais completas",
      "Entrega em alta qualidade via galeria online",
    ],
    extras: generalExtras,
    conditions: generalConditions,
    recommendedFor: "Produções com maior profundidade visual.",
  },
  {
    id: "studio_fullday_editorial",
    name: "Diária Editorial",
    serviceType: "studio_fullday",
    category: "Diária Completa Estúdio",
    photosIncluded: 50,
    duration: "8 horas",
    price: 2900,
    installments: null,
    description: "Diária editorial para projetos maiores, marcas, campanhas ou produções completas.",
    includes: [
      "50 fotos editadas",
      "8 horas de ensaio",
      "Direção completa",
      "Ideal para marcas, campanhas e produções completas",
      "Entrega em alta qualidade via galeria online",
    ],
    extras: generalExtras,
    conditions: generalConditions,
    recommendedFor: "Marcas, campanhas e produções completas.",
  },
  {
    id: "studio_fullday_premium",
    name: "Diária Premium",
    serviceType: "studio_fullday",
    category: "Diária Completa Estúdio",
    photosIncluded: 60,
    duration: "8 horas",
    price: 3200,
    installments: null,
    description: "Diária premium para produções completas com maior volume de entrega e construção visual mais extensa.",
    includes: [
      "60 fotos editadas",
      "8 horas de ensaio",
      "Direção completa",
      "Ideal para marcas, campanhas e produções completas",
      "Entrega em alta qualidade via galeria online",
    ],
    extras: generalExtras,
    conditions: generalConditions,
    recommendedFor: "Produções completas com maior volume de entrega.",
  },
];

export const packageCategories = [
  "Ensaio Externo",
  "Ensaio Studio",
  "Meia Diária Estúdio",
  "Diária Completa Estúdio",
] as const;

export const getOfficialPackageById = (id?: string | null) => officialPackages.find((item) => item.id === id) ?? null;

export const formatPackagePrice = (price: number) =>
  price.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
