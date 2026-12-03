/**
 * Vaultody request signing with a key pair (required on every API key from
 * 1 January 2027). Each request carries a second signature, made with a
 * private key only this server holds, over the same fields as HMAC v2.
 *
 * Docs: https://developers.vaultody.com/get-started/request-signing
 */
import { createHash, createPrivateKey, createPublicKey, sign, type KeyObject } from 'node:crypto';
import { readFileSync } from 'node:fs';

export type KeypairAlgorithm = 'ed25519' | 'p-256';

export interface SigningKey {
  privateKey: KeyObject;
  algorithm: KeypairAlgorithm;
  /** `SHA256:` + Base64 (no padding) of the SHA-256 of the public key in DER (SPKI) form. */
  fingerprint: string;
}

/** Reads an Ed25519 or ECDSA P-256 private key in PEM form. Throws a readable error otherwise. */
export function parseSigningKey(pem: string): SigningKey {
  // Environment variables often carry the PEM on one line with literal "\n".
  const text = pem.includes('\\n') ? pem.replace(/\\n/g, '\n') : pem;
  if (/BEGIN PUBLIC KEY/.test(text)) throw new Error('The Vaultody signing key must be the PRIVATE key (private.pem). Only the public key goes to Vaultody.');
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey(text);
  } catch {
    throw new Error('The Vaultody signing key is not a readable PEM private key.');
  }
  let algorithm: KeypairAlgorithm;
  if (privateKey.asymmetricKeyType === 'ed25519') algorithm = 'ed25519';
  else if (privateKey.asymmetricKeyType === 'ec' && privateKey.asymmetricKeyDetails?.namedCurve === 'prime256v1') algorithm = 'p-256';
  else throw new Error('The Vaultody signing key must be Ed25519 or ECDSA P-256.');
  return { privateKey, algorithm, fingerprint: fingerprintOf(privateKey) };
}

/** The key from VAULTODY_SIGNING_KEY (PEM text) or VAULTODY_SIGNING_KEY_FILE (a path), or null when neither is set. */
export function loadSigningKey(env: { VAULTODY_SIGNING_KEY?: string; VAULTODY_SIGNING_KEY_FILE?: string }): SigningKey | null {
  if (env.VAULTODY_SIGNING_KEY) return parseSigningKey(env.VAULTODY_SIGNING_KEY);
  if (env.VAULTODY_SIGNING_KEY_FILE) {
    let pem: string;
    try {
      pem = readFileSync(env.VAULTODY_SIGNING_KEY_FILE, 'utf8');
    } catch {
      throw new Error(`Cannot read the Vaultody signing key file ${env.VAULTODY_SIGNING_KEY_FILE}.`);
    }
    return parseSigningKey(pem);
  }
  return null;
}

export function fingerprintOf(key: KeyObject) {
  // P-256 SPKI from Node is the uncompressed form, which is what Vaultody hashes.
  const der = createPublicKey(key).export({ type: 'spki', format: 'der' });
  return `SHA256:${createHash('sha256').update(der).digest('base64').replace(/=+$/, '')}`;
}

export interface KeypairFields {
  apiKey: string;
  timestamp: string;
  method: string;
  path: string;
  apiVersion: string;
  passphrase: string;
  nonce: string;
  query: string;
  body: string;
}

/** The ten-line string: the HMAC v2 fields under a header line and the API key. Nothing follows the body. */
export function keypairMessage(f: KeypairFields) {
  return ['vaultody-request-keypair-v1', f.apiKey, f.timestamp, f.method.toUpperCase(), f.path, f.apiVersion, f.passphrase, f.nonce, f.query, f.body].join('\n');
}

/** Base64 signature: Ed25519 over the string itself, P-256 with SHA-256 in DER form (Node's default). */
export function keypairSign(key: SigningKey, message: string) {
  return sign(key.algorithm === 'ed25519' ? null : 'sha256', Buffer.from(message, 'utf8'), key.privateKey).toString('base64');
}

/**
 * The Dashboard's proof of possession (Request signing → step 3): the four-line
 * string, signed like a request, Base64 on one line.
 */
export function challengeMessage(apiKeyId: string, fingerprint: string, challenge: string) {
  return ['vaultody-keypair-challenge-v1', apiKeyId, fingerprint, challenge].join('\n');
}

export function proveChallenge(key: SigningKey, apiKeyId: string, challenge: string) {
  if (!/^vk-chal-[0-9a-f]{64}$/.test(challenge)) throw new Error('The challenge is "vk-chal-" followed by 64 hex characters, as the Dashboard shows it.');
  if (!apiKeyId.trim()) throw new Error('Give the API key ID the Dashboard shows next to the challenge.');
  return keypairSign(key, challengeMessage(apiKeyId.trim(), key.fingerprint, challenge));
}

/** The date from which Vaultody refuses API keys without a signing key. */
export const KEYPAIR_REQUIRED_FROM = new Date('2027-01-01T00:00:00Z');
