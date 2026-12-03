const ITERATIONS = 100_000;
const encoder = new TextEncoder();

export function validClassroomPassword(password) {
    return typeof password === "string" && password.length >= 6 && password.length <= 64 && password.trim() !== "";
}

async function derivePassword(password, salt) {
    const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, key, 256);
    return new Uint8Array(bits);
}

export async function createPasswordVerifier(password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const digest = await derivePassword(password, salt);
    return { salt: Array.from(salt), digest: Array.from(digest) };
}

export async function verifyClassroomPassword(password, verifier) {
    const digest = await derivePassword(password, new Uint8Array(verifier.salt));
    let difference = 0;
    for (let i = 0; i < digest.length; i++) difference |= digest[i] ^ verifier.digest[i];
    return difference === 0;
}
