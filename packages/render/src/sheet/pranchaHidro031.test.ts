import { describe, expect, it } from 'vitest';
import { trechoDeTubo } from '@hestia/engine';
import {
  applyCommand,
  BIBLIOTECA_MEP,
  createEmptyProject,
  familiaDaBiblioteca,
  makeWall,
  type Component,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import { construirVetoresVista3d, prepararCenaVetorial, redesDaCenaVista3d, vista3dParts } from './vista3d.ts';
import { ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';

/*
 * Itens restantes da ficha hidro-031 (R1, R2, R3): prancha hidrossanitária com etiquetas curtas, isométrico das
 * instalações na vista 3D (as tubulações aparecem, não só a caixa das paredes) e título da vista dentro da moldura.
 */

const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const TE = 'fam_pvc_esgoto_te';

function familia(id: string) {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
}

function inserir(p: Project, id: string): void {
  const f = familia(id);
  if (!p.componentFamilies?.[id]) applyCommand(p, { type: 'upsertFamily', family: structuredClone(f) });
}

function cenarioComTubulacao(): Project {
  const p = createEmptyProject('prancha-hidro-031');
  const lv = p.levels[0]!.id;
  const w = makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: lv, a: { x: -0.5, y: 1.5 }, b: { x: 3.5, y: 1.5 } });
  p.elements[w.id] = { ...w, order: 1 } as never;
  p.nextOrder = 2;
  inserir(p, ESGOTO);
  inserir(p, TE);
  const tubo = trechoDeTubo([0, 0, 0.5], [2, 0, 0.5], { id: ESGOTO }, 100, { id: 'tubo1', levelId: lv })!;
  p.elements[tubo.id] = { ...tubo, order: 2 } as Component;
  const te: Component = {
    id: 'te1', kind: 'component', familyId: TE, typeId: 'dn100x50', levelId: lv, order: 3,
    x: 2, y: 0, z: 0.5, rotation: 0, mirrored: false, mark: 'T1', values: { DN: 100, DN2: 50, L: 160, A: 160, P: 160 },
  };
  p.elements[te.id] = te;
  p.nextOrder = 4;
  return p;
}

const vp3d = (over: Partial<SheetViewport> = {}): SheetViewport => ({
  id: 'v3',
  view: { kind: '3d' },
  at: { x: 20, y: 20 },
  size: { w: 180, h: 120 },
  scale: 100,
  ...over,
});

/** Mesmo cenário, com a vista 3D posta numa prancha da disciplina dada. */
function pathsNaPrancha(discipline: string, comTubo: boolean): number {
  const base = cenarioComTubulacao();
  const p: Project = comTubo ? base : { ...base, elements: { w1: base.elements.w1! } };
  const sheet = { id: 's1', number: 'H-01', name: 'x', size: 'A1', orientation: 'landscape', margin: 10, titleBlock: { project: '', client: '', author: '', date: '', revision: '' }, viewports: [vp3d()], discipline } as Sheet;
  return vista3dParts({ ...p, sheets: [sheet] }, vp3d()).paths.length;
}

describe('isométrico unifilar: cada trecho de tubo gera linha', () => {
  it('todo tubo e conexão tem eixo, desenhado na cor do sistema, com o DN no trecho', () => {
    const p = cenarioComTubulacao();
    const lv = p.levels[0]!.id;
    const outro = trechoDeTubo([0, 0.8, 0.5], [2, 0.8, 0.2], { id: ESGOTO }, 50, { id: 'tubo2', levelId: lv })!;
    p.elements[outro.id] = { ...outro, order: 4 } as Component;
    const ids = new Set(construirVetoresVista3d(p, true)!.eixos!.map((e) => e.elementId));
    expect([...ids].sort()).toEqual(['te1', 'tubo1', 'tubo2']);
    const sheet = { id: 's1', number: 'H-01', name: 'x', size: 'A1', orientation: 'landscape', margin: 10, titleBlock: { project: '', client: '', author: '', date: '', revision: '' }, viewports: [vp3d()], discipline: 'Hidrossanitário' } as Sheet;
    const parts = vista3dParts({ ...p, sheets: [sheet] }, vp3d());
    const redes = parts.paths.filter((x) => x.widthMm === 0.5);
    expect(redes).toHaveLength(construirVetoresVista3d(p, true)!.eixos!.length);
    expect(new Set(redes.map((x) => x.color)).size).toBe(1);
    expect(redes[0]!.color).not.toBe('#16181c');
    expect(parts.texts.map((t) => t.text).sort()).toEqual(['DN 100', 'DN 50']);
  });
});

describe('isométrico: tubos e peças na mesma projeção', () => {
  const projetar = (p: Project, a: number[], b: number[]) => {
    // Mesma cena e câmera da vista; o segmento de sondagem entra como mais um eixo.
    const v = construirVetoresVista3d(p, true)!;
    v.eixos = [...v.eixos!, { elementId: 'sonda', cor: '#000000', dn: null, a: a as [number, number, number], b: b as [number, number, number] }];
    const redes = redesDaCenaVista3d(prepararCenaVetorial(v)!, p, vp3d());
    return redes;
  };

  it('a ponta do tubo coincide com a ligação da peça (0,5 mm) e o ponto mais alto sai mais alto no papel', () => {
    const p = cenarioComTubulacao();
    const lv = p.levels[0]!.id;
    const fam = familia('fam_lavatorio');
    applyCommand(p, { type: 'upsertFamily', family: structuredClone(fam) });
    const tipo = fam.tipos.find((t) => t.id === fam.tipoPadrao) ?? fam.tipos[0]!;
    const lav: Component = { id: 'lav1', kind: 'component', familyId: 'fam_lavatorio', typeId: tipo.id, levelId: lv, order: 4, x: 1, y: 0.5, z: 0, rotation: 0, mirrored: false, mark: 'L1', values: { ...tipo.valores } };
    p.elements[lav.id] = lav;
    const boca = ligacoesDoComponenteNoMundo(resolverComponente(p, lav), lav).find((l) => l.id === 'esgoto')!.posicaoMundo;
    const q = [boca[0], boca[1], boca[2]];
    const tubo = trechoDeTubo(q as [number, number, number], [boca[0], boca[1], boca[2] - 0.5], { id: ESGOTO }, 40, { id: 'queda', levelId: lv })!;
    p.elements[tubo.id] = { ...tubo, order: 5 } as Component;

    const redes = projetar(p, q, q.map((x, i) => (i === 0 ? x! + 0.001 : x!)));
    const sonda = redes[redes.length - 1]!;
    const indice = construirVetoresVista3d(p, true)!.eixos!.findIndex((e) => e.elementId === 'queda');
    const queda = redes[indice]!;
    const pontas = [[queda.x0, queda.y0], [queda.x1, queda.y1]];
    const distancia = Math.min(...pontas.map(([x, y]) => Math.hypot(x! - sonda.x0, y! - sonda.y0)));
    expect(distancia).toBeLessThan(0.5);
    // O trecho desce do lavatório: a ponta ligada (mais alta no modelo) fica acima da outra no papel (y para cima).
    const [ligada, solta] = [...pontas].sort((a, b) => Math.hypot(a[0]! - sonda.x0, a[1]! - sonda.y0) - Math.hypot(b[0]! - sonda.x0, b[1]! - sonda.y0));
    expect(ligada![1]!).toBeGreaterThan(solta![1]!);
  });
});

describe('R2: isométrico das instalações na prancha hidrossanitária', () => {
  it('a tubulação aparece e o edifício sai da frente', () => {
    const soTubo = pathsNaPrancha('Hidrossanitário', true);
    expect(soTubo).toBeGreaterThan(0);
    // Sem tubos não há isométrico: a vista continua mostrando as paredes.
    const soParedes = pathsNaPrancha('Hidrossanitário', false);
    expect(soParedes).toBeGreaterThan(0);
    expect(soTubo).not.toBe(soParedes);
  });

  it('em prancha de outra disciplina a vista 3D continua com o edifício e os tubos', () => {
    const semTubo = pathsNaPrancha('Arquitetura', false);
    expect(pathsNaPrancha('Arquitetura', true)).toBeGreaterThan(semTubo);
  });
});
