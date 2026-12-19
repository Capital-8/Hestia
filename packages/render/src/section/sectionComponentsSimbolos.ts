import type { Vec2 } from '@hestia/geom';
import { resolverComponente, simbolosDoComponenteNoConjunto, type DetalhePlanta } from '@hestia/engine';
import { levelElevation, type Component, type ConjuntoSimbolos, type PlanoSimbolo, type Project } from '@hestia/model';
import { detalheDoSimbolo, geometriaDoSimbolo, rotuloDeTexto, simboloNoDetalhe } from '../plan/planComponentsSimbolos.ts';
import { pontoNoMundo } from '../plan/planComponentsGeo.ts';
import type { LabelOp, StrokeOp } from '../plan/types.ts';

/*
 * Símbolos 2D dos componentes no corte e na elevação (ficha D2, CONTRATO §4). A linha de corte define o plano da vista: se
 * ela corre ao longo de X, o plano é `xz` (elevação frontal e corte paralelo a XZ); se corre ao longo de Y, é `yz`. O
 * símbolo é local da família (`xz` vive no plano y = 0, `yz` no plano x = 0), então a instância GIRA o plano dele junto com
 * a peça: com rotação de 90° o `xz` local cai no `yz` da vista e vice-versa. O símbolo só entra se o plano local, girado
 * pela instância, for paralelo ao plano da vista; cada ponto é montado no plano LOCAL do símbolo (`s.plano`), vai ao mundo
 * pela instância (rotação e espelho) e depois a (t, z) da linha: t ao longo dela a partir de `a`, z a cota (nível + altura
 * do componente + z local). Sem recorte por profundidade nesta versão: o símbolo sai inteiro se cair no vão t.
 */

export interface SimbolosDeCorte {
  strokes: StrokeOp[];
  labels: LabelOp[];
}

const VAZIO: SimbolosDeCorte = { strokes: [], labels: [] };
/** Tolerância para considerar a linha paralela a um eixo (m). */
const EIXO_TOL = 1e-9;
/** Folga (m) além do vão t para não cortar um símbolo na borda. */
const FOLGA_T = 1e-6;

/** Plano do símbolo que vale para esta linha, ou `null` quando a linha é oblíqua aos eixos. */
export function planoDaLinha(a: Vec2, b: Vec2): { plano: PlanoSimbolo; d: Vec2 } | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const comp = Math.hypot(dx, dy);
  if (comp < EIXO_TOL) return null;
  const d = { x: dx / comp, y: dy / comp };
  if (Math.abs(d.y) < EIXO_TOL) return { plano: 'xz', d };
  if (Math.abs(d.x) < EIXO_TOL) return { plano: 'yz', d };
  return null;
}

/**
 * Símbolos de um componente na linha de corte/elevação `a`→`b`, já em (t, z) do corte. `largura` é o traço da categoria de
 * componentes (o mesmo estilo que a build já usa para os símbolos). Um símbolo sai só se algum ponto cai no vão t [0, comprimento].
 */
export function simbolosDoCorte(
  p: Project,
  c: Component,
  linha: { a: Vec2; b: Vec2 },
  cor: string,
  largura: { widthPx: number; papel?: StrokeOp['papel'] },
  detalhe: DetalhePlanta,
  conjunto?: ConjuntoSimbolos,
  escala?: number,
): SimbolosDeCorte {
  const eixo = planoDaLinha(linha.a, linha.b);
  if (!eixo) return VAZIO;
  const { plano, d } = eixo;
  const vao = Math.hypot(linha.b.x - linha.a.x, linha.b.y - linha.a.y);
  const elevacao = levelElevation(p, c.levelId) + c.z;
  const res = resolverComponente(p, c);
  const doConjunto = conjunto === undefined ? null : simbolosDoComponenteNoConjunto(p, c, conjunto, escala);
  const papelDaEscala = doConjunto !== null && conjunto?.escala === 'papel';
  // Normal do plano da vista (perpendicular à linha, no plano xy) e normal local de cada plano de símbolo.
  const normalVista: Vec2 = plano === 'xz' ? { x: 0, y: 1 } : { x: 1, y: 0 };
  const cos = Math.cos(c.rotation);
  const sen = Math.sin(c.rotation);
  const planoNaVista = (sp: 'xz' | 'yz'): boolean => {
    const local = sp === 'xz' ? { x: 0, y: 1 } : { x: 1, y: 0 };
    const nx = local.x * cos - local.y * sen;
    const ny = local.x * sen + local.y * cos;
    return Math.abs(nx * normalVista.x + ny * normalVista.y) >= 1 - 1e-6;
  };
  const visiveis = (doConjunto ?? res.simbolos ?? []).filter(
    (s) => (s.vistas.includes('corte') || s.vistas.includes('elevacao')) && (s.plano === 'xz' || s.plano === 'yz') && planoNaVista(s.plano) && simboloNoDetalhe(s.detalhe ?? detalheDoSimbolo(p, c, s.id), detalhe),
  );
  const strokes: StrokeOp[] = [];
  const labels: LabelOp[] = [];
  for (const s of visiveis) {
    const paraSecao = (u: number, v: number): Vec2 => {
      // O símbolo é local da família: xz usa (x = u, y = 0, z = v); yz usa (x = 0, y = u, z = v). Não usar o plano da
      // vista aqui: com a peça girada 90° o plano local e o da vista se trocam.
      const [fx, fy, fz] = s.plano === 'xz' ? [u, 0, v] : [0, u, v];
      const w = pontoNoMundo(c, fx, fy);
      return { x: (w.x - linha.a.x) * d.x + (w.y - linha.a.y) * d.y, y: elevacao + fz };
    };
    const g = geometriaDoSimbolo(s, paraSecao, escala, papelDaEscala);
    const ts = [...g.mascaras.flatMap((m) => m.pts.map((q) => q.x)), ...g.strokes.flatMap((t) => t.pts.map((q) => q.x)), ...g.textos.map((t) => t.at.x)];
    if (ts.length === 0 || Math.max(...ts) < -FOLGA_T || Math.min(...ts) > vao + FOLGA_T) continue;
    for (const m of g.mascaras) {
      if (m.borda) {
        strokes.push({
          pts: m.pts,
          closed: true,
          widthPx: largura.widthPx,
          ...(largura.papel ? { papel: largura.papel } : {}),
          color: cor,
          alpha: 1,
          ...(m.tracejado ? { dash: [4, 3] as [number, number] } : {}),
        });
      }
    }
    for (const traco of g.strokes) {
      strokes.push({
        pts: traco.pts,
        closed: traco.closed,
        widthPx: largura.widthPx,
        ...(largura.papel ? { papel: largura.papel } : {}),
        color: cor,
        alpha: 1,
        ...(traco.tracejado ? { dash: [4, 3] as [number, number] } : {}),
      });
    }
    for (const t of g.textos) labels.push(rotuloDeTexto(t.at, t.texto, t.altura, cor, 0, escala, t.alturaMaxima, papelDaEscala));
  }
  return { strokes, labels };
}
