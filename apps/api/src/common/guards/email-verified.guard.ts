import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Hard-locks business-data routes until the logged-in user has clicked the
 * verification link sent to their email at sign-up (see
 * AuthService.register/verifyEmail). Apply alongside JwtAuthGuard
 * (@UseGuards(JwtAuthGuard, EmailVerifiedGuard, ...)), which runs first and
 * populates request.user.
 *
 * SUPERADMIN is exempt, same as SubscriptionGuard. The body carries a `code`
 * (not just a message) so the frontend can reliably redirect to the
 * "verify your email" screen on ANY API call, the same way it does for a 402
 * - see api/client.ts.
 */
@Injectable()
export class EmailVerifiedGuard implements CanActivate {
  constructor(private prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (user?.role === 'SUPERADMIN') return true;

    const record = await this.prisma.user.findUnique({
      where: { id: user.userId },
      select: { emailVerifiedAt: true },
    });

    if (record?.emailVerifiedAt) return true;

    throw new HttpException(
      { message: 'Please verify your email before continuing.', code: 'EMAIL_NOT_VERIFIED', statusCode: HttpStatus.FORBIDDEN },
      HttpStatus.FORBIDDEN,
    );
  }
}
