export const CODE_LENGTH = 6;
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function randomToken(length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length));
    return Array.from(bytes, byte => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
}
