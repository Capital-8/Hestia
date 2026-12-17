import type { Vec2 } from '@hestia/geom';
import {
  dadosPlacaDesenho,
  ehFamiliaPlacaParametrica,
  facePlaca,
  levelElevation,
  type Component,
  type FacePlaca,
  type Lang,
  type Project,
} from '@hestia/model';
import { resolverComponente } from '@hestia/engine';
import { planoDaLinha } from './sectionComponentsSimbolos.ts';
import { pontoNoMundo } from '../plan/planComponentsGeo.ts';
import type { FillOp, PlanTheme, StrokeOp } from '../plan/types.ts';

/*
 * Face das placas de sinalização no corte e na elevação: o mesmo `facePlaca` do 3D, da planta e do PDF, em cores reais.
 * O plano da face no sistema local da família é `xz` (parede, sobre a porta, suspensa) ou `yz` (bandeira); a face só
 * aparece quando esse plano, girado pela instância, é paralelo ao plano da vista.
 */

export interface ResultadoPlacaCorte {
  fills: FillOp[];
  strokes: StrokeOp[];
}

const TOL = 1e-6;

function paraForma(anel: ReadonlyArray<readonly [number, number]>, furos: ReadonlyArray<ReadonlyArray<readonly [number, number]>> | undefined, mapear: (u: number, v: number) => Vec2): Vec2[][] {
  const out: Vec2[][] = [anel.map(([u, v]) => mapear(u, v))];
  for (const f of furos ?? []) out.push(f.map(([u, v]) => mapear(u, v)));
  return out;
}

/** Partes da face da placa no corte/elevação, já em (t, z) do corte. */
export function desenhoPlacaNoCorte(
  p: Project,
  c: Component,
  linha: { a: Vec2; b: Vec2 },
  theme: PlanTheme,
  largura: { widthPx: number },
  lang: Lang = 'pt',
): ResultadoPlacaCorte {
  const eixo = planoDaLinha(linha.a, linha.b);
  if (!eixo) return { fills: [], strokes: [] };
  const familia = p.componentFamilies?.[c.familyId];
  if (!ehFamiliaPlacaParametrica(familia)) return { fills: [], strokes: [] };
  const dados = dadosPlacaDesenho(familia!, resolverComponente(p, c).env, p.lang ?? lang);
  if (!dados) return { fills: [], strokes: [] };

  const { plano, d } = eixo;
  const normalVista: Vec2 = plano === 'xz' ? { x: 0, y: 1 } : { x: 1, y: 0 };
  const localNormal: Vec2 = dados.montagem === 'bandeira' ? { x: 1, y: 0 } : { x: 0, y: 1 };
  const cos = Math.cos(c.rotation);
  const sen = Math.sin(c.rotation);
  const nx = localNormal.x * cos - localNormal.y * sen;
  const ny = localNormal.x * sen + localNormal.y * cos;
  if (Math.abs(nx * normalVista.x + ny * normalVista.y) < 1 - 1e-6) return { fills: [], strokes: [] };

  const face: FacePlaca = facePlaca({
    conteudo: dados.conteudo,
    modo: dados.modo,
    texto: dados.texto,
    ...(dados.texto2 !== undefined ? { texto2: dados.texto2 } : {}),
    lang: p.lang ?? lang,
    largura: dados.larguraMm,
    altura: dados.alturaMm,
    tecnologia: dados.tecnologia,
  });
  const elev = levelElevation(p, c.levelId) + c.z;
  const paraSecao = (u: number, v: number): Vec2 => {
    // Face local em mm: xz (x = u, y = 0) ou yz (x = 0, y = -u), z = hInst + v (mm).
    const [fx, fy] = dados.montagem === 'bandeira' ? [0, -u / 1000] : [u / 1000, 0];
    const w = pontoNoMundo(c, fx, fy);
    const fz = elev + (dados.baseMm + v) / 1000;
    return { x: (w.x - linha.a.x) * d.x + (w.y - linha.a.y) * d.y, y: fz };
  };
  const vao = Math.hypot(linha.b.x - linha.a.x, linha.b.y - linha.a.y);
  const cantos = [paraSecao(0, 0), paraSecao(dados.larguraMm, 0), paraSecao(dados.larguraMm, dados.alturaMm), paraSecao(0, dados.alturaMm)];
  if (Math.max(...cantos.map((q) => q.x)) < -TOL || Math.min(...cantos.map((q) => q.x)) > vao + TOL) return { fills: [], strokes: [] };

  const fills: FillOp[] = [{ polygons: [[cantos]], color: face.corFundo, alpha: 1 }];
  for (const forma of face.formas) {
    fills.push({ polygons: [paraForma(forma.pontos, forma.furos, paraSecao)], color: forma.cor, alpha: 1 });
  }
  const strokes: StrokeOp[] = [{ pts: [...cantos, cantos[0]!], closed: true, widthPx: largura.widthPx, color: theme.inkSoft, alpha: 1 }];
  return { fills, strokes };
}
