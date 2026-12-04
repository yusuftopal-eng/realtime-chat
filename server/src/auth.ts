import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

import { colorFor, nameSchema, type User } from '@chat/shared';

const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const b64 = (s: string) => Buffer.from(s).toString('base64url');

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

/** A guest session: no password, just a name bound to a random id and signed so it cannot be forged. */
export function createSession(rawName: string, secret: string, now = Date.now()): { token: string; user: User } {
  const name = nameSchema.parse(rawName);
  const id = randomUUID();
  const payload = b64(JSON.stringify({ id, name, iat: now }));
  return { token: `${payload}.${sign(payload, secret)}`, user: { id, name, color: colorFor(id) } };
}

export function verifySession(token: string | undefined, secret: string, now = Date.now()): User | null {
  if (!token) return null;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const { id, name, iat } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
      id: string;
      name: string;
      iat: number;
    };
    if (typeof id !== 'string' || typeof iat !== 'number' || now - iat > MAX_AGE_MS) return null;
    return { id, name: nameSchema.parse(name), color: colorFor(id) };
  } catch {
    return null;
  }
}
