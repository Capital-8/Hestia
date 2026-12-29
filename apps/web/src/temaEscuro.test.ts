import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * O tema escolhido no programa (`data-theme` na raiz) vale mais que o do sistema operacional. Regra escura solta dentro
 * de `@media (prefers-color-scheme: dark)` vaza para o tema claro; sem `color-scheme: light`, os controles nativos
 * (caixas de seleção) também saem escuros, porque o `index.html` declara "light dark".
 */

const RAIZ = fileURLToPath(new URL('.', import.meta.url));
const FOLHAS = readdirSync(RAIZ, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.css'));
const ler = (f: string): string => readFileSync(`${RAIZ}${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Conteúdo de cada `@media (prefers-color-scheme: dark)`, respeitando as chaves aninhadas. */
function blocosDoSistemaEscuro(css: string): string[] {
  return [...css.matchAll(/@media[^{]*prefers-color-scheme:\s*dark[^{]*\{/g)].map((m) => {
    const inicio = m.index + m[0].length;
    let fim = inicio;
    for (let nivel = 1; fim < css.length && nivel > 0; fim++) nivel += css[fim] === '{' ? 1 : css[fim] === '}' ? -1 : 0;
    return css.slice(inicio, fim - 1);
  });
}

const seletores = (bloco: string): string[] =>
  [...bloco.matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap((m) => m[1]!.split(',').map((s) => s.trim()));

describe('tema do programa acima do tema do sistema', () => {
  it('o tema claro fixa color-scheme: light (caixas de seleção claras com o sistema escuro)', () => {
    expect(ler('styles.css')).toMatch(/:root\[data-theme='light'\]\s*\{[^}]*color-scheme:\s*light;/);
  });

  it('toda regra do sistema escuro respeita o tema claro escolhido e tem par para o tema escuro', () => {
    let regras = 0;
    for (const folha of FOLHAS) {
      const css = ler(folha);
      for (const seletor of blocosDoSistemaEscuro(css).flatMap(seletores)) {
        regras++;
        expect(seletor, folha).toMatch(/^:root:not\(\[data-theme='light'\]\)/);
        expect(css, folha).toContain(seletor.replace(":root:not([data-theme='light'])", ":root[data-theme='dark']"));
      }
    }
    expect(regras).toBeGreaterThanOrEqual(5);
  });

  it('a cota aberta para edição no 3D mantém o texto legível com o mouse em cima', () => {
    const css = ler('styles.css');
    const regra = css.match(/\.cota3d-edita,\s*\.cota3d-edita:hover\s*\{[^}]*\}/);
    expect(regra?.[0]).toMatch(/background:\s*transparent;[^}]*color:\s*var\(--fg\);/);
    expect(regra!.index!).toBeGreaterThan(css.indexOf('.cota3d:hover'));
  });
});
