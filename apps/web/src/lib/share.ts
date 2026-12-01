import { downloadPdfBlob, generateTextDocumentPdf } from './pdf';

export const WHATSAPP_TEXT_LIMIT = 6000;

export interface ShareReportOrStatementOptions {
  title: string;
  text: string;
  pdfBlob?: Blob;
  fileName?: string;
}

export type ShareMethod = 'web-share-file' | 'web-share-text' | 'whatsapp' | 'download';

export interface ShareResult {
  shared: boolean;
  method: ShareMethod;
  usedPdfFallback: boolean;
}

function buildPdfFileName(title: string, fileName?: string): string {
  const base = (fileName ?? title)
    .trim()
    .toLowerCase()
    .replace(/\.pdf$/i, '')
    .replace(/[^a-z0-9-_]+/gi, '-')
    .replace(/^-+|-+$/g, '');

  return `${base || 'aar-lojistik-rapor'}.pdf`;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function canShareFile(file: File): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  );
}

function openWhatsAppShare(title: string, text: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  const message = text.startsWith(title) ? text : `${title}\n\n${text}`;
  const url = `https://wa.me/?text=${encodeURIComponent(message)}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function shareReportOrStatement(
  options: ShareReportOrStatementOptions,
): Promise<ShareResult> {
  const { title, text, pdfBlob, fileName } = options;
  const exceedsTextLimit = text.length > WHATSAPP_TEXT_LIMIT;
  const shouldSharePdf = Boolean(pdfBlob) || exceedsTextLimit;

  if (shouldSharePdf) {
    const resolvedBlob = pdfBlob ?? generateTextDocumentPdf({ title, text });
    const resolvedFileName = buildPdfFileName(title, fileName);
    const pdfFile = new File([resolvedBlob], resolvedFileName, {
      type: 'application/pdf',
    });

    if (canShareFile(pdfFile)) {
      try {
        await navigator.share({
          title,
          text: exceedsTextLimit ? title : text,
          files: [pdfFile],
        });
        return {
          shared: true,
          method: 'web-share-file',
          usedPdfFallback: !pdfBlob && exceedsTextLimit,
        };
      } catch (error: unknown) {
        if (isAbortError(error)) {
          return {
            shared: false,
            method: 'web-share-file',
            usedPdfFallback: !pdfBlob && exceedsTextLimit,
          };
        }
      }
    }

    downloadPdfBlob(resolvedBlob, resolvedFileName);
    return {
      shared: true,
      method: 'download',
      usedPdfFallback: !pdfBlob && exceedsTextLimit,
    };
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text });
      return {
        shared: true,
        method: 'web-share-text',
        usedPdfFallback: false,
      };
    } catch (error: unknown) {
      if (isAbortError(error)) {
        return {
          shared: false,
          method: 'web-share-text',
          usedPdfFallback: false,
        };
      }
    }
  }

  openWhatsAppShare(title, text);
  return {
    shared: true,
    method: 'whatsapp',
    usedPdfFallback: false,
  };
}
