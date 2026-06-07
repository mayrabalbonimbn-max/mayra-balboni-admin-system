const temporaryEmail = 'mayra_balboni@icloud.com';

export const officialContacts = {
  generalEmail: temporaryEmail,
  quotesEmail: temporaryEmail,
  contractsEmail: temporaryEmail,
  galleryEmail: temporaryEmail,
  supportEmail: temporaryEmail,
  financeEmail: temporaryEmail,
  privacyEmail: temporaryEmail,
  legalEmail: temporaryEmail,
};

export const brandConfig = {
  name: 'Mayra Balboni',
  publicUrl: process.env.PUBLIC_SITE_URL || process.env.APP_PUBLIC_URL || 'https://mayrabalboni.com.br',
  emails: {
    contact: process.env.CONTACT_EMAIL || officialContacts.generalEmail,
    quotes: process.env.QUOTES_EMAIL || officialContacts.quotesEmail,
    contracts: process.env.CONTRACTS_EMAIL || officialContacts.contractsEmail,
    gallery: process.env.GALLERY_EMAIL || officialContacts.galleryEmail,
    support: process.env.SUPPORT_EMAIL || officialContacts.supportEmail,
    finance: process.env.FINANCE_EMAIL || officialContacts.financeEmail,
    privacy: process.env.PRIVACY_EMAIL || officialContacts.privacyEmail,
  },
};

const legacyPublicEmailDomains = new Set(['gmail.com', 'me.com', 'hotmail.com', 'outlook.com', 'mayrabalboni.com.br']);

export const publicContactEmail = (value?: string | null, fallback = officialContacts.generalEmail) => {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!email) return fallback;
  const domain = email.split('@')[1] || '';
  if (legacyPublicEmailDomains.has(domain)) return fallback;
  return email;
};
