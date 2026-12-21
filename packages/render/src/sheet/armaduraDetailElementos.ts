import {
  beamElevationSpan,
  beamProfileRingSZ,
  chamadasDoElemento,
  columnElevationSpan,
  findBeamType,
  findColumnType,
  findFootingType,
  findPileType,
  footingElevationSpan,
  footingPolygon,
  footingShapeDims,
  isBeam,
  isColumn,
  isFooting,
  isPile,
  pileElevationSpan,
  pilePolygon,
  type ArmaduraDetailPart,
  type Beam,
  type Column,
  type ElementoEstrutural,
  type Footing,
  type Pile,
  type Project,
} from '@hestia/model';
import {
  armaduraDoElementoCache,
  primitivasDaSapata,
  projetarArmadurasDeElementos,
  projetarSecaoHorizontalPilar,
  type PrimitivaPlantaArmadura,
} from '../armaduras/index.ts';
import {
  caixaDePontos,
  corDaBarra,
  daPrimitivaPlanta,
  daProjecao,
  plano,
  PAD_M,
  type DesenhoDetalhe,
  type PontoDetalhe,
  type PrimitivaDetalhe,
} from './armaduraDetailComum.ts';

/*
 * Geometria em metros (referencial da vista) do detalhe de armadura de cada elemento: concreto, barras definidas pelo
 * usuário e chamadas das posições N. Vira mm de papel pela escala do viewport em `armaduraDetail.ts`.
 */

function desenhoDaColunaSecao(p: Project, col: Column, scale: number): { primitivas: PrimitivaDetalhe[]; contornos: PontoDetalhe[][] } {
  const secao = projetarSecaoHorizontalPilar(p, col.id, { escala: scale });
  const primitivas: PrimitivaDetalhe[] = [];
  const contornos: PontoDetalhe[][] = [];
  for (const prim of secao.primitivas) {
    if (prim.tipo === 'linha' && (prim.contorno === true || prim.traco === 'contorno')) {
      if (prim.pontos.length >= 3) contornos.push(prim.pontos.map((q) => ({ x: q.x, y: q.y })));
      continue;
    }
    if (prim.tipo === 'linha' && prim.traco === 'cota') continue;
    daPrimitivaPlanta(prim, 'column', primitivas);
  }
  return { primitivas, contornos };
}

function desenhoDaColunaElevacao(p: Project, col: Column): { primitivas: PrimitivaDetalhe[]; contornos: PontoDetalhe[][] } {
  const t = findColumnType(p, col.typeId);
  const span = columnElevationSpan(p, col);
  const depth = t.shape === 'round' ? t.width : t.depth;
  const hw = depth / 2;
  const cos = Math.cos(col.rotation);
  const sin = Math.sin(col.rotation);
  // u = eixo local y (profundidade da seção), n = -eixo local x; v = cota.
  const dir: [number, number, number] = [-sin, cos, 0];
  const normal: [number, number, number] = [-cos, -sin, 0];
  // Plano de elevação deslocado para fora do concreto: todas as barras ficam à frente do observador.
  const dist = t.width / 2 + 0.5;
  const janela = { uMin: -hw - 0.25, uMax: hw + 0.25, vMin: -0.3, vMax: span.height + 0.3 };
  const proj = projetarArmadurasDeElementos(
    p,
    [col.id],
    plano([col.at.x - normal[0] * dist, col.at.y - normal[1] * dist, span.z0], dir, normal, janela, 'elevacao'),
    { mostrarOcultas: false },
  );
  const primitivas: PrimitivaDetalhe[] = [];
  daProjecao(proj, 'column', primitivas);
  const contornos: PontoDetalhe[][] = [[
    { x: -hw, y: 0 },
    { x: hw, y: 0 },
    { x: hw, y: span.height },
    { x: -hw, y: span.height },
  ]];
  return { primitivas, contornos };
}

function desenhoDaVigaElevacao(p: Project, beam: Beam): { primitivas: PrimitivaDetalhe[]; contornos: PontoDetalhe[][] } {
  const t = findBeamType(p, beam.typeId);
  const span = beamElevationSpan(p, beam, t);
  const dx = beam.b.x - beam.a.x;
  const dy = beam.b.y - beam.a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  // Plano de elevação deslocado para fora do concreto: todas as barras ficam à frente do observador.
  const dist = t.width / 2 + 0.5;
  const janela = { uMin: -0.3, uMax: len + 0.3, vMin: -0.3, vMax: span.depth + 0.3 };
  const proj = projetarArmadurasDeElementos(
    p,
    [beam.id],
    plano([beam.a.x - nx * dist, beam.a.y - ny * dist, span.z0], [ux, uy, 0], [nx, ny, 0], janela, 'elevacao'),
    { mostrarOcultas: false },
  );
  const primitivas: PrimitivaDetalhe[] = [];
  daProjecao(proj, 'beam', primitivas);
  const contornos: PontoDetalhe[][] = [[
    { x: 0, y: 0 },
    { x: len, y: 0 },
    { x: len, y: span.depth },
    { x: 0, y: span.depth },
  ]];
  return { primitivas, contornos };
}

function desenhoDaVigaSecao(p: Project, beam: Beam): { primitivas: PrimitivaDetalhe[]; contornos: PontoDetalhe[][] } {
  const t = findBeamType(p, beam.typeId);
  const span = beamElevationSpan(p, beam, t);
  const dx = beam.b.x - beam.a.x;
  const dy = beam.b.y - beam.a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const mx = beam.a.x + dx * 0.5;
  const my = beam.a.y + dy * 0.5;
  const janela = { uMin: -t.width - 0.3, uMax: t.width + 0.3, vMin: -0.3, vMax: span.depth + 0.3 };
  // u = normal ao eixo (largura), n = -eixo; v = cota.
  const proj = projetarArmadurasDeElementos(
    p,
    [beam.id],
    plano([mx, my, span.z0], [nx, ny, 0], [-ux, -uy, 0], janela, 'corte'),
    { mostrarOcultas: false },
  );
  const primitivas: PrimitivaDetalhe[] = [];
  daProjecao(proj, 'beam', primitivas);
  const anel = beamProfileRingSZ(beam, t, 0, span.depth).map((q) => ({ x: q.x, y: q.y }));
  return { primitivas, contornos: anel.length >= 3 ? [anel] : [] };
}

function desenhoDaSapataPlanta(p: Project, f: Footing): { primitivas: PrimitivaDetalhe[]; contornos: PontoDetalhe[][] } {
  const t = findFootingType(p, f.typeId);
  const poly = footingPolygon(f, t).map((q) => ({ x: q.x, y: q.y }));
  const primitivas: PrimitivaDetalhe[] = [];
  const out = { primitivas: [] as PrimitivaPlantaArmadura[], chamadas: [], avisos: [] as string[] };
  primitivasDaSapata(p, f, out);
  for (const prim of out.primitivas) daPrimitivaPlanta(prim, 'footing', primitivas);
  return { primitivas, contornos: poly.length >= 3 ? [poly] : [] };
}

function desenhoDaSapataSecao(p: Project, f: Footing): { primitivas: PrimitivaDetalhe[]; contornos: PontoDetalhe[][] } {
  const t = findFootingType(p, f.typeId);
  const dims = footingShapeDims(t);
  const span = footingElevationSpan(p, f, t);
  const hw = dims.width / 2;
  const cos = Math.cos(f.rotation);
  const sin = Math.sin(f.rotation);
  const ex = f.eccentricityX ?? 0;
  const ey = f.eccentricityY ?? 0;
  const ox = f.at.x + ex * cos - ey * sin;
  const oy = f.at.y + ex * sin + ey * cos;
  const nx = -sin;
  const ny = cos;
  const dist = dims.length / 2 + 0.5;
  const janela = { uMin: -hw - 0.4, uMax: hw + 0.4, vMin: -0.4, vMax: dims.thickness + 0.4 };
  const proj = projetarArmadurasDeElementos(
    p,
    [f.id],
    plano([ox - nx * dist, oy - ny * dist, span.z0], [cos, sin, 0], [nx, ny, 0], janela, 'elevacao'),
    { mostrarOcultas: false },
  );
  const primitivas: PrimitivaDetalhe[] = [];
  daProjecao(proj, 'footing', primitivas);
  let contorno: PontoDetalhe[];
  if (dims.shape === 'piramidal' && dims.slopedHeight > 1e-9) {
    const hwTop = dims.topWidth / 2;
    contorno = [
      { x: -hw, y: 0 },
      { x: hw, y: 0 },
      { x: hw, y: dims.baseHeight },
      { x: hwTop, y: dims.thickness },
      { x: -hwTop, y: dims.thickness },
      { x: -hw, y: dims.baseHeight },
    ];
  } else {
    contorno = [
      { x: -hw, y: 0 },
      { x: hw, y: 0 },
      { x: hw, y: dims.thickness },
      { x: -hw, y: dims.thickness },
    ];
  }
  return { primitivas, contornos: [contorno] };
}

function eixoVerticalPlanta(bar: { pontos: readonly (readonly number[])[] }): { x: number; y: number; zMedio: number } | null {
  const pts = bar.pontos.filter((p) => Array.isArray(p) && p.length >= 3 && p.every((v) => Number.isFinite(v)));
  if (pts.length === 0) return null;
  let melhor = -1;
  let melhorDz = 0;
  let somaZ = 0;
  for (let i = 0; i < pts.length; i++) {
    somaZ += pts[i]![2]!;
    if (i === 0) continue;
    const dz = Math.abs(pts[i]![2]! - pts[i - 1]![2]!);
    if (dz > melhorDz) { melhorDz = dz; melhor = i; }
  }
  const zMedio = somaZ / pts.length;
  if (melhor > 0 && melhorDz > 1e-4) {
    const a = pts[melhor - 1]!;
    const b = pts[melhor]!;
    return { x: (a[0]! + b[0]!) / 2, y: (a[1]! + b[1]!) / 2, zMedio };
  }
  return { x: pts[0]![0]!, y: pts[0]![1]!, zMedio };
}

function desenhoDaEstacaPlanta(p: Project, e: Pile): { primitivas: PrimitivaDetalhe[]; contornos: PontoDetalhe[][] } {
  const pt = findPileType(p, e.typeId);
  const poly = pilePolygon(e, pt).map((q) => ({ x: q.x, y: q.y }));
  const arm = armaduraDoElementoCache(p, e);
  const primitivas: PrimitivaDetalhe[] = [];
  const span = pileElevationSpan(p, e);
  const zMeio = span.z0 + span.length / 2;
  let estribo: (typeof arm.barras)[number] | null = null;
  let melhorDz = Infinity;
  for (const b of arm.barras) {
    if (b.papel === 'longitudinal') {
      const eixo = eixoVerticalPlanta(b);
      if (eixo) primitivas.push({ tipo: 'dot', x: eixo.x, y: eixo.y, bitolaMm: b.bitolaMm, cor: corDaBarra(b.papel, 'pile') });
    } else if (b.papel === 'estribo' || b.papel === 'estriboVertical') {
      const eixo = eixoVerticalPlanta(b);
      const dz = Math.abs((eixo?.zMedio ?? 0) - zMeio);
      if (dz < melhorDz) { melhorDz = dz; estribo = b; }
    }
  }
  if (estribo) {
    const pts = estribo.pontos.filter((q) => Array.isArray(q) && q.length >= 2 && Number.isFinite(q[0]) && Number.isFinite(q[1])).map((q) => ({ x: q[0]!, y: q[1]! }));
    if (pts.length >= 2) primitivas.push({ tipo: 'linha', pontos: pts, fechada: false, bitolaMm: estribo.bitolaMm, cor: corDaBarra(estribo.papel, 'pile'), papel: estribo.papel });
  }
  return { primitivas, contornos: poly.length >= 3 ? [poly] : [] };
}

function desenhoDaEstacaElevacao(p: Project, e: Pile): { primitivas: PrimitivaDetalhe[]; contornos: PontoDetalhe[][] } {
  const pt = findPileType(p, e.typeId);
  const span = pileElevationSpan(p, e);
  const r = pt.radiusM;
  const dist = r + 0.5;
  const janela = { uMin: -r - 0.3, uMax: r + 0.3, vMin: -0.3, vMax: span.length + 0.3 };
  const proj = projetarArmadurasDeElementos(
    p,
    [e.id],
    plano([e.at.x, e.at.y - dist, span.z0], [1, 0, 0], [0, 1, 0], janela, 'elevacao'),
    { mostrarOcultas: false },
  );
  const primitivas: PrimitivaDetalhe[] = [];
  daProjecao(proj, 'pile', primitivas);
  const contornos: PontoDetalhe[][] = [[
    { x: -r, y: 0 },
    { x: r, y: 0 },
    { x: r, y: span.length },
    { x: -r, y: span.length },
  ]];
  return { primitivas, contornos };
}

export function desenhoDoElemento(p: Project, el: ElementoEstrutural, part: ArmaduraDetailPart, scale: number): DesenhoDetalhe | null {
  let base: { primitivas: PrimitivaDetalhe[]; contornos: PontoDetalhe[][] };
  if (isColumn(el)) {
    base = part === 'section'
      ? desenhoDaColunaSecao(p, el, scale)
      : part === 'elevation'
        ? desenhoDaColunaElevacao(p, el)
        : { primitivas: [], contornos: [] };
  } else if (isBeam(el)) {
    base = part === 'elevation'
      ? desenhoDaVigaElevacao(p, el)
      : part === 'section'
        ? desenhoDaVigaSecao(p, el)
        : { primitivas: [], contornos: [] };
  } else if (isFooting(el)) {
    base = part === 'plan'
      ? desenhoDaSapataPlanta(p, el)
      : part === 'section'
        ? desenhoDaSapataSecao(p, el)
        : { primitivas: [], contornos: [] };
  } else if (isPile(el)) {
    base = part === 'plan'
      ? desenhoDaEstacaPlanta(p, el)
      : part === 'elevation'
        ? desenhoDaEstacaElevacao(p, el)
        : { primitivas: [], contornos: [] };
  } else {
    return null;
  }
  const chamadas = chamadasDoElemento(p, el).map((c) => c.chamada);
  const todosPontos: PontoDetalhe[] = [];
  for (const c of base.contornos) todosPontos.push(...c);
  for (const prim of base.primitivas) {
    if (prim.tipo === 'dot') todosPontos.push({ x: prim.x, y: prim.y });
    else todosPontos.push(...prim.pontos);
  }
  const caixa = caixaDePontos(todosPontos) ?? { minX: -0.5, minY: -0.5, maxX: 0.5, maxY: 0.5 };
  return {
    primitivas: base.primitivas,
    contornos: base.contornos,
    chamadas,
    caixa: {
      minX: caixa.minX - PAD_M,
      minY: caixa.minY - PAD_M,
      maxX: caixa.maxX + PAD_M,
      maxY: caixa.maxY + PAD_M,
    },
  };
}
