/**
 * Fonte padrão do PDF (Helvetica, codificação WinAnsi). As larguras ficam no modelo (`larguraDoTexto`).
 */
import { charWidth, textWidthMm } from '@hestia/model';

export { charWidth, textWidthMm };

/** Substituições de caracteres fora do Latin-1 para o WinAnsi (travessão, aspas, reticências, ponto médio). */
const WINANSI_EXTRA: Record<string, number> = {
  '€': 0x80,
  '…': 0x85,
  '–': 0x96,
  '—': 0x97,
  '‘': 0x91,
  '’': 0x92,
  '“': 0x93,
  '”': 0x94,
  '•': 0x95,
};

/** Código WinAnsi de um caractere (Latin-1 e as extras acima); fora disso, `?`. */
export function winAnsiCode(ch: string): number {
  const c = ch.codePointAt(0) ?? 63;
  if (c >= 0x20 && c <= 0x7e) return c;
  if (c >= 0xa0 && c <= 0xff) return c;
  if (ch === '−') return 0x2d; // sinal de menos (U+2212) sai como hífen
  return WINANSI_EXTRA[ch] ?? 63;
}

/** Setas e símbolos fora do WinAnsi viram forma ASCII legível (nunca uma interrogação no lugar da seta). */
const SUBSTITUTOS_ASCII: Readonly<Record<string, string>> = {
  '→': '->', '←': '<-', '↑': '^', '↓': 'v',
  '↗': '^>', '↖': '^<', '↘': 'v>', '↙': 'v<',
  '✓': 'ok', '✗': 'x',
};

/** Texto como string de PDF entre parênteses, com os caracteres escapados e em WinAnsi. */
export function pdfString(text: string): string {
  let out = '(';
  for (const ch of text) {
    const sub = SUBSTITUTOS_ASCII[ch];
    if (sub !== undefined) {
      for (const c of sub) out += c;
      continue;
    }
    const code = winAnsiCode(ch);
    if (ch === '(' || ch === ')' || ch === '\\') out += `\\${ch}`;
    else if (code >= 0x20 && code <= 0x7e) out += String.fromCharCode(code);
    else out += `\\${code.toString(8).padStart(3, '0')}`;
  }
  return `${out})`;
}
