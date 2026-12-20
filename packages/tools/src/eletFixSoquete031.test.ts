import { describe, expect, it } from 'vitest';
import { caixaDoComponente, ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import {
  createEmptyProject,
  deslocamentoAteOTetoMm,
  familiaDaBiblioteca,
  isComponent,
  matrizDoComponente,
  zInicialNoNivel,
  type Component,
  type Familia,
} from '@hestia/model';
import { ajustarLampadaAoSoqueteDetalhado } from './encaixeSoquete.ts';
import { makeEnv, P, tool } from './testEnv.ts';

/*
 * Ficha elet-fix-soquete (0.3.1), testes de CPU:
 * 1) lâmpada avulsa sem soquete usa a altura apontada ou a altura padrão do tipo (A60 2,20 m; T8 2,40 m), nunca z = 0;
 * 2) soquete GU10 de spot não recebe A60 (avisa GU10) e recebe GU10; A60 continua no padrão E27;
 * 3) calha T8 tem bocais G13 nas duas pontas: a T8 encaixa deitada ao longo da calha;
 * 4) lâmpada no plafon fica abaixo da face inferior (eixo +Z da lâmpada para baixo), sem invadir o corpo;
 * 5) forro modular embutido fica com a face inferior rente à face inferior do forro (sem o recuo de 18 mm).
 * Medidas esperadas são literais escritos à mão; nada é calculado pelo código testado.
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

function soqueteDe(ctx: Ctx, c: Component) {
  const ligs = ligacoesDoComponenteNoMundo(resolverComponente(ctx.store.project, c), c).filter((l) => l.id === 'soquete' || l.sistema === 'Soquete');
  return ligs;
}

const caixaMundo = (ctx: Ctx, c: Component) => {
  const caixa = caixaDoComponente(ctx.store.project, c);
  if (!caixa) throw new Error(`sem caixa: ${c.id}`);
  return caixa;
};

describe('elet-fix-soquete: lâmpada avulsa solta e superfície apontada', () => {
  it('A60 sem soquete nasce a 2,20 m (nunca no piso)', () => {
    const ctx = makeEnv();
    escolher(ctx, 'fam_lampada', 'a60_led');
    tool('component', ctx.env).click(P(5, 1.5));
    const [lampada] = todos(ctx, 'fam_lampada');
    expect(lampada).toBeDefined();
    expect(lampada!.z).toBe(2.2);
    expect(caixaMundo(ctx, lampada!).min[2]).toBeCloseTo(2.2, 6);
    expect(caixaMundo(ctx, lampada!).max[2]).toBeCloseTo(2.308, 6);
  });

  it('T8 600 sem soquete nasce a 2,40 m (nunca no piso)', () => {
    const ctx = makeEnv();
    escolher(ctx, 'fam_lampada', 't8_600');
    tool('component', ctx.env).click(P(6, 3));
    const [lampada] = todos(ctx, 'fam_lampada');
    expect(lampada).toBeDefined();
    expect(lampada!.z).toBe(2.4);
    expect(caixaMundo(ctx, lampada!).min[2]).toBeCloseTo(2.4, 6);
    expect(caixaMundo(ctx, lampada!).max[2]).toBeCloseTo(3.0, 6);
  });

  it('a cota apontada (superfície/ligação) prevalece sobre a altura padrão', () => {
    const ctx = makeEnv();
    const familia = familiaDaBiblioteca('fam_lampada')!;
    const c: Component = {
      id: 'lamp', kind: 'component', familyId: 'fam_lampada', typeId: 'a60_led', levelId: 'lv_0', order: 1,
      x: 2, y: 2, z: 0.9, rotation: 0, mirrored: false, mark: '',
    };
    const r = ajustarLampadaAoSoqueteDetalhado(ctx.store.project, familia, c, { levelId: 'lv_0' });
    expect(r.situacao).toBe('solta');
    expect(r.componente.z).toBe(0.9);
    expect(r.componente).toBe(c);
  });
});

describe('elet-fix-soquete: soquete GU10 x A60 e aviso do tipo necessário', () => {
  const SPOTS = [
    ['fam_luminaria_spot_embutido', 3.045, 2.045, 2.5],
    ['fam_luminaria_spot_sobrepor', 3.045, 2.045, 2.5],
    ['fam_luminaria_spot_trilho', 3.03, 2.03, 2.5],
  ] as const;

  for (const [familiaId, sx, sy, sz] of SPOTS) {
    it(`${familiaId}: GU10 encaixa e A60 é recusada com o tipo GU10 exigido`, () => {
      const ctx = makeEnv();
      const spot = adicionar(ctx, 'spot', familiaId, null, 3, 2, 0);
      const [soquete] = soqueteDe(ctx, spot);
      expect(soquete).toBeDefined();
      expect(soquete!.posicaoMundo[0]).toBeCloseTo(sx, 6);
      expect(soquete!.posicaoMundo[1]).toBeCloseTo(sy, 6);
      expect(soquete!.posicaoMundo[2]).toBeCloseTo(sz, 6);

      const familiaLampada = familiaDaBiblioteca('fam_lampada')!;
      const base: Omit<Component, 'typeId'> = {
        id: 'lamp', kind: 'component', familyId: 'fam_lampada', levelId: 'lv_0', order: 1,
        x: sx, y: sy, z: 0, rotation: 0, mirrored: false, mark: '',
      };
      const a60 = ajustarLampadaAoSoqueteDetalhado(ctx.store.project, familiaLampada, { ...base, typeId: 'a60_led' }, { levelId: 'lv_0' });
      expect(a60.situacao).toBe('soquete_incompativel');
      expect(a60.tipoNecessario).toBe('GU10');
      expect(a60.baseNecessaria).toBe('GU10');
      expect(a60.componente.z).toBe(2.2);

      const gu10 = ajustarLampadaAoSoqueteDetalhado(ctx.store.project, familiaLampada, { ...base, typeId: 'gu10' }, { levelId: 'lv_0' });
      expect(gu10.situacao).toBe('encaixada');
      expect(gu10.componente.x).toBeCloseTo(sx, 6);
      expect(gu10.componente.y).toBeCloseTo(sy, 6);
      expect(gu10.componente.z).toBeCloseTo(sz, 6);
      const m = matrizDoComponente(gu10.componente);
      expect(m[10]).toBeCloseTo(-1, 6);
    });
  }

  it('a mensagem ao usuário informa GU10 quando a A60 é clicada perto de spot GU10', () => {
    const ctx = makeEnv();
    const spot = adicionar(ctx, 'spot', 'fam_luminaria_spot_embutido', 'dn20', 3, 2, 0.0575);
    const [soquete] = soqueteDe(ctx, spot);
    expect(soquete).toBeDefined();
    const falas: string[] = [];
    ctx.env.say = (m) => { falas.push(m); };
    escolher(ctx, 'fam_lampada', 'a60_led');
    const t = tool('component', ctx.env);
    t.click(P(soquete!.posicaoMundo[0], soquete!.posicaoMundo[1]));
    expect(falas.some((m) => /GU10/.test(m))).toBe(true);
    const [lampada] = todos(ctx, 'fam_lampada');
    expect(lampada!.z).toBe(2.2);

    // Com o tipo GU10 a mesma posição encaixa no soquete do spot.
    escolher(ctx, 'fam_lampada', 'gu10');
    tool('component', ctx.env).click(P(soquete!.posicaoMundo[0], soquete!.posicaoMundo[1]));
    const gu10 = todos(ctx, 'fam_lampada').find((c) => c.typeId === 'gu10')!;
    const [soqueteGu10] = soqueteDe(ctx, gu10);
    expect(soqueteGu10).toBeDefined();
    expect(soqueteGu10!.posicaoMundo[0]).toBeCloseTo(soquete!.posicaoMundo[0], 6);
    expect(soqueteGu10!.posicaoMundo[1]).toBeCloseTo(soquete!.posicaoMundo[1], 6);
    expect(soqueteGu10!.posicaoMundo[2]).toBeCloseTo(soquete!.posicaoMundo[2], 6);
    expect(matrizDoComponente(gu10)[10]).toBeCloseTo(-1, 6);
  });
});

describe('elet-fix-soquete: calha T8 com soquetes nas duas pontas', () => {
  it('t8_1x600 tem dois bocais G13 no eixo dos tubos e a T8 600 encaixa deitada dentro da calha', () => {
    const ctx = makeEnv();
    const calha = adicionar(ctx, 'calha', 'fam_luminaria_calha_t8', 't8_1x600', 4, 2, 2.4875);
    const sockets = soqueteDe(ctx, calha);
    expect(sockets.map((s) => s.id)).toEqual(['soquete', 'soquete_dir']);
    expect(sockets[0]!.posicaoMundo[0]).toBeCloseTo(4, 6);
    expect(sockets[0]!.posicaoMundo[1]).toBeCloseTo(2.06, 6);
    expect(sockets[0]!.posicaoMundo[2]).toBeCloseTo(2.5176, 6);
    expect(sockets[0]!.direcaoMundo).toEqual([-1, 0, 0]);
    expect(sockets[1]!.posicaoMundo[0]).toBeCloseTo(4.6, 6);
    expect(sockets[1]!.posicaoMundo[1]).toBeCloseTo(2.06, 6);
    expect(sockets[1]!.posicaoMundo[2]).toBeCloseTo(2.5176, 6);
    expect(sockets[1]!.direcaoMundo).toEqual([1, 0, 0]);

    escolher(ctx, 'fam_lampada', 't8_600');
    tool('component', ctx.env).click(P(4.3, 2.06));
    const [lampada] = todos(ctx, 'fam_lampada');
    expect(lampada).toBeDefined();
    const [soqueteLamp] = soqueteDe(ctx, lampada!);
    expect(soqueteLamp).toBeDefined();
    expect(soqueteLamp!.posicaoMundo[0]).toBeCloseTo(4, 6);
    expect(soqueteLamp!.posicaoMundo[1]).toBeCloseTo(2.06, 6);
    expect(soqueteLamp!.posicaoMundo[2]).toBeCloseTo(2.5176, 6);
    const m = matrizDoComponente(lampada!);
    expect(m[8]).toBeCloseTo(1, 6);
    expect(m[9]).toBeCloseTo(0, 6);
    expect(m[10]).toBeCloseTo(0, 6);
    const caixa = caixaMundo(ctx, lampada!);
    expect(caixa.min[0]).toBeGreaterThanOrEqual(4 - 1e-6);
    expect(caixa.max[0]).toBeLessThanOrEqual(4.6 + 1e-6);
    expect(caixa.min[2]).toBeGreaterThanOrEqual(2.4875 - 1e-6);
    expect(caixa.max[2]).toBeLessThanOrEqual(2.5575 + 1e-6);
  });

  it('clicada na ponta direita, a T8 cresce para a esquerda dentro da calha', () => {
    const ctx = makeEnv();
    adicionar(ctx, 'calha', 'fam_luminaria_calha_t8', 't8_1x600', 4, 2, 2.4875);
    escolher(ctx, 'fam_lampada', 't8_600');
    tool('component', ctx.env).click(P(4.55, 2.06));
    const [lampada] = todos(ctx, 'fam_lampada');
    const [soqueteLamp] = soqueteDe(ctx, lampada!);
    expect(soqueteLamp).toBeDefined();
    expect(soqueteLamp!.posicaoMundo[0]).toBeCloseTo(4.6, 6);
    const m = matrizDoComponente(lampada!);
    expect(m[8]).toBeCloseTo(-1, 6);
    const caixa = caixaMundo(ctx, lampada!);
    expect(caixa.min[0]).toBeGreaterThanOrEqual(4 - 1e-6);
    expect(caixa.max[0]).toBeLessThanOrEqual(4.6 + 1e-6);
  });

  it('a calha de duas lâmpadas expõe soquetes nas duas fileiras (quatro bocais ativos)', () => {
    const ctx = makeEnv();
    const calha = adicionar(ctx, 'calha2', 'fam_luminaria_calha_t8', 't8_2x600', 0, 0, 0);
    const sockets = soqueteDe(ctx, calha);
    expect(sockets).toHaveLength(4);
    expect(sockets.map((s) => s.id)).toEqual(['soquete', 'soquete_dir', 'soquete2', 'soquete2_dir']);
    expect(sockets[0]!.posicaoMundo[1]).toBeCloseTo(0.055, 6);
    expect(sockets[2]!.posicaoMundo[1]).toBeCloseTo(0.105, 6);
  });
});

describe('elet-fix-soquete: lâmpada no plafon e forro modular', () => {
  it('A60 no plafon fica pendurada abaixo da face inferior (caixa 2,3695 a 2,4775), sem entrar no plafon', () => {
    const ctx = makeEnv();
    const plafon = adicionar(ctx, 'plafon', 'fam_luz_plafon', null, 1.5, 1.8, 2.4775);
    const [soquete] = soqueteDe(ctx, plafon);
    expect(soquete).toBeDefined();
    expect(soquete!.posicaoMundo[0]).toBeCloseTo(1.7, 6);
    expect(soquete!.posicaoMundo[1]).toBeCloseTo(2.0, 6);
    expect(soquete!.posicaoMundo[2]).toBeCloseTo(2.4775, 6);
    expect(soquete!.direcaoMundo).toEqual([0, 0, -1]);

    escolher(ctx, 'fam_lampada', 'a60_led');
    tool('component', ctx.env).click(P(1.7, 2.0));
    const [lampada] = todos(ctx, 'fam_lampada');
    expect(lampada).toBeDefined();
    expect(lampada!.z).toBeCloseTo(2.4775, 6);
    const m = matrizDoComponente(lampada!);
    expect(m[8]).toBeCloseTo(0, 6);
    expect(m[9]).toBeCloseTo(0, 6);
    expect(m[10]).toBeCloseTo(-1, 6);
    const caixaLampada = caixaMundo(ctx, lampada!);
    const caixaPlafon = caixaMundo(ctx, plafon);
    expect(caixaLampada.min[2]).toBeCloseTo(2.3695, 6);
    expect(caixaLampada.max[2]).toBeCloseTo(2.4775, 6);
    expect(caixaLampada.max[2]).toBeLessThanOrEqual(caixaPlafon.min[2] + 1e-9);
  });

  it('forro modular embutido não recua 18 mm: face inferior rente à face inferior do forro', () => {
    const f = familiaDaBiblioteca('fam_luminaria_forro_modular')!;
    expect(f.montagemTeto).toEqual({ modo: 'embutida', espessuraMm: 0 });
    expect(deslocamentoAteOTetoMm(f, { A: 110 })).toBe(0);
    // Projeto vazio: pé-direito 3,00 m => origem em 3,00 m (antes 2,982 m com o recuo de 18 mm).
    expect(zInicialNoNivel(createEmptyProject('forro'), f, 'lv_0', { A: 110 })).toBe(3);
  });
});
