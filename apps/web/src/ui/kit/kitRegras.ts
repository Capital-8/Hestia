/**
 * Regras do kit de janelas, aplicadas por `kitAdocao.test.ts` aos arquivos que adotam (ou precisam adotar) o kit. Funções puras
 * sobre o TEXTO-FONTE, sem DOM. Cada regra tem o código que aparece nas mensagens e a troca que o kit oferece (docs/ui/kit-janelas.md).
 */

export interface Regra {
  codigo: string;
  /** O que fazer no lugar. */
  use: string;
  /** Acha a infração no texto-fonte já sem comentários. */
  acha: (src: string) => boolean;
}

/** Tira comentários de linha e de bloco (para a regra não pegar um `#fff` em comentário). */
export function semComentarios(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{(,])\/\/.*$/gm, '$1');
}

const importaJanelaDoKit = (src: string): boolean => /import\s*\{[^}]*\bJanela\b[^}]*\}\s*from\s*'[^']*\/kit\/[^']*'/.test(src);

export const REGRAS: readonly Regra[] = [
  { codigo: 'input-number', use: '<CampoNumero> (NumField) com quantity/unit', acha: (s) => /\btype=["']number["']/.test(s) },
  { codigo: 'checkbox-cru', use: '<Alternar>', acha: (s) => /\btype=["']checkbox["']/.test(s) },
  { codigo: 'select-cru', use: '<Lista> (ou <Segmentado> para poucas opções)', acha: (s) => /<select\b/.test(s) },
  {
    codigo: 'style-inline',
    use: 'classe CSS com tokens (var(--...)); valor de dado só por variável CSS: style={vars({ \'--cor\': c })} (kit/vars.ts). Sem style={{ }} nem helper que devolve CSSProperties',
    // Permitidos: vars(...), objeto só com variáveis ({ '--x': .. }) e um identificador repassado (prop `style` de componente de prévia).
    acha: (s) => /\bstyle=\{(?!\s*vars\()(?!\{\s*['"]--)(?!\s*(?:atual|style|estilo)\})(?!\s*tab ===)/.test(s),
  },
  {
    codigo: 'cor-fixa',
    use: 'token CSS (var(--accent), var(--danger)...); sem hex nem rgb() no código',
    acha: (s) => /(?<=["'`\s(:,])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])/.test(s) || /\b(?:rgba?|hsla?)\(\s*\d/.test(s),
  },
  {
    codigo: 'rodape-fora-do-padrao',
    use: '<Rodape> (footer={<Rodape .../>} no Dialog, rodape={<Rodape .../>} na Janela do kit); sem div.dfoot à mão',
    acha: (s) => /className=["']dfoot["']/.test(s) || /\bfooter=\{(?!\s*<Rodape\b)/.test(s) || (importaJanelaDoKit(s) && /\brodape=\{(?!\s*<Rodape\b)/.test(s)),
  },
];

/** Códigos das regras violadas pelo texto-fonte. */
export function violacoes(src: string): string[] {
  const limpo = semComentarios(src);
  return REGRAS.filter((r) => r.acha(limpo)).map((r) => r.codigo);
}

/** Bug conhecido (TagAllDialog): `btn pri` não existe; a classe é `btn primary`. Vale para todo o app. */
export const BTN_PRI_QUEBRADO = /className=["'][^"']*\bbtn pri(?![a-z])/;
