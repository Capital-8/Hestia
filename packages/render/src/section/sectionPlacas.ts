import type { Vec2 } from '@hestia/geom';
import {
  dadosPlacaDoComponente,
  ehFamiliaPlacaParametrica,
  facePlaca,
  levelElevation,
  type Component,
  type FacePlaca,
  type Lang,
  type Project,
} from '@hestia/model';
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

/** Cache do desenho no corte por instância imutável e parâmetros; mover uma placa não refaz as demais. */
const cacheCortesPlaca = new WeakMap<Component, Map<string, ResultadoPlacaCorte>>();
const TETO_CACHE_CORTE_PLACA = 8;

/** Partes da face da placa no corte/elevação, já em (t, z) do corte. */
export function desenhoPlacaNoCorte(
  p: Project,
  c: Component,
  linha: { a: Vec2; b: Vec2 },
  theme: PlanTheme,
  largura: { widthPx: number; papel?: StrokeOp['papel'] },
  lang: Lang = 'pt',
): ResultadoPlacaCorte {
  const eixo = planoDaLinha(linha.a, linha.b);
  if (!eixo) return { fills: [], strokes: [] };
  const familia = p.componentFamilies?.[c.familyId];
  if (!ehFamiliaPlacaParametrica(familia)) return { fills: [], strokes: [] };
  const langEfetivo = p.lang ?? lang;
  const dados = dadosPlacaDoComponente(p, c, langEfetivo);
  if (!dados) return { fills: [], strokes: [] };
  const chave = JSON.stringify([
    c.x, c.y, c.z, c.rotation, c.mirrored, c.levelId, levelElevation(p, c.levelId),
    linha.a.x, linha.a.y, linha.b.x, linha.b.y, theme.inkSoft, largura.widthPx, langEfetivo,
    dados.conteudo, dados.modo, dados.texto, dados.texto2 ?? null, dados.lang, dados.tecnologia,
    dados.face, dados.montagem, dados.larguraMm, dados.alturaMm, dados.baseMm,
    dados.alturaAnotacaoM, dados.fluxoLm, dados.potenciaW, dados.seta,
    typeof c.values?.hInst === 'number' ? dados.baseMm : dados.alturaAnotacaoM * 1000,
  ]);
  let porChave = cacheCortesPlaca.get(c);
  if (!porChave) {
    porChave = new Map();
    cacheCortesPlaca.set(c, porChave);
  }
  const guardado = porChave.get(chave);
  if (guardado !== undefined) {
    porChave.delete(chave);
    porChave.set(chave, guardado);
    return guardado;
  }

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
    lang: langEfetivo,
    largura: dados.larguraMm,
    altura: dados.alturaMm,
    tecnologia: dados.tecnologia,
  });
  const elev = levelElevation(p, c.levelId) + c.z;
  const paraSecao = (u: number, v: number): Vec2 => {
    // Face local em mm: xz (x = u, y = 0) ou yz (x = 0, y = -u), z = hInst + v (mm).
    const [fx, fy] = dados.montagem === 'bandeira' ? [0, -u / 1000] : [u / 1000, 0];
    const w = pontoNoMundo(c, fx, fy);
    const baseNoCorteMm = typeof c.values?.hInst === 'number' ? dados.baseMm : dados.alturaAnotacaoM * 1000;
    const fz = elev + (baseNoCorteMm + v) / 1000;
    return { x: (w.x - linha.a.x) * d.x + (w.y - linha.a.y) * d.y, y: fz };
  };
  const vao = Math.hypot(linha.b.x - linha.a.x, linha.b.y - linha.a.y);
  const cantos = [paraSecao(0, 0), paraSecao(dados.larguraMm, 0), paraSecao(dados.larguraMm, dados.alturaMm), paraSecao(0, dados.alturaMm)];
  let resultado: ResultadoPlacaCorte;
  if (Math.max(...cantos.map((q) => q.x)) < -TOL || Math.min(...cantos.map((q) => q.x)) > vao + TOL) {
    resultado = { fills: [], strokes: [] };
  } else {
    const fills: FillOp[] = [{ polygons: [[cantos]], color: face.corFundo, alpha: 1 }];
    for (const forma of face.formas) {
      fills.push({ polygons: [paraForma(forma.pontos, forma.furos, paraSecao)], color: forma.cor, alpha: 1 });
    }
    const strokes: StrokeOp[] = [{ pts: [...cantos, cantos[0]!], closed: true, widthPx: largura.widthPx, ...(largura.papel ? { papel: largura.papel } : {}), color: theme.inkSoft, alpha: 1 }];
    resultado = { fills, strokes };
  }
  porChave.set(chave, resultado);
  if (porChave.size > TETO_CACHE_CORTE_PLACA) {
    const maisAntiga = porChave.keys().next().value;
    if (maisAntiga !== undefined) porChave.delete(maisAntiga);
  }
  return resultado;
}
