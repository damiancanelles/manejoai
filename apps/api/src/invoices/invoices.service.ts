import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Business, ContactRole, InvoiceStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { generateInvoicePdf } from './invoice-pdf';
import { searchTerms } from '../common/search';
import { calendarDateKey, calendarDateString, toCalendarDate } from '../common/calendar-date';
import { CreateInvoiceDto, InvoiceItemInputDto, UpdateInvoiceDto } from './dto';

// Once an invoice is settled, its items (and therefore its amount) are locked.
const LOCKED_STATUSES: InvoiceStatus[] = [InvoiceStatus.PAID, InvoiceStatus.CANCELED];

function lineTotal(item: { quantity: number; unitPriceCents: number }) {
  return item.quantity * item.unitPriceCents;
}

function money(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

@Injectable()
export class InvoicesService {
  constructor(
    private prisma: PrismaService,
    private mail: MailService,
  ) {}

  // Plain 5-digit numbers (no "INV-" prefix), independent per business -
  // continuing the imported Excel history's sequence (10001, 10002, ...
  // 10899, ...) for the original business, but starting a fresh business at
  // 10001 rather than wherever some other tenant's numbering left off
  // (invoiceNumber is now unique per business, not globally - see the
  // @@unique on Invoice). A handful of one-off imported invoices sit in a
  // 20000s band from a different historical batch - that's not the active
  // sequence, so it's excluded rather than continued.
  private async nextInvoiceNumber(businessId: string): Promise<string> {
    const result = await this.prisma.$queryRaw<{ max: number | null }[]>`
      SELECT MAX(CAST("invoiceNumber" AS INTEGER)) as max
      FROM "Invoice"
      WHERE "invoiceNumber" ~ '^1[0-9]{4}$' AND "businessId" = ${businessId}
    `;
    const max = result[0]?.max ?? 10000;
    return String(max + 1);
  }

  // A caller-supplied number backfills a historical invoice under its real
  // number instead of the live sequence; omitted (the normal case) falls
  // back to auto-numbering.
  private async resolveInvoiceNumber(requested: string | undefined, businessId: string): Promise<string> {
    const invoiceNumber = requested?.trim();
    if (!invoiceNumber) return this.nextInvoiceNumber(businessId);

    const existing = await this.prisma.invoice.findUnique({
      where: { businessId_invoiceNumber: { businessId, invoiceNumber } },
    });
    if (existing) {
      throw new BadRequestException(`Invoice number ${invoiceNumber} is already in use.`);
    }
    return invoiceNumber;
  }

  /** Recomputes and persists amountCents from this invoice's current items. */
  private async recomputeAmount(invoiceId: string) {
    const items = await this.prisma.invoiceItem.findMany({ where: { invoiceId } });
    const amountCents = items.reduce((sum, item) => sum + lineTotal(item), 0);
    await this.prisma.invoice.update({ where: { id: invoiceId }, data: { amountCents } });
    return amountCents;
  }

  /** Confirms accountId is one of this business's accounts before letting anything reference it. */
  private async assertOwnsAccount(accountId: string, businessId: string) {
    const account = await this.prisma.account.findUnique({ where: { id: accountId } });
    if (!account || account.businessId !== businessId) throw new NotFoundException('Account not found');
  }

  // A property/job belongs to one account each, checked here on top of
  // assertOwnsAccount - otherwise a caller could pass their own accountId
  // but someone else's propertyId/jobId and have it silently wired onto the
  // invoice (and disclosed to whoever it's later emailed to).
  private async assertPropertyBelongsToAccount(propertyId: string, accountId: string) {
    const property = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!property || property.accountId !== accountId) {
      throw new BadRequestException('That property does not belong to this invoice\'s account.');
    }
  }

  private async assertJobBelongsToAccount(jobId: string, accountId: string) {
    const job = await this.prisma.job.findUnique({ where: { id: jobId } });
    if (!job || job.accountId !== accountId) {
      throw new BadRequestException('That job does not belong to this invoice\'s account.');
    }
  }

  private async assertEditable(invoiceId: string, businessId: string) {
    const invoice = await this.prisma.invoice.findUnique({ where: { id: invoiceId }, include: { account: true } });
    if (!invoice || invoice.account.businessId !== businessId) throw new NotFoundException('Invoice not found');
    if (LOCKED_STATUSES.includes(invoice.status)) {
      throw new BadRequestException(`Can't change items on a ${invoice.status.toLowerCase()} invoice.`);
    }
    return invoice;
  }

  async create(dto: CreateInvoiceDto, createdById: string, businessId: string) {
    await this.assertOwnsAccount(dto.accountId, businessId);
    if (dto.propertyId) {
      await this.assertPropertyBelongsToAccount(dto.propertyId, dto.accountId);
    }
    if (dto.jobId) {
      await this.assertJobBelongsToAccount(dto.jobId, dto.accountId);
    }
    const invoiceNumber = await this.resolveInvoiceNumber(dto.invoiceNumber, businessId);
    const amountCents = dto.items.reduce((sum, item) => sum + lineTotal(item), 0);
    return this.prisma.invoice.create({
      data: {
        accountId: dto.accountId,
        businessId,
        propertyId: dto.propertyId,
        jobId: dto.jobId,
        amountCents,
        issueDate: toCalendarDate(dto.issueDate),
        dueDate: toCalendarDate(dto.dueDate),
        title: dto.title,
        invoiceNumber,
        status: InvoiceStatus.DRAFT,
        createdById,
        items: { create: dto.items.map((item) => ({ ...item })) },
      },
      include: { items: true },
    });
  }

  findAll(
    filters: {
      status?: InvoiceStatus;
      accountId?: string;
      propertyId?: string;
      dateFrom?: string;
      dateTo?: string;
      search?: string;
      // Include items + job (report exports need these to render a PDF/CSV
      // without an extra round trip per invoice) - skipped by default since
      // the plain list views (Invoices page, Dashboard) don't need them.
      full?: boolean;
    },
    businessId: string,
  ) {
    return this.prisma.invoice.findMany({
      where: {
        account: { businessId },
        status: filters.status,
        accountId: filters.accountId,
        propertyId: filters.propertyId,
        issueDate:
          filters.dateFrom || filters.dateTo
            ? {
                gte: filters.dateFrom ? new Date(filters.dateFrom) : undefined,
                // end-of-day so a "to" date includes invoices issued that same day
                lte: filters.dateTo ? new Date(`${filters.dateTo}T23:59:59.999`) : undefined,
              }
            : undefined,
        ...(filters.search && searchTerms(filters.search).length
          ? {
              AND: searchTerms(filters.search).map((term) => ({
                OR: [
                  { invoiceNumber: { contains: term, mode: 'insensitive' as const } },
                  { title: { contains: term, mode: 'insensitive' as const } },
                  { account: { name: { contains: term, mode: 'insensitive' as const } } },
                  { property: { name: { contains: term, mode: 'insensitive' as const } } },
                ],
              })),
            }
          : {}),
      },
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
      include: filters.full
        ? { account: true, property: true, job: true, items: true }
        : { account: true, property: true },
    });
  }

  /**
   * Looks up many invoices by their exact invoiceNumber in one query -
   * built for the assistant cross-referencing a pasted list (e.g. a
   * property manager's export) against what's on file, which would
   * otherwise mean one search_invoices tool call per number and could run
   * long enough to hit Heroku's 30s router timeout on a big list.
   */
  async findByNumbers(numbers: string[], businessId: string) {
    return this.prisma.invoice.findMany({
      where: { businessId, invoiceNumber: { in: numbers } },
      include: { account: true, property: true },
    });
  }

  /**
   * The inverse comparison: every invoice on file for an account/property
   * whose number is NOT in a given list (e.g. "which of ours are missing
   * from what the property manager sent back"). Returns the full set with
   * no row limit - unlike findAll's plain listing, a partial/truncated
   * answer here would be actively wrong, not just incomplete - so the
   * diff itself happens in SQL rather than asking the model to reason over
   * a possibly-truncated search result.
   */
  async findNotInList(
    filters: { accountId?: string; propertyId?: string },
    excludeNumbers: string[],
    businessId: string,
  ) {
    return this.prisma.invoice.findMany({
      where: {
        businessId,
        accountId: filters.accountId,
        propertyId: filters.propertyId,
        invoiceNumber: { notIn: excludeNumbers },
      },
      include: { account: true, property: true },
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async findOne(id: string, businessId: string) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        account: true,
        property: true,
        job: true,
        items: { orderBy: { createdAt: 'asc' } },
        reminders: { orderBy: { sentAt: 'desc' } },
        payment: { include: { invoices: true } },
      },
    });
    if (!invoice || invoice.account.businessId !== businessId) throw new NotFoundException('Invoice not found');
    return invoice;
  }

  async update(id: string, dto: UpdateInvoiceDto, businessId: string) {
    const invoice = await this.findOne(id, businessId);
    // The title is customer-facing on a sent/paid invoice - editable only
    // while still a DRAFT, unlike dueDate/status which change at other
    // points in the invoice's life.
    if (dto.title !== undefined && invoice.status !== InvoiceStatus.DRAFT) {
      throw new BadRequestException("Can't change the title once an invoice has been sent.");
    }

    // Fixes a mis-assigned invoice (wrong customer/property/job picked at
    // creation, with no other way to correct it) - allowed any time before
    // the invoice is settled, same cutoff as editing its items.
    let propertyId = dto.propertyId;
    let jobId = dto.jobId;
    if (dto.accountId !== undefined || propertyId !== undefined || jobId !== undefined) {
      if (LOCKED_STATUSES.includes(invoice.status)) {
        throw new BadRequestException(`Can't change the customer, property, or job on a ${invoice.status.toLowerCase()} invoice.`);
      }

      const accountChanged = dto.accountId !== undefined && dto.accountId !== invoice.accountId;
      const effectiveAccountId = dto.accountId ?? invoice.accountId;
      if (accountChanged) {
        await this.assertOwnsAccount(dto.accountId!, businessId);
      }

      if (propertyId) {
        await this.assertPropertyBelongsToAccount(propertyId, effectiveAccountId);
      } else if (propertyId === undefined && accountChanged && invoice.propertyId) {
        // Switched customers without saying what happens to the property -
        // the old one almost certainly doesn't belong to the new account, so
        // clear it instead of leaving a dangling cross-account reference.
        const stillBelongs = await this.prisma.property.findFirst({ where: { id: invoice.propertyId, accountId: effectiveAccountId } });
        if (!stillBelongs) propertyId = null;
      }

      if (jobId) {
        await this.assertJobBelongsToAccount(jobId, effectiveAccountId);
      } else if (jobId === undefined && accountChanged && invoice.jobId) {
        const stillBelongs = await this.prisma.job.findFirst({ where: { id: invoice.jobId, accountId: effectiveAccountId } });
        if (!stillBelongs) jobId = null;
      }
    }

    return this.prisma.invoice.update({
      where: { id },
      data: {
        dueDate: dto.dueDate ? toCalendarDate(dto.dueDate) : undefined,
        title: dto.title,
        status: dto.status,
        accountId: dto.accountId,
        propertyId,
        jobId,
      },
    });
  }

  async addItem(invoiceId: string, dto: InvoiceItemInputDto, businessId: string) {
    await this.assertEditable(invoiceId, businessId);
    await this.prisma.invoiceItem.create({ data: { invoiceId, ...dto } });
    await this.recomputeAmount(invoiceId);
    return this.findOne(invoiceId, businessId);
  }

  async updateItem(invoiceId: string, itemId: string, dto: Partial<InvoiceItemInputDto>, businessId: string) {
    await this.assertEditable(invoiceId, businessId);
    const item = await this.prisma.invoiceItem.findUnique({ where: { id: itemId } });
    if (!item || item.invoiceId !== invoiceId) throw new NotFoundException('Invoice item not found');
    await this.prisma.invoiceItem.update({ where: { id: itemId }, data: dto });
    await this.recomputeAmount(invoiceId);
    return this.findOne(invoiceId, businessId);
  }

  async removeItem(invoiceId: string, itemId: string, businessId: string) {
    await this.assertEditable(invoiceId, businessId);
    const item = await this.prisma.invoiceItem.findUnique({ where: { id: itemId } });
    if (!item || item.invoiceId !== invoiceId) throw new NotFoundException('Invoice item not found');
    const remaining = await this.prisma.invoiceItem.count({ where: { invoiceId } });
    if (remaining <= 1) {
      throw new BadRequestException('An invoice needs at least one item.');
    }
    await this.prisma.invoiceItem.delete({ where: { id: itemId } });
    await this.recomputeAmount(invoiceId);
    return this.findOne(invoiceId, businessId);
  }

  async markSent(id: string, businessId: string) {
    await this.findOne(id, businessId);
    return this.prisma.invoice.update({ where: { id }, data: { status: InvoiceStatus.SENT } });
  }

  async cancel(id: string, businessId: string) {
    await this.findOne(id, businessId);
    return this.prisma.invoice.update({
      where: { id },
      data: { status: InvoiceStatus.CANCELED, canceledAt: new Date() },
    });
  }

  async remove(id: string, businessId: string) {
    await this.findOne(id, businessId);
    await this.prisma.invoice.delete({ where: { id } });
    return { ok: true };
  }

  /**
   * Emails every DRAFT invoice to its customer and marks it SENT - grouped
   * by (account, property), since a multifamily account can have a
   * different invoicing contact per building (see the Contact.propertyId
   * relation), so each group goes to its own recipient(s) as one email with
   * each of that group's draft invoices attached as its own separate PDF.
   *
   * A group with no contact on file to email still gets marked SENT (just
   * without an email going out) - this doubles as "I already sent these
   * myself" bulk button for customers who don't have an email contact
   * configured, not only as a send-the-email action. It's reported back in
   * `skipped` either way, so nothing sent silently goes unnoticed.
   */
  async sendAllDrafts(businessId: string) {
    const business = await this.prisma.business.findUniqueOrThrow({ where: { id: businessId } });
    const drafts = await this.prisma.invoice.findMany({
      where: { status: InvoiceStatus.DRAFT, account: { businessId } },
      include: { account: { include: { contacts: true } }, property: true, job: true, items: true },
      orderBy: [{ accountId: 'asc' }, { propertyId: 'asc' }],
    });

    const groups = new Map<string, typeof drafts>();
    for (const invoice of drafts) {
      const key = `${invoice.accountId}::${invoice.propertyId ?? 'none'}`;
      const group = groups.get(key);
      if (group) group.push(invoice);
      else groups.set(key, [invoice]);
    }

    let sentCount = 0;
    let emailCount = 0;
    const skipped: { account: string; property: string | null; invoiceNumbers: string[]; reason: string }[] = [];

    for (const group of groups.values()) {
      const [first] = group;
      const invoiceNumbers = group.map((i) => i.invoiceNumber);

      // Same recipient rule as payment reminders: a contact scoped to this
      // property, or a whole-account contact, marked to receive invoices
      // (or filling the INVOICING role, same fallback reminders use).
      const recipients = first.account.contacts.filter(
        (c) =>
          (c.propertyId === null || c.propertyId === first.propertyId) &&
          (c.receivesInvoices || c.role === ContactRole.INVOICING) &&
          c.email,
      );

      if (recipients.length === 0) {
        skipped.push({
          account: first.account.name,
          property: first.property?.name ?? null,
          invoiceNumbers,
          reason: 'No contact marked to receive invoices - marked Sent without emailing',
        });
        await this.prisma.invoice.updateMany({
          where: { id: { in: group.map((i) => i.id) } },
          data: { status: InvoiceStatus.SENT },
        });
        sentCount += group.length;
        continue;
      }

      // One self-contained PDF per invoice, attached separately - not merged
      // into a single multi-invoice file, since a customer may forward or
      // file each invoice individually.
      const attachments = group.map((invoice) => ({
        filename: `Invoice-${invoice.invoiceNumber}.pdf`,
        content: generateInvoicePdf(
          {
            invoiceNumber: invoice.invoiceNumber,
            amountCents: invoice.amountCents,
            issueDate: invoice.issueDate,
            dueDate: invoice.dueDate,
            title: invoice.title,
            account: invoice.account,
            property: invoice.property,
            job: invoice.job,
            items: invoice.items,
          },
          business,
        ),
        contentType: 'application/pdf',
      }));

      const totalCents = group.reduce((sum, i) => sum + i.amountCents, 0);
      const total = money(totalCents);
      const subject =
        group.length === 1
          ? `Invoice ${invoiceNumbers[0]} from ${business.name}`
          : `${group.length} invoices from ${business.name}`;

      // Invoices in one send can carry different due dates - break the list
      // into one sub-table per due date, oldest first, each with its own
      // subtotal, same structure as the payment reminder email.
      const byDueDate = new Map<string, typeof group>();
      for (const inv of group) {
        const key = calendarDateKey(inv.dueDate);
        const bucket = byDueDate.get(key);
        if (bucket) bucket.push(inv);
        else byDueDate.set(key, [inv]);
      }
      const sortedDueDateKeys = [...byDueDate.keys()].sort();
      const sections = sortedDueDateKeys
        .map((key) => {
          const invs = byDueDate.get(key)!;
          const subtotalCents = invs.reduce((sum, i) => sum + i.amountCents, 0);
          const rows = invs
            .map(
              (i) => `
        <tr>
          <td style="padding:4px 8px;border-bottom:1px solid #e5e7eb;">${i.invoiceNumber}</td>
          <td style="padding:4px 8px;border-bottom:1px solid #e5e7eb;text-align:right;">${money(i.amountCents)}</td>
        </tr>`,
            )
            .join('');
          return `
        <p style="margin:16px 0 4px;font-family:sans-serif;font-size:14px;font-weight:600;">
          Due ${calendarDateString(invs[0].dueDate)}
        </p>
        <table style="border-collapse:collapse;font-family:sans-serif;font-size:14px;width:100%;max-width:420px;">
          <thead>
            <tr>
              <th style="text-align:left;padding:4px 8px;border-bottom:2px solid #1f2937;">Invoice</th>
              <th style="text-align:right;padding:4px 8px;border-bottom:2px solid #1f2937;">Amount</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
          <tfoot>
            <tr>
              <td style="padding:4px 8px;font-weight:600;">Subtotal</td>
              <td style="padding:4px 8px;text-align:right;font-weight:600;">${money(subtotalCents)}</td>
            </tr>
          </tfoot>
        </table>`;
        })
        .join('');

      const propertyLine = first.property
        ? `<strong>${first.account.name}</strong> — ${first.property.name}`
        : `<strong>${first.account.name}</strong>`;

      for (const contact of recipients) {
        const html = `
        <p style="font-family:sans-serif;font-size:14px;">Hi ${contact.name},</p>
        <p style="font-family:sans-serif;font-size:14px;">
          Please find attached ${group.length === 1 ? 'the invoice' : `the ${group.length} invoices`} below
          for ${propertyLine}, totaling <strong>${total}</strong>:
        </p>
        ${sections}
        <p style="font-family:sans-serif;font-size:14px;">
          Each invoice is attached as its own PDF. Reply to this email with any questions.
        </p>
        <p style="font-family:sans-serif;font-size:14px;">
          Thank you for your business.<br/>${business.name}
        </p>
      `;
        await this.mail.send({ to: contact.email!, subject, html, attachments, business });
        emailCount++;
      }

      await this.prisma.invoice.updateMany({
        where: { id: { in: group.map((i) => i.id) } },
        data: { status: InvoiceStatus.SENT },
      });
      sentCount += group.length;
    }

    return { sentCount, emailCount, skipped };
  }

  /**
   * Emails whatever invoices match the given filters (any status/date range -
   * the same filters the Reports page uses) to each customer, grouped the
   * same way as sendAllDrafts. Unlike sendAllDrafts, this never changes
   * invoice status - it's a statement/report, not a first-time send, so a
   * PAID or already-SENT invoice can be re-shared without side effects.
   * Each email's body summarizes what's attached (count, total, and total
   * overdue) and every invoice is attached as its own separate PDF.
   */
  async sendInvoicesReport(
    filters: {
      status?: InvoiceStatus;
      accountId?: string;
      dateFrom?: string;
      dateTo?: string;
    },
    businessId: string,
  ) {
    const business = await this.prisma.business.findUniqueOrThrow({ where: { id: businessId } });
    const invoices = await this.prisma.invoice.findMany({
      where: {
        account: { businessId },
        status: filters.status,
        accountId: filters.accountId,
        issueDate:
          filters.dateFrom || filters.dateTo
            ? {
                gte: filters.dateFrom ? new Date(filters.dateFrom) : undefined,
                lte: filters.dateTo ? new Date(`${filters.dateTo}T23:59:59.999`) : undefined,
              }
            : undefined,
      },
      include: { account: { include: { contacts: true } }, property: true, job: true, items: true },
      orderBy: [{ accountId: 'asc' }, { propertyId: 'asc' }, { issueDate: 'desc' }],
    });

    const groups = new Map<string, typeof invoices>();
    for (const invoice of invoices) {
      const key = `${invoice.accountId}::${invoice.propertyId ?? 'none'}`;
      const group = groups.get(key);
      if (group) group.push(invoice);
      else groups.set(key, [invoice]);
    }

    let emailCount = 0;
    let invoiceCount = 0;
    const skipped: { account: string; property: string | null; invoiceNumbers: string[]; reason: string }[] = [];

    for (const group of groups.values()) {
      const [first] = group;
      const invoiceNumbers = group.map((i) => i.invoiceNumber);

      const recipients = first.account.contacts.filter(
        (c) =>
          (c.propertyId === null || c.propertyId === first.propertyId) &&
          (c.receivesInvoices || c.role === ContactRole.INVOICING) &&
          c.email,
      );

      if (recipients.length === 0) {
        skipped.push({
          account: first.account.name,
          property: first.property?.name ?? null,
          invoiceNumbers,
          reason: 'No contact marked to receive invoices for this customer/property',
        });
        continue;
      }

      const now = Date.now();
      const totalCents = group.reduce((sum, i) => sum + i.amountCents, 0);
      const overdue = group.filter((i) => i.status === InvoiceStatus.OVERDUE);
      const overdueCents = overdue.reduce((sum, i) => sum + i.amountCents, 0);

      const rows = group
        .map((i) => {
          const daysPastDue =
            i.status === InvoiceStatus.OVERDUE ? Math.floor((now - i.dueDate.getTime()) / 86_400_000) : null;
          return `
        <tr>
          <td style="padding:4px 8px;border-bottom:1px solid #e5e7eb;">${i.invoiceNumber}</td>
          <td style="padding:4px 8px;border-bottom:1px solid #e5e7eb;">${i.status}</td>
          <td style="padding:4px 8px;border-bottom:1px solid #e5e7eb;text-align:right;">${money(i.amountCents)}</td>
          <td style="padding:4px 8px;border-bottom:1px solid #e5e7eb;">${i.dueDate.toDateString()}</td>
          <td style="padding:4px 8px;border-bottom:1px solid #e5e7eb;">${daysPastDue != null ? `${daysPastDue} day${daysPastDue === 1 ? '' : 's'}` : '—'}</td>
        </tr>`;
        })
        .join('');

      const propertyLine = first.property
        ? `<strong>${first.account.name}</strong> — ${first.property.name}`
        : `<strong>${first.account.name}</strong>`;
      const subject = `Invoice summary${overdue.length > 0 ? ' - payment overdue' : ''} from ${business.name}`;

      const attachments = group.map((invoice) => ({
        filename: `Invoice-${invoice.invoiceNumber}.pdf`,
        content: generateInvoicePdf(
          {
            invoiceNumber: invoice.invoiceNumber,
            amountCents: invoice.amountCents,
            issueDate: invoice.issueDate,
            dueDate: invoice.dueDate,
            title: invoice.title,
            account: invoice.account,
            property: invoice.property,
            job: invoice.job,
            items: invoice.items,
          },
          business,
        ),
        contentType: 'application/pdf',
      }));

      for (const contact of recipients) {
        const html = `
        <p style="font-family:sans-serif;font-size:14px;">Hi ${contact.name},</p>
        <p style="font-family:sans-serif;font-size:14px;">
          Here's a summary of ${group.length} invoice${group.length === 1 ? '' : 's'} on file for ${propertyLine}:
        </p>
        <table style="border-collapse:collapse;font-family:sans-serif;font-size:14px;">
          <thead>
            <tr>
              <th style="text-align:left;padding:4px 8px;border-bottom:2px solid #1f2937;">Invoice</th>
              <th style="text-align:left;padding:4px 8px;border-bottom:2px solid #1f2937;">Status</th>
              <th style="text-align:right;padding:4px 8px;border-bottom:2px solid #1f2937;">Amount</th>
              <th style="text-align:left;padding:4px 8px;border-bottom:2px solid #1f2937;">Due date</th>
              <th style="text-align:left;padding:4px 8px;border-bottom:2px solid #1f2937;">Past due</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
        <p style="margin-top:12px;font-family:sans-serif;font-size:14px;"><strong>Total: ${money(totalCents)}</strong></p>
        ${
          overdue.length > 0
            ? `<p style="font-family:sans-serif;font-size:14px;color:#b91c1c;"><strong>Overdue: ${money(overdueCents)} across ${overdue.length} invoice${overdue.length === 1 ? '' : 's'}</strong></p>`
            : ''
        }
        <p style="font-family:sans-serif;font-size:14px;">
          Each invoice is attached as its own PDF. Reply to this email with any questions.
        </p>
        <p style="font-family:sans-serif;font-size:14px;">
          Thank you for your business.<br/>${business.name}
        </p>
      `;
        await this.mail.send({ to: contact.email!, subject, html, attachments, business });
        emailCount++;
      }
      invoiceCount += group.length;
    }

    return { emailCount, invoiceCount, skipped };
  }
}
