import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./familiaCaixaria.css', import.meta.url), 'utf8');

function regra(seletor: string): string {
  const esc = seletor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return css.match(new RegExp(`${esc}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
}

describe('D20: legendas da grade de ferragens sem sobreposição no painel Fachada', () => {
  it('o botão da ferragem deixa a legenda quebrar dentro da coluna e não invade a vizinha', () => {
    const item = regra('.fam-fer-item');
    expect(item).toContain('white-space: normal');
    expect(item).toContain('min-width: 0');
    const nome = regra('.fam-fer-nome');
    expect(nome).toContain('display: block');
    expect(nome).toContain('width: 100%');
    expect(nome).toContain('overflow-wrap: anywhere');
    expect(nome).toContain('word-break: break-word');
  });
});
