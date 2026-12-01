import { jsPDF } from 'jspdf';
import autoTable, { type Styles } from 'jspdf-autotable';

type JsPdfWithAutoTable = jsPDF & {
  lastAutoTable?: {
    finalY: number;
  };
};

export interface CustomerStatementEntry {
  date: string;
  description: string;
  documentNo?: string;
  vehiclePlate?: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface CustomerStatementData {
  customerName: string;
  customerCode?: string;
  taxNumber?: string;
  periodStart?: string;
  periodEnd?: string;
  generatedAt?: string;
  openingBalance?: number;
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
  currency?: string;
  entries: ReadonlyArray<CustomerStatementEntry>;
}

export interface ReportTableColumn {
  header: string;
  key: string;
  align?: 'left' | 'center' | 'right';
}

export interface ReportSummaryItem {
  label: string;
  value: string;
}

export interface VehicleOrGeneralReportData {
  title: string;
  subtitle?: string;
  plateNumber?: string;
  periodStart?: string;
  periodEnd?: string;
  generatedAt?: string;
  orientation?: 'portrait' | 'landscape';
  summary?: ReadonlyArray<ReportSummaryItem>;
  columns: ReadonlyArray<ReportTableColumn>;
  rows: ReadonlyArray<Record<string, string | number | null | undefined>>;
}

export interface TextDocumentPdfOptions {
  title: string;
  text: string;
  generatedAt?: string;
}

const TURKISH_ASCII_MAP: Record<string, string> = {
  ğ: 'g',
  Ğ: 'G',
  ş: 's',
  Ş: 'S',
  ı: 'i',
  İ: 'I',
  ö: 'o',
  Ö: 'O',
  ü: 'u',
  Ü: 'U',
  ç: 'c',
  Ç: 'C',
};

// Built-in Helvetica in jsPDF lacks Turkish diacritic glyphs; normalize to prevent garbled output
function toPdfSafeText(value: string): string {
  return value.replace(/[ğĞşŞıİöÖüÜçÇ]/g, (char) => TURKISH_ASCII_MAP[char] ?? char);
}

function formatAmount(value: number, currency = 'TRY'): string {
  const formatted = new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return `${formatted} ${currency}`;
}

function formatGeneratedAt(isoOrText?: string): string {
  if (isoOrText) {
    return toPdfSafeText(isoOrText);
  }
  return toPdfSafeText(
    new Intl.DateTimeFormat('tr-TR', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date()),
  );
}

function renderDocumentHeader(
  doc: jsPDF,
  title: string,
  metaLines: ReadonlyArray<string>,
): number {
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text('AAR LOJISTIK', 14, 15);

  doc.setFontSize(12);
  doc.text(toPdfSafeText(title), pageWidth - 14, 15, { align: 'right' });

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.line(14, 18.5, pageWidth - 14, 18.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);

  let cursorY = 24;
  for (const line of metaLines) {
    doc.text(toPdfSafeText(line), 14, cursorY);
    cursorY += 4.8;
  }

  return cursorY + 2;
}

export function generateCustomerStatementPdf(data: CustomerStatementData): Blob {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const currency = data.currency ?? 'TRY';
  const metaLines: string[] = [`Musteri: ${data.customerName}`];

  if (data.customerCode) {
    metaLines.push(`Cari Kodu: ${data.customerCode}`);
  }
  if (data.taxNumber) {
    metaLines.push(`Vergi No: ${data.taxNumber}`);
  }
  if (data.periodStart || data.periodEnd) {
    metaLines.push(`Donem: ${data.periodStart ?? '-'} / ${data.periodEnd ?? '-'}`);
  }
  metaLines.push(`Olusturma Tarihi: ${formatGeneratedAt(data.generatedAt)}`);

  const startY = renderDocumentHeader(doc, 'CARI HESAP EKSTRESI', metaLines);

  const bodyRows = data.entries.map((entry) => [
    toPdfSafeText(entry.date),
    toPdfSafeText(entry.documentNo ?? '-'),
    toPdfSafeText(entry.vehiclePlate ?? '-'),
    toPdfSafeText(entry.description),
    formatAmount(entry.debit, currency),
    formatAmount(entry.credit, currency),
    formatAmount(entry.balance, currency),
  ]);

  if (typeof data.openingBalance === 'number') {
    bodyRows.unshift([
      toPdfSafeText(data.periodStart ?? '-'),
      '-',
      '-',
      'Devir Bakiye',
      '-',
      '-',
      formatAmount(data.openingBalance, currency),
    ]);
  }

  autoTable(doc, {
    startY,
    head: [['Tarih', 'Belge No', 'Plaka', 'Aciklama', 'Borc', 'Alacak', 'Bakiye']],
    body: bodyRows,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 2.4,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 24 },
      1: { cellWidth: 28 },
      2: { cellWidth: 26 },
      4: { halign: 'right', cellWidth: 34 },
      5: { halign: 'right', cellWidth: 34 },
      6: { halign: 'right', cellWidth: 36, fontStyle: 'bold' },
    },
    foot: [[
      '',
      '',
      '',
      'GENEL TOPLAM',
      formatAmount(data.totalDebit, currency),
      formatAmount(data.totalCredit, currency),
      formatAmount(data.closingBalance, currency),
    ]],
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
    },
  });

  return doc.output('blob');
}

export function generateReportPdf(data: VehicleOrGeneralReportData): Blob {
  const doc = new jsPDF({
    orientation: data.orientation ?? 'landscape',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  const metaLines: string[] = [];
  if (data.subtitle) {
    metaLines.push(data.subtitle);
  }
  if (data.plateNumber) {
    metaLines.push(`Arac Plakasi: ${data.plateNumber}`);
  }
  if (data.periodStart || data.periodEnd) {
    metaLines.push(`Donem: ${data.periodStart ?? '-'} / ${data.periodEnd ?? '-'}`);
  }
  metaLines.push(`Olusturma Tarihi: ${formatGeneratedAt(data.generatedAt)}`);

  let cursorY = renderDocumentHeader(doc, data.title, metaLines);

  if (data.summary && data.summary.length > 0) {
    autoTable(doc, {
      startY: cursorY,
      head: [data.summary.map((item) => toPdfSafeText(item.label))],
      body: [data.summary.map((item) => toPdfSafeText(item.value))],
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 9,
        cellPadding: 2.5,
        textColor: [15, 23, 42],
        lineColor: [226, 232, 240],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [241, 245, 249],
        textColor: [71, 85, 105],
        fontStyle: 'bold',
      },
    });
    cursorY = (doc.lastAutoTable?.finalY ?? cursorY) + 6;
  }

  const columnStyles: Record<number, Partial<Styles>> = {};
  data.columns.forEach((col, index) => {
    if (col.align) {
      columnStyles[index] = { halign: col.align };
    }
  });

  autoTable(doc, {
    startY: cursorY,
    head: [data.columns.map((col) => toPdfSafeText(col.header))],
    body: data.rows.map((row) =>
      data.columns.map((col) => {
        const raw = row[col.key];
        if (raw === null || raw === undefined) {
          return '-';
        }
        return toPdfSafeText(String(raw));
      }),
    ),
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 2.3,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles,
  });

  return doc.output('blob');
}

export function generateTextDocumentPdf(options: TextDocumentPdfOptions): Blob {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const maxWidth = pageWidth - marginX * 2;
  const lineHeight = 5;

  let cursorY = renderDocumentHeader(doc, options.title, [
    `Olusturma Tarihi: ${formatGeneratedAt(options.generatedAt)}`,
  ]);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);

  const lines = doc.splitTextToSize(toPdfSafeText(options.text), maxWidth) as string[];
  for (const line of lines) {
    if (cursorY > pageHeight - 14) {
      doc.addPage();
      cursorY = 16;
    }
    doc.text(line, marginX, cursorY);
    cursorY += lineHeight;
  }

  return doc.output('blob');
}

export function downloadPdfBlob(blob: Blob, fileName: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  const normalizedName = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = normalizedName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    window.URL.revokeObjectURL(url);
  }, 1000);
}
