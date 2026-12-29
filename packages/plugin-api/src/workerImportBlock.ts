/**
 * Transformação estática do fonte do plugin antes de carregá-lo no Worker (S2): neutraliza o `import()` dinâmico
 * sem executar nem importar nada do pacote. A CSP do Worker é a segunda barreira.
 */

const DYNAMIC_IMPORT_BLOCKED = '__hestiaImportBloqueado';
const DYNAMIC_IMPORT_PRELUDE = `const ${DYNAMIC_IMPORT_BLOCKED} = () => { throw new Error('import() bloqueado no Worker de suplemento'); };\n`;

function isIdentStart(ch: string): boolean {
  return /[A-Za-z_$]/.test(ch);
}
function isIdentPart(ch: string): boolean {
  return /[A-Za-z0-9_$]/.test(ch);
}

/** Próximo caractere significativo depois de `pos` (pula espaços e comentários), usado para reconhecer `import (` dinâmico. */
function nextSignificant(code: string, pos: number): string {
  let j = pos;
  while (j < code.length) {
    const c = code[j]!;
    if (/\s/.test(c)) { j += 1; continue; }
    if (c === '/' && code[j + 1] === '/') { j += 2; while (j < code.length && code[j] !== '\n') j += 1; continue; }
    if (c === '/' && code[j + 1] === '*') { j += 2; while (j < code.length && !(code[j] === '*' && code[j + 1] === '/')) j += 1; j = Math.min(code.length, j + 2); continue; }
    return c;
  }
  return '';
}

/**
 * Neutraliza `import()` dinâmico no fonte do plugin antes de carregá-lo como módulo: a chamada vira uma função que
 * lança. A CSP do Worker (script-src sem hosts remotos) é a segunda barreira; esta transformação cobre o runtime em
 * qualquer hospedagem (inclusive testes e o build web) sem alterar imports estáticos nem qualquer outro token.
 */
export function blockDynamicImports(code: string): string {
  let i = 0;
  const n = code.length;
  const scan = (): string => {
    let out = '';
    let depth = 0;
    while (i < n) {
      const ch = code[i]!;
      if (ch === '}' && depth === 0) return out;
      if (ch === '{') { depth += 1; out += ch; i += 1; continue; }
      if (ch === '}') { depth -= 1; out += ch; i += 1; continue; }
      if (ch === '/' && code[i + 1] === '/') {
        const start = i;
        while (i < n && code[i] !== '\n') i += 1;
        out += code.slice(start, i);
        continue;
      }
      if (ch === '/' && code[i + 1] === '*') {
        const start = i;
        i += 2;
        while (i < n && !(code[i] === '*' && code[i + 1] === '/')) i += 1;
        i = Math.min(n, i + 2);
        out += code.slice(start, i);
        continue;
      }
      if (ch === "'" || ch === '"') {
        const quote = ch;
        const start = i;
        i += 1;
        while (i < n) {
          const c = code[i]!;
          i += 1;
          if (c === '\\') { i += 1; continue; }
          if (c === quote) break;
        }
        out += code.slice(start, i);
        continue;
      }
      if (ch === '`') {
        out += '`';
        i += 1;
        while (i < n) {
          const c = code[i]!;
          if (c === '\\') { out += code.slice(i, i + 2); i += 2; continue; }
          if (c === '`') { out += '`'; i += 1; break; }
          if (c === '$' && code[i + 1] === '{') {
            out += '${';
            i += 2;
            out += scan();
            if (code[i] === '}') { out += '}'; i += 1; }
            continue;
          }
          out += c;
          i += 1;
        }
        continue;
      }
      if (isIdentStart(ch)) {
        const start = i;
        while (i < n && isIdentPart(code[i]!)) i += 1;
        const word = code.slice(start, i);
        out += word === 'import' && nextSignificant(code, i) === '(' ? DYNAMIC_IMPORT_BLOCKED : word;
        continue;
      }
      out += ch;
      i += 1;
    }
    return out;
  };
  return scan();
}

/** Fonte do módulo do plugin com a pré-sintaxe que bloqueia `import()` dinâmico. */
export function preparePluginModuleSource(code: string): string {
  return `${DYNAMIC_IMPORT_PRELUDE}${blockDynamicImports(code)}`;
}
