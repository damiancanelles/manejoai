import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** The parts of Resend's `email.received` webhook this service reads. */
export interface ResendWebhookEvent {
  type?: string;
  created_at?: string;
  data?: {
    email_id?: string;
    from?: string;
    to?: string[];
    cc?: string[];
    received_for?: string[];
    subject?: string;
  };
}

/** GET /emails/receiving/{id} (https://resend.com/docs/api-reference/emails/retrieve-received-email) */
interface ReceivedEmail {
  id: string;
  from: string;
  to?: string[];
  cc?: string[];
  reply_to?: string[];
  subject?: string;
  html?: string | null;
  text?: string | null;
  created_at?: string;
  headers?: Record<string, string>;
}

/** GET /emails/receiving/{id}/attachments */
interface ReceivedAttachment {
  id: string;
  filename?: string;
  size?: number;
  content_type?: string;
  content_disposition?: string | null;
  content_id?: string | null;
  download_url: string;
}

export type InboundResult = 'forwarded' | 'duplicate' | 'ignored' | 'not-for-support' | 'loop' | 'logged';

const RESEND_API = 'https://api.resend.com';
const MARKER_HEADER = 'X-Manejoai-Forwarded';
// Resend's limit is 40MB of base64-encoded attachments per email; stay under it.
const MAX_ATTACHMENT_BASE64_BYTES = 38 * 1024 * 1024;
const RECENT_TTL_MS = 24 * 60 * 60 * 1000;

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** "Jane <JANE@x.com>" -> "jane@x.com" */
export function bareAddress(value: string): string {
  const m = value.match(/<([^>]+)>/);
  return (m ? m[1] : value).trim().toLowerCase();
}

/**
 * Forwards mail that Resend receives for the support address(es) to a real
 * inbox (SUPPORT_FORWARD_TO), so support@manejoai.cloud doesn't need a
 * mailbox of its own.
 *
 * Resend's webhook carries metadata only, so the body and attachments are
 * fetched from Resend's Received emails API, then sent again through
 * Resend from the support address with Reply-To set to the customer -
 * replying from Gmail goes straight to them.
 *
 * Safe on retries: Resend re-delivers a webhook until it gets a 2xx. The
 * send uses an Idempotency-Key derived from the received email's id
 * (Resend keeps it 24h, across dyno restarts), and ids already forwarded
 * by this dyno are skipped before any API call. No database involved.
 *
 * Never logs message bodies, subjects or attachment names - only ids and
 * counts.
 */
@Injectable()
export class InboundMailService {
  private logger = new Logger(InboundMailService.name);
  private recentlyForwarded = new Map<string, number>();
  private inFlight = new Map<string, Promise<InboundResult>>();

  constructor(private config: ConfigService) {}

  private inboundAddresses(): string[] {
    return (this.config.get<string>('SUPPORT_INBOUND_ADDRESSES') || 'support@manejoai.cloud')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }

  async handleEvent(event: ResendWebhookEvent): Promise<InboundResult> {
    if (event?.type !== 'email.received') return 'ignored';
    const emailId = event.data?.email_id;
    if (!emailId) return 'ignored';

    const inbound = this.inboundAddresses();
    const recipients = [...(event.data?.to ?? []), ...(event.data?.cc ?? []), ...(event.data?.received_for ?? [])].map(
      bareAddress,
    );
    if (!recipients.some((r) => inbound.includes(r))) {
      this.logger.log(`Inbound email ${emailId} is not for a support address - skipped`);
      return 'not-for-support';
    }

    this.pruneRecent();
    if (this.recentlyForwarded.has(emailId)) return 'duplicate';
    // Two deliveries of the same event at once share one forward.
    const running = this.inFlight.get(emailId);
    if (running) return running;

    const work = this.forward(emailId, inbound).finally(() => this.inFlight.delete(emailId));
    this.inFlight.set(emailId, work);
    const result = await work;
    if (result === 'forwarded' || result === 'loop' || result === 'logged') {
      this.recentlyForwarded.set(emailId, Date.now());
    }
    return result;
  }

  private pruneRecent() {
    const now = Date.now();
    for (const [id, at] of this.recentlyForwarded) {
      if (now - at > RECENT_TTL_MS) this.recentlyForwarded.delete(id);
    }
  }

  private apiKey(): string {
    const key = this.config.get<string>('RESEND_API_KEY');
    if (!key) throw new Error('RESEND_API_KEY is not set - cannot read inbound email');
    return key;
  }

  private async resendGet<T>(path: string): Promise<T> {
    const res = await fetch(`${RESEND_API}${path}`, { headers: { Authorization: `Bearer ${this.apiKey()}` } });
    if (!res.ok) {
      throw new Error(`Resend GET ${path.split('?')[0]} failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
    }
    return (await res.json()) as T;
  }

  private async forward(emailId: string, inbound: string[]): Promise<InboundResult> {
    // cid: inline images come back as cid: references plus inline
    // attachments, which Gmail shows (it doesn't show data: URI images).
    const email = await this.resendGet<ReceivedEmail>(`/emails/receiving/${encodeURIComponent(emailId)}?html_format=cid`);

    const headers = Object.fromEntries(Object.entries(email.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    if (headers[MARKER_HEADER.toLowerCase()] || inbound.includes(bareAddress(email.from ?? ''))) {
      // Our own forward, or the support address writing to itself - never
      // forward it again.
      this.logger.warn(`Inbound email ${emailId} looks like a forwarding loop - skipped`);
      return 'loop';
    }

    const forwardTo = (this.config.get<string>('SUPPORT_FORWARD_TO') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!forwardTo.length) throw new Error('SUPPORT_FORWARD_TO is not set - cannot forward support email');

    const { attachments, skipped } = await this.loadAttachments(emailId);

    const from =
      this.config.get<string>('SUPPORT_FORWARD_FROM') || `manejoai support <${inbound[0] ?? 'support@manejoai.cloud'}>`;
    const originalFrom = headers['from'] || email.from;
    // Bare addresses: always accepted by Resend, and Gmail replies to them.
    const replyTo = (email.reply_to?.length ? email.reply_to : [originalFrom]).map(bareAddress).filter(Boolean);
    const subject = email.subject?.trim() || '(no subject)';

    const summary: [string, string][] = [
      ['From', originalFrom],
      ['To', (email.to ?? []).join(', ')],
      ...(email.cc?.length ? ([['Cc', email.cc.join(', ')]] as [string, string][]) : []),
      ['Date', headers['date'] || email.created_at || ''],
    ].filter(([, v]) => v) as [string, string][];
    if (skipped.length) summary.push(['Not attached (too large)', skipped.join(', ')]);

    const summaryHtml =
      `<div style="font-family:Arial,sans-serif;font-size:12px;color:#555;border-left:3px solid #ccc;padding:6px 10px;margin:0 0 16px">` +
      `<div style="margin-bottom:4px"><b>Forwarded from ${escapeHtml(inbound.join(', '))}.</b> Reply to answer the sender.</div>` +
      summary.map(([k, v]) => `<div><b>${escapeHtml(k)}:</b> ${escapeHtml(v)}</div>`).join('') +
      `</div>`;
    const bodyHtml = email.html
      ? email.html
      : `<pre style="font-family:inherit;white-space:pre-wrap">${escapeHtml(email.text ?? '')}</pre>`;
    const summaryText =
      `Forwarded from ${inbound.join(', ')}. Reply to answer the sender.\n` +
      summary.map(([k, v]) => `${k}: ${v}`).join('\n') +
      '\n\n';

    if (this.config.get<string>('MAIL_DRIVER', 'console') !== 'resend') {
      // Same convention as MailService: console driver never sends. Metadata only.
      this.logger.log(
        `[console-mail] Support forward ${emailId} -> ${forwardTo.join(', ')} | ${attachments.length} attachment(s), ${skipped.length} skipped`,
      );
      return 'logged';
    }

    const res = await fetch(`${RESEND_API}/emails`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey()}`,
        'Content-Type': 'application/json',
        // A retried webhook can't produce a second copy (Resend keeps keys 24h).
        'Idempotency-Key': `support-forward/${emailId}`,
      },
      body: JSON.stringify({
        from,
        to: forwardTo,
        subject,
        reply_to: replyTo,
        html: summaryHtml + bodyHtml,
        text: summaryText + (email.text ?? ''),
        headers: { [MARKER_HEADER]: emailId },
        attachments,
      }),
    });

    if (res.status === 409) {
      // Same idempotency key already used - this email was forwarded before.
      this.logger.log(`Support forward ${emailId} was already sent (idempotency key reused)`);
      return 'forwarded';
    }
    if (!res.ok) {
      // Thrown -> 500 -> alert (AllExceptionsFilter), and Resend retries the webhook.
      throw new Error(`Support forward ${emailId} failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
    }
    this.logger.log(
      `Forwarded support email ${emailId} with ${attachments.length} attachment(s)${skipped.length ? `, ${skipped.length} too large` : ''}`,
    );
    return 'forwarded';
  }

  private async loadAttachments(emailId: string) {
    const list = await this.resendGet<{ data?: ReceivedAttachment[] }>(
      `/emails/receiving/${encodeURIComponent(emailId)}/attachments`,
    );
    const attachments: { filename: string; content: string; content_type?: string; content_id?: string }[] = [];
    const skipped: string[] = [];
    let total = 0;

    for (const a of list.data ?? []) {
      const filename = a.filename || 'attachment';
      const estimated = Math.ceil(((a.size ?? 0) * 4) / 3);
      if (total + estimated > MAX_ATTACHMENT_BASE64_BYTES) {
        skipped.push(filename);
        continue;
      }
      const res = await fetch(a.download_url);
      if (!res.ok) throw new Error(`Could not download attachment ${a.id} of ${emailId} (${res.status})`);
      const content = Buffer.from(await res.arrayBuffer()).toString('base64');
      if (total + content.length > MAX_ATTACHMENT_BASE64_BYTES) {
        skipped.push(filename);
        continue;
      }
      total += content.length;
      attachments.push({
        filename,
        content,
        ...(a.content_type ? { content_type: a.content_type } : {}),
        // Inline images: the html references them as cid:<content_id>.
        ...(a.content_id ? { content_id: a.content_id.replace(/^<|>$/g, '') } : {}),
      });
    }
    return { attachments, skipped };
  }
}
