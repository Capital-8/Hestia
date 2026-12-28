import { describe, expect, it } from 'vitest';
import { conferirDentroDaConstrucao, diagnosticarRede } from '@hestia/engine';
import { familiaDaBiblioteca, isComponent, makeLevel, makeSlab, type Component, type SlabType } from '@hestia/model';
import { LigarTool } from './ligarTool.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { extremosDoTubo } from './tuboGeometria.ts';
import { makeEnv, P, tool } from './testEnv.ts';

/* Luminárias de teto em sequência: o clique é na luminária, a ligação sai da caixa dela e o eletroduto fica dentro da laje. */

const POSICOES = [[1, 2], [4, 2], [7, 3.5], [7.6, 0.5]] as const;

function cena(familiaId = 'fam_luz_plafon') {
  const ctx = makeEnv();
  const f = familiaDaBiblioteca(familiaId)!;
  ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  ctx.store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }) });
  ctx.store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 }) });
  const camada = (fn: 'finish1' | 'structure' | 'finish2', thickness: number) => ({ function: fn, materialId: 'mat_concreto_armado', thickness, wraps: false });
  const tipo: SlabType = { id: 'ls_t', name: 'Laje', code: 'L', description: '', cost: 0, layers: [camada('finish1', 0.05), camada('structure', 0.145), camada('finish2', 0.005)] };
  ctx.store.exec({ type: 'upsertSlabType', slabType: tipo });
  ctx.store.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: tipo.id, levelId: 'lv_1', boundary: [{ x: -1, y: -1 }, { x: 13, y: -1 }, { x: 13, y: 6 }, { x: -1, y: 6 }] }) });
  ctx.options.componentFamilyId = f.id;
  ctx.options.componentTypeId = null;
  const inserir = tool('component', ctx.env);
  for (const [x, y] of POSICOES) inserir.click(P(x, y));
  return ctx;
}

const pecas = (ctx: ReturnType<typeof cena>): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const usadas = (c: Component): number => Object.keys(c.ligacoes ?? {}).length;

function ligar(ctx: ReturnType<typeof cena>, i: number, j: number, desvio = 0): void {
  const t = new LigarTool(ctx.env);
  t.start();
  const [a, b] = [POSICOES[i]!, POSICOES[j]!];
  t.move(P(a[0] + desvio, a[1])); t.click(P(a[0] + desvio, a[1]));
  t.move(P(b[0] + desvio, b[1])); t.click(P(b[0] + desvio, b[1]));
  expect(t.blocked()).toBe(false);
  t.confirm();
}

describe('Ligar luminárias em sequência pelas caixas', () => {
  for (const familiaId of ['fam_eletrica_tubo_corte', 'fam_eletroduto_corrugado_amarelo']) {
    it(`quatro luminárias, ${familiaId}: a do meio recebe três ligações, tudo dentro da laje`, () => {
      const antes = opcoesEletroduto.familiaId;
      opcoesEletroduto.familiaId = familiaId;
      try {
        const ctx = cena();
        ligar(ctx, 0, 1);
        ligar(ctx, 1, 2, 0.12);
        ligar(ctx, 1, 3);
        const lum = pecas(ctx).filter((c) => c.familyId === 'fam_luz_plafon');
        const caixas = lum.map((l) => ctx.store.project.elements[l.caixaId!] as Component);
        expect(lum.map(usadas)).toEqual([0, 0, 0, 0]);
        expect(caixas.map(usadas)).toEqual([1, 3, 1, 1]);
        const raio = 0.0125;
        for (const c of pecas(ctx)) {
          const e = extremosDoTubo(ctx.store.project, c);
          if (e) expect(conferirDentroDaConstrucao(ctx.store.project, 'lv_0', [{ a: e.a, b: e.b }], raio)).toBeNull();
        }
        const soltas = diagnosticarRede(ctx.store.project).filter((d) => d.codigo !== 'ligacao_aberta');
        expect(soltas).toEqual([]);
      } finally {
        opcoesEletroduto.familiaId = antes;
      }
    });
  }

  it('a primeira opção fica dentro da laje; as que saem dela vêm por último', () => {
    const ctx = cena();
    const t = new LigarTool(ctx.env);
    t.start();
    t.click(P(1, 2));
    t.click(P(4, 2));
    const estado = t as unknown as { alternativas: Array<{ fantasmas: Array<{ a: [number, number, number]; b: [number, number, number] }> }> };
    const fora = estado.alternativas.map((a) => conferirDentroDaConstrucao(ctx.store.project, 'lv_0', a.fantasmas, 0.0125) !== null);
    expect(fora[0]).toBe(false);
    expect(fora).toEqual([...fora].sort());
  });

  it('a alça 3D da luminária também parte da caixa', () => {
    const ctx = cena();
    const lum = pecas(ctx).find((c) => c.familyId === 'fam_luz_plafon')!;
    const t = new LigarTool(ctx.env);
    t.start();
    expect(t.iniciarNaLigacao(lum.id, 'eletroduto')).toBe(true);
    expect((t as unknown as { origem: { componentId: string } }).origem.componentId).toBe(lum.caixaId);
  });
});
