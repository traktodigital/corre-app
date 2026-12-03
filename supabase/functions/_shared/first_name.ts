const MARKER = /\{\s*nome\s*\}/gi;
const DELETED_ACCOUNT = 'conta excluida';
const NAME_TOKEN = /^\p{L}[\p{L}'’-]{1,29}$/u;

export function firstName(fullName: unknown): string | null {
  if (typeof fullName !== 'string') {
    return null;
  }
  const trimmed = fullName.trim();
  const plain = trimmed.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (!trimmed || plain === DELETED_ACCOUNT) {
    return null;
  }
  const token = trimmed.split(/\s+/)[0];
  if (!NAME_TOKEN.test(token)) {
    return null;
  }
  return token
    .toLocaleLowerCase('pt-BR')
    .replace(
      /(^|[-'’])(\p{L})/gu,
      (_, sep: string, ch: string) => sep + ch.toLocaleUpperCase('pt-BR'),
    );
}

export function applyName(reply: string, name: string | null): string {
  if (name) {
    return reply.replace(MARKER, name);
  }
  return reply
    .replace(
      /(^|[.!?]\s+)\{\s*nome\s*\}\s*,\s*(\p{L})/giu,
      (_, before: string, ch: string) => before + ch.toLocaleUpperCase('pt-BR'),
    )
    .replace(/\s*,\s*\{\s*nome\s*\}/gi, '')
    .replace(/\{\s*nome\s*\}\s*,\s*/gi, '')
    .replace(MARKER, 'rapaz')
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
