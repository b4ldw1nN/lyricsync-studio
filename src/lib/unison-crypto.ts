import type { UnisonIdentity } from "@/types/lyrics";

/**
 * Recursively sort object keys to produce canonical JSON for ECDSA verification.
 */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalize((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

/**
 * Compute SHA-256 hex digest of a normalized JWK public key to derive keyId.
 */
export async function computeKeyId(publicKey: JsonWebKey): Promise<string> {
  const normalized = canonicalJsonStringify({
    crv: publicKey.crv,
    kty: publicKey.kty,
    x: publicKey.x,
    y: publicKey.y,
  });
  const bytes = new TextEncoder().encode(normalized);
  const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Parse a user-provided Unison / Better Lyrics identity JSON string.
 */
export async function parseUnisonIdentityJson(raw: string): Promise<UnisonIdentity> {
  const parsed = JSON.parse(raw) as Record<string, unknown>;

  const publicKey = (parsed.publicKey ?? parsed.pub ?? parsed.jwkPublic) as
    | JsonWebKey
    | undefined;
  const privateKey = (parsed.privateKey ?? parsed.priv ?? parsed.jwkPrivate) as
    | JsonWebKey
    | undefined;

  if (!publicKey || !privateKey || !publicKey.kty || !privateKey.d) {
    throw new Error(
      "Invalid identity JSON. Expected publicKey and privateKey (ECDSA P-256 JWK)."
    );
  }

  const keyId = await computeKeyId(publicKey);

  return {
    keyId,
    publicKey,
    privateKey,
    origin:
      typeof parsed.origin === "string" && parsed.origin.length > 0
        ? parsed.origin
        : undefined,
  };
}

export interface UnisonSignedBody {
  payload: Record<string, unknown> & {
    timestamp: number;
    nonce: string;
    keyId: string;
  };
  signature: string;
  publicKey: JsonWebKey;
}

/**
 * Sign an action payload for Unison. The returned envelope *is* the request
 * body: the server verifies the signature and lifts the action fields out of
 * `payload` (see better-lyrics/unison `eitherAuth`).
 */
export async function createUnisonSignedBody(
  identity: UnisonIdentity,
  data: Record<string, unknown>
): Promise<UnisonSignedBody> {
  // Always derive the key id from the public key: the server recomputes it
  // and rejects a mismatch.
  const keyId = await computeKeyId(identity.publicKey);

  const payload = {
    ...data,
    timestamp: Date.now(),
    nonce: crypto.randomUUID(),
    keyId,
  };

  const cryptoKey = await crypto.subtle.importKey(
    "jwk",
    identity.privateKey,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );

  const encoded = new TextEncoder().encode(canonicalJsonStringify(payload));
  const sigBuffer = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    cryptoKey,
    encoded
  );

  return {
    payload,
    signature: btoa(String.fromCharCode(...new Uint8Array(sigBuffer))),
    publicKey: identity.publicKey,
  };
}
