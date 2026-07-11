/**
 * Trigger a client-side download of an in-memory text payload. Owns the
 * Blob + URL.createObjectURL + `<a download>` click side effect so callers
 * (and their tests) can stay DOM-free.
 */
export function downloadTextFile(filename: string, content: string, mimeType = 'text/plain'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
