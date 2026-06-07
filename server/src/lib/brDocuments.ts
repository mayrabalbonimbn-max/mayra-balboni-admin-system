export const digitsOnly = (value: unknown, maxLength = 80) => {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).replace(/\D/g, '').slice(0, maxLength);
};

export const sanitizePdfText = (value: unknown) => {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return Array.from(String(value))
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      const isControl = (code >= 0 && code <= 8) || code === 11 || code === 12 || (code >= 14 && code <= 31) || (code >= 127 && code <= 159);
      const isDirectionalOrInvisible = (code >= 0x200b && code <= 0x200f) || (code >= 0x202a && code <= 0x202e) || (code >= 0x2060 && code <= 0x206f);
      const isNonCharacter = code === 0xfffe || code === 0xffff;
      return !isControl && !isDirectionalOrInvisible && !isNonCharacter;
    })
    .join('')
    .trim();
};

export const normalizeCpf = (value: unknown) => digitsOnly(value, 11);

export const normalizePhone = (value: unknown) => digitsOnly(value, 11);

export const normalizeCep = (value: unknown) => digitsOnly(value, 8);

export const formatCpf = (value: unknown) => {
  const digits = normalizeCpf(value);
  if (digits.length !== 11) return typeof value === 'string' ? value.trim() : '';
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
};

export const formatRg = (value: unknown) => {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const raw = String(value).replace(/[^0-9xX]/g, '').toUpperCase().slice(0, 9);
  if (raw.length !== 9) return String(value).trim();
  return `${raw.slice(0, 2)}.${raw.slice(2, 5)}.${raw.slice(5, 8)}-${raw.slice(8)}`;
};

export const formatPhone = (value: unknown) => {
  const digits = normalizePhone(value);
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return typeof value === 'string' ? value.trim() : '';
};

export const formatCep = (value: unknown) => {
  const digits = normalizeCep(value);
  if (digits.length !== 8) return typeof value === 'string' ? sanitizePdfText(value) : '';
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
};
