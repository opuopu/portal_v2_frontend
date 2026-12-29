import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, validatePhoneNumberLength, type CountryCode } from 'libphonenumber-js/max';

// ADR 0140 §4: live checks in the browser. The server runs the same rules again and owns the result.

export type PhoneValue = { country: CountryCode; number: string };

export const DEFAULT_COUNTRY: CountryCode = 'BD';
const OK_TYPES = ['MOBILE', 'FIXED_LINE_OR_MOBILE', 'FIXED_LINE'];

const names = new Intl.DisplayNames(['en'], { type: 'region' });
export const countryName = (c: string): string => names.of(c) ?? c;
export const flagOf = (c: string): string => String.fromCodePoint(...[...c].map((ch) => 0x1f1a5 + ch.charCodeAt(0)));
export const dialCode = (c: CountryCode): string => `+${getCountryCallingCode(c)}`;
export const COUNTRIES = getCountries()
  .map((code) => ({ code, name: countryName(code), dial: dialCode(code) }))
  .sort((a, b) => a.name.localeCompare(b.name));

const international = (raw: string): string | null => {
  const t = raw.trim();
  if (t.startsWith('+')) return t;
  return t.startsWith('00') ? `+${t.slice(2)}` : null;
};

/** A number typed or pasted with + or 00 picks its own country. Null when there is nothing to move. */
export function splitInternational(raw: string): PhoneValue | null {
  const full = international(raw);
  if (!full) return null;
  const parsed = parsePhoneNumberFromString(full);
  return parsed?.country ? { country: parsed.country, number: parsed.nationalNumber } : null;
}

/** The inline message for what is typed, or '' when it is empty or good. */
export function phoneError({ country, number }: PhoneValue): string {
  if (!number.trim()) return '';
  const full = international(number);
  const parsed = full ? parsePhoneNumberFromString(full) : parsePhoneNumberFromString(number, country);
  if (full && !parsed?.country) return parsed?.isValid() ? '' : 'Add the country code';
  const type = parsed?.getType();
  if (parsed?.isValid() && (!type || OK_TYPES.includes(type))) return '';
  return `This is not a valid number for ${countryName(parsed?.country ?? country)}`;
}

export const tooLong = ({ country, number }: PhoneValue): boolean => !international(number) && validatePhoneNumberLength(number, country) === 'TOO_LONG';

/** A stored E.164 number back into the two inputs. */
export function fromE164(e164: string | null, fallback?: string | null): PhoneValue {
  const parsed = e164 ? parsePhoneNumberFromString(e164) : undefined;
  return { country: parsed?.country ?? (fallback as CountryCode | undefined) ?? DEFAULT_COUNTRY, number: parsed?.nationalNumber ?? e164 ?? '' };
}
