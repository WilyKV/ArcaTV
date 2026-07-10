/**
 * Pure domain parser — no I/O of its own. It only ever sees a raw CSV line
 * (or the full raw content of a file, already read by an infrastructure
 * adapter) and turns it into structured data.
 *
 * TV Time's GDPR export is a real-world, hand-rolled CSV: quoted fields with
 * embedded commas, doubled-quote escaping, and rows that don't always have
 * the same number of columns as the header. None of that may ever throw
 * (docs/import-schema.md §5.5, InitialPrompt.md §5 "robustesse") — a short
 * row is padded with empty strings, a long row keeps its extra fields (they
 * are simply unmapped), and an unterminated quote is read to the end of the
 * line rather than raising an error.
 */

export interface CsvRow {
  rowNumber: number;
  columns: Record<string, string>;
}

export interface ParsedCsv {
  header: string[];
  rows: CsvRow[];
}

/** Splits one raw CSV line into fields, honoring RFC 4180-style quoting. */
export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  let index = 0;

  while (index < line.length) {
    const char = line.charAt(index);

    if (inQuotes) {
      if (char === '"') {
        if (line.charAt(index + 1) === '"') {
          current += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      current += char;
      index += 1;
      continue;
    }

    if (char === '"' && current === '') {
      inQuotes = true;
      index += 1;
      continue;
    }

    if (char === ',') {
      fields.push(current);
      current = '';
      index += 1;
      continue;
    }

    current += char;
    index += 1;
  }

  fields.push(current);
  return fields;
}

function stripTrailingCarriageReturn(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function splitLines(content: string): string[] {
  const lines = content.split('\n').map(stripTrailingCarriageReturn);
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

function buildColumns(header: string[], fields: string[]): Record<string, string> {
  const columns: Record<string, string> = {};
  header.forEach((columnName, columnIndex) => {
    columns[columnName] = fields[columnIndex] ?? '';
  });
  return columns;
}

/** Parses the full raw content of a CSV file into a header and data rows. */
export function parseCsv(content: string): ParsedCsv {
  if (content === '') {
    return { header: [], rows: [] };
  }

  const lines = splitLines(content);
  const [headerLine, ...dataLines] = lines;
  const header = headerLine === undefined ? [] : parseCsvLine(headerLine);

  const rows = dataLines.map((line, index) => ({
    rowNumber: index + 1,
    columns: buildColumns(header, parseCsvLine(line)),
  }));

  return { header, rows };
}
