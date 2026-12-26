import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isBeam, migrateProject, projectSheets, sheetInnerBox, type Project } from '@hestia/model';
import type { VistaDistribuivel } from '@hestia/render';
import { colunaNaOrdem, equilibrarFolhas, OCUPACAO_MINIMA_DA_FOLHA, type CaixaNaFolha } from './pranchaEquilibrio.ts';

const vista = (peca: string): VistaDistribuivel => ({ id: `${peca}:elevacao`, tipo: 'elevacao', elemento: peca, w: 100, h: 100, escala: 50, escalavel: false });
/** Folha de teste: a lista das peças; cada uma ocupa um quinto da área. */
const compor = (v: VistaDistribuivel[]): string[] | null => (v.length > 4 ? null : v.map((x) => x.elemento!));
const ocupacao = (f: string[]): number => f.length / 5;

describe('equilíbrio das folhas de um grupo', () => {
  it('passa as últimas peças para trás sem mudar a ordem nem o número de folhas', () => {
    const grupos = [['a', 'b', 'c', 'd'], ['e', 'f', 'g'], ['h', 'i']].map((g) => g.map(vista));
    const folhas = equilibrarFolhas(grupos.map((g) => g.map((v) => v.elemento!)), grupos, compor, ocupacao);
    expect(folhas).toEqual([['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']]);
    expect(folhas.every((f) => ocupacao(f) >= OCUPACAO_MINIMA_DA_FOLHA)).toBe(true);
  });

  it('não mexe quando a cascata deixaria alguma folha abaixo do mínimo', () => {
    const grupos = [['a', 'b', 'c'], ['d']].map((g) => g.map(vista));
    const originais = grupos.map((g) => g.map((v) => v.elemento!));
    expect(equilibrarFolhas(originais, grupos, compor, ocupacao)).toBe(originais);
  });

  const bloco = (peca: string | null, y: number, h: number, x = 25, w = 200): CaixaNaFolha => ({ peca, x, y, w, h });
  const margem = { x: 25, y: 10 };
  const topos = (c: CaixaNaFolha[], d: number[]): number[] => c.map((v, i) => v.y + v.h + d[i]!);

  it('a coluna da esquerda se lê na ordem das peças, com os mesmos espaços', () => {
    const c = [bloco('v40', 40, 110), bloco('v42', 290, 120), bloco('v43', 160, 118)];
    expect(topos(c, colunaNaOrdem(c, ['v40', 'v42', 'v43'], margem)!)).toEqual([410, 288, 158]);
    expect(colunaNaOrdem(c, ['v42', 'v43', 'v40'], margem)).toEqual([0, 0, 0]);
  });

  it('a coluna de tabelas desce quando o desenho que subiu a alcança; sem lugar, recusa', () => {
    const c = [bloco('a', 100, 100, 25, 300), bloco('b', 300, 100), bloco(null, 320, 80, 300, 100)];
    const d = colunaNaOrdem(c, ['a', 'b'], margem)!;
    expect(c[2]!.y + c[2]!.h + d[2]!).toBeLessThanOrEqual(c[0]!.y + d[0]!);
    const semLugar = [...c, { ...bloco(null, 10, 250, 300, 100), fixa: true }];
    expect(colunaNaOrdem(semLugar, ['a', 'b'], margem)).toBeNull();
  });

  it('nas folhas de vigas rearranjadas da casa-vitrine a numeração desce pela margem esquerda', () => {
    const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8'));
    const p = migrateProject(bruto.project ?? bruto) as Project;
    const vigas = projectSheets(p).filter((s) => /^E-2(07|08|09|16|17)$/.test(s.number));
    expect(vigas).toHaveLength(5);
    for (const s of vigas) {
      const x0 = sheetInnerBox(s).x0;
      const numeros = s.viewports
        .flatMap((v) => (v.view.kind === 'armaduraDetail' && v.view.desenho === 'elevacao' && v.at.x <= x0 + 0.01 ? [{ y: v.at.y, e: p.elements[v.view.elementId!]! }] : []))
        .sort((a, b) => b.y - a.y)
        .map(({ e }) => Number(isBeam(e) ? e.marca!.replace(/\D/g, '') : NaN));
      expect(numeros, s.number).toEqual([...numeros].sort((a, b) => a - b));
    }
  });
});
