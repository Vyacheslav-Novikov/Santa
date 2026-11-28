const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function makeCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte & 31]).join('').match(/.{5}/g).join('-');
}

export function normalizeCode(input) {
  const code = typeof input === 'string' ? input.toUpperCase().replace(/[\s-]+/gu, '') : '';
  return code.length === 20 && Array.from(code).every((letter) => CODE_ALPHABET.includes(letter))
    ? code
    : null;
}

export async function hashSecret(secret) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
