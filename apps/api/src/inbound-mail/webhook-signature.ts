import * as crypto from 'crypto';

/**
 * Resend signs its webhooks with Svix. Checked by hand (no `svix`
 * dependency), following https://docs.svix.com/receiving/verifying-payloads/how-manual:
 *  - signed content is `${svix-id}.${svix-timestamp}.${raw body}`
 *  - the key is the signing secret minus its `whsec_` prefix, base64-decoded
 *  - the signature is base64(HMAC-SHA256(key, signed content))
 *  - `svix-signature` holds one or more space-separated `v1,<sig>` entries;
 *    any match is enough
 *  - the timestamp must be close to now, so an old request can't be replayed
 */
export interface SvixHeaders {
  id?: string;
  timestamp?: string;
  signature?: string;
}

export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

export function verifySvixSignature(
  rawBody: Buffer,
  headers: SvixHeaders,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature || !secret) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > SIGNATURE_TOLERANCE_SECONDS) return false;

  const key = Buffer.from(secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret, 'base64');
  const expected = crypto
    .createHmac('sha256', key)
    .update(Buffer.concat([Buffer.from(`${id}.${timestamp}.`, 'utf8'), rawBody]))
    .digest();

  for (const entry of signature.split(' ')) {
    const [version, sig] = entry.split(',');
    if (version !== 'v1' || !sig) continue;
    const given = Buffer.from(sig, 'base64');
    if (given.length === expected.length && crypto.timingSafeEqual(given, expected)) return true;
  }
  return false;
}
