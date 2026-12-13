/**
 * Minimal Cookie-header reader. Deliberately hand-rolled instead of pulling
 * in `cookie-parser` middleware: the controller only ever needs to read a
 * single named cookie, and this keeps AccountModule self-contained
 * regardless of what middleware the composition root does or doesn't wire
 * up (see apps/api/test/account.integration-spec.ts, which boots the module
 * standalone without any cookie middleware).
 */
export function readCookie(cookieHeader: string | undefined, name: string): string | undefined {
  if (cookieHeader === undefined) {
    return undefined;
  }

  for (const part of cookieHeader.split(';')) {
    const [rawName, ...valueParts] = part.trim().split('=');
    if (rawName === name) {
      return decodeURIComponent(valueParts.join('='));
    }
  }

  return undefined;
}
