import { createHash, randomBytes } from 'crypto';
import { AccountTokenType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export function hashAccountToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Creates a new AccountToken for confirming a sign-up email or a logged-in
 * user's email/phone/password change (see AccountToken in schema.prisma) -
 * shared by AuthService (issues EMAIL_VERIFY, consumes every type) and
 * UsersService (issues the three *_CHANGE types). Retires any earlier
 * unused token of the SAME type for that user first, same "only the newest
 * works" rule as PasswordResetToken.
 *
 * Returns null (creating nothing) if a token of this type was already
 * issued within `cooldownMs` - callers should just no-op in that case,
 * same anti-spam shape as AuthService.requestPasswordReset.
 */
export async function issueAccountToken(
  prisma: PrismaService,
  userId: string,
  type: AccountTokenType,
  options: { newValue?: string; ttlMs: number; cooldownMs: number },
): Promise<string | null> {
  const recent = await prisma.accountToken.findFirst({
    where: { userId, type, createdAt: { gt: new Date(Date.now() - options.cooldownMs) } },
  });
  if (recent) return null;

  const token = randomBytes(32).toString('hex');
  const now = new Date();
  await prisma.$transaction([
    prisma.accountToken.updateMany({
      where: { userId, type, usedAt: null },
      data: { usedAt: now },
    }),
    prisma.accountToken.create({
      data: {
        userId,
        type,
        newValue: options.newValue,
        tokenHash: hashAccountToken(token),
        expiresAt: new Date(now.getTime() + options.ttlMs),
      },
    }),
  ]);
  return token;
}
