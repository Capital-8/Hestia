import { describe, expect, it } from 'vitest';
import { caixaDoComponente, ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import {
  familiaDaBiblioteca,
  isComponent,
  matrizDoComponente,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { ajustarLampadaAoSoqueteDetalhado } from './encaixeSoquete.ts';
import { makeEnv } from './testEnv.ts';

/*
 * Ficha elet-lampadas (0.3.1): encaixe geométrico da lâmpada avulsa em cada luminária do catálogo que tem soquete.
 * Para cada família, o tipo compatível entra pela ponta/soquete (A60 no plafon/pendente/arandela, GU10 nos spots,
 * T8 na fita linear, na calha e nas 4 fileiras do forro modular): a boca coincide, o eixo fica paralelo e a caixa
 * da lâmpada fica dentro do corpo da luminária (salvo a A60 alternativa no spot, que fica no eixo do soquete e
 * aponta para baixo). Números em metros; nada é calculado pelas fórmulas testadas.
 */

type Ctx = ReturnType<typeof makeEnv>;

function carregar(ctx: Ctx, f: Familia): void {
  if (!ctx.store.project.componentFamilies?.[f.id]) ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
}

function adicionarHost(ctx: Ctx, f: Familia, tipoId: string | null, values?: Component['values']): Component {
  carregar(ctx, f);
  ctx.store.exec({
    type: 'addComponent',
    component: {
      id: 'host', kind: 'component', familyId: f.id, typeId: tipoId, levelId: 'lv_0',
      x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'host', ...(values ? { values } : {}),
    },
  });
  const c = ctx.store.project.elements.host;
  if (!isComponent(c)) throw new Error('host não inserido');
  return c;
}

function lampadaDe(ctx: Ctx, tipoId: string): Familia {
  const f = familiaDaBiblioteca('fam_lampada')!;
  carregar(ctx, f);
  ctx.store.exec({ type: 'upsertFamily', family: { ...structuredClone(f), id: 'fam_lampada' } });
  expect(tipoId.length).toBeGreaterThan(0);
  return ctx.store.project.componentFamilies!.fam_lampada!;
}

function soquetesDoHost(p: Project, host: Component) {
  return ligacoesDoComponenteNoMundo(resolverComponente(p, host), host).filter((l) => l.sistema === 'Soquete' || l.id.startsWith('soquete'));
}

const sub = (a: readonly number[], b: readonly number[]): [number, number, number] => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
const norma = (a: readonly number[]): number => Math.hypot(a[0]!, a[1]!, a[2]!);
const produto = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const cruzado = (a: readonly number[], b: readonly number[]): [number, number, number] => [
  a[1]! * b[2]! - a[2]! * b[1]!,
  a[2]! * b[0]! - a[0]! * b[2]!,
  a[0]! * b[1]! - a[1]! * b[0]!,
];

interface Caso {
  host: string;
  tipoHost: string | null;
  lampada: string;
  /** Todas as bocas do host recebem a lâmpada (calha/forro com várias fileiras). */
  todasAsBocas?: boolean;
}

const CASOS: readonly Caso[] = [
  { host: 'fam_luz_plafon', tipoHost: null, lampada: 'a60_led' },
  { host: 'fam_luminaria_plafon_redondo', tipoHost: 'dn20', lampada: 'a60_led' },
  { host: 'fam_luminaria_plafon_quadrado', tipoHost: 'dn20', lampada: 'a60_led' },
  { host: 'fam_luminaria_spot_embutido', tipoHost: 'dn20', lampada: 'gu10' },
  { host: 'fam_luminaria_spot_sobrepor', tipoHost: 'dn20', lampada: 'gu10' },
  { host: 'fam_luminaria_spot_trilho', tipoHost: 'dn20', lampada: 'gu10' },
  { host: 'fam_luminaria_pendente', tipoHost: 'dn20', lampada: 'a60_led' },
  { host: 'fam_luminaria_arandela', tipoHost: 'dn20', lampada: 'a60_led' },
  { host: 'fam_luminaria_linear', tipoHost: 'dn20', lampada: 't8_1200', todasAsBocas: true },
  { host: 'fam_luminaria_calha_t8', tipoHost: 't8_1x1200', lampada: 't8_1200', todasAsBocas: true },
  { host: 'fam_luminaria_calha_t8', tipoHost: 't8_1x600', lampada: 't8_600', todasAsBocas: true },
  { host: 'fam_luminaria_calha_t8', tipoHost: 't8_2x600', lampada: 't8_600', todasAsBocas: true },
  { host: 'fam_luminaria_calha_t8', tipoHost: 't8_2x1200', lampada: 't8_1200', todasAsBocas: true },
  { host: 'fam_luminaria_forro_modular', tipoHost: 'mod600', lampada: 't8_600', todasAsBocas: true },
] as const;

function conferirEncaixe(ctx: Ctx, host: Component, lamp: Component, alvo: { posicaoMundo: readonly number[]; direcaoMundo: readonly number[] }, nome: string, contida: boolean): void {
  const p = ctx.store.project;
  const sLamp = ligacoesDoComponenteNoMundo(resolverComponente(p, lamp), lamp).find((l) => l.id === 'soquete' || l.sistema === 'Soquete');
  expect(sLamp, `${nome}: soquete da lâmpada`).toBeDefined();
  const d = sub(sLamp!.posicaoMundo, alvo.posicaoMundo);
  const dir = alvo.direcaoMundo;
  const aoLongo = produto(d, dir);
  const perp = sub(d, [dir[0]! * aoLongo, dir[1]! * aoLongo, dir[2]! * aoLongo]);
  expect(norma(perp), `${nome}: mesmo eixo (≤ 0,5 mm)`).toBeLessThanOrEqual(0.0005);
  expect(Math.abs(aoLongo), `${nome}: boca coincidente (≤ 1 mm)`).toBeLessThanOrEqual(0.001);
  const eixo = [matrizDoComponente(lamp)[8]!, matrizDoComponente(lamp)[9]!, matrizDoComponente(lamp)[10]!] as const;
  expect(norma(cruzado(eixo, dir)), `${nome}: eixo paralelo`).toBeLessThan(1e-6);
  const tubular = lamp.typeId === 't8_600' || lamp.typeId === 't8_1200' || lamp.typeId === 't8_1500';
  if (tubular) expect(Math.abs(produto(eixo, dir)), `${nome}: sentido T8`).toBeGreaterThan(0.999999);
  else expect(produto(eixo, dir), `${nome}: sentido do bulbo`).toBeGreaterThan(0.999999);
  if (!contida) return;
  const bl = caixaDoComponente(p, lamp)!;
  const bh = caixaDoComponente(p, host)!;
  for (let k = 0; k < 3; k++) {
    expect(bl.min[k], `${nome}: min[${k}] dentro do corpo`).toBeGreaterThanOrEqual(bh.min[k]! - 1e-6);
    expect(bl.max[k], `${nome}: max[${k}] dentro do corpo`).toBeLessThanOrEqual(bh.max[k]! + 1e-6);
  }
}

describe('elet-lampadas: encaixe geométrico em cada luminária do catálogo com soquete', () => {
  for (const caso of CASOS) {
    it(`${caso.host}/${caso.tipoHost ?? 'padrão'}: ${caso.lampada} encaixa no soquete, mesmo eixo e dentro do corpo`, () => {
      const ctx = makeEnv();
      const hostFam = familiaDaBiblioteca(caso.host)!;
      const host = adicionarHost(ctx, hostFam, caso.tipoHost);
      const famLamp = lampadaDe(ctx, caso.lampada);
      const sockets = soquetesDoHost(ctx.store.project, host);
      expect(sockets.length, `${caso.host}: bocas`).toBeGreaterThan(0);
      const alvos = caso.todasAsBocas ? sockets : [sockets[0]!];
      for (const alvo of alvos) {
        const draft: Component = {
          id: 'lamp0', kind: 'component', familyId: famLamp.id, typeId: caso.lampada, levelId: 'lv_0', order: 999,
          x: alvo.posicaoMundo[0], y: alvo.posicaoMundo[1], z: 0, rotation: 0, mirrored: false, mark: 'lamp0',
        };
        const r = ajustarLampadaAoSoqueteDetalhado(ctx.store.project, famLamp, draft, { levelId: 'lv_0', ignorarCota: true });
        expect(r.situacao, `${caso.host}/${alvo.id}: encaixe`).toBe('encaixada');
        // O soquete escolhido é o da boca mais próxima em planta.
        conferirEncaixe(ctx, host, r.componente, alvo, `${caso.host}/${alvo.id}`, true);
      }
    });
  }

  it('A60 alternativa no spot (lampada = a60): soquete muda para E27 e a lâmpada fica na boca, eixo vertical para baixo', () => {
    for (const hostId of ['fam_luminaria_spot_embutido', 'fam_luminaria_spot_sobrepor', 'fam_luminaria_spot_trilho']) {
      const ctx = makeEnv();
      const hostFam = familiaDaBiblioteca(hostId)!;
      const host = adicionarHost(ctx, hostFam, 'dn20', { lampada: 'a60' });
      const famLamp = lampadaDe(ctx, 'a60_led');
      const [alvo] = soquetesDoHost(ctx.store.project, host);
      expect(alvo).toBeDefined();
      const draft: Component = {
        id: 'lamp0', kind: 'component', familyId: famLamp.id, typeId: 'a60_led', levelId: 'lv_0', order: 999,
        x: alvo!.posicaoMundo[0], y: alvo!.posicaoMundo[1], z: 0, rotation: 0, mirrored: false, mark: 'lamp0',
      };
      const r = ajustarLampadaAoSoqueteDetalhado(ctx.store.project, famLamp, draft, { levelId: 'lv_0', ignorarCota: true });
      expect(r.situacao, hostId).toBe('encaixada');
      conferirEncaixe(ctx, host, r.componente, alvo!, `${hostId}/A60`, false);
      const m = matrizDoComponente(r.componente);
      expect(m[10], hostId).toBeCloseTo(-1, 6);
    }
  });

  it('forro modular: as 8 bocas (4 fileiras × 2 pontas) alinham com as 4 fileiras de tubos desenhadas', () => {
    const ctx = makeEnv();
    const host = adicionarHost(ctx, familiaDaBiblioteca('fam_luminaria_forro_modular')!, 'mod600');
    const sockets = soquetesDoHost(ctx.store.project, host);
    expect(sockets.map((s) => s.id)).toEqual([
      'soquete', 'soquete_dir', 'soquete2', 'soquete2_dir', 'soquete3', 'soquete3_dir', 'soquete4', 'soquete4_dir',
    ]);
    const linhas = [0.075, 0.225, 0.375, 0.525];
    for (let i = 0; i < 8; i++) {
      const s = sockets[i]!;
      const linha = linhas[Math.floor(i / 2)]!;
      expect(s.posicaoMundo[1] - host.y).toBeCloseTo(linha, 6);
      expect(s.posicaoMundo[2] - host.z).toBeCloseTo(0.0605, 6);
    }
  });
});
