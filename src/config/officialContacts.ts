const temporaryEmail = "mayra_balboni@icloud.com";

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

const legacyPublicEmailDomains = new Set(["gmail.com", "me.com", "hotmail.com", "outlook.com", "mayrabalboni.com.br"]);

export const publicContactEmail = (value?: string | null, fallback = officialContacts.generalEmail) => {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!email) return fallback;
  const domain = email.split("@")[1] || "";
  if (legacyPublicEmailDomains.has(domain)) return fallback;
  return email;
};
