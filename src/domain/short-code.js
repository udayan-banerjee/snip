import { randomInt } from 'node:crypto';
import { isReserved } from './reserved.js';
import { ALIAS_MAX, ALIAS_MIN, ALIAS_PATTERN } from './alias.js';

export const CODE_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
export const CODE_LENGTH = 7;

export function generateShortCode() {
  while (true) {
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i++) 
        code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    if (!isReserved(code)) return code;
  }
}

// export function isValidShortCodeFormat(value) {
//     const pattern = /^[0-9A-Za-z]{7}$/;
//     if (pattern.test(value)) return true;
//     else return false;
// }

export function isPossibleShortCode(value) {
  if (/^[0-9A-Za-z]{7}$/.test(value)) return true;
  return value.length >= ALIAS_MIN && value.length <= ALIAS_MAX && ALIAS_PATTERN.test(value);
}
