function publicLink(value: string | undefined, protocols: readonly string[]): string | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  try {
    const url = new URL(value.trim());
    return protocols.includes(url.protocol) && url.username === '' && url.password === ''
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

export const projectSourceUrl = publicLink(import.meta.env['VITE_ARCATV_SOURCE_URL'], ['https:']);
export const projectContactUrl = publicLink(import.meta.env['VITE_ARCATV_CONTACT_URL'], ['https:', 'mailto:']);
