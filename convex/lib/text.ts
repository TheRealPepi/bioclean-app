// Shared by the backend and the frontend (client combobox, forms).

/** Trimmed, with single spaces. */
export const cleanText = (text: string) => text.trim().replace(/\s+/g, " ");

/** In the order of their names, as Spanish sorts them. */
export const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "es");

/** How long what the office writes about a client can be (`clients.updateDetails`). */
export const MAX_CLIENT_ADDRESS = 200;
export const MAX_CLIENT_NOTES = 1000;

/** Display form of a client name: trimmed, single spaces, uppercase. */
export function cleanName(name: string): string {
  return cleanText(name).toUpperCase();
}

/** Comparison key: ignores accents, punctuation and spacing differences. */
export function normalizeKey(text: string): string {
  return cleanName(text)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanInvoice(invoice: string): string {
  return invoice.trim().replace(/\s+/g, "").toUpperCase();
}

export function cleanEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/**
 * WhatsApp number as digits with country code and no "+". A 10-digit number is
 * taken as one of the company's country ("987 123 4567" -> "529871234567" with
 * country code "52").
 */
export function cleanPhone(phone: string, countryCode: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length === 10 ? `${countryCode}${digits}` : digits;
}

export function isPhone(phone: string): boolean {
  return /^[1-9]\d{10,14}$/.test(phone);
}
