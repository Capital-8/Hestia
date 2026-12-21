import { describe, expect, it } from 'vitest';
import { caixaDoComponente, ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  matrizDoComponente,
  migrateProject,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { makeEnv, P, tool } from './testEnv.ts';

/*
 * Ficha elet-posicao-teto (0.3.1), sem GPU:
 * 1) caixa envolvente das peças de forro/teto centrada no ponto clicado;
 * 2) encaixe da lâmpada A60/T8 no soquete da luminária (posição e orientação), sem cair no chão;
 * 3) projeto antigo preservando a posição salva (mesma caixa no mundo antes/depois da migração).
 */

type Ctx = ReturnType<typeof makeEnv>;

function carregar(ctx: Ctx, familia: Familia): void {
  if (!ctx.store.project.componentFamilies?.[familia.id]) {
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(familia) });
  }
}

function escolher(ctx: Ctx, familiaId: string, tipoId: string | null = null): void {
  const f = familiaDaBiblioteca(familiaId);
  if (!f) throw new Error(`família ausente: ${familiaId}`);
  carregar(ctx, f);
  ctx.options.componentFamilyId = familiaId;
  ctx.options.componentTypeId = tipoId;
  ctx.options.caixaNoForro = false;
}

function todos(ctx: Ctx, familiaId: string): Component[] {
  return Object.values(ctx.store.project.elements).filter((e): e is Component => isComponent(e) && e.familyId === familiaId);
}

function adicionar(ctx: Ctx, id: string, familiaId: string, tipoId: string | null, x: number, y: number, z: number, rotation = 0): Component {
  const f = familiaDaBiblioteca(familiaId);
  if (!f) throw new Error(`família ausente: ${familiaId}`);
  carregar(ctx, f);
  ctx.store.exec({
    type: 'addComponent',
    component: { id, kind: 'component', familyId: familiaId, typeId: tipoId, levelId: 'lv_0', x, y, z, rotation, mirrored: false, mark: id },
  });
  const c = ctx.store.project.elements[id];
  if (!isComponent(c)) throw new Error(`componente não criado: ${id}`);
  return c;
}

const bboxMundo = (ctx: Ctx, c: Component) => {
  const caixa = caixaDoComponente(ctx.store.project, c);
  if (!caixa) throw new Error(`sem caixa: ${c.id}`);
  return caixa;
};

const centroPlanta = (caixa: { min: number[]; max: number[] }) => ({
  x: (caixa.min[0]! + caixa.max[0]!) / 2,
  y: (caixa.min[1]! + caixa.max[1]!) / 2,
});

describe('elet-posicao-teto: inserção centrada no ponto clicado', () => {
  const CENTRADAS = [
    'fam_luz_plafon',
    'fam_luminaria_plafon_redondo',
    'fam_luminaria_painel_led_redondo',
    'fam_luminaria_painel_led_quadrado',
    'fam_luminaria_forro_modular',
    'fam_caixa_octogonal',
    'fam_caixa_luminaria',
    'fam_luminaria_ponto_luz_teto',
  ] as const;

  for (const id of CENTRADAS) {
    it(`${id}: o centro da caixa envolvente cai no ponto clicado (2,5; 3,5)`, () => {
      const ctx = makeEnv();
      escolher(ctx, id);
      tool('component', ctx.env).click(P(2.5, 3.5));
      const [c] = todos(ctx, id);
      expect(c, id).toBeDefined();
      const centro = centroPlanta(bboxMundo(ctx, c!));
      expect(centro.x, `${id}.x`).toBeCloseTo(2.5, 5);
      expect(centro.y, `${id}.y`).toBeCloseTo(3.5, 5);
    });
  }

  it('painel girado 90° continua centrado no ponto clicado', () => {
    const ctx = makeEnv();
    escolher(ctx, 'fam_luminaria_painel_led_quadrado');
    const t = tool('component', ctx.env);
    t.key?.('r');
    t.click(P(2.5, 3.5));
    const [c] = todos(ctx, 'fam_luminaria_painel_led_quadrado');
    const centro = centroPlanta(bboxMundo(ctx, c!));
    expect(centro.x).toBeCloseTo(2.5, 5);
    expect(centro.y).toBeCloseTo(3.5, 5);
    expect(c!.rotation).toBeCloseTo(Math.PI / 2, 9);
  });

  it('projeto antigo: a caixa no mundo não se desloca ao migrar, mas a peça nova nasce centrada', () => {
    const id = 'fam_luz_plafon';
    const velho = createEmptyProject('antigo-plafon');
    velho.componentFamilies = { [id]: { ...structuredClone(familiaDaBiblioteca(id)!), origem: 'canto' } };
    velho.elements.old = {
      id: 'old', kind: 'component', familyId: id, typeId: null, levelId: 'lv_0', order: 1,
      x: 1.5, y: 3, z: 2.4775, rotation: 0, mirrored: false, mark: '',
    };
    const antes = caixaDoComponente(velho, velho.elements.old as Component)!;
    const migrado = migrateProject(JSON.parse(JSON.stringify(velho)));
    const depois = caixaDoComponente(migrado, migrado.elements.old as Component)!;
    expect(depois.min).toEqual(antes.min);
    expect(depois.max).toEqual(antes.max);
    expect(migrado.componentFamilies?.[id]?.origem).toBe('centro');

    const ctx = makeEnv();
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(migrado.componentFamilies![id]!) });
    ctx.options.componentFamilyId = id;
    ctx.options.componentTypeId = null;
    ctx.options.caixaNoForro = false;
    tool('component', ctx.env).click(P(2.5, 3.5));
    const novo = todos(ctx, id)[0]!;
    const centro = centroPlanta(bboxMundo(ctx, novo));
    expect(centro.x).toBeCloseTo(2.5, 5);
    expect(centro.y).toBeCloseTo(3.5, 5);
  });
});

describe('elet-posicao-teto: lâmpada A60 e T8 encaixam no soquete da luminária', () => {
  const direcaoSoquete = (p: Project, c: Component) => {
    const lig = ligacoesDoComponenteNoMundo(resolverComponente(p, c), c).find((l) => l.id === 'soquete');
    if (!lig) throw new Error(`soquete ausente em ${c.id}`);
    return lig;
  };

  it('A60 clicada sobre o plafon redondo coincide com o soquete, fica deitada ao longo de +X dentro do bojo', () => {
    const ctx = makeEnv();
    const lum = adicionar(ctx, 'lum', 'fam_luminaria_plafon_redondo', null, 2, 3, 0);
    const soqueteLum = direcaoSoquete(ctx.store.project, lum);
    expect(soqueteLum.posicaoMundo).toEqual([2.096, 3.15, 2.55]);
    expect(soqueteLum.direcaoMundo).toEqual([1, 0, 0]);

    escolher(ctx, 'fam_lampada', 'a60_led');
    tool('component', ctx.env).click(P(2.3, 3.3));
    const lampada = todos(ctx, 'fam_lampada')[0]!;
    const soqueteLamp = direcaoSoquete(ctx.store.project, lampada);
    expect(soqueteLamp.posicaoMundo[0]).toBeCloseTo(soqueteLum.posicaoMundo[0], 9);
    expect(soqueteLamp.posicaoMundo[1]).toBeCloseTo(soqueteLum.posicaoMundo[1], 9);
    expect(soqueteLamp.posicaoMundo[2]).toBeCloseTo(soqueteLum.posicaoMundo[2], 9);
    // Eixo local +Z (bulbo) segue a direção do soquete da luminária (+X); a ligação da lâmpada fica oposta.
    const m = matrizDoComponente(lampada);
    expect(m[8]).toBeCloseTo(1, 9);
    expect(m[9]).toBeCloseTo(0, 9);
    expect(m[10]).toBeCloseTo(0, 9);
    expect(soqueteLamp.direcaoMundo[0]).toBeCloseTo(-1, 9);
    const caixaLampada = bboxMundo(ctx, lampada);
    const caixaLum = bboxMundo(ctx, lum);
    expect(caixaLampada.min[0]).toBeGreaterThanOrEqual(caixaLum.min[0] - 1e-6);
    expect(caixaLampada.max[0]).toBeLessThanOrEqual(caixaLum.max[0] + 1e-6);
    expect(caixaLampada.min[2]).toBeGreaterThanOrEqual(caixaLum.min[2] - 1e-6);
    expect(caixaLampada.max[2]).toBeLessThanOrEqual(caixaLum.max[2] + 1e-6);
  });

  it('T8 clicada sobre a calha T8 coincide com o soquete da ponta, fica deitada ao longo da calha e acima do piso', () => {
    const ctx = makeEnv();
    const calha = adicionar(ctx, 'calha', 'fam_luminaria_calha_t8', 't8_1x1200', 3, 4, 2.4);
    const soqueteCalha = direcaoSoquete(ctx.store.project, calha);
    expect(soqueteCalha.posicaoMundo[0]).toBeCloseTo(3, 6);
    expect(soqueteCalha.posicaoMundo[1]).toBeCloseTo(4.06, 6);
    expect(soqueteCalha.posicaoMundo[2]).toBeCloseTo(2.4301, 6);
    expect(soqueteCalha.direcaoMundo).toEqual([-1, 0, 0]);

    escolher(ctx, 'fam_lampada', 't8_600');
    tool('component', ctx.env).click(P(3, 4.06));
    const lampada = todos(ctx, 'fam_lampada')[0]!;
    const soqueteLamp = direcaoSoquete(ctx.store.project, lampada);
    expect(soqueteLamp.posicaoMundo[0]).toBeCloseTo(soqueteCalha.posicaoMundo[0], 9);
    expect(soqueteLamp.posicaoMundo[1]).toBeCloseTo(soqueteCalha.posicaoMundo[1], 9);
    expect(soqueteLamp.posicaoMundo[2]).toBeCloseTo(soqueteCalha.posicaoMundo[2], 9);
    expect(lampada.z).toBeCloseTo(2.4301, 6);
    const m = matrizDoComponente(lampada);
    expect(m[8]).toBeCloseTo(1, 6);
    expect(m[9]).toBeCloseTo(0, 6);
    expect(m[10]).toBeCloseTo(0, 6);
    const caixa = bboxMundo(ctx, lampada);
    expect(caixa.min[2]).toBeGreaterThan(1);
    expect(caixa.min[0]).toBeGreaterThanOrEqual(3 - 1e-6);
    expect(caixa.max[0]).toBeLessThanOrEqual(3.6 + 1e-6);
  });

  it('o soquete da arandela segue o eixo do sub-corpo A60 (para cima, dentro da cúpula) e a lâmpada fica contida', () => {
    const ctx = makeEnv();
    const arandela = adicionar(ctx, 'arandela', 'fam_luminaria_arandela', null, 2, 3, 0);
    const soquete = direcaoSoquete(ctx.store.project, arandela);
    // Ficha elet-soquete3: boca em [L/2, −P/2, hInst + 8] (2,06; 2,95; 1,908) e eixo +Z, igual ao sub-corpo A60.
    expect(soquete.posicaoMundo[0]).toBeCloseTo(2.06, 6);
    expect(soquete.posicaoMundo[1]).toBeCloseTo(2.95, 6);
    expect(soquete.posicaoMundo[2]).toBeCloseTo(1.908, 6);
    expect(soquete.direcaoMundo).toEqual([0, 0, 1]);
    escolher(ctx, 'fam_lampada', 'a60_led');
    tool('component', ctx.env).click(P(soquete.posicaoMundo[0], soquete.posicaoMundo[1]));
    const lampada = todos(ctx, 'fam_lampada')[0]!;
    const soqueteLamp = direcaoSoquete(ctx.store.project, lampada);
    expect(soqueteLamp.posicaoMundo[0]).toBeCloseTo(soquete.posicaoMundo[0], 6);
    expect(soqueteLamp.posicaoMundo[1]).toBeCloseTo(soquete.posicaoMundo[1], 6);
    expect(soqueteLamp.posicaoMundo[2]).toBeCloseTo(soquete.posicaoMundo[2], 6);
    const m = matrizDoComponente(lampada);
    expect(m[8]).toBeCloseTo(0, 6);
    expect(m[9]).toBeCloseTo(0, 6);
    expect(m[10]).toBeCloseTo(1, 6);
    expect(soqueteLamp.direcaoMundo[2]).toBeCloseTo(-1, 6);
    const bl = bboxMundo(ctx, lampada);
    const ba = bboxMundo(ctx, arandela);
    expect(bl.min[0]).toBeGreaterThanOrEqual(ba.min[0] - 1e-6);
    expect(bl.max[0]).toBeLessThanOrEqual(ba.max[0] + 1e-6);
    expect(bl.min[1]).toBeGreaterThanOrEqual(ba.min[1] - 1e-6);
    expect(bl.max[1]).toBeLessThanOrEqual(ba.max[1] + 1e-6);
    expect(bl.min[2]).toBeGreaterThanOrEqual(ba.min[2] - 1e-6);
    expect(bl.max[2]).toBeLessThanOrEqual(ba.max[2] + 1e-6);
  });
});
