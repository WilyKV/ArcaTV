import type { ImportRecord } from '@bingelog/shared';

const HEADER = 'rowNumber,fileTag,resolutionNote';

/**
 * Escape a single CSV cell per RFC 4180: a field is wrapped in double quotes
 * iff it contains a comma, a double quote, a CR or an LF. Inside a quoted field
 * every `"` is doubled. Plain fields are emitted raw.
 */
function escapeCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function toCell(value: string | number | null): string {
  if (value === null) return '';
  return escapeCell(String(value));
}

/**
 * Pure serialisation of unresolved records to a CSV string. Column order is
 * fixed (`rowNumber,fileTag,resolutionNote`); records are joined by CRLF with
 * no trailing newline. An empty list yields just the header line.
 */
export function recordsToCsv(items: readonly ImportRecord[]): string {
  const rows = items.map(
    (item) => `${toCell(item.rowNumber)},${toCell(item.fileTag)},${toCell(item.resolutionNote)}`,
  );
  return [HEADER, ...rows].join('\r\n');
}
