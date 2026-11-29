import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { AccountTokenType, StaffRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { issueAccountToken } from '../auth/account-token.util';
import { CreateCrewUserDto, RequestAccountChangeDto } from './dto';

const CHANGE_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour, same as password reset
const CHANGE_REQUEST_COOLDOWN_MS = 60 * 1000;

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

@Injectable()
export class UsersService {
  constructor(
    private prisma: PrismaService,
    private mail: MailService,
    private config: ConfigService,
  ) {}

  findByEmail(email: string) {
    return this.prisma.user.findUnique({ where: { email }, include: { business: true } });
  }

  findById(id: string) {
    return this.prisma.user.findUnique({ where: { id } });
  }

  async getMe(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      phone: user.phone,
      role: user.role,
      emailVerifiedAt: user.emailVerifiedAt,
    };
  }

  async createCrewUser(businessId: string, dto: CreateCrewUserDto) {
    const existing = await this.findByEmail(dto.email);
    if (existing) throw new BadRequestException('An account with this email already exists.');

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const user = await this.prisma.user.create({
      // Crew accounts are vouched for by the admin creating them, never go
      // through sign-up themselves, and have no verification UI in the crew
      // app - so they're created already verified, same reasoning as the
      // pre-existing-accounts backfill in the email-verification migration.
      data: { businessId, email: dto.email, name: dto.name, passwordHash, role: StaffRole.CREW, emailVerifiedAt: new Date() },
    });
    return { id: user.id, name: user.name, email: user.email, active: user.active, createdAt: user.createdAt };
  }

  listCrew(businessId: string) {
    return this.prisma.user.findMany({
      where: { businessId, role: StaffRole.CREW },
      select: { id: true, name: true, email: true, active: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findCrewUser(id: string, businessId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, name: true, email: true, active: true, createdAt: true, businessId: true, role: true },
    });
    if (!user || user.businessId !== businessId || user.role !== StaffRole.CREW) {
      throw new NotFoundException('Crew member not found');
    }
    const { businessId: _b, role: _r, ...rest } = user;
    return rest;
  }

  async deactivateCrewUser(id: string, businessId: string) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user || user.businessId !== businessId || user.role !== StaffRole.CREW) {
      throw new NotFoundException('Crew member not found');
    }
    await this.prisma.user.update({ where: { id }, data: { active: false } });
    return { ok: true };
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const currentOk = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!currentOk) throw new BadRequestException('Current password is incorrect');

    if (newPassword === currentPassword) {
      throw new BadRequestException('New password must be different from the current password');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.prisma.user.update({ where: { id: userId }, data: { passwordHash } });
    return { ok: true };
  }

  /**
   * Starts an email/phone/password change - never applies it directly.
   * Verifies currentPassword first (proves it's really the account holder
   * at the keyboard), then emails a confirmation link to the CURRENT email
   * on file (proves access to the inbox too) - see
   * AuthService.confirmAccountAction for what happens when it's clicked.
   */
  async requestAccountChange(userId: string, dto: RequestAccountChangeDto): Promise<{ ok: true }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const currentOk = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!currentOk) throw new BadRequestException('Current password is incorrect');

    let newValue: string;
    let tokenType: AccountTokenType;
    let changeLabel: { en: string; es: string };

    if (dto.type === 'email') {
      if (!dto.newValue) throw new BadRequestException('newValue is required to change email.');
      if (dto.newValue === user.email) throw new BadRequestException('That is already your email.');
      const existing = await this.findByEmail(dto.newValue);
      if (existing) throw new BadRequestException('That email is already in use.');
      newValue = dto.newValue;
      tokenType = AccountTokenType.EMAIL_CHANGE;
      changeLabel = { en: `change your email to ${dto.newValue}`, es: `cambiar tu correo a ${dto.newValue}` };
    } else if (dto.type === 'phone') {
      if (!dto.newValue) throw new BadRequestException('newValue is required to change phone.');
      newValue = dto.newValue;
      tokenType = AccountTokenType.PHONE_CHANGE;
      changeLabel = {
        en: `change your phone number to ${dto.newValue}`,
        es: `cambiar tu número de teléfono a ${dto.newValue}`,
      };
    } else {
      if (!dto.newPassword) throw new BadRequestException('newPassword is required to change password.');
      if (dto.newPassword === dto.currentPassword) {
        throw new BadRequestException('New password must be different from the current password');
      }
      newValue = await bcrypt.hash(dto.newPassword, 10);
      tokenType = AccountTokenType.PASSWORD_CHANGE;
      changeLabel = { en: 'change your password', es: 'cambiar tu contraseña' };
    }

    const token = await issueAccountToken(this.prisma, userId, tokenType, {
      newValue,
      ttlMs: CHANGE_TOKEN_TTL_MS,
      cooldownMs: CHANGE_REQUEST_COOLDOWN_MS,
    });
    if (!token) return { ok: true }; // within cooldown - no-op, same shape as the password-reset flow

    const frontendUrl = (this.config.get<string>('FRONTEND_URL') || 'http://localhost:5173').replace(/\/$/, '');
    const link = `${frontendUrl}/confirm-account?token=${token}`;
    const es = dto.lang === 'es';
    const subject = es ? 'Confirma un cambio en tu cuenta de manejoai' : 'Confirm a change to your manejoai account';
    const html = es
      ? `<p>Hola ${escapeHtml(user.name)},</p>
<p>Recibimos una solicitud para ${changeLabel.es} en tu cuenta de manejoai.</p>
<p><a href="${link}">Confirmar el cambio</a></p>
<p>El enlace funciona una sola vez y vence en 1 hora. Si no lo pediste tú, ignora este correo; nada cambia hasta que hagas clic.</p>`
      : `<p>Hi ${escapeHtml(user.name)},</p>
<p>We got a request to ${changeLabel.en} on your manejoai account.</p>
<p><a href="${link}">Confirm the change</a></p>
<p>The link works once and expires in 1 hour. If you didn't ask for this, ignore this email; nothing changes until you click it.</p>`;

    // System email (no business) - always goes to the CURRENT email on
    // file, never the new value being requested.
    await this.mail.send({ to: user.email, subject, html });
    return { ok: true };
  }

  // Registration only for now - nothing sends a push notification yet.
  // One token per user; logging into the mobile app on a second device
  // just overwrites it.
  async registerPushToken(userId: string, token: string) {
    await this.prisma.user.update({ where: { id: userId }, data: { expoPushToken: token } });
    return { ok: true };
  }
}
