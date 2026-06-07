export const onlyDigits = (value: string) => value.replace(/\D/g, "");

export const formatCpf = (value: string) => {
  const digits = onlyDigits(value).slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
};

export const formatRg = (value: string) => {
  const raw = value.replace(/[^0-9xX]/g, "").toUpperCase().slice(0, 9);
  if (raw.length <= 2) return raw;
  if (raw.length <= 5) return `${raw.slice(0, 2)}.${raw.slice(2)}`;
  if (raw.length <= 8) return `${raw.slice(0, 2)}.${raw.slice(2, 5)}.${raw.slice(5)}`;
  return `${raw.slice(0, 2)}.${raw.slice(2, 5)}.${raw.slice(5, 8)}-${raw.slice(8)}`;
};

export const formatPhone = (value: string) => {
  const digits = onlyDigits(value).slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
};

export const formatBrazilianDocumentValue = (key: string, value: unknown) => {
  if (typeof value !== "string") return value;
  const normalizedKey = key.toLowerCase();
  if (normalizedKey.includes("cpf")) return formatCpf(value);
  if (normalizedKey === "rg" || normalizedKey.includes("rg")) return formatRg(value);
  if (normalizedKey.includes("phone") || normalizedKey.includes("whatsapp") || normalizedKey.includes("telefone")) {
    return formatPhone(value);
  }
  return value;
};
