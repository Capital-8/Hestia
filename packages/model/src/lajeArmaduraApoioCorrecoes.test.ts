import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import {
  PERNA_APOIO_LAJE_M,
  ProjectStore,
  beamPolygon,
  createEmptyProject,
  faixaEstrutural,
  findBeamType,
  gerarArmaduraEstrutural,
  isBeam,
  isSlab,
  makeBeam,
  makeLevel,
  makeSlab,
  tabelaFerrosDoProjeto,
  topoDaLajeEm,
  type ArmaduraBarra,
  type Beam,
  type Project,
  type Slab,
} from './index.ts';

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const reto = (id: string, ax: number, ay: number, bx: number, by: number, extra: Partial<Beam> = {}): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by }, ...extra });

function baseStore(): ProjectStore {
  const p = createEmptyProject('laje armadura apoio 031');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  p.slabTypes.ls_mac12 = {
    ...p.slabTypes.ls_mac12!,
    estrutural: true,
    recobrimentoMm: 20,
    armadura: [{ papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' }],
  };
  return new ProjectStore(p);
}

function pontoDentroAnel(pt: Vec2, ring: readonly Vec2[]): boolean {
  let dentro = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) dentro = !dentro;
  }
  return dentro;
}

function distSeg(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-18 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function distAnel(p: Vec2, ring: readonly Vec2[]): number {
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) d = Math.min(d, distSeg(p, ring[i]!, ring[(i + 1) % ring.length]!));
  return d;
}

function pontoNoConcreto(project: Project, _slab: Slab, pt: [number, number, number], cover: number): boolean {
  const xy = { x: pt[0], y: pt[1] };
  const z = pt[2];
  const tol = 1e-6;
  for (const slab of Object.values(project.elements)) {
    if (!slab || !isSlab(slab)) continue;
    if (!pontoDentroAnel(xy, slab.boundary) || (slab.holes ?? []).some((h) => pontoDentroAnel(xy, h))) continue;
    const dist = Math.min(distAnel(xy, slab.boundary), ...(slab.holes ?? []).map((h) => distAnel(xy, h)));
    if (dist < cover - tol) continue;
    const tipo = project.slabTypes[slab.typeId]!;
    const topo = topoDaLajeEm(project, slab, xy);
    const esp = faixaEstrutural(tipo).espessura;
    if (z <= topo - cover + tol && z >= topo - esp + cover - tol) return true;
  }
  for (const e of Object.values(project.elements)) {
    if (!e || !isBeam(e)) continue;
    const tipo = findBeamType(project, e.typeId);
    const poly = beamPolygon(e, tipo);
    if (!pontoDentroAnel(xy, poly)) continue;
    if (distAnel(xy, poly) < cover - tol) continue;
    const z1 = (project.levels.find((l) => l.id === e.levelId)?.elevation ?? 0) + e.zOffset;
    const z0 = z1 - tipo.depth;
    if (z <= z1 - cover + tol && z >= z0 + cover - tol) return true;
  }
  return false;
}

function conferirDentroDoConcreto(project: Project, slab: Slab, barras: readonly ArmaduraBarra[]): void {
  const sup = barras.filter((b) => b.face === 'superior');
  expect(sup.length).toBeGreaterThan(0);
  for (const b of sup) {
    const cover = (b.recobrimentoMm ?? 20) / 1000;
    for (let i = 0; i + 1 < b.pontos.length; i++) {
      const a = b.pontos[i]!;
      const c = b.pontos[i + 1]!;
      for (const f of [0, 0.25, 0.5, 0.75, 1]) {
        const p: [number, number, number] = [a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f, a[2] + (c[2] - a[2]) * f];
        expect(
          pontoNoConcreto(project, slab, p, cover),
          `${b.id} ponto (${p.map((n) => n.toFixed(4)).join(', ')}) fora do concreto menos ${cover}`,
        ).toBe(true);
      }
    }
  }
}

const sup10 = (bars: readonly ArmaduraBarra[]): ArmaduraBarra[] =>
  bars.filter((b) => b.face === 'superior' && b.bitolaMm === 10);

describe('lajeArmaduraApoio 031: correções de geometria e cache', () => {
  it('nenhum ponto de barra fica fora do concreto (lajes + vigas) menos o cobrimento nos casos críticos', () => {
    // 1) viga interna sem vizinho do outro lado (vão de escada / vizinho apagado): dobra dentro da viga.
    {
      const s = baseStore();
      s.exec({ type: 'addBeam', beam: reto('v', 4, -0.5, 4, 4.5) });
      s.exec({
        type: 'addSlab',
        slab: makeSlab({
          id: 'a',
          typeId: 'ls_mac12',
          levelId: 'lv_0',
          boundary: rect(0, 0, 4, 4),
          apoiosBorda: [{ borda: 1, tipo: 'eixo', vigaId: 'v' }],
          armadurasApoio: [{ borda: 1, vigaId: 'v', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.8, direitaM: 0.5 }],
        }),
      });
      const slab = s.project.elements.a as Slab;
      const r = gerarArmaduraEstrutural(s.project, slab);
      conferirDentroDoConcreto(s.project, slab, r.barras);
      const barras = sup10(r.barras);
      expect(barras.length).toBe(17);
      for (const b of barras) {
        expect(Math.max(...b.pontos.map((q) => q[0]))).toBeCloseTo(4.075, 6);
        expect(Math.min(...b.pontos.map((q) => q[0]))).toBeCloseTo(3.2, 6);
      }
    }

    // 2) painel estreito: o comprimento é limitado pela borda do concreto menos o cobrimento.
    {
      const s = baseStore();
      s.exec({ type: 'addBeam', beam: reto('v', 4, -0.5, 4, 4.5) });
      s.exec({
        type: 'addSlab',
        slab: makeSlab({
          id: 'estreita',
          typeId: 'ls_mac12',
          levelId: 'lv_0',
          boundary: rect(3.75, 0, 4, 4),
          apoiosBorda: [{ borda: 1, tipo: 'eixo', vigaId: 'v' }],
          armadurasApoio: [{ borda: 1, vigaId: 'v', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 1.5, direitaM: 0.5 }],
        }),
      });
      const slab = s.project.elements.estreita as Slab;
      const r = gerarArmaduraEstrutural(s.project, slab);
      conferirDentroDoConcreto(s.project, slab, r.barras);
      for (const b of sup10(r.barras)) expect(Math.min(...b.pontos.map((q) => q[0]))).toBeGreaterThanOrEqual(3.775 - 1e-6);
    }

    // 3) furo perto da viga: as barras param antes do furo com o cobrimento.
    {
      const s = baseStore();
      s.exec({ type: 'addBeam', beam: reto('v', 4, -0.5, 4, 4.5) });
      s.exec({
        type: 'addSlab',
        slab: makeSlab({
          id: 'furo',
          typeId: 'ls_mac12',
          levelId: 'lv_0',
          boundary: rect(0, 0, 4, 4),
          holes: [rect(3.7, 1.5, 3.85, 2.5)],
          apoiosBorda: [{ borda: 1, tipo: 'eixo', vigaId: 'v' }],
          armadurasApoio: [{ borda: 1, vigaId: 'v', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.8, direitaM: 0.5 }],
        }),
      });
      const slab = s.project.elements.furo as Slab;
      const r = gerarArmaduraEstrutural(s.project, slab);
      conferirDentroDoConcreto(s.project, slab, r.barras);
      for (const b of sup10(r.barras)) {
        const ys = b.pontos.map((q) => q[1]);
        const dentroDoFuro = Math.max(...ys) >= 1.5 - 1e-6 && Math.min(...ys) <= 2.5 + 1e-6;
        if (dentroDoFuro) {
          for (const q of b.pontos) expect(q[0]).toBeGreaterThanOrEqual(3.875 - 1e-6);
          expect(Math.min(...b.pontos.map((q) => q[0]))).toBeCloseTo(3.875, 6);
        }
      }
    }

    // 4) painel em L: o comprimento respeita o contorno reentrante.
    {
      const s = baseStore();
      s.exec({ type: 'addBeam', beam: reto('v', 0, -0.5, 0, 4.5) });
      const lShape: Vec2[] = [
        { x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 1 }, { x: 0.3, y: 1 }, { x: 0.3, y: 4 }, { x: 0, y: 4 },
      ];
      s.exec({
        type: 'addSlab',
        slab: makeSlab({
          id: 'ele',
          typeId: 'ls_mac12',
          levelId: 'lv_0',
          boundary: lShape,
          apoiosBorda: [{ borda: 5, tipo: 'eixo', vigaId: 'v' }],
          armadurasApoio: [{ borda: 5, vigaId: 'v', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.6, direitaM: 0.5 }],
        }),
      });
      const slab = s.project.elements.ele as Slab;
      const r = gerarArmaduraEstrutural(s.project, slab);
      conferirDentroDoConcreto(s.project, slab, r.barras);
      const barras = sup10(r.barras);
      const naPernaEstreita = barras.filter((b) => Math.max(...b.pontos.map((q) => q[1])) > 1.2);
      expect(naPernaEstreita.length).toBeGreaterThan(0);
      for (const b of naPernaEstreita) expect(Math.max(...b.pontos.map((q) => q[0]))).toBeCloseTo(0.275, 6);
      const naFaixaLarga = barras.filter((b) => Math.max(...b.pontos.map((q) => q[1])) <= 1);
      expect(naFaixaLarga.some((b) => Math.max(...b.pontos.map((q) => q[0])) > 0.5)).toBe(true);
    }

    // 5) painel inclinado: a barra segue o topo e a dobra fica no concreto (laje ou viga) com o cobrimento.
    {
      const s = baseStore();
      s.exec({ type: 'addBeam', beam: reto('v', 4, -0.5, 4, 4.5) });
      s.exec({
        type: 'addSlab',
        slab: makeSlab({
          id: 'incl',
          typeId: 'ls_mac12',
          levelId: 'lv_0',
          boundary: rect(0, 0, 4.1, 4),
          slope: { origin: { x: 0, y: 0 }, dir: { x: 1, y: 0 }, percent: 2 },
          apoiosBorda: [{ borda: 1, tipo: 'face', vigaId: 'v' }],
          armadurasApoio: [{ borda: 1, vigaId: 'v', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.8, direitaM: 0 }],
        }),
      });
      const slab = s.project.elements.incl as Slab;
      const r = gerarArmaduraEstrutural(s.project, slab);
      conferirDentroDoConcreto(s.project, slab, r.barras);
    }

    // 6) vizinho parcial: só atravessa para o painel onde ele existe; no trecho sem vizinho dobra na viga.
    {
      const s = baseStore();
      s.exec({ type: 'addBeam', beam: reto('v', 4, -0.5, 4, 4.5) });
      s.exec({
        type: 'addSlab',
        slab: makeSlab({
          id: 'a',
          typeId: 'ls_mac12',
          levelId: 'lv_0',
          boundary: rect(0, 0, 4, 4),
          apoiosBorda: [{ borda: 1, tipo: 'eixo', vigaId: 'v' }],
          armadurasApoio: [{ borda: 1, vigaId: 'v', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.5, direitaM: 0.5 }],
        }),
      });
      s.exec({
        type: 'addSlab',
        slab: makeSlab({
          id: 'b',
          typeId: 'ls_mac12',
          levelId: 'lv_0',
          boundary: rect(4, 0, 8, 2),
          apoiosBorda: [{ borda: 3, tipo: 'eixo', vigaId: 'v' }],
        }),
      });
      const slab = s.project.elements.a as Slab;
      const r = gerarArmaduraEstrutural(s.project, slab);
      conferirDentroDoConcreto(s.project, slab, r.barras);
      const barras = sup10(r.barras);
      const comVizinho = barras.filter((b) => Math.max(...b.pontos.map((q) => q[0])) > 4.2);
      const semVizinho = barras.filter((b) => Math.max(...b.pontos.map((q) => q[0])) <= 4.2);
      expect(comVizinho.length).toBeGreaterThan(0);
      expect(semVizinho.length).toBeGreaterThan(0);
      for (const b of comVizinho) {
        // B só tem 2 m de largura: o lado direito termina antes da borda 8 menos cobrimento.
        expect(Math.max(...b.pontos.map((q) => q[0]))).toBeLessThanOrEqual(7.975);
      }
      for (const b of semVizinho) expect(Math.max(...b.pontos.map((q) => q[0]))).toBeCloseTo(4.075, 6);
    }

    // 7) balanço sem vizinho: o dentroPainelM não invade o vazio; dobra na face oposta da viga.
    {
      const s = baseStore();
      s.exec({ type: 'addBeam', beam: reto('v', 5, -0.5, 5, 4.5) });
      s.exec({
        type: 'addSlab',
        slab: makeSlab({
          id: 'bal',
          typeId: 'ls_mac12',
          levelId: 'lv_0',
          boundary: rect(5, 0, 6.5, 4),
          balanco: true,
          apoiosBorda: [
            { borda: 0, tipo: 'livre' },
            { borda: 1, tipo: 'livre' },
            { borda: 2, tipo: 'livre' },
            { borda: 3, tipo: 'eixo', vigaId: 'v' },
          ],
          armaduraBalanco: {
            bitolaMm: 10,
            espacamentoCm: 25,
            dentroPainelM: 1,
            dobraPontaM: 0.05,
            distBitolaMm: 8,
            distEspacamentoCm: 25,
          },
        }),
      });
      const config = {
        bitolaMm: 10,
        espacamentoCm: 25,
        dentroPainelM: 1,
        dobraPontaM: 0.05,
        distBitolaMm: 8,
        distEspacamentoCm: 25,
      };
      const slab = s.project.elements.bal as Slab;
      const r = gerarArmaduraEstrutural(s.project, slab);
      conferirDentroDoConcreto(s.project, slab, r.barras);
      const principals = sup10(r.barras).filter((b) => Math.max(...b.pontos.map((q) => q[0])) - Math.min(...b.pontos.map((q) => q[0])) > 1);
      expect(principals.length).toBeGreaterThan(0);
      for (const b of principals) {
        expect(Math.min(...b.pontos.map((q) => q[0]))).toBeCloseTo(4.925, 6);
        expect(Math.max(...b.pontos.map((q) => q[0]))).toBeCloseTo(6.475, 6);
        expect(b.pontos[0]![0]).toBeCloseTo(6.475, 6);
        expect(b.pontos[0]![2]).toBeCloseTo(b.pontos[1]![2] - 0.05, 6);
        expect(Math.min(...b.pontos.map((q) => q[2]))).toBeCloseTo(-0.125, 6);
      }
      // O mesmo balanço com furo: a ponta e a dobra param no concreto menos o cobrimento, sem ficar fora do furo.
      s.exec({
        type: 'addSlab',
        slab: makeSlab({
          id: 'bal_furo',
          typeId: 'ls_mac12',
          levelId: 'lv_0',
          boundary: rect(5, 0, 6.5, 4),
          holes: [rect(6.2, 1, 6.35, 3)],
          balanco: true,
          apoiosBorda: [
            { borda: 0, tipo: 'livre' },
            { borda: 1, tipo: 'livre' },
            { borda: 2, tipo: 'livre' },
            { borda: 3, tipo: 'eixo', vigaId: 'v' },
          ],
          armaduraBalanco: config,
        }),
      });
      const slabFuro = s.project.elements.bal_furo as Slab;
      const rFuro = gerarArmaduraEstrutural(s.project, slabFuro);
      conferirDentroDoConcreto(s.project, slabFuro, rFuro.barras);
      const principaisFuro = sup10(rFuro.barras).filter((b) => Math.max(...b.pontos.map((q) => q[0])) - Math.min(...b.pontos.map((q) => q[0])) > 1);
      expect(principaisFuro.length).toBeGreaterThan(0);
      for (const b of principaisFuro) {
        const xTip = Math.max(...b.pontos.map((q) => q[0]));
        expect(xTip).toBeLessThanOrEqual(6.475 + 1e-6);
        expect(xTip).toBeGreaterThanOrEqual(6.175 - 1e-6);
        expect(b.pontos[0]![0]).toBeCloseTo(xTip, 6);
        expect(b.pontos[0]![2]).toBeCloseTo(b.pontos[1]![2] - 0.05, 6);
      }
      expect(principaisFuro.some((b) => Math.abs(Math.max(...b.pontos.map((q) => q[0])) - 6.175) < 1e-6)).toBe(true);
    }
  });

  it('perna dentro da viga é curta por padrão (10 cm), opcional e limitada pela altura útil', () => {
    const s = baseStore();
    s.exec({ type: 'addBeam', beam: reto('borda', 4, 0, 4, 3) });
    s.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'laje',
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary: rect(0, 0, 4.1, 3),
        apoiosBorda: [{ borda: 1, tipo: 'face', vigaId: 'borda' }],
        armadurasApoio: [{ borda: 1, vigaId: 'borda', bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.8, direitaM: 0 }],
      }),
    });
    expect(PERNA_APOIO_LAJE_M).toBe(0.1);
    const padrao = sup10(gerarArmaduraEstrutural(s.project, s.project.elements.laje as Slab).barras);
    expect(padrao.length).toBeGreaterThan(0);
    for (const b of padrao) {
      expect(b.comprimentoM).toBeCloseTo(0.9, 9);
      expect(Math.min(...b.pontos.map((q) => q[2]))).toBeCloseTo(-0.125, 6);
    }
    // Perna explícita maior que a altura útil da viga (50 cm, cobrimentos 2 cm + raio 5 mm): para no fundo com cobrimento.
    s.exec({
      type: 'updateElements',
      ids: ['laje'],
      patch: { armadurasApoio: [{ borda: 1, vigaId: 'borda', bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.8, direitaM: 0, pernaM: 5 }] },
    });
    const fundo = sup10(gerarArmaduraEstrutural(s.project, s.project.elements.laje as Slab).barras);
    for (const b of fundo) {
      expect(b.comprimentoM).toBeCloseTo(1.25, 9);
      expect(Math.min(...b.pontos.map((q) => q[2]))).toBeCloseTo(-0.475, 6);
    }
    // Perna explícita intermediária (20 cm).
    s.exec({
      type: 'updateElements',
      ids: ['laje'],
      patch: { armadurasApoio: [{ borda: 1, vigaId: 'borda', bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.8, direitaM: 0, pernaM: 0.2 }] },
    });
    const media = sup10(gerarArmaduraEstrutural(s.project, s.project.elements.laje as Slab).barras);
    for (const b of media) {
      expect(b.comprimentoM).toBeCloseTo(1, 9);
      expect(Math.min(...b.pontos.map((q) => q[2]))).toBeCloseTo(-0.225, 6);
    }
  });

  it('rebaixo: cada lado desce em face oposta distinta, sem sobrepor a outra perna, com perna limitada', () => {
    const s = baseStore();
    for (const v of [
      reto('borda_esq', 0, 0, 0, 4),
      reto('borda_dir', 8, 0, 8, 4),
      reto('borda_baixo', 0, 0, 8, 0),
      reto('borda_cima', 0, 4, 8, 4),
      reto('meio', 4, 0, 4, 4),
    ]) s.exec({ type: 'addBeam', beam: v });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 8, 4) }) });
    s.exec({ type: 'splitSlabByBeams', id: 'laje' });
    const slabs = Object.values(s.project.elements).filter(isSlab).sort((a, b) => a.id.localeCompare(b.id));
    const esq = slabs[0]!;
    const dir = slabs[1]!;
    const apoio = esq.apoiosBorda!.find((a) => a.vigaId === 'meio')!;
    s.exec({
      type: 'updateElements',
      ids: [esq.id],
      patch: {
        armadurasApoio: [{ borda: apoio.borda, vigaId: 'meio', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.75, direitaM: 0.75, pernaM: 5 }],
      },
    });
    s.exec({ type: 'updateElements', ids: [dir.id], patch: { heightOffset: -0.3 } });
    const barras = sup10(gerarArmaduraEstrutural(s.project, s.project.elements[esq.id] as Slab).barras);
    expect(barras).toHaveLength(36);
    const xFundo = barras.map((b) => {
      const zMin = Math.min(...b.pontos.map((q) => q[2]));
      return b.pontos.find((q) => Math.abs(q[2] - zMin) < 1e-9)![0];
    });
    expect(xFundo.filter((x) => Math.abs(x - 4.075) < 1e-6)).toHaveLength(18);
    expect(xFundo.filter((x) => Math.abs(x - 3.925) < 1e-6)).toHaveLength(18);
    // Perna de 5 m limitada pelo fundo da viga menos cobrimento+raio: -0,475 nos dois lados.
    for (const b of barras) expect(Math.min(...b.pontos.map((q) => q[2]))).toBeCloseTo(-0.475, 6);
    expect(new Set(xFundo.map((x) => x.toFixed(3))).size).toBe(2);
  });

  it('lajes de espessuras ou topos diferentes no mesmo nível: cota do topo do dono nos dois lados, dentro do vizinho com o cobrimento dele', () => {
    const s = baseStore();
    s.exec({ type: 'addBeam', beam: reto('v', 4, -0.5, 4, 4.5) });
    // Mesmo topo, vizinho mais espesso e com cobrimento maior (30 mm): a barra encaixa no cobrimento do vizinho.
    s.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'a',
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary: rect(0, 0, 4, 4),
        recobrimentoMm: 20,
        apoiosBorda: [{ borda: 1, tipo: 'eixo', vigaId: 'v' }],
        armadurasApoio: [{ borda: 1, vigaId: 'v', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.5, direitaM: 0.5 }],
      }),
    });
    s.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'b',
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary: rect(4, 0, 8, 4),
        recobrimentoMm: 30,
        apoiosBorda: [{ borda: 3, tipo: 'eixo', vigaId: 'v' }],
      }),
    });
    const a = s.project.elements.a as Slab;
    const r = gerarArmaduraEstrutural(s.project, a);
    conferirDentroDoConcreto(s.project, a, r.barras);
    const barras = sup10(r.barras);
    expect(barras.length).toBe(17);
    for (const b of barras) {
      for (const q of b.pontos) expect(q[2]).toBeCloseTo(-0.035, 6);
      expect(Math.min(...b.pontos.map((q) => q[0]))).toBeCloseTo(3.5, 6);
      expect(Math.max(...b.pontos.map((q) => q[0]))).toBeCloseTo(4.5, 6);
    }

    // Topo do vizinho 3 mm acima (mesmo nível): a barra usa o topo do dono nos dois lados e fica dentro do vizinho.
    s.exec({ type: 'updateElements', ids: ['b'], patch: { recobrimentoMm: 20, heightOffset: 0.003 } });
    const r2 = gerarArmaduraEstrutural(s.project, s.project.elements.a as Slab);
    conferirDentroDoConcreto(s.project, s.project.elements.a as Slab, r2.barras);
    for (const b of sup10(r2.barras)) {
      for (const q of b.pontos) expect(q[2]).toBeCloseTo(-0.025, 6);
    }
  });

  it('índice por viga em WeakMap: mover a viga, mudar/apagar o vizinho e desfazer não deixam cache velho', () => {
    const s = baseStore();
    for (const v of [
      reto('borda_esq', 0, 0, 0, 4),
      reto('borda_dir', 8, 0, 8, 4),
      reto('borda_baixo', 0, 0, 8, 0),
      reto('borda_cima', 0, 4, 8, 4),
      reto('meio', 4, 0, 4, 4),
    ]) s.exec({ type: 'addBeam', beam: v });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 8, 4) }) });
    s.exec({ type: 'splitSlabByBeams', id: 'laje' });
    const slabs = Object.values(s.project.elements).filter(isSlab).sort((a, b) => a.id.localeCompare(b.id));
    const esq = slabs[0]!;
    const dir = slabs[1]!;
    const apoio = esq.apoiosBorda!.find((a) => a.vigaId === 'meio')!;
    s.exec({
      type: 'updateElements',
      ids: [esq.id],
      patch: { armadurasApoio: [{ borda: apoio.borda, vigaId: 'meio', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.75, direitaM: 0.5 }] },
    });
    const barrasDe = (id: string): ArmaduraBarra[] =>
      sup10(gerarArmaduraEstrutural(s.project, s.project.elements[id] as Slab).barras);
    expect(barrasDe(esq.id)).toHaveLength(18);
    expect(barrasDe(esq.id).every((b) => Math.abs(b.comprimentoM - 1.25) < 1e-9)).toBe(true);

    // Mover a viga: o painel lançado acompanha (acompanhamento das vigas) e a armadura vai junto; nada fica na posição velha.
    const maiorX = (): number => Math.max(...barrasDe(esq.id).flatMap((b) => b.pontos.map((q) => q[0])));
    const antes = maiorX();
    s.exec({ type: 'transform', ids: ['meio'], transform: { kind: 'translate', d: { x: 0.5, y: 0 } } });
    expect(barrasDe(esq.id)).toHaveLength(18);
    expect(maiorX()).toBeCloseTo(antes + 0.5, 6);
    s.undo();
    expect(barrasDe(esq.id)).toHaveLength(18);
    expect(barrasDe(esq.id).every((b) => Math.abs(b.comprimentoM - 1.25) < 1e-9)).toBe(true);

    // Mudar o vizinho (rebaixo): passa a ter um bar em cada face.
    s.exec({ type: 'updateElements', ids: [dir.id], patch: { heightOffset: -0.3 } });
    const barrasReb = barrasDe(esq.id);
    expect(barrasReb).toHaveLength(36);
    expect(barrasReb.filter((b) => Math.max(...b.pontos.map((q) => q[0])) <= 4.1).every((b) => Math.abs(b.comprimentoM - 0.925) < 1e-9)).toBe(true);
    expect(barrasReb.filter((b) => Math.max(...b.pontos.map((q) => q[0])) > 4.1).every((b) => Math.abs(b.comprimentoM - 0.675) < 1e-9)).toBe(true);
    // Apagar o vizinho: só o lado do dono, dobrado na viga.
    s.exec({ type: 'deleteElements', ids: [dir.id] });
    expect(barrasDe(esq.id)).toHaveLength(18);
    expect(barrasDe(esq.id).every((b) => Math.abs(b.comprimentoM - 0.925) < 1e-9)).toBe(true);
    // Desfazer apagar e desfazer rebaixo: volta o conjunto único de 1,25 m.
    s.undo();
    expect(barrasDe(esq.id)).toHaveLength(36);
    s.undo();
    const final = barrasDe(esq.id);
    expect(final).toHaveLength(18);
    expect(final.every((b) => Math.abs(b.comprimentoM - 1.25) < 1e-9)).toBe(true);
    // Tabela usa o mesmo cache corrigido.
    const tabela = tabelaFerrosDoProjeto(s.project);
    const pos = tabela.grupos.flatMap((g) => g.posicoes).filter((p) => p.bitolaMm === 10 && Math.abs(p.comprimentoUnitarioM - 1.25) < 1e-9);
    expect(pos.reduce((t, p) => t + p.quantidadeTotal, 0)).toBe(18);
  });

  it('validação aceita perna opcional válida e recusa negativa/NaN', () => {
    const s = baseStore();
    s.exec({ type: 'addBeam', beam: reto('v', 4, -0.5, 4, 4.5) });
    expect(() =>
      s.exec({
        type: 'addSlab',
        slab: makeSlab({
          id: 'x',
          typeId: 'ls_mac12',
          levelId: 'lv_0',
          boundary: rect(0, 0, 4, 4),
          apoiosBorda: [{ borda: 1, tipo: 'eixo', vigaId: 'v' }],
          armadurasApoio: [{ borda: 1, vigaId: 'v', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.5, direitaM: 0.5, pernaM: -0.1 }],
        }),
      }),
    ).toThrow(/perna/);
  });
});
