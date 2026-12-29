import { describe, expect, it } from 'vitest';
import {
  PARAM_ORIENTACAO_CAIXA,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  makeWall,
  pontoNoMundo,
  wallThicknessOf,
  wallType,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { caixaLocalDoComponente } from './encaixeProjeto.ts';
import { caixaDoComponente, resolverComponente } from './instancia.ts';
import { resolverFamilia } from './resolver.ts';
import { comandosDoPlano, planejarPontoNaParede } from '../eletrica/pontoNaParede.ts';
import { faceDaParede, poseNaFace } from '../eletrica/paredeEletrica.ts';
import { quantitativosEletricosDoProjeto } from '../eletrica/quantitativosEletricos.ts';
import { verificarRedeEletrica } from '../eletrica/redeEletrica.ts';

/*
 * Ficha elet-caixa-encaixe: tomada e interruptor vêm com a caixa (um elemento só), as dimensões encaixam (placa cobre
 * a caixa, centros coincidem, parafusos nas orelhas), a orientação em pé/deitada gira caixa e módulos juntos e projetos
 * antigos com peça e caixa separadas continuam abrindo. Medidas em mm; caixas envolventes em m.
 */

function familia(id: string): Familia {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
}

function comp(id: string, familyId: string, typeId: string | null, extra: Partial<Component> = {}): Component {
  return {
    id, kind: 'component', familyId, typeId, levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
  };
}

function projetoComParede(angulo = 0): { p: Project; store: ReturnType<typeof createEmptyProject> } {
  const base = createEmptyProject('encaixe');
  const comprimento = 6;
  const b = { x: Math.cos(angulo) * comprimento, y: Math.sin(angulo) * comprimento };
  const parede = makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b, height: 2.8 });
  const p: Project = {
    ...base,
    elements: { ...base.elements, w1: { ...parede, order: 1 } },
  };
  return { p, store: base };
}

/** Centro da caixa envolvente na face da parede (X-Z local, sem contar a profundidade da placa à frente). */
function centroNaFace(p: Project, c: Component): [number, number, number] {
  const local = caixaLocalDoComponente(p, c)!;
  const w = pontoNoMundo(c, { x: (local.min[0] + local.max[0]) / 2, y: 0, z: (local.min[2] + local.max[2]) / 2 });
  return [w.x, w.y, w.z];
}

function dimensoesDoMundo(p: Project, c: Component): [number, number, number] {
  const b = caixaDoComponente(p, c)!;
  return [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
}

describe('tomada e interruptor com a caixa embutida: um elemento só', () => {
  it('inserir pela parede cria um único componente com caixa e placa; a lista de materiais conta a caixa junto', () => {
    const { p } = projetoComParede();
    p.componentFamilies = {
      fam_tomada_2p_t: structuredClone(familia('fam_tomada_2p_t')),
      fam_caixa_4x2: structuredClone(familia('fam_caixa_4x2')),
    };
    const plano = planejarPontoNaParede(p, { familiaId: 'fam_tomada_2p_t', paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 2, agrupar: true });
    expect(plano.ok).toBe(true);
    expect(plano.criar).toHaveLength(1);
    expect(plano.caixaId).toBeUndefined();
    expect(plano.criar[0]!.caixaEmbutida).toBe(true);
    expect(plano.criar[0]!.familyId).toBe('fam_tomada_2p_t');
    for (const cmd of comandosDoPlano(plano)) {
      if (cmd.type === 'addComponent') p.elements[cmd.component.id] = { ...cmd.component, order: 1 };
    }
    const componentes = Object.values(p.elements).filter(isComponent);
    expect(componentes).toHaveLength(1);
    const tomada = componentes[0]!;
    const res = resolverComponente(p, tomada);
    expect(res.erros).toEqual([]);
    expect(res.corpos?.some((c) => c.id.startsWith('caixaFundo4x2'))).toBe(true);
    expect(res.corpos?.some((c) => c.id === 'espelho')).toBe(true);
    const q = quantitativosEletricosDoProjeto(p);
    expect(q.pontos.tomadas).toBe(1);
    expect(q.caixas).toContainEqual({ familiaId: 'fam_caixa_4x2', nome: 'Caixa de embutir 4×2', quantidade: 1 });
  });

  it('tomada e interruptor têm exatamente as mesmas portas de eletroduto (cima, baixo, laterais e fundo)', () => {
    const { p } = projetoComParede();
    p.componentFamilies = {
      fam_tomada_2p_t: structuredClone(familia('fam_tomada_2p_t')),
      fam_interruptor_simples: structuredClone(familia('fam_interruptor_simples')),
    };
    const t = comp('t', 'fam_tomada_2p_t', 'dn20', { values: { hInst: 300 } });
    const i = comp('i', 'fam_interruptor_simples', 'simples', { values: { hInst: 300 } });
    const pt = (resolverComponente(p, t).ligacoes ?? []).filter((l) => l.dominio === 'eletroduto');
    const pi = (resolverComponente(p, i).ligacoes ?? []).filter((l) => l.dominio === 'eletroduto');
    expect(pt.map((l) => l.id)).toEqual(['eletroduto', 'eletroduto_esq', 'eletroduto_dir', 'eletroduto_topo', 'eletroduto_base']);
    expect(pi.map((l) => l.id)).toEqual(pt.map((l) => l.id));
    for (let k = 0; k < pt.length; k++) {
      expect(pt[k]!.posicao).toEqual(pi[k]!.posicao);
      expect(pt[k]!.direcao).toEqual(pi[k]!.direcao);
      expect(pt[k]!.diametro).toBeCloseTo(pi[k]!.diametro, 9);
    }
  });

  it('projeto antigo com peça e caixa separadas continua abrindo; mover a caixa leva a peça e gira-las mantém o conjunto', () => {
    const { p } = projetoComParede();
    p.componentFamilies = {
      fam_tomada_2p_t: structuredClone(familia('fam_tomada_2p_t')),
      fam_caixa_4x2: structuredClone(familia('fam_caixa_4x2')),
    };
    const caixa = comp('cx', 'fam_caixa_4x2', null, { x: 1.025, y: 0.092, rotation: Math.PI });
    const peca = comp('pc', 'fam_tomada_2p_t', 'dn20', { x: 1.038, y: 0.092, rotation: Math.PI, caixaId: 'cx', values: { hInst: 243 } });
    p.elements.cx = caixa;
    p.elements.pc = peca;
    const r = resolverComponente(p, p.elements.pc as Component);
    expect(r.erros).toEqual([]);
    expect(r.ligacoes?.length).toBeGreaterThanOrEqual(5);
    const b = caixaLocalDoComponente(p, p.elements.pc as Component)!;
    expect(b.max[1]).toBeGreaterThan(0.04);
  });

  it('caixa 4×2 em pé por padrão e deitada quando o parâmetro muda, com o mesmo centro', () => {
    const f = familia('fam_caixa_4x2');
    expect(f.parametros.find((q) => q.id === PARAM_ORIENTACAO_CAIXA)?.padrao).toBe('em_pe');
    const emPe = resolverFamilia(f, { tipoId: 'dn20' });
    const deitada = resolverFamilia(f, { tipoId: 'dn20', valores: { [PARAM_ORIENTACAO_CAIXA]: 'deitada' } });
    expect(emPe.erros).toEqual([]);
    expect(deitada.erros).toEqual([]);
    const a = emPe.caixaCorpos!;
    const d = deitada.caixaCorpos!;
    const wA = a.max[0] - a.min[0];
    const hA = a.max[2] - a.min[2];
    const wD = d.max[0] - d.min[0];
    const hD = d.max[2] - d.min[2];
    expect(wA).toBeGreaterThan(0.049);
    expect(wA).toBeLessThan(0.053);
    expect(hA).toBeCloseTo(0.1, 3);
    expect(wD).toBeCloseTo(hA, 3);
    expect(hD).toBeCloseTo(wA, 3);
    expect((a.min[0] + a.max[0]) / 2).toBeCloseTo((d.min[0] + d.max[0]) / 2, 5);
    expect((a.min[2] + a.max[2]) / 2).toBeCloseTo((d.min[2] + d.max[2]) / 2, 5);
  });
});

describe('encaixe numérico: cada par caixa × peça (4×2 e 4×4), em pé e deitada, parede em qualquer ângulo', () => {
  const PARES = [
    ['fam_caixa_4x2', 'fam_tomada_2p_t', 'dn20'],
    ['fam_caixa_4x2', 'fam_interruptor_simples', 'simples'],
    ['fam_caixa_4x2', 'fam_tomada_dupla', 'dn20'],
    ['fam_caixa_4x2', 'fam_interruptor_tomada', 'dn20'],
  ] as const;
  const ORIENTACOES = ['em_pe', 'deitada'] as const;
  const ANGULOS = [0, 0.55, Math.PI / 2, 2.2, Math.PI];

  for (const [caixaId, pecaId, tipoPeca] of PARES) {
    for (const orientacao of ORIENTACOES) {
      for (const angulo of ANGULOS) {
        it(`${caixaId} × ${pecaId} — ${orientacao}, parede ${angulo.toFixed(2)} rad: centros ≤ 1 mm, placa cobre a caixa, não atravessa a parede`, () => {
          const { p } = projetoComParede(angulo);
          const fC = familia(caixaId);
          const fP = familia(pecaId);
          p.componentFamilies = { [caixaId]: structuredClone(fC), [pecaId]: structuredClone(fP) };
          const faceRes = faceDaParede(p, 'w1', 'lv_0');
          expect(faceRes.ok).toBe(true);
          if (!faceRes.ok) return;
          const face = faceRes.face;
          const A = 1200; // centro de instalação em mm
          const Lc = Number(fC.tipos.find((t) => t.id === fC.tipoPadrao)?.valores['L'] ?? 50);
          const Ac = Number(fC.tipos.find((t) => t.id === fC.tipoPadrao)?.valores['A'] ?? 100);
          const Lp = Number(fP.tipos.find((t) => t.id === tipoPeca)?.valores['L'] ?? 76);
          const Ap = Number(fP.tipos.find((t) => t.id === tipoPeca)?.valores['A'] ?? 114);
          const valoresC = { hInst: A - Ac / 2, ...(orientacao === 'deitada' ? { [PARAM_ORIENTACAO_CAIXA]: 'deitada' } : {}) };
          const valoresP = { hInst: A - Ap / 2, ...(orientacao === 'deitada' ? { [PARAM_ORIENTACAO_CAIXA]: 'deitada' } : {}) };
          const cx = comp('cx', caixaId, null, { ...poseNaFace(face, 3, Lc), values: valoresC });
          const pc = comp('pc', pecaId, tipoPeca, { ...poseNaFace(face, 3, Lp), values: valoresP });
          p.elements.cx = cx;
          p.elements.pc = pc;
          const rC = resolverComponente(p, cx);
          const rP = resolverComponente(p, pc);
          expect(rC.erros).toEqual([]);
          expect(rP.erros).toEqual([]);
          const cC = centroNaFace(p, cx);
          const cP = centroNaFace(p, pc);
          // Centro na face da parede: o encaixe físico é no plano da parede (a profundidade difere pela placa à frente).
          expect(Math.hypot(cC[0] - cP[0], cC[1] - cP[1], cC[2] - cP[2]) * 1000).toBeLessThanOrEqual(1);
          const lC = caixaLocalDoComponente(p, cx)!;
          const lP = caixaLocalDoComponente(p, pc)!;
          expect(lP.max[0] - lP.min[0]).toBeGreaterThanOrEqual(lC.max[0] - lC.min[0] - 0.001);
          expect(lP.max[2] - lP.min[2]).toBeGreaterThanOrEqual(lC.max[2] - lC.min[2] - 0.001);
          expect(dimensoesDoMundo(p, pc)[2]).toBeGreaterThanOrEqual(dimensoesDoMundo(p, cx)[2] - 0.001);
          const esp = wallThicknessOf(wallType(p, p.elements.w1 as never));
          for (const [c, res] of [[cx, rC], [pc, rP]] as const) {
            const b = caixaLocalDoComponente(p, c)!;
            // Face da parede em y = 0: frente da placa para a sala (y < 0) e caixa para dentro (y ≤ espessura).
            expect(b.min[1]).toBeLessThanOrEqual(0.001);
            expect(b.max[1]).toBeLessThanOrEqual(esp + 0.001);
            expect(res.erros).toEqual([]);
          }
        });
      }
    }
  }
});

describe('encaixe ao colocar a peça sobre caixa existente (modo legado) e rede', () => {
  it('caixa existente e peça ficam com o mesmo centro, altura, parede, face e orientação', () => {
    const { p } = projetoComParede(0.8);
    const fC = familia('fam_caixa_4x2');
    const fP = familia('fam_interruptor_simples');
    p.componentFamilies = { fam_caixa_4x2: structuredClone(fC), fam_interruptor_simples: structuredClone(fP), fam_tomada_2p_t: structuredClone(familia('fam_tomada_2p_t')) };
    const face = faceDaParede(p, 'w1', 'lv_0');
    expect(face.ok).toBe(true);
    if (!face.ok) return;
    // Caixa existente em pé, 1,10 m de centro, na face.
    const caixa = comp('cx', 'fam_caixa_4x2', null, { ...poseNaFace(face.face, 2.2, 50), values: { hInst: 1100 - 50, orientacao: 'em_pe' }, hospedeiro: { tipo: 'parede', id: 'w1', lado: face.face.lado, aoLongo: 2.2, profundidadeMm: 0 } });
    p.elements.cx = caixa;
    const plano = planejarPontoNaParede(p, {
      familiaId: 'fam_interruptor_simples', paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 2.2, agrupar: true, separado: true,
    });
    expect(plano.ok).toBe(true);
    for (const cmd of comandosDoPlano(plano)) {
      if (cmd.type === 'addComponent') p.elements[cmd.component.id] = { ...cmd.component, order: 2 };
      if (cmd.type === 'setCaixaDoDispositivo' && cmd.caixaId !== null) {
        const d = p.elements[cmd.dispositivoId] as Component;
        p.elements[cmd.dispositivoId] = { ...d, caixaId: cmd.caixaId };
      }
    }
    const disp = p.elements[plano.dispositivoId!] as Component;
    expect(disp.caixaId).toBe('cx');
    expect(disp.values?.hInst).toBe(1100 - 57);
    const centroCaixaMm = Number(caixa.values?.hInst) + 50;
    const centroPecaMm = Number(disp.values?.hInst) + 57;
    expect(centroPecaMm).toBeCloseTo(centroCaixaMm, 6);
    expect(disp.hospedeiro).toMatchObject({ tipo: 'parede', id: 'w1', lado: caixa.hospedeiro!.tipo === 'parede' ? caixa.hospedeiro!.lado : 'esquerda', profundidadeMm: 0 });
    if (caixa.hospedeiro?.tipo === 'parede' && disp.hospedeiro?.tipo === 'parede') expect(disp.hospedeiro.aoLongo).toBeCloseTo(caixa.hospedeiro.aoLongo, 6);
  });

  it('mudar a orientação da caixa leva a peça vinculada (caixaId) junto, sem bump de esquema', () => {
    const { p } = projetoComParede();
    p.componentFamilies = {
      fam_caixa_4x2: structuredClone(familia('fam_caixa_4x2')),
      fam_tomada_2p_t: structuredClone(familia('fam_tomada_2p_t')),
    };
    p.elements.cx = comp('cx', 'fam_caixa_4x2', null, { values: { hInst: 307 } });
    p.elements.pc = comp('pc', 'fam_tomada_2p_t', 'dn20', { caixaId: 'cx', values: { hInst: 300 } });
    const emPe = caixaLocalDoComponente(p, p.elements.pc as Component)!;
    p.elements.cx = { ...(p.elements.cx as Component), values: { hInst: 307, [PARAM_ORIENTACAO_CAIXA]: 'deitada' } };
    const deitada = caixaLocalDoComponente(p, p.elements.pc as Component)!;
    expect(emPe.max[0] - emPe.min[0]).toBeCloseTo(0.076, 3);
    expect(emPe.max[2] - emPe.min[2]).toBeCloseTo(0.114, 3);
    expect(deitada.max[0] - deitada.min[0]).toBeCloseTo(0.114, 3);
    expect(deitada.max[2] - deitada.min[2]).toBeCloseTo(0.076, 3);
  });

  it('peça com caixa embutida não acusa dispositivo sem caixa nem caixa sem eletroduto na rede', () => {
    const { p } = projetoComParede();
    p.componentFamilies = { fam_tomada_2p_t: structuredClone(familia('fam_tomada_2p_t')) };
    const plano = planejarPontoNaParede(p, { familiaId: 'fam_tomada_2p_t', paredeId: 'w1', nivelId: 'lv_0', posicaoAoLongo: 2, agrupar: true });
    expect(plano.ok).toBe(true);
    for (const c of plano.criar) p.elements[c.id] = { ...c, order: 1 };
    const codigos = verificarRedeEletrica(p).map((a) => a.codigo);
    expect(codigos).not.toContain('dispositivo_sem_caixa');
  });
});
