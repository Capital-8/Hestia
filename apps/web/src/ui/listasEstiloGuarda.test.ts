// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const raiz = new URL('..', import.meta.url).pathname;

function css(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? css(p) : n.endsWith('.css') ? [p] : [];
  });
}

const styles = readFileSync(join(raiz, 'styles.css'), 'utf8');
const bloco = (seletor: string): string => {
  const esc = seletor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return styles.match(new RegExp(`(?:^|\\n)${esc}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
};

describe('listas (select): caixa robusta, igual em qualquer sistema', () => {
  const global = bloco('select:not([multiple]):not([size])');
  it('regra global: appearance none, altura mínima (nunca fixa), line-height, seta própria e reticências', () => {
    expect(global).toMatch(/appearance:\s*none/);
    expect(global).toMatch(/min-height:/);
    expect(global).toMatch(/\bheight:\s*auto/);
    expect(global).toMatch(/line-height:/);
    expect(global).toMatch(/var\(--seta-lista\)/);
    expect(global).toMatch(/text-overflow:\s*ellipsis/);
  });
  it('a seta existe nos três blocos de tema (claro, escuro automático e escuro forçado)', () => {
    expect(styles.match(/--seta-lista:/g)?.length).toBe(3);
  });
  it('.select usa altura mínima; nenhuma regra de .select/lista fixa `height` em px', () => {
    expect(bloco('.select')).toMatch(/min-height:\s*26px/);
    expect(bloco('.select')).not.toMatch(/(^|[;\s])height:\s*\d+px/);
    for (const arq of [join(raiz, 'styles.css'), ...css(join(raiz, 'ui')), join(raiz, 'ribbon.css')]) {
      for (const m of readFileSync(arq, 'utf8').matchAll(/([^{}]*\bselect\b[^{}]*|[^{}]*\.select\b[^{}]*|[^{}]*kit-lista[^{}]*)\{([^}]*)\}/g)) {
        const seletor = m[1]!.trim();
        if (/^(\/\*|@)/.test(seletor) || seletor.includes('select-all') || /user-select|--select|\.selectable/.test(seletor)) continue;
        if (!/(^|,|\s)(select|\.select|[\w.-]*select[\w.-]*)(\s|,|:|\[|$)/.test(seletor)) continue;
        expect(`${seletor} => ${m[2]}`, `${arq}`).not.toMatch(/(^|[;{\s])height:\s*\d+px/);
      }
    }
  });
  it('o diálogo de tipo não herda a grade 1fr 22px do editor de família (.fam-ctl é só do FamilyRow)', () => {
    const fam = readFileSync(join(raiz, 'ui/familia/familia.css'), 'utf8');
    expect(fam).not.toMatch(/^\.fam-ctl\s*\{/m);
  });
});
