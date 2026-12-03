export const MAX_MESSAGE_CHARS = 500;

const CONTROL = /\p{Cc}/gu;

const PERSONAL_DATA: [RegExp, string][] = [
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email removido]'],
  [/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[cpf removido]'],
  [/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, '[cnpj removido]'],
  [
    /(?:\+?55\s?)?\(?\b\d{2}\)?[\s-]?9?\d{4}[\s-]?\d{4}\b/g,
    '[telefone removido]',
  ],
  [/\b\d{11,14}\b/g, '[documento removido]'],
  [/\b[A-Z]{3}-?\d[A-Z0-9]\d{2}\b/gi, '[placa removida]'],
];

const SERIOUS_TOPIC = new RegExp(
  '\\b(' +
    [
      'acident\\w*',
      'bati',
      'bateu',
      'batida',
      'cai',
      'caiu',
      'queda',
      'tombo',
      'assalt\\w*',
      'roub\\w*',
      'furt\\w*',
      'policia',
      'brig\\w*',
      'ameac\\w*',
      'machuc\\w*',
      'ferid\\w*',
      'sangr\\w*',
      'sangue',
      'dor',
      'dores',
      'hospital',
      'samu',
      'socorro',
      'sos',
      'emergencia',
      'desmai\\w*',
      'tontura',
      'passando mal',
      'sono',
      'cansad\\w*',
      'exaust\\w*',
      'divida\\w*',
      'devendo',
      'nao sobrou',
      'prejuizo',
      'sem dinheiro',
    ].join('|') +
    ')\\b',
);

export function stripAccents(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '');
}

export function parseChatMessage(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const text = raw.replace(CONTROL, ' ').trim();
  const length = [...text].length;
  return length >= 1 && length <= MAX_MESSAGE_CHARS ? text : null;
}

export function maskPersonalData(text: string): string {
  return PERSONAL_DATA.reduce(
    (current, [pattern, label]) => current.replace(pattern, label),
    text,
  );
}

export function isSeriousTopic(text: string): boolean {
  return SERIOUS_TOPIC.test(stripAccents(text).toLowerCase());
}
