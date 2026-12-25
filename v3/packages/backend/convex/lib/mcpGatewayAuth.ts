export async function verifyBearerToken(authorization: string | null, expected: string): Promise<boolean> {
  const match = /^Bearer ([^\s,]+)$/i.exec(authorization ?? "");
  if (!match) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", crypto.getRandomValues(new Uint8Array(32)),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  const expectedDigest = await crypto.subtle.sign("HMAC", key, encoder.encode(expected));
  return crypto.subtle.verify("HMAC", key, expectedDigest, encoder.encode(match[1]));
}
