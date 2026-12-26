import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import {
  ProjectStore,
  barrasDoElemento,
  createEmptyProject,
  estatisticasCacheArmadura,
  isSlab,
  limparEstatisticasCacheArmadura,
  makeBeam,
  makeLevel,
  makeSlab,
  type Beam,
  type Slab, posicoesDoElemento } from '@hestia/model';
import { detalharLaje } from './laje.ts';
import { detalharArmacaoDoNivel } from './lajeNivel.ts';
import { larguraTextoMm } from './estilo.ts';
import { tx } from './textos.ts';
import type { DesenhoDetalhe, DetalheElemento } from './tipos.ts';

const OPC = { lang: 'pt' as const, perfil: 'cor' as const, escalaPlanta: 50 };
/** Os cortes da folha são opção do projeto, desligada por padrão. */
const COM_CORTES = { ...OPC, cortesDeLaje: true };
const PT = { lang: 'pt' as const, perfil: 'cor' as const };

interface P2 { x: number; y: number }
interface Caixa { x0: number; y0: number; x1: number; y1: number }

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
];
const reto = (id: string, ax: number, ay: number, bx: number, by: number): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by } });

function base(name: string): ProjectStore {
  const p = createEmptyProject(name);
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }), makeLevel({ id: 'lv_1', name: 'Superior', elevation: 3 })];
  p.slabTypes.ls_mac12 = {
    ...p.slabTypes.ls_mac12!,
    estrutural: true,
    recobrimentoMm: 20,
    armadura: [
      { papel: 'malha', face: 'inferior', direcao: 'x', bitolaMm: 8, espacamentoCm: 20 },
      { papel: 'malha', face: 'inferior', direcao: 'y', bitolaMm: 6.3, espacamentoCm: 20 },
      { papel: 'malha', face: 'superior', direcao: 'x', bitolaMm: 6.3, espacamentoCm: 20 },
      { papel: 'malha', face: 'superior', direcao: 'y', bitolaMm: 6.3, espacamentoCm: 20 },
    ],
  };
  return new ProjectStore(p);
}

/** Três panos: dois vizinhos sobre a viga central e um em balanço na ponta. */
function cenarioTresPanos(): ProjectStore {
  const s = base('tres-panos');
  for (const b of [
    reto('v_bot', 0, 0, 9, 0),
    reto('v_top', 0, 3, 9, 3),
    reto('v_left', 0, 0, 0, 3),
    reto('v_mid', 4, 0, 4, 3),
    reto('v_cant', 6, 0, 6, 3),
  ]) s.exec({ type: 'addBeam', beam: b });
  s.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'L1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 4, 3), marca: 'L1',
      apoiosBorda: [
        { borda: 0, tipo: 'eixo', vigaId: 'v_bot' },
        { borda: 1, tipo: 'eixo', vigaId: 'v_mid' },
        { borda: 2, tipo: 'eixo', vigaId: 'v_top' },
        { borda: 3, tipo: 'eixo', vigaId: 'v_left' },
      ],
    }),
  });
  s.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'L2', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(4, 0, 6, 3), marca: 'L2',
      apoiosBorda: [
        { borda: 0, tipo: 'eixo', vigaId: 'v_bot' },
        { borda: 1, tipo: 'eixo', vigaId: 'v_cant' },
        { borda: 2, tipo: 'eixo', vigaId: 'v_top' },
        { borda: 3, tipo: 'eixo', vigaId: 'v_mid' },
      ],
    }),
  });
  s.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'L3', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(6, 0, 9, 3), marca: 'L3',
      balanco: true,
      apoiosBorda: [
        { borda: 0, tipo: 'eixo', vigaId: 'v_bot' },
        { borda: 1, tipo: 'livre' },
        { borda: 2, tipo: 'eixo', vigaId: 'v_top' },
        { borda: 3, tipo: 'eixo', vigaId: 'v_cant' },
      ],
    }),
  });
  s.exec({
    type: 'updateElements',
    ids: ['L1'],
    patch: { armadurasApoio: [{ borda: 1, vigaId: 'v_mid', bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.75, direitaM: 0.75, pernaM: 0.1 }] },
  });
  s.exec({
    type: 'updateElements',
    ids: ['L3'],
    patch: {
      armaduraBalanco: {
        bitolaMm: 10, espacamentoCm: 20, dentroPainelM: 0.5, dobraPontaM: 0.05,
        distBitolaMm: 6.3, distEspacamentoCm: 20, pernaM: 0.12,
      },
    },
  });
  return s;
}

/** Laje única sem vigas internas: continua saindo com nome, barras e tabela completos. */
function cenarioUnico(): ProjectStore {
  const s = base('laje-unica');
  for (const b of [
    reto('v_bot', 0, 0, 5, 0),
    reto('v_top', 0, 3, 5, 3),
    reto('v_left', 0, 0, 0, 3),
    reto('v_right', 5, 0, 5, 3),
  ]) s.exec({ type: 'addBeam', beam: b });
  s.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'L1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 5, 3), marca: 'L1',
      apoiosBorda: [
        { borda: 0, tipo: 'eixo', vigaId: 'v_bot' },
        { borda: 1, tipo: 'eixo', vigaId: 'v_right' },
        { borda: 2, tipo: 'eixo', vigaId: 'v_top' },
        { borda: 3, tipo: 'eixo', vigaId: 'v_left' },
      ],
    }),
  });
  return s;
}

const labels = (d: DesenhoDetalhe): string[] => d.lista.labels.map((l) => l.text);
const plantas = (d: DetalheElemento): DesenhoDetalhe[] => d.desenhos.filter((x) => /^nivel-(positiva|negativa)/.test(x.id));

const dentroDoAnel = (q: P2, anel: readonly P2[]): boolean => {
  let dentro = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const a = anel[i]!;
    const b = anel[j]!;
    if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y || 1e-12) + a.x) dentro = !dentro;
  }
  return dentro;
};

const caixaDoLabel = (d: DesenhoDetalhe, l: DesenhoDetalhe['lista']['labels'][number]): Caixa => {
  const fontMm = l.papel?.fontMm ?? 2.5;
  const escala = l.papel?.escala ?? d.escala ?? 50;
  const k = escala / 1000;
  const lw = larguraTextoMm(l.text, fontMm) * k;
  const lh = fontMm * 0.8 * k * Math.max(1, l.text.split('\n').length);
  if (Math.abs((l.rotation ?? 0) - 90) < 1e-6) return { x0: l.at.x - lh / 2, x1: l.at.x + lh / 2, y0: l.at.y - lw / 2, y1: l.at.y + lw / 2 };
  const x0 = l.center ? l.at.x - lw / 2 : l.at.x;
  return { x0, x1: x0 + lw, y0: l.at.y, y1: l.at.y + lh };
};
const cruzaCaixa = (a: Caixa, b: Caixa): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const segmentoCruzaCaixa = (a: P2, b: P2, c: Caixa): boolean => {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [p, q] of [[-dx, a.x - c.x0], [dx, c.x1 - a.x], [-dy, a.y - c.y0], [dy, c.y1 - a.y]] as const) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
};

describe('armação de lajes por pavimento: conteúdo mínimo', () => {
  it('3 panos: positiva e negativa com todos os panos, círculos dentro do pano e uma linha por grupo', () => {
    const p = cenarioTresPanos().project;
    const d = detalharArmacaoDoNivel(p, 'lv_0', OPC);
    const ps = plantas(d);
    expect(ps.some((x) => x.id.startsWith('nivel-positiva'))).toBe(true);
    expect(ps.some((x) => x.id.startsWith('nivel-negativa'))).toBe(true);
    for (const plant of ps) {
      const txt = labels(plant);
      for (const m of ['L1', 'L2', 'L3']) expect(txt, plant.id).toContain(m);
      expect(txt.filter((t) => /^h=12$/.test(t)).length, plant.id).toBeGreaterThanOrEqual(3);
      // Um círculo branco por pano, todo dentro do contorno real da sua laje.
      const circulos = plant.lista.fills.filter((f) => f.color === '#ffffff' && (f.polygons[0]?.[0]?.length ?? 0) >= 20);
      expect(circulos.length, plant.id).toBe(3);
      for (const c of circulos) {
        for (const q of c.polygons[0]![0]!) {
          const emPano = Object.values(p.elements).filter((e): e is Slab => isSlab(e)).some((s) => dentroDoAnel(q, s.boundary));
          expect(emPano, `${plant.id} círculo fora dos panos`).toBe(true);
        }
      }
      // Texto de chamada sem a antiga linha "75 + 12 · LJ-REB".
      expect(txt.some((t) => / · L/.test(t) || /^\d+ \+ \d+/.test(t)), plant.id).toBe(false);
      const chamadas = plant.lista.labels.filter((l) => /^\d+ N\d+ ø/.test(l.text));
      expect(chamadas.length, plant.id).toBeGreaterThan(0);
    }
    const positivo = ps.find((x) => x.id.startsWith('nivel-positiva'))!;
    const barrasPositivas = Object.values(p.elements).filter((e): e is Slab => isSlab(e))
      .reduce((n, s) => n + barrasDoElemento(p, s).filter((b) => b.papel === 'malha' && b.face === 'inferior').length, 0);
    const linhasPositivas = positivo.lista.strokes.filter((s) => s.role === 'barra' || s.role === 'barra-negativa');
    expect(barrasPositivas).toBeGreaterThan(30);
    expect(linhasPositivas.length).toBeGreaterThan(0);
    expect(linhasPositivas.length).toBeLessThan(barrasPositivas);
  });

  it('laje única sem vigas internas: nome, barras, círculo e tabela completos, sem corte próprio', () => {
    const p = cenarioUnico().project;
    const d = detalharArmacaoDoNivel(p, 'lv_0', OPC);
    const ps = plantas(d);
    expect(ps.some((x) => x.id.startsWith('nivel-positiva'))).toBe(true);
    expect(ps.some((x) => x.id.startsWith('nivel-negativa'))).toBe(true);
    expect(d.desenhos.some((x) => x.id.startsWith('nivel-corte'))).toBe(false);
    for (const plant of ps) {
      const txt = labels(plant);
      expect(txt).toContain('L1');
      expect(txt).toContain('h=12');
      expect(txt.some((t) => /^\d+ N\d+ ø/.test(t)), plant.id).toBe(true);
    }
    const tabela = d.desenhos.find((x) => x.id.startsWith('nivel-tabela-ferros'))!;
    expect(tabela).toBeDefined();
    const txtTabela = labels(tabela);
    expect(txtTabela).toContain('Térreo');
    expect(txtTabela).toContain('L1');
    expect(txtTabela.some((t) => t.startsWith('N'))).toBe(true);
  });

  it('direção sem barra nenhuma não gera desenho', () => {
    const s = base('so-x');
    s.exec({
      type: 'upsertSlabType',
      slabType: {
        ...s.project.slabTypes.ls_mac12!,
        id: 'lsx',
        estrutural: true,
        armadura: [{ papel: 'malha', face: 'inferior', direcao: 'x', bitolaMm: 8, espacamentoCm: 20 }],
      },
    });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l', typeId: 'lsx', levelId: 'lv_0', boundary: rect(0, 0, 4, 3), marca: 'L1' }) });
    const d = detalharArmacaoDoNivel(s.project, 'lv_0', OPC);
    expect(d.desenhos.some((x) => x.id.startsWith('nivel-positiva'))).toBe(true);
    expect(d.desenhos.some((x) => x.id.startsWith('nivel-negativa'))).toBe(false);
    expect(d.desenhos.some((x) => x.id === 'nivel-positiva-y')).toBe(false);
  });

  it('corte: um por situação (balanço); laje comum sem corte e detalharLaje mantém o que saiu da folha', () => {
    const p3 = cenarioTresPanos().project;
    expect(detalharArmacaoDoNivel(p3, 'lv_0', OPC).desenhos.some((x) => x.id.startsWith('nivel-corte-'))).toBe(false);
    const d3 = detalharArmacaoDoNivel(p3, 'lv_0', COM_CORTES);
    const cortes = d3.desenhos.filter((x) => x.id.startsWith('nivel-corte-'));
    expect(cortes).toHaveLength(1);
    const p1 = cenarioUnico().project;
    const d1 = detalharArmacaoDoNivel(p1, 'lv_0', COM_CORTES);
    expect(d1.desenhos.some((x) => x.id.startsWith('nivel-corte-'))).toBe(false);
    const detalhe = detalharLaje(p1, 'L1', PT);
    const ids = detalhe.desenhos.map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(['planta-positiva-x', 'planta-positiva-y', 'planta-negativa-x', 'planta-negativa-y', 'corte-A', 'corte-B', 'tabela-ferros']));
    expect(ids.some((id) => id.startsWith('forma-'))).toBe(true);
  });

  it('tabela do pavimento agrupada por pano; negativa entre panos conta uma vez', () => {
    const p = cenarioTresPanos().project;
    const d = detalharArmacaoDoNivel(p, 'lv_0', OPC);
    const tabelas = d.desenhos.filter((x) => x.id.startsWith('nivel-tabela-ferros'));
    expect(tabelas.length).toBeGreaterThanOrEqual(1);
    const txt = tabelas.flatMap(labels);
    expect(txt).toContain('Térreo x 3 peças');
    for (const m of ['L1', 'L2', 'L3']) expect(txt).toContain(m);
    // Chamada da negativa entre os dois panos sobre a viga central: uma só no desenho.
    // O número da posição é o do pavimento; a chamada longa pode sair em duas linhas seguidas.
    const linhas = d.desenhos.flatMap(labels);
    const chamadaApoio = linhas.map((t, i) => (linhas[i + 1]?.startsWith('c/') ? `${t} ${linhas[i + 1]}` : t)).filter((t) => /^15 N\d+ ø10,0 c\/20 C=150$/.test(t));
    expect(chamadaApoio).toHaveLength(1);
  });


  it('corte: um por situação diferente (balanço + rebaixo), sem multiplicar por laje', () => {
    const s = cenarioTresPanos();
    s.exec({ type: 'updateElements', ids: ['L2'], patch: { heightOffset: -0.3 } });
    const d = detalharArmacaoDoNivel(s.project, 'lv_0', COM_CORTES);
    const cortes = d.desenhos.filter((x) => x.id.startsWith('nivel-corte-'));
    expect(cortes).toHaveLength(2);
    // Ligada no projeto, saem os mesmos cortes; desligada, nenhum, e só a laje fora do nível predominante leva o nível.
    s.exec({ type: 'setSettings', patch: { cortesDeLaje: true } });
    const doProjeto = detalharArmacaoDoNivel(s.project, 'lv_0', OPC).desenhos.filter((x) => x.id.startsWith('nivel-corte-'));
    expect(doProjeto.map((x) => x.lista)).toEqual(cortes.map((x) => x.lista));
    s.exec({ type: 'setSettings', patch: { cortesDeLaje: undefined } });
    const sem = detalharArmacaoDoNivel(s.project, 'lv_0', OPC);
    expect(sem.desenhos.some((x) => x.id.startsWith('nivel-corte-'))).toBe(false);
    const niveis = labels(plantas(sem).find((x) => x.id === 'nivel-positiva')!).filter((t) => /^[+±-]\d/.test(t));
    expect(niveis).toEqual(['-0,30']);
  });

  it('achado (a): viga paralela ao corte não vira bloco de concreto cortado', () => {
    const s = base('viga-paralela');
    for (const b of [reto('v_bot', 0, 0, 4, 0), reto('v_top', 0, 3, 4, 3), reto('v_left', 0, 0, 0, 3), reto('v_right', 4, 0, 4, 3)]) {
      s.exec({ type: 'addBeam', beam: b });
    }
    s.exec({
      type: 'addBeam',
      beam: makeBeam({ id: 'v_par', typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: -2, y: 1.5 }, b: { x: 8, y: 1.5 }, marca: 'V-PAR' }),
    });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'L1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 4, 3), marca: 'L1' }) });
    const a = detalharLaje(s.project, 'L1', PT).desenhos.find((x) => x.id === 'corte-A')!;
    expect(labels(a)).not.toContain('V-PAR');
    const concretos = a.lista.fills.filter((f) => f.color === '#a8a8a8' && (f.polygons[0]?.[0]?.length ?? 0) === 4);
    // Só o que o plano corta: o concreto da laje e as duas vigas perpendiculares (bordas esquerda e direita).
    expect(concretos).toHaveLength(3);
  });

  it('achado (b): o corte mostra a laje vizinha no nível dela até a barra que atravessa, com linha de interrupção', () => {
    const s = base('laje-vizinha');
    for (const b of [
      reto('v_bot', 0, 0, 8, 0), reto('v_top', 0, 3, 8, 3), reto('v_left', 0, 0, 0, 3),
      reto('v_mid', 4, 0, 4, 3), reto('v_right', 8, 0, 8, 3),
    ]) s.exec({ type: 'addBeam', beam: b });
    s.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'L1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 4, 3), marca: 'L1',
        apoiosBorda: [
          { borda: 0, tipo: 'eixo', vigaId: 'v_bot' }, { borda: 1, tipo: 'eixo', vigaId: 'v_mid' },
          { borda: 2, tipo: 'eixo', vigaId: 'v_top' }, { borda: 3, tipo: 'eixo', vigaId: 'v_left' },
        ],
      }),
    });
    s.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'L2', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(4, 0, 8, 3), marca: 'L2', heightOffset: -0.3,
        apoiosBorda: [
          { borda: 0, tipo: 'eixo', vigaId: 'v_bot' }, { borda: 1, tipo: 'eixo', vigaId: 'v_right' },
          { borda: 2, tipo: 'eixo', vigaId: 'v_top' }, { borda: 3, tipo: 'eixo', vigaId: 'v_mid' },
        ],
      }),
    });
    s.exec({
      type: 'updateElements',
      ids: ['L1'],
      patch: { armadurasApoio: [{ borda: 1, vigaId: 'v_mid', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.75, direitaM: 0.5 }] },
    });
    const a = detalharLaje(s.project, 'L1', PT).desenhos.find((x) => x.id === 'corte-A')!;
    const negativas = posicoesDoElemento(s.project, 'L1').filter((x) => x.bitolaMm === 10);
    expect(negativas.length).toBeGreaterThan(0);
    for (const n of negativas) expect(labels(a).some((t) => t.includes(`N${n.numero} ø10,0 c/25`)), `N${n.numero}`).toBe(true);
    const vizinha = a.lista.fills.filter((f) => {
      if (f.color !== '#a8a8a8' || (f.polygons[0]?.[0]?.length ?? 0) !== 4) return false;
      const xs = f.polygons[0]![0]!.map((q) => q.x);
      return Math.min(...xs) >= 3.99 && Math.max(...xs) > 4.3;
    });
    expect(vizinha.length).toBeGreaterThan(0);
    const ys = vizinha.flatMap((f) => f.polygons[0]![0]!.map((q) => q.y));
    expect(Math.max(...ys)).toBeLessThan(0);
    const rupturas = a.lista.strokes.filter((x) => x.role === 'contorno-concreto' && !x.closed && x.pts.length === 6);
    expect(rupturas.length).toBeGreaterThan(0);
  });

  it('textos da planta não se sobrepõem nem as chamadas cruzam barras', () => {
    for (const p of [cenarioTresPanos().project, cenarioUnico().project]) {
      for (const plant of plantas(detalharArmacaoDoNivel(p, 'lv_0', OPC))) {
        const boxes = plant.lista.labels.map((l) => ({ l, box: caixaDoLabel(plant, l) }));
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            expect(cruzaCaixa(boxes[i]!.box, boxes[j]!.box), `${plant.id} ${boxes[i]!.l.text} × ${boxes[j]!.l.text}`).toBe(false);
          }
        }
        for (const call of boxes.filter((b) => /^\d+ N\d+ ø/.test(b.l.text))) {
          for (const s of plant.lista.strokes.filter((x) => x.role === 'barra' || x.role === 'barra-negativa')) {
            for (let i = 0; i + 1 < s.pts.length; i++) {
              expect(segmentoCruzaCaixa(s.pts[i]!, s.pts[i + 1]!, call.box), `${plant.id} chamada cruza barra`).toBe(false);
            }
          }
        }
      }
    }
  });

  it('texto do vão e espessura nos 7 idiomas', () => {
    expect(tx('pt', 'vao')).toBe('VÃO');
    expect(tx('en', 'vao')).toBe('OPENING');
    expect(tx('es', 'vao')).toBe('HUECO');
    expect(tx('de', 'vao')).toBe('AUSSPARUNG');
    expect(tx('fr', 'vao')).toBe('TRÉMIE');
    expect(tx('it', 'vao')).toBe('VANO');
    expect(tx('pl', 'vao')).toBe('OTWÓR');
  });

  it('cache: a segunda leitura devolve o mesmo objeto sem recalcular a armadura', () => {
    const s = cenarioTresPanos();
    const p = s.project;
    const a = detalharArmacaoDoNivel(p, 'lv_0', OPC);
    limparEstatisticasCacheArmadura();
    const b = detalharArmacaoDoNivel(p, 'lv_0', OPC);
    expect(b).toBe(a);
    expect(estatisticasCacheArmadura().calculos).toBe(0);
    // Inserir uma viga em outro pavimento (que a planta deste nível não lê) mantém a entrada.
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v_outro', typeId: 'bt_conc_20x50', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 2, y: 0 } }) });
    const c = detalharArmacaoDoNivel(s.project, 'lv_0', OPC);
    expect(c).toBe(a);
    expect(estatisticasCacheArmadura().calculos).toBe(0);
  });
});
