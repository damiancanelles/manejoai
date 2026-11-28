import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { verifySvixSignature } from './webhook-signature';
import { InboundMailService, ResendWebhookEvent } from './inbound-mail.service';

@Controller('inbound-mail')
export class InboundMailController {
  constructor(
    private config: ConfigService,
    private inboundMail: InboundMailService,
  ) {}

  // No JwtAuthGuard - Resend's servers call this, not a logged-in user.
  // Verified instead by the Svix signature headers against req.rawBody (the
  // exact original bytes; main.ts turns rawBody on for the Stripe webhook
  // already). Point Resend's `email.received` webhook at
  // https://<api host>/api/inbound-mail/resend.
  @Post('resend')
  @HttpCode(200)
  async resend(
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('svix-id') id?: string,
    @Headers('svix-timestamp') timestamp?: string,
    @Headers('svix-signature') signature?: string,
  ) {
    const secret = this.config.get<string>('RESEND_INBOUND_WEBHOOK_SECRET');
    // 503 (not 401) so it raises an alert and Resend keeps retrying until
    // the env var is set - nothing is lost while it's missing.
    if (!secret) throw new ServiceUnavailableException('Inbound mail is not configured.');
    if (!req.rawBody) throw new BadRequestException('Missing raw body.');
    if (!verifySvixSignature(req.rawBody, { id, timestamp, signature }, secret)) {
      throw new UnauthorizedException('Invalid webhook signature.');
    }

    // Parse the bytes that were actually signed, not a separately parsed copy.
    let event: ResendWebhookEvent;
    try {
      event = JSON.parse(req.rawBody.toString('utf8'));
    } catch {
      throw new BadRequestException('Invalid JSON.');
    }

    const result = await this.inboundMail.handleEvent(event);
    return { received: true, result };
  }
}
