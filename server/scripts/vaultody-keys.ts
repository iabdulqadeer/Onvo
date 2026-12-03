/**
 * Vaultody request-signing keys, run on the API server:
 *
 *   npm run vaultody:keys -- generate [--out private.pem] [--algorithm ed25519|p-256]
 *   npm run vaultody:keys -- prove <apiKeyId> <challenge> [--key private.pem]
 *   npm run vaultody:keys -- check
 *
 * The private key never leaves this machine: only the public key goes to Vaultody.
 */
import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadSigningKey, parseSigningKey, proveChallenge } from '../src/integrations/vaultody/keypair.ts';

const [cmd, ...rest] = process.argv.slice(2);
const flag = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest.splice(i, 2)[1] : undefined;
};
const fail = (msg: string): never => {
  console.error(msg);
  process.exit(2);
};

function keyFrom(path?: string) {
  if (path) return loadSigningKey({ VAULTODY_SIGNING_KEY_FILE: resolve(path) })!;
  const k = loadSigningKey(process.env);
  if (!k) fail('No key: pass --key private.pem, or set VAULTODY_SIGNING_KEY_FILE.');
  return k!;
}

async function main() {
  switch (cmd) {
    case 'generate': {
      const out = resolve(flag('out') ?? 'private.pem');
      const algorithm = flag('algorithm') ?? 'ed25519';
      if (existsSync(out)) fail(`${out} already exists. Pick another --out; never overwrite a key that may be registered.`);
      const pair = algorithm === 'ed25519' ? generateKeyPairSync('ed25519') : algorithm === 'p-256' ? generateKeyPairSync('ec', { namedCurve: 'prime256v1' }) : fail('--algorithm is ed25519 or p-256');
      const pem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
      writeFileSync(out, pem, { mode: 0o600, flag: 'wx' });
      const key = parseSigningKey(pem);
      console.log(`Private key written to ${out} (readable by this user only). Keep it on this server; never send it anywhere.\n`);
      console.log(`1. Add to the API server's environment, then restart it:\n\n   VAULTODY_SIGNING_KEY_FILE=${out}\n`);
      console.log(`2. Paste this public key in the Vaultody Dashboard (Developers → API Keys → your key → Request signing → Set up signing):\n`);
      console.log(createPublicKey(key.privateKey).export({ type: 'spki', format: 'pem' }).toString());
      console.log(`   The Dashboard must show this fingerprint:\n\n   ${key.fingerprint}\n`);
      console.log('3. Answer its challenge with:  npm run vaultody:keys -- prove <apiKeyId> <challenge>');
      return;
    }
    case 'prove': {
      const key = keyFrom(flag('key'));
      const [apiKeyId, challenge] = rest;
      if (!apiKeyId || !challenge) fail('Usage: npm run vaultody:keys -- prove <apiKeyId> <challenge> [--key private.pem]');
      const sig = proveChallenge(key, apiKeyId!, challenge!.trim());
      console.error(`Signed with ${key.algorithm} key ${key.fingerprint}. Paste this line in the Dashboard (valid 10 minutes):\n`);
      console.log(sig);
      return;
    }
    case 'check': {
      const { config } = await import('../src/config.ts');
      const { VaultodyClient } = await import('../src/integrations/vaultody/client.ts');
      const { VaultodyProvider } = await import('../src/integrations/vaultody/provider.ts');
      if (!config.vaultodyConfigured) fail('Set VAULTODY_API_KEY, VAULTODY_API_SECRET and VAULTODY_PASSPHRASE first.');
      const client = new VaultodyClient({
        apiKey: config.VAULTODY_API_KEY,
        apiSecret: config.VAULTODY_API_SECRET,
        passphrase: config.VAULTODY_PASSPHRASE,
        baseUrl: config.VAULTODY_BASE_URL,
        signingKey: config.vaultodySigningKey,
      });
      const s = await new VaultodyProvider(client).signingStatus();
      console.log(`Server key: ${s.fingerprint ?? 'none'}`);
      for (const k of s.registered) console.log(`Registered: ${k.fingerprint} ${k.algorithm} ${k.status}${k.fingerprint === s.fingerprint ? ' (this server)' : ''}`);
      if (s.ok && s.fingerprint) {
        // A key-pair-signed call proves the whole chain works.
        try {
          const v = await client.listVaults('test');
          console.log(`Signed request accepted (${v.items.length} test Vault${v.items.length === 1 ? '' : 's'} visible).`);
        } catch (err) {
          console.log(`Signed request refused: ${(err as Error).message}`);
          process.exit(1);
        }
      }
      console.log(s.message);
      process.exit(s.ok ? 0 : 1);
    }
    default:
      fail('Usage: npm run vaultody:keys -- generate | prove <apiKeyId> <challenge> | check');
  }
}

main().catch((err) => fail((err as Error).message));
