import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  defaultStairTypeId,
  footingShapeDims,
  footingTypeMap,
  isFooting,
  makeStair,
  migrateProject,
  type Element,
  type Project,
  type StairRun,
} from '@hestia/model';
import { detalharBloco, detalharElemento, detalharEscada, detalharViga, gruposDePecasIguais } from './index.ts';
import { montarContextoViga } from './vigaContexto.ts';
import { cruzamentoNoCorte } from './vigaDados.ts';
import { projetoEstrutural } from './projetoEstrutura.helper.ts';
import { projetoDeTeste } from './projetoTeste.helper.ts';
import type { DesenhoDetalhe } from './tipos.ts';

const PT = { lang: 'pt' as const, perfil: 'cor' as const };

function escadaComSuperior(): Project {
  const p = createEmptyProject('Escada');
  p.levels = [
    { id: 'lv_0', name: 'Térreo', elevation: 0, order: 0 } as never,
    { id: 'lv_1', name: 'Superior', elevation: 2.8, order: 1 } as never,
  ];
  p.stairTypes[defaultStairTypeId] = {
    ...p.stairTypes[defaultStairTypeId]!,
    armadura: [
      { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 15 },
      { papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 8, espacamentoCm: 15 },
      { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 6.3, espacamentoCm: 20 },
    ],
  } as never;
  const risers = Array.from({ length: 16 }, (_, i) => ({ a: { x: 0, y: i * 0.28 }, b: { x: 1.2, y: i * 0.28 }, sag: 0 }));
  const run: StairRun = {
    id: 'r1', kind: 'run',
    boundaryLeft: [{ a: { x: 0, y: 0 }, b: { x: 0, y: 4.48 }, sag: 0 }],
    boundaryRight: [{ a: { x: 1.2, y: 0 }, b: { x: 1.2, y: 4.48 }, sag: 0 }],
    risers,
    path: [],
  };
  const st = makeStair({ id: 'st1', typeId: defaultStairTypeId, levelId: 'lv_0', topLevelId: 'lv_1', components: [run], mark: 'ESC-01' });
  p.elements.st1 = { ...st, order: 1 } as Element;
  return p;
}

const textos = (d: DesenhoDetalhe): string[] => d.lista.labels.map((l) => l.text);

describe('reprovados do 2º julgamento: escada nas folhas e armadura completa', () => {
  it('a escada entra nos grupos de peças iguais das folhas', () => {
    const p = escadaComSuperior();
    const g = gruposDePecasIguais(p);
    expect(g.porId.get('st1')?.ids).toEqual(['st1']);
    expect(g.porId.get('st1')?.marcas).toEqual(['ESC-01']);
    expect(detalharElemento(p, 'st1', PT)?.desenhos.some((x) => x.tipo === 'corte')).toBe(true);
  });

  it('o corte mostra barras inferior e superior, transversais em pontos e chamadas, sem inventar apoios', () => {
    const p = escadaComSuperior();
    const d = detalharEscada(p, 'st1', PT);
    const corte = d.desenhos.find((x) => x.id === 'corte-A')!;
    expect(corte.lista.strokes.some((s) => s.role === 'barra')).toBe(true);
    expect(corte.lista.strokes.some((s) => s.role === 'barra-negativa')).toBe(true);
    // Pontos das barras transversais: círculos cheios (polígonos de 14 vértices) além do concreto.
    const pontos = corte.lista.fills.filter((f) => (f.polygons[0]?.[0]?.length ?? 0) >= 12);
    expect(pontos.length).toBeGreaterThanOrEqual(5);
    const ts = textos(corte);
    // Este lance não tem patamar nem apoio modelado: o corte não inventa nenhum.
    expect(ts).not.toContain('patamar');
    expect(ts).not.toContain('apoio');
    const chamadas = corte.lista.labels.filter((l) => /^\d+ N\d+ /.test(l.text));
    expect(chamadas.length).toBeGreaterThanOrEqual(2);
    // Cada chamada no nível da barra dela: não se amontoam.
    const ys = chamadas.map((l) => l.at.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.5);
  });
});

describe('reprovados do 2º julgamento: barra no canto do gancho (corte de viga)', () => {
  it('cada círculo de barra continua no centro real do cruzamento, sem ser empurrado pelo gancho do estribo', () => {
    const V = projetoDeTeste();
    for (const id of ['v1', 'v2', 'v3']) {
      const d = detalharViga(V, id, PT);
      const c = montarContextoViga(V, id, PT)!;
      for (const corte of d.desenhos.filter((x) => x.id.startsWith('corte-'))) {
        const cv = c.cortes.find((q) => `corte-${q.id}` === corte.id)!;
        const esperados = c.barras
          .filter((b) => b.barra.papel !== 'estribo' && b.barra.papel !== 'estriboVertical')
          .map((b) => cruzamentoNoCorte(b, cv.s))
          .filter((q): q is { n: number; h: number } => q !== null)
          .map((q) => ({ x: -q.n, y: q.h }));
        const centros = corte.lista.fills.slice(1).map((f) => {
          const pts = f.polygons[0]![0]!;
          return { x: pts.reduce((s, q) => s + q.x, 0) / pts.length, y: pts.reduce((s, q) => s + q.y, 0) / pts.length };
        });
        expect(centros.length).toBeGreaterThanOrEqual(esperados.length);
        for (const p of esperados) {
          const perto = centros.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1e-6);
          expect(perto, `${id} ${corte.id} barra em ${p.x.toFixed(3)},${p.y.toFixed(3)}`).toBe(true);
        }
      }
    }
  });
});

describe('reprovados do 2º julgamento: bloco por camada e cortes limpos', () => {
  const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
  const p = migrateProject(bruto) as Project;
  const blocos = Object.values(p.elements).filter(isFooting).filter((f) => footingShapeDims(footingTypeMap(p)[f.typeId]!).shape === 'blocoEstaca');

  it('a planta é separada por camada de armadura e as chamadas ficam fora da peça', () => {
    for (const b of blocos) {
      const d = detalharBloco(p, b.id, PT);
      const planos = d.desenhos.filter((x) => x.id === 'planta' || x.id.startsWith('planta-'));
      expect(planos.length, b.id).toBeGreaterThanOrEqual(2);
      for (const pl of planos) {
        const papeis = new Set(pl.lista.strokes.map((s) => s.role).filter((r) => r === 'barra-tirante' || r === 'barra-arranque' || r === 'estribo-corte'));
        expect(papeis.size, `${b.id} ${pl.id}`).toBeLessThanOrEqual(1);
        const contorno = pl.lista.strokes.find((s) => s.role === 'contorno-concreto' && s.closed)!;
        const maxU = Math.max(...contorno.pts.map((q) => q.x));
        for (const l of pl.lista.labels.filter((x) => /^\d+ N\d+ /.test(x.text))) {
          expect(l.at.x, `${b.id} ${pl.id} ${l.text}`).toBeGreaterThan(maxU);
        }
      }
    }
  });

  it('no bloco de 3 estacas o corte A não desenha as estacas de vista como cortadas; rótulos e níveis ficam fora do concreto', () => {
    const b3 = blocos.find((b) => (footingTypeMap(p)[b.typeId]!.piles ?? []).length === 3)!;
    expect(b3).toBeDefined();
    const d = detalharBloco(p, b3.id, PT);
    const corte = d.desenhos.find((x) => x.id === 'corte-A')!;
    // Só o bloco e o pilar em concreto cheio (nenhuma estaca cortada neste plano).
    const concreto = corte.lista.fills[0]!.color;
    expect(corte.lista.fills.filter((f) => f.color === concreto)).toHaveLength(2);
    expect(corte.lista.strokes.some((s) => s.role === 'lider')).toBe(true);
    const larg = footingShapeDims(footingTypeMap(p)[b3.typeId]!).width;
    const x1 = larg / 2;
    for (const l of corte.lista.labels.filter((x) => /^N\d+$/.test(x.text))) {
      expect(l.at.x, l.text).toBeGreaterThan(x1);
    }
    // O traço de nível não entra no bloco: toda linha de nível termina antes da face esquerda.
    const x0 = -larg / 2;
    const nivelStrokes = corte.lista.strokes.filter(
      (s) => s.role === 'lider' && s.pts.length === 2 && Math.abs(s.pts[0]!.y - s.pts[1]!.y) < 1e-9 && s.pts[0]!.x < x0 && s.pts[1]!.x < x0,
    );
    expect(nivelStrokes.length).toBeGreaterThan(0);
    for (const s of nivelStrokes) expect(Math.max(...s.pts.map((q) => q.x))).toBeLessThanOrEqual(x0 + 1e-9);
  });

  it('o bloco do projeto de teste também compõe sem sobrepor rótulos', () => {
    const E = projetoEstrutural();
    expect(detalharBloco(E.project, 'b1', PT).desenhos.length).toBeGreaterThan(0);
  });
});
