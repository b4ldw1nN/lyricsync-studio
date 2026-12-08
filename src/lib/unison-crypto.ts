import { UnisonIdentity } from "@/types/lyrics";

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

  const keyId =
    typeof parsed.keyId === "string" && parsed.keyId.length > 0
      ? parsed.keyId
      : await computeKeyId(publicKey);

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

/**
 * Sign a Unison submission envelope with ECDSA P-256 SHA-256.
 */
export async function createUnisonSignedBody(
  identity: UnisonIdentity,
  originOverride?: string
): Promise<{
  payload: {
    origin: string;
    timestamp: number;
    nonce: string;
    keyId: string;
  };
  signature: string;
  publicKey: JsonWebKey;
}> {
  const keyId = identity.keyId || (await computeKeyId(identity.publicKey));
  const origin =
    originOverride ||
    identity.origin ||
    (typeof window !== "undefined"
      ? window.location.origin
      : "https://unison.betterlyrics.org");

  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const nonce = Array.from(nonceBytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const payload = {
    origin,
    timestamp: Date.now(),
    nonce,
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

  const signature = btoa(
    String.fromCharCode(...new Uint8Array(sigBuffer))
  );

  return {
    payload,
    signature,
    publicKey: identity.publicKey,
  };
}
