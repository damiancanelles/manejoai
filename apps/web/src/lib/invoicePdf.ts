import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { api } from '../api/client';
import { formatCalendarDate } from './dates';

// The invoice issuer's own info - printed in the header and the payment
// footer. Comes from the logged-in user's Business (see useAuth().business)
// rather than a hardcoded constant, since every business shows its own
// name/address on its own invoices.
export interface CompanyInfo {
  name: string;
  addressLine1: string;
  addressLine2?: string | null;
  phone?: string | null;
}

interface InvoiceItem {
  description: string;
  quantity: number;
  unitPriceCents: number;
}
interface InvoicePdfData {
  invoiceNumber: string;
  amountCents: number;
  issueDate: string;
  dueDate: string;
  title: string;
  account: { name: string };
  property?: {
    name: string;
    addressLine1: string;
    addressLine2?: string | null;
    city: string;
    state: string;
    zip: string;
  } | null;
  job?: { title: string } | null;
  items: InvoiceItem[];
}

function money(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

function formatDate(iso: string) {
  return formatCalendarDate(iso, 'en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

const PAGE_WIDTH = 612; // US Letter, points
const PAGE_HEIGHT = 792;
const MARGIN = 40;
const RIGHT_EDGE = PAGE_WIDTH - MARGIN;

/** "Payment methods accepted" footer, matching the paper invoices' wording. */
function renderPaymentFooter(doc: jsPDF, startY: number, company: CompanyInfo) {
  let y = startY;
  if (y + 140 > PAGE_HEIGHT - MARGIN) {
    doc.addPage();
    y = 50;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(0, 0, 0);
  doc.text('Payment methods accepted', MARGIN, y);
  y += 18;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100);
  doc.text('The payment method you use matters when reporting fraud or resolving issues with a purchase.', MARGIN, y);
  y += 14;

  const boxTop = y;
  const boxHeight = 78;
  doc.setFillColor(245, 245, 245);
  doc.rect(MARGIN, boxTop, RIGHT_EDGE - MARGIN, boxHeight, 'F');

  const centerX = (MARGIN + RIGHT_EDGE) / 2;
  let boxY = boxTop + 22;
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Mail a check to', centerX, boxY, { align: 'center' });
  boxY += 14;
  doc.setFont('helvetica', 'normal');
  doc.text(company.name, centerX, boxY, { align: 'center' });
  boxY += 12;
  doc.text(company.addressLine1, centerX, boxY, { align: 'center' });
  if (company.addressLine2) {
    boxY += 12;
    doc.text(company.addressLine2, centerX, boxY, { align: 'center' });
  }

  y = boxTop + boxHeight + 16;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100);
  const disclaimer =
    "You can try to stop payment on a check if there's a problem with your payment. Once a check is deposited, it's very unlikely that you'll get your money back.";
  const lines = doc.splitTextToSize(disclaimer, RIGHT_EDGE - MARGIN - 100) as string[];
  lines.forEach((line, i) => doc.text(line, centerX, y + i * 10, { align: 'center' }));
  doc.setTextColor(0, 0, 0);
}

/** Draws one invoice onto the current page of an already-open jsPDF doc. */
function renderInvoicePage(doc: jsPDF, invoice: InvoicePdfData, company: CompanyInfo) {
  let y = 50;

  // Issuer block (top-left) + invoice number (top-right)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(company.name, MARGIN, y);
  doc.text(`Invoice #${invoice.invoiceNumber}`, RIGHT_EDGE, y, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  y += 15;
  doc.text(company.addressLine1, MARGIN, y);
  if (company.addressLine2) {
    y += 12;
    doc.text(company.addressLine2, MARGIN, y);
  }
  if (company.phone) {
    y += 12;
    doc.text(company.phone, MARGIN, y);
  }

  y += 18;
  doc.setDrawColor(220);
  doc.line(MARGIN, y, RIGHT_EDGE, y);
  y += 24;

  const col1X = MARGIN;
  const col2X = MARGIN + 150;
  const col3X = MARGIN + 330;
  const labelY = y;
  const valueY = y + 14;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Created', col1X, labelY);
  doc.text('Customer', col2X, labelY);
  doc.text('Invoice Title', col3X, labelY);

  doc.setFont('helvetica', 'normal');
  doc.text(formatDate(invoice.issueDate), col1X, valueY);

  const customerLines: string[] = [];
  if (invoice.property) {
    customerLines.push(invoice.property.name);
    const street = invoice.property.addressLine2
      ? `${invoice.property.addressLine1}, ${invoice.property.addressLine2}`
      : invoice.property.addressLine1;
    customerLines.push(street);
    customerLines.push(`${invoice.property.city}, ${invoice.property.state} ${invoice.property.zip}`);
  } else {
    customerLines.push(invoice.account.name);
  }
  customerLines.forEach((line, i) => {
    doc.text(line, col2X, valueY + i * 12, { maxWidth: 170 });
  });

  // Prefer the linked job's title (e.g. "Unit 731 Full Paint") over the
  // invoice's own - repeating the account/property name here would just
  // duplicate Customer.
  const titleLine = invoice.job?.title || invoice.title;
  doc.text(titleLine, col3X, valueY, { maxWidth: 150 });

  y = valueY + (customerLines.length - 1) * 12 + 26;
  doc.setFont('helvetica', 'bold');
  doc.text('Due', col1X, y);
  y += 14;
  doc.setTextColor(37, 99, 235); // blue, matching the reference's due-date highlight
  doc.text(formatDate(invoice.dueDate), col1X, y);
  doc.setTextColor(0, 0, 0);

  y += 20;

  // Invoices created before line items existed have amountCents but no items -
  // fall back to a single summary row so the PDF isn't just a blank table.
  const rows =
    invoice.items.length > 0
      ? invoice.items.map((item) => [
          item.description,
          item.quantity.toFixed(5),
          money(item.unitPriceCents),
          money(item.quantity * item.unitPriceCents),
        ])
      : [[invoice.title, '1.00000', money(invoice.amountCents), money(invoice.amountCents)]];

  autoTable(doc, {
    startY: y,
    head: [['Items', 'Quantity', 'Price', 'Amount']],
    body: rows,
    theme: 'plain',
    margin: { left: MARGIN, right: MARGIN },
    styles: { fontSize: 9, cellPadding: { top: 6, bottom: 6, left: 0, right: 8 } },
    headStyles: { fontStyle: 'bold', textColor: 30 },
    columnStyles: {
      0: { cellWidth: 'auto' },
      1: { cellWidth: 70, halign: 'right' },
      2: { cellWidth: 70, halign: 'right' },
      3: { cellWidth: 70, halign: 'right' },
    },
    didDrawCell: (data) => {
      // Thin bottom rule under every row, like the reference's line-separated table
      doc.setDrawColor(230);
      doc.line(
        MARGIN,
        data.cell.y + data.cell.height,
        RIGHT_EDGE,
        data.cell.y + data.cell.height,
      );
    },
  });

  // Use the invoice's own amountCents rather than re-summing items here - it's
  // the server-computed source of truth, and some older invoices (created
  // before line items existed) have an amount but no items at all.
  const subtotalCents = invoice.amountCents;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let finalY = (doc as any).lastAutoTable.finalY + 14;

  const labelX = RIGHT_EDGE - 140;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Subtotal', labelX, finalY);
  doc.text(money(subtotalCents), RIGHT_EDGE, finalY, { align: 'right' });
  finalY += 16;
  doc.text('Tax (0%)', labelX, finalY);
  doc.text('$0.00', RIGHT_EDGE, finalY, { align: 'right' });
  finalY += 6;
  doc.setDrawColor(220);
  doc.line(labelX, finalY, RIGHT_EDGE, finalY);
  finalY += 14;
  doc.setFont('helvetica', 'bold');
  doc.text('Total', labelX, finalY);
  doc.text(money(subtotalCents), RIGHT_EDGE, finalY, { align: 'right' });

  renderPaymentFooter(doc, finalY + 40, company);
}

/**
 * Matches the naming the old manual system used - e.g. "7195 Hannover Pkwy N,
 * Stockbridge, GA 30281 - Invoice 10899.pdf" - so downloaded files sort/search
 * by property the same way the historical ones do, instead of a bare invoice
 * number. Falls back to the account name for invoices with no property.
 */
function downloadFilename(invoice: InvoicePdfData): string {
  const label = invoice.property
    ? `${invoice.property.addressLine1}, ${invoice.property.city}, ${invoice.property.state} ${invoice.property.zip}`
    : invoice.account.name;
  // Strip characters that aren't safe in a filename (addresses shouldn't
  // have these, but stay defensive).
  const safeLabel = label.replace(/[\\/:*?"<>|]/g, '');
  return `${safeLabel} - Invoice ${invoice.invoiceNumber}.pdf`;
}

export function downloadInvoicePdf(invoice: InvoicePdfData, company: CompanyInfo) {
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  renderInvoicePage(doc, invoice, company);
  doc.save(downloadFilename(invoice));
}

/** Downloads every given invoice as its own separate PDF file (not merged into one). */
export function downloadInvoicesPdf(invoices: InvoicePdfData[], company: CompanyInfo) {
  invoices.forEach((invoice) => downloadInvoicePdf(invoice, company));
}

/**
 * Fetches one invoice's full detail (with line items, which list views don't
 * load) and downloads its PDF in one call - used by the Invoices list row's
 * download icon and the assistant chat's approved-action download button,
 * neither of which already has the full invoice object in hand the way the
 * detail page does.
 */
export async function downloadInvoicePdfById(id: string, company: CompanyInfo) {
  const invoice = await api.get<InvoicePdfData>(`/invoices/${id}`);
  downloadInvoicePdf(invoice, company);
}
