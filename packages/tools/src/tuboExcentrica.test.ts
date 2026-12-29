import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP, isComponent, ProjectStore, type Component, type Familia } from '@hestia/model';
import { categoriaDaFamilia, definirAlinhamentoExcentrica, diagnosticarRede, planejarMovimentoLigado, resolverFamilia, tipoDaFamiliaDeTubo } from '@hestia/engine';
import { opcoesTubo } from './tuboTool.ts';
import { extremosDoTubo } from './tuboGeometria.ts';
import { trocarBitolaDoTubo } from './trocaBitolaAplicar.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

/*
 * Redução EXCÊNTRICA com alinhamento (ficha B6b). Decisão do dono (2026-11-26): 'fundo' por padrão no esgoto, 'topo' opcional. O trecho menor
 * fica deslocado Dx = (De - Db) / 2 do catálogo; convenção: fundo = eixo do menor ABAIXO do eixo do maior, topo = ACIMA. A rede (`diagnosticarRede`)
 * não acusa `conexao_afastada`, `incompativel` nem `conexoes_coladas` em nenhum dos dois alinhamentos. A luva de redução soldável é concêntrica
 * (sem deslocamento) e a ponta do DN maior entra na bolsa grande (recuo negativo, tubo alongado).
 */

const ESG = 'fam_pvc_esgoto_tubo_corte';
const SOL = 'fam_pvc_soldavel_tubo_corte';
const RED = 'fam_pvc_esgoto_reducao_excentrica';
const LUVA_RED = 'fam_pvc_soldavel_luva_reducao';
const TE = 'fam_pvc_esgoto_te';
const ALINHAMENTOS = ['fundo', 'topo'] as const;
type Ctx = ReturnType<typeof makeEnv>;
type Trecho = [dn: number, a: [number, number], b: [number, number]];

const familias = (): Familia[] => BIBLIOTECA_MEP as Familia[];

/** Dx (mm) do catálogo para o par `maior x menor`: (De - Db) / 2 lido do tipo da família da redução (nada de constante). */
function dx(maior: number, menor: number): number {
  const f = familias().find((x) => x.id === RED) as Familia;
  const t = f.tipos.find((x) => new RegExp(`${maior}\\s*x\\s*${menor}$`, 'i').test(x.nome));
  if (!t) throw new Error(`par ${maior}x${menor} ausente`);
  const r = resolverFamilia(f, { tipoId: t.id });
  return ((r.env.De as number) - (r.env.Db as number)) / 2;
}

function ambiente(familia: string) {
  const ctx = makeEnv();
  const falas: string[] = [];
  ctx.env.say = (m: string) => { falas.push(m); };
  ctx.env.gridStep = () => 0.01;
  ctx.env.options().componentFamilyId = familia;
  return { ctx, falas };
}

/** Um trecho por vez (cada um começa na ponta do anterior), no DN dado. */
function desenhar(ctx: Ctx, trechos: Trecho[]): void {
  for (const [dn, a, b] of trechos) {
    opcoesTubo.dn = dn;
    const t = tool('tubo', ctx.env);
    clickAt(t, a[0], a[1]);
    clickAt(t, b[0], b[1]);
    t.cancel();
  }
}

/** Uma cadeia só (um clique por vértice), no DN dado. */
function cadeia(ctx: Ctx, dn: number, pts: Array<[number, number]>): void {
  opcoesTubo.dn = dn;
  const t = tool('tubo', ctx.env);
  for (const [x, y] of pts) clickAt(t, x, y);
  t.cancel();
}

const comps = (ctx: Ctx): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const daFamilia = (ctx: Ctx, id: string): Component[] => comps(ctx).filter((c) => c.familyId === id);
const DN = (c: Component | undefined): number => Number(c?.values?.DN ?? NaN);
const L = (c: Component | undefined): number => Number(c?.values?.L ?? NaN);
const ext = (ctx: Ctx, c: Component) => extremosDoTubo(ctx.store.project, c) as NonNullable<ReturnType<typeof extremosDoTubo>>;
/** Tubo de DN `dn` na família `fam`, o que começa mais perto de x (m). */
const tuboDn = (ctx: Ctx, fam: string, dn: number, x = 0): Component => daFamilia(ctx, fam).filter((c) => DN(c) === dn).sort((u, v) => Math.abs(ext(ctx, u).a[0] - x) - Math.abs(ext(ctx, v).a[0] - x))[0] as Component;
const PROBLEMAS = ['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'ligacao_incompativel'];
const rede = (ctx: Ctx) => diagnosticarRede(ctx.store.project).filter((d) => PROBLEMAS.includes(d.codigo)).map((d) => d.codigo);
const zDe = (ctx: Ctx, c: Component): number => ext(ctx, c).a[2];

beforeEach(() => {
  opcoesTubo.dn = 100;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
});
afterEach(() => { definirAlinhamentoExcentrica(ESG, 'fundo'); });

for (const alinhamento of ALINHAMENTOS) {
  const sinal = alinhamento === 'fundo' ? -1 : 1;
  describe(`esgoto Krona, alinhamento ${alinhamento}: o trecho menor fica deslocado pelo Dx do catálogo`, () => {
    beforeEach(() => { definirAlinhamentoExcentrica(ESG, alinhamento); });

    it('100 → 75: eixo do DN 75 a Dx (13,07 mm) do eixo do DN 100, rede sem afastada, incompatível nem coladas', () => {
      const { ctx } = ambiente(ESG);
      desenhar(ctx, [[100, [0, 0], [1, 0]], [75, [1, 0], [2, 0]]]);
      expect(daFamilia(ctx, RED)).toHaveLength(1);
      expect(zDe(ctx, tuboDn(ctx, ESG, 100))).toBeCloseTo(0.5, 9);
      expect(zDe(ctx, tuboDn(ctx, ESG, 75)) - 0.5).toBeCloseTo((sinal * dx(100, 75)) / 1000, 6);
      expect(Math.abs(dx(100, 75) - 13.07)).toBeLessThan(0.05);
      expect(rede(ctx)).toEqual([]);
    });

    it('o trecho menor é paralelo ao maior (mesma cota nas duas pontas): o deslocamento não vira declividade', () => {
      const { ctx } = ambiente(ESG);
      desenhar(ctx, [[100, [0, 0], [1, 0]], [75, [1, 0], [2, 0]]]);
      const e = ext(ctx, tuboDn(ctx, ESG, 75));
      expect(e.a[2]).toBeCloseTo(e.b[2], 9);
    });

    it('200 → 150: Dx do catálogo desse par e rede limpa', () => {
      const { ctx } = ambiente(ESG);
      desenhar(ctx, [[200, [0, 0], [1, 0]], [150, [1, 0], [2, 0]]]);
      expect(zDe(ctx, tuboDn(ctx, ESG, 150)) - 0.5).toBeCloseTo((sinal * dx(200, 150)) / 1000, 6);
      expect(rede(ctx)).toEqual([]);
    });

    it('100 → 50 (par do catálogo): Dx do par e rede limpa', () => {
      const { ctx } = ambiente(ESG);
      desenhar(ctx, [[100, [0, 0], [1, 0]], [50, [1, 0], [2, 0]]]);
      expect(daFamilia(ctx, RED)).toHaveLength(1);
      expect(zDe(ctx, tuboDn(ctx, ESG, 50)) - 0.5).toBeCloseTo((sinal * dx(100, 50)) / 1000, 6);
      expect(rede(ctx)).toEqual([]);
    });

    it('100 → 75 → 50 em sequência: os deslocamentos acumulam e a rede fica limpa', () => {
      const { ctx } = ambiente(ESG);
      desenhar(ctx, [[100, [0, 0], [1, 0]], [75, [1, 0], [2, 0]], [50, [2, 0], [3, 0]]]);
      expect(daFamilia(ctx, RED)).toHaveLength(2);
      expect(zDe(ctx, tuboDn(ctx, ESG, 50)) - 0.5).toBeCloseTo((sinal * (dx(100, 75) + dx(75, 50))) / 1000, 6);
      expect(rede(ctx)).toEqual([]);
    });

    it('menor a montante (75 → 100): o maior continua no eixo da peça e o menor fica Dx do lado certo, sem afastada', () => {
      const { ctx } = ambiente(ESG);
      desenhar(ctx, [[75, [0, 0], [1, 0]], [100, [1, 0], [2, 0]]]);
      expect(zDe(ctx, tuboDn(ctx, ESG, 100)) - zDe(ctx, tuboDn(ctx, ESG, 75))).toBeCloseTo((-sinal * dx(100, 75)) / 1000, 6);
      expect(rede(ctx)).toEqual([]);
    });

    it('continuar com o mesmo DN depois da redução acompanha o eixo deslocado (nada afastado na ligação direta)', () => {
      const { ctx } = ambiente(ESG);
      desenhar(ctx, [[100, [0, 0], [1, 0]], [75, [1, 0], [2, 0]], [75, [2, 0], [3, 0]]]);
      const menores = daFamilia(ctx, ESG).filter((c) => DN(c) === 75);
      expect(menores).toHaveLength(2);
      expect(new Set(menores.map((c) => Math.round(zDe(ctx, c) * 1e6))).size).toBe(1);
      expect(rede(ctx)).toEqual([]);
    });

    it('cadeia com cotovelo depois da redução: o joelho e o trecho seguinte ficam no eixo deslocado', () => {
      const { ctx } = ambiente(ESG);
      desenhar(ctx, [[100, [0, 0], [1, 0]]]);
      cadeia(ctx, 75, [[1, 0], [2, 0], [2, 1]]);
      expect(daFamilia(ctx, RED)).toHaveLength(1);
      expect(daFamilia(ctx, 'fam_pvc_esgoto_joelho90')).toHaveLength(1);
      expect(rede(ctx)).toEqual([]);
    });

    it('com declividade de 2 %: o deslocamento é perpendicular ao eixo inclinado e a rede segue limpa', () => {
      const { ctx } = ambiente(ESG);
      opcoesTubo.declividade = 2;
      desenhar(ctx, [[100, [0, 0], [1, 0]], [75, [1, 0], [2, 0]]]);
      expect(daFamilia(ctx, RED)).toHaveLength(1);
      expect(rede(ctx)).toEqual([]);
      expect(diagnosticarRede(ctx.store.project).filter((d) => d.codigo === 'inclinacao_fora_limite')).toEqual([]);
    });
  });
}

describe('soldável Krona: luva de redução concêntrica com a ponta do maior dentro da bolsa grande', () => {
  for (const [maior, menor] of [[32, 25], [25, 20]] as const) {
    it(`${maior} → ${menor}: sem deslocamento de eixo, tubo maior alongado até o fundo da bolsa e rede limpa`, () => {
      const { ctx } = ambiente(SOL);
      desenhar(ctx, [[maior, [0, 0], [1, 0]], [menor, [1, 0], [2, 0]]]);
      expect(daFamilia(ctx, LUVA_RED)).toHaveLength(1);
      expect(zDe(ctx, tuboDn(ctx, SOL, maior))).toBeCloseTo(0.5, 9);
      expect(zDe(ctx, tuboDn(ctx, SOL, menor))).toBeCloseTo(0.5, 9);
      expect(rede(ctx)).toEqual([]);
    });
  }

  it('25 → 20: o tubo DN 25 é ALONGADO além do ponto de encontro (recuo negativo em aparar), sem passar do L máximo da família', () => {
    const { ctx } = ambiente(SOL);
    desenhar(ctx, [[25, [0, 0], [1, 0]], [20, [1, 0], [2, 0]]]);
    const t = tuboDn(ctx, SOL, 25);
    expect(L(t)).toBeGreaterThan(1000);
    expect(L(t)).toBeCloseTo(1018.6, 1);
    const max = (ctx.store.project.componentFamilies?.[SOL]?.parametros.find((q) => q.id === 'L')?.max ?? Infinity) as number;
    expect(L(t)).toBeLessThanOrEqual(max);
  });

  it('o alongamento não passa do L máximo: tubo de 6 m com a bolsa a mais é BLOQUEADO com motivo, nada gravado', () => {
    const { ctx, falas } = ambiente(SOL);
    desenhar(ctx, [[25, [0, 0], [5.995, 0]]]);
    const antes = comps(ctx).length;
    desenhar(ctx, [[20, [5.995, 0], [8, 0]]]);
    expect(comps(ctx)).toHaveLength(antes);
    expect(falas.join(' ')).toMatch(/Bloqueado: .*comprimento máximo da família/);
  });

  it('o campo de alinhamento não altera a luva: fundo e topo dão a mesma geometria (família sem Dx)', () => {
    const { ctx } = ambiente(SOL);
    expect(definirAlinhamentoExcentrica(SOL, 'topo')).toBe(false);
    desenhar(ctx, [[32, [0, 0], [1, 0]], [25, [1, 0], [2, 0]]]);
    expect(rede(ctx)).toEqual([]);
  });
});

describe('troca de bitola com redução excêntrica (F1)', () => {
  for (const alinhamento of ALINHAMENTOS) {
    const sinal = alinhamento === 'fundo' ? -1 : 1;
    it(`${alinhamento}: trocar o trecho do meio de DN 100 para 75 insere duas reduções, desloca o trecho e a rede fica limpa`, () => {
      definirAlinhamentoExcentrica(ESG, alinhamento);
      const { ctx } = ambiente(ESG);
      cadeia(ctx, 100, [[0, 0], [1, 0], [2, 0], [3, 0]]);
      const meio = daFamilia(ctx, ESG).find((c) => { const e = ext(ctx, c); return e.a[0] < 1.5 && e.b[0] > 1.5; }) as Component;
      expect(meio).toBeDefined();
      expect(trocarBitolaDoTubo(ctx.env, meio.id, 75).ok).toBe(true);
      expect(daFamilia(ctx, RED)).toHaveLength(2);
      expect(zDe(ctx, ctx.store.project.elements[meio.id] as Component) - 0.5).toBeCloseTo((sinal * dx(100, 75)) / 1000, 6);
      expect(rede(ctx)).toEqual([]);
    });

    it(`${alinhamento}: trecho que sai de um joelho (tubo curto de DN 100 + redução + menor deslocado), rede limpa e um passo de desfazer`, () => {
      definirAlinhamentoExcentrica(ESG, alinhamento);
      const { ctx } = ambiente(ESG);
      cadeia(ctx, 100, [[0, 0], [1, 0], [1, 1]]);
      const segundo = daFamilia(ctx, ESG).find((c) => Math.abs(ext(ctx, c).b[1] - ext(ctx, c).a[1]) > 0.5) as Component;
      const antes = comps(ctx).length;
      expect(trocarBitolaDoTubo(ctx.env, segundo.id, 75).ok).toBe(true);
      expect(daFamilia(ctx, RED)).toHaveLength(1);
      expect(zDe(ctx, ctx.store.project.elements[segundo.id] as Component) - 0.5).toBeCloseTo((sinal * dx(100, 75)) / 1000, 6);
      expect(rede(ctx)).toEqual([]);
      ctx.store.undo();
      expect(comps(ctx)).toHaveLength(antes);
    });
  }

  it('soldável: trocar o trecho do meio de 32 para 25 alonga os vizinhos até o fundo da bolsa e a rede fica limpa', () => {
    const { ctx } = ambiente(SOL);
    cadeia(ctx, 32, [[0, 0], [1, 0], [2, 0], [3, 0]]);
    const meio = daFamilia(ctx, SOL).find((c) => { const e = ext(ctx, c); return e.a[0] < 1.5 && e.b[0] > 1.5; }) as Component;
    expect(meio).toBeDefined();
    expect(trocarBitolaDoTubo(ctx.env, meio.id, 25).ok).toBe(true);
    expect(daFamilia(ctx, LUVA_RED)).toHaveLength(2);
    expect(rede(ctx)).toEqual([]);
  });
});

describe('Mover mantém o deslocamento do trecho menor ligado à redução', () => {
  for (const alinhamento of ALINHAMENTOS) {
    it(`${alinhamento}: mover o trecho maior (e a redução com ele) ao longo do eixo estica o menor sem afastada`, () => {
      definirAlinhamentoExcentrica(ESG, alinhamento);
      const { ctx } = ambiente(ESG);
      desenhar(ctx, [[100, [0, 0], [1, 0]], [75, [1, 0], [2, 0]]]);
      const maior = tuboDn(ctx, ESG, 100);
      const menor = tuboDn(ctx, ESG, 75);
      const zAntes = zDe(ctx, menor);
      const plano = planejarMovimentoLigado(ctx.store.project, [maior.id], [0.2, 0, 0]);
      expect(plano.bloqueado).toBeUndefined();
      expect(plano.desfeitas).toEqual([]);
      const s = new ProjectStore(ctx.store.project);
      for (const c of plano.comandos) s.exec(c);
      const depois = diagnosticarRede(s.project).filter((d) => PROBLEMAS.includes(d.codigo));
      expect(depois).toEqual([]);
      const e = extremosDoTubo(s.project, s.project.elements[menor.id] as Component) as NonNullable<ReturnType<typeof extremosDoTubo>>;
      expect(e.a[2]).toBeCloseTo(zAntes, 9);
    });
  }
});

describe('derivação com DN diferente (a F6a bloqueava; agora fecha)', () => {
  for (const alinhamento of ALINHAMENTOS) {
    it(`${alinhamento}: esgoto, ramal DN 75 do meio de um DN 100 recebe tê, tubo curto, redução e fecha sem afastada`, () => {
      definirAlinhamentoExcentrica(ESG, alinhamento);
      const { ctx } = ambiente(ESG);
      desenhar(ctx, [[100, [0, 0], [4, 0]]]);
      desenhar(ctx, [[75, [2, 0], [2, 2]]]);
      expect(daFamilia(ctx, TE)).toHaveLength(1);
      expect(daFamilia(ctx, RED)).toHaveLength(1);
      expect(rede(ctx)).toEqual([]);
      const ramal = tuboDn(ctx, ESG, 75);
      const sinal = alinhamento === 'fundo' ? -1 : 1;
      expect(zDe(ctx, ramal) - 0.5).toBeCloseTo((sinal * dx(100, 75)) / 1000, 6);
    });
  }

  it('soldável: ramal DN 25 do meio de um DN 32 recebe tê e luva de redução e fecha sem afastada', () => {
    const { ctx } = ambiente(SOL);
    desenhar(ctx, [[32, [0, 0], [4, 0]]]);
    desenhar(ctx, [[25, [2, 0], [2, 2]]]);
    expect(daFamilia(ctx, LUVA_RED)).toHaveLength(1);
    expect(rede(ctx)).toEqual([]);
  });

  it('o ramal DN 100 chegando no meio de um DN 75 em outra cota: o desnível da redução é absorvido pela prumada', () => {
    const { ctx } = ambiente(ESG);
    desenhar(ctx, [[100, [0, 0], [4, 0]]]);
    opcoesTubo.z = 1.5;
    desenhar(ctx, [[75, [0, 3], [4, 3]]]);
    opcoesTubo.z = 0.5;
    desenhar(ctx, [[100, [2, 0], [2, 3]]]);
    expect(daFamilia(ctx, RED).length).toBeGreaterThanOrEqual(1);
    expect(rede(ctx)).toEqual([]);
  });
});

describe('ponta fixa nos dois lados: fecha ou bloqueia com motivo e sugestão (nunca grava afastado)', () => {
  it('DN 75 entre dois DN 100 abertos: os dois nós exigem o MESMO deslocamento, o trecho desloca inteiro e fecha', () => {
    const { ctx } = ambiente(ESG);
    desenhar(ctx, [[100, [0, 0], [1, 0]], [100, [3, 0], [4, 0]]]);
    desenhar(ctx, [[75, [1, 0], [3, 0]]]);
    expect(daFamilia(ctx, RED)).toHaveLength(2);
    expect(zDe(ctx, tuboDn(ctx, ESG, 75)) - 0.5).toBeCloseTo(-dx(100, 75) / 1000, 6);
    expect(rede(ctx)).toEqual([]);
  });

  it('DN 75 entre um DN 100 e um DN 75 já fixos, trecho curto: o desnível inclinaria demais e BLOQUEIA com motivo e sugestão', () => {
    const { ctx, falas } = ambiente(ESG);
    desenhar(ctx, [[100, [0, 0], [1, 0]], [75, [1.4, 0], [3, 0]]]);
    const antes = comps(ctx).length;
    desenhar(ctx, [[75, [1, 0], [1.4, 0]]]);
    expect(comps(ctx)).toHaveLength(antes);
    const fala = falas.join(' ');
    expect(fala).toMatch(/Bloqueado: A redução excêntrica desloca o eixo do trecho menor/);
    expect(fala).toMatch(/Sugestão:/);
  });

  it('o mesmo par com folga de comprimento (4 m) fecha com leve inclinação e sem afastada', () => {
    const { ctx } = ambiente(ESG);
    desenhar(ctx, [[100, [0, 0], [1, 0]], [75, [5, 0], [7, 0]]]);
    desenhar(ctx, [[75, [1, 0], [5, 0]]]);
    expect(daFamilia(ctx, RED)).toHaveLength(1);
    expect(rede(ctx)).toEqual([]);
  });
});

describe('o alinhamento do tipo vale só para o que for desenhado depois', () => {
  it('trocar para topo no meio do desenho: o já traçado fica como está e o novo usa o outro lado, tudo sem afastada', () => {
    const { ctx } = ambiente(ESG);
    desenhar(ctx, [[100, [0, 0], [1, 0]], [75, [1, 0], [2, 0]]]);
    const zFundo = zDe(ctx, tuboDn(ctx, ESG, 75));
    definirAlinhamentoExcentrica(ESG, 'topo');
    expect(zDe(ctx, tuboDn(ctx, ESG, 75))).toBe(zFundo);
    desenhar(ctx, [[100, [0, 3], [1, 3]], [75, [1, 3], [2, 3]]]);
    const menores = daFamilia(ctx, ESG).filter((c) => DN(c) === 75);
    const zs = menores.map((c) => zDe(ctx, c)).sort((u, v) => u - v);
    expect(zs[1]! - zs[0]!).toBeCloseTo((2 * dx(100, 75)) / 1000, 6);
    expect(rede(ctx)).toEqual([]);
  });

  it('o tipo do trecho é o da Krona (campo lido de tiposTubulacao): o padrão do esgoto é fundo', () => {
    expect(tipoDaFamiliaDeTubo(ESG)?.alinhamentoExcentrica).toBe('fundo');
    expect(categoriaDaFamilia(RED)?.categoria).toBe('reducao');
  });
});

describe('ferramentas da F6a sobre o trecho menor deslocado', () => {
  it('Estender um ramal DN 75 fixo na MESMA cota do eixo do DN 100 BLOQUEIA (a redução exige Dx de desnível que a ponta fixa não tem), com motivo e sugestão', () => {
    const { ctx } = ambiente(ESG);
    desenhar(ctx, [[100, [0, 0], [3, 0]], [75, [1.5, -2], [1.5, -0.8]]]);
    ctx.options.trimMode = 'unico';
    const falas: string[] = [];
    ctx.env.say = (m: string) => { falas.push(m); };
    const antes = comps(ctx).length;
    const t = tool('trim', ctx.env);
    clickAt(t, 1, 0);
    clickAt(t, 1.5, -2);
    expect(comps(ctx)).toHaveLength(antes);
    expect(falas.join(' ')).toMatch(/Bloqueado: A redução excêntrica desloca o eixo do trecho menor 13,1 mm/);
    expect(falas.join(' ')).toMatch(/Sugestão:/);
  });

  /** Rede DN 100 (0 a 1) + redução + DN 75 (1 a 3), esgoto Krona, alinhamento dado. */
  const reduzida = (alinhamento: 'fundo' | 'topo'): Ctx => {
    definirAlinhamentoExcentrica(ESG, alinhamento);
    const { ctx } = ambiente(ESG);
    desenhar(ctx, [[100, [0, 0], [1, 0]], [75, [1, 0], [3, 0]]]);
    return ctx;
  };

  for (const alinhamento of ALINHAMENTOS) {
    it(`${alinhamento}: pegador da ponta livre do DN 75 estica o trecho no mesmo eixo, sem afastada`, () => {
      const ctx = reduzida(alinhamento);
      const menor = tuboDn(ctx, ESG, 75);
      const z = zDe(ctx, menor);
      ctx.env.setSelection([menor.id]);
      const s = tool('select', ctx.env);
      s.move(P(3, 0));
      s.down?.(P(3, 0));
      s.drag?.(P(3.6, 0));
      s.up?.(P(3.6, 0));
      const e = ext(ctx, ctx.store.project.elements[menor.id] as Component);
      expect(e.b[0]).toBeCloseTo(3.6, 3);
      expect(e.b[2]).toBeCloseTo(z, 6);
      expect(rede(ctx)).toEqual([]);
    });

    it(`${alinhamento}: Dividir o DN 75 deslocado com luva mantém o eixo e a rede limpa`, () => {
      const ctx = reduzida(alinhamento);
      const menor = tuboDn(ctx, ESG, 75);
      const z = zDe(ctx, menor);
      ctx.options.splitTuboInserir = 'luva';
      clickAt(tool('split', ctx.env), 2.2, 0);
      const menores = daFamilia(ctx, ESG).filter((c) => DN(c) === 75);
      expect(menores).toHaveLength(2);
      expect(menores.every((c) => Math.abs(zDe(ctx, c) - z) < 1e-6)).toBe(true);
      expect(rede(ctx)).toEqual([]);
    });

    it(`${alinhamento}: Estender um ramal DN 75 até o meio de um DN 100 (Aparar/Estender) fecha com tê, redução e rede limpa`, () => {
      definirAlinhamentoExcentrica(ESG, alinhamento);
      const { ctx } = ambiente(ESG);
      desenhar(ctx, [[100, [0, 0], [3, 0]]]);
      // O ramal já existente fica na cota em que a redução o deixa (eixo do menor a Dx do maior): ponta fixa, só fecha se as cotas casam.
      opcoesTubo.z = 0.5 + ((alinhamento === 'fundo' ? -1 : 1) * dx(100, 75)) / 1000;
      desenhar(ctx, [[75, [1.5, -2], [1.5, -0.8]]]);
      opcoesTubo.z = 0.5;
      ctx.options.trimMode = 'unico';
      const falas: string[] = [];
      ctx.env.say = (m: string) => { falas.push(m); };
      const t = tool('trim', ctx.env);
      clickAt(t, 1, 0);
      clickAt(t, 1.5, -2);
      expect(falas.join(' ')).not.toMatch(/Bloqueado/);
      expect(daFamilia(ctx, TE)).toHaveLength(1);
      expect(daFamilia(ctx, RED)).toHaveLength(1);
      expect(rede(ctx)).toEqual([]);
    });
  }
});
