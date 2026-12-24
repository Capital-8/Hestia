import { describe, expect, it } from 'vitest';
import { trechoDeTubo, ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import { createEmptyProject, ETIQUETAS_MEP_PADRAO, familiaDaBiblioteca, makeWall, type Component, type Familia, type Project } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { componentsPlanOps } from './planComponents.ts';
import { caixaDaEtiqueta, segmentoCruzaCaixa } from './planEtiquetasMep.ts';
import { caixasSobrepostas, type CaixaRotulo } from './roofsRotulos.ts';
import { LIGHT } from './types.ts';

/*
 * Banheiro com água dentro da parede, esgoto e eletroduto: nenhum texto de etiqueta cobre tubo ou outro texto, e nenhuma linha
 * de chamada atravessa um texto, nas escalas 1:20, 1:25 e 1:50.
 */

const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const AGUA = 'fam_tubo_agua_fria';
const ELETRODUTO = 'fam_eletrica_tubo_corte';

function cena(): Project {
  const p = createEmptyProject('banheiro');
  p.componentFamilies = Object.fromEntries([ESGOTO, AGUA, ELETRODUTO].map((id): [string, Familia] => [id, structuredClone(familiaDaBiblioteca(id)!)]));
  const lv = p.levels[0]!.id;
  const cantos = [[0, 1], [3.4, 1], [3.4, 3.52], [0, 3.52]] as const;
  cantos.forEach((a, i) => {
    const b = cantos[(i + 1) % 4]!;
    p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: lv, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] } }), order: i + 1 };
  });
  let ordem = 1;
  const tubo = (id: string, fam: string, dn: number, a: [number, number, number], b: [number, number, number]) => {
    p.elements[id] = { ...trechoDeTubo(a, b, p.componentFamilies![fam]!, dn, { id, levelId: lv })!, order: ordem++ } as Component;
  };
  // Ramal de água reto dentro da parede, em quatro trechos com o vão dos tês.
  [[0.2, 0.58], [0.62, 1.48], [1.52, 2.68], [2.72, 3.2]].forEach(([x0, x1], i) => tubo(`af${i}`, AGUA, 20, [x0!, 3.52, 0.6], [x1!, 3.52, 0.6]));
  tubo('coletor', ESGOTO, 100, [0.3, 1.3, -0.35], [3.2, 1.3, -0.35]);
  tubo('ramal', ESGOTO, 100, [0.6, 2.7, -0.3], [0.6, 1.36, -0.34]);
  tubo('queda', ESGOTO, 100, [0.6, 2.7, 0], [0.6, 2.7, -0.3]);
  tubo('e1', ELETRODUTO, 20, [1.2, 1.9, 0.3], [2.9, 1.9, 0.3]);
  tubo('e2', ELETRODUTO, 20, [2.9, 1.95, 0.3], [2.9, 3.4, 0.3]);
  tubo('sobe1', ELETRODUTO, 20, [2.9, 3.45, 0.3], [2.9, 3.45, 2.1]);
  tubo('sobe2', ELETRODUTO, 20, [2.9, 3.45, 2.1], [2.9, 3.45, 2.16]);
  return p;
}

/** Caixa das letras na folha: a linha de base fica na âncora (a mesma largura média da fonte). */
function letras(l: Parameters<typeof caixaDaEtiqueta>[0]): CaixaRotulo {
  const c = caixaDaEtiqueta(l)!;
  const [cx, cy, meioX, meioY] = [(c.minX + c.maxX) / 2, (c.minY + c.maxY) / 2, (c.maxX - c.minX) / 2, (c.maxY - c.minY) / 2];
  const t = ((l.rotation ?? 0) * Math.PI) / 180;
  const h = (l.papel!.fontMm! * l.papel!.escala) / 1000;
  const sobe = { x: -Math.sin(t) * h * 0.27, y: Math.cos(t) * h * 0.27 };
  const em = Math.abs(Math.sin(t)) < 0.5;
  const [mx, my] = em ? [meioX * 0.76, h * 0.45] : [h * 0.45, meioY * 0.76];
  return { minX: cx + sobe.x - mx, minY: cy + sobe.y - my, maxX: cx + sobe.x + mx, maxY: cy + sobe.y + my };
}

describe('etiquetas de tubo e prumada sem cruzar tubo, chamada ou texto', () => {
  for (const escala of [20, 25, 50]) {
    it(`1:${escala}`, () => {
      const p = cena();
      const ops = componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, { zoom: 100, escala, etiquetas: { ...ETIQUETAS_MEP_PADRAO, tuboDn: true, tuboCota: true } });
      const textos = ops.labels.filter((l) => l.papel?.fontMm !== undefined);
      expect(textos.filter((l) => l.text === 'DN 20  z 0,60 m')).toHaveLength(1);
      expect(textos.length).toBeGreaterThanOrEqual(6);
      const caixas = textos.map(letras);
      const eixos = Object.values(p.elements).filter((e) => e.kind === 'component').map((e) => {
        const [a, b] = ligacoesDoComponenteNoMundo(resolverComponente(p, e), e);
        return [{ x: a!.posicaoMundo[0], y: a!.posicaoMundo[1] }, { x: b!.posicaoMundo[0], y: b!.posicaoMundo[1] }] as [Vec2, Vec2];
      });
      // Chamadas: os traços de um segmento só, na cor suave das etiquetas.
      const chamadas = ops.strokes.filter((s) => s.color === LIGHT.inkSoft && s.alpha === 0.75 && s.pts.length === 2 && !s.closed);
      textos.forEach((l, i) => {
        const c = caixas[i]!;
        expect(eixos.filter(([a, b]) => segmentoCruzaCaixa(a, b, c)), `${l.text}: sobre tubo`).toEqual([]);
        expect(chamadas.filter((s) => segmentoCruzaCaixa(s.pts[0]!, s.pts[1]!, c)), `${l.text}: sob chamada`).toEqual([]);
        expect(caixas.filter((o, j) => j !== i && caixasSobrepostas(o, c)), `${l.text}: sobre outro texto`).toEqual([]);
      });
    });
  }
});

describe('subida de eletroduto com curvas', () => {
  it('uma chamada só, com a cota do trecho deitado de cima (a curva faz os 8 cm entre o tubo e ela)', () => {
    const p = createEmptyProject('subida');
    p.componentFamilies = Object.fromEntries([ELETRODUTO, 'fam_eletrica_curva90'].map((id): [string, Familia] => [id, structuredClone(familiaDaBiblioteca(id)!)]));
    const lv = p.levels[0]!.id;
    const lig = (componenteId: string, ligacaoId: string) => ({ componenteId, ligacaoId, sistemaId: 'sis_1' });
    const peca = (id: string, familyId: string, y: number, z: number, rotation: number, inclinacao: [number, number], values: Record<string, number>, ligacoes: Component['ligacoes']) => {
      p.elements[id] = { id, kind: 'component', familyId, typeId: null, levelId: lv, order: Object.keys(p.elements).length + 1, x: 2.78, y, z, rotation, inclinacao, mirrored: false, mark: id, values, ligacoes } as Component;
    };
    const M = Math.PI / 2;
    peca('deitado', ELETRODUTO, 3.408, 2.156, M, [M, 0], { L: 170.4, DN: 20 }, { b: lig('cima', 'b') });
    peca('cima', 'fam_eletrica_curva90', 3.6396, 2.156, -M, [0, 0], { DN: 20 }, { a: lig('pe', 'a'), b: lig('deitado', 'b') });
    peca('pe', ELETRODUTO, 3.6396, 2.0788, 0, [Math.PI, 0], { L: 1717.6, DN: 20 }, { a: lig('cima', 'a'), b: lig('baixo', 'b') });
    peca('baixo', 'fam_eletrica_curva90', 3.6396, 0.3, M, [M, Math.PI], { DN: 20 }, { b: lig('pe', 'b') });
    const ops = componentsPlanOps(p, lv, LIGHT, undefined, false, 'medium', false, { zoom: 100, escala: 20, etiquetas: { ...ETIQUETAS_MEP_PADRAO, tuboDn: true, tuboCota: true } });
    const prumadas = ops.labels.map((l) => l.text).filter((t) => t.startsWith('Eletroduto'));
    expect(prumadas).toHaveLength(1);
    expect(prumadas[0]).toMatch(/a z (2,16|0,30) m$/);
  });
});
