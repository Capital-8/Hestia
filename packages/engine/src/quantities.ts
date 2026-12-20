import { multiArea } from '@hestia/geom';
import { bandVolume } from './profile.ts';
import { bandPiece, cutVolume, floorCutters, slabCutters } from './junctionNet.ts';
import { profileHeightAt, profileMean, openingHeight, openingSill, openingType, openingsOfWall, wallLength, type Id, type Project } from '@hestia/model';
import type { ResolvedLevel } from './types.ts';
import { despachanteDeQuantidades } from './resolveDespacho.ts';
import type { QuantidadesRust } from './quantidadesTipos.ts';
import { applyFacePaintAdjustments } from './facePaintQuantities.ts';
import { cunhasDoNivel, juncaoInclinadaDaParede } from './junctionLevel.ts';
import { areaPerimetroDoContorno, camadaFurada } from './furoContornoParede.ts';
import { vaosRemovidoNaCamada } from './vaosComponenteParede.ts';
import { openingIsTilted, tiltFactors, tiltJoinLayerVolume } from './wallTiltQuantities.ts';

export interface LayerQuantity {
  wallId: Id;
  layerIndex: number;
  materialId: Id;
  /** Área da camada em planta (metros quadrados). */
  planArea: number;
  /** Volume líquido (metros cúbicos): planta × altura, mais as peças acima/abaixo dos vãos, menos o que piso e laje ocupam. */
  volume: number;
  /** Volume bruto (metros cúbicos), antes do desconto de piso e laje. */
  grossVolume: number;
}

export interface WallQuantity {
  wallId: Id;
  length: number;
  height: number;
  grossFaceArea: number;
  openingsArea: number;
  netFaceArea: number;
  /** Volume líquido (metros cúbicos): sem o que piso e laje do mesmo nível ocupam (decisão 0023 §4). */
  volume: number;
  /** Volume bruto (metros cúbicos), antes do desconto de piso e laje. Igual a `volume` quando não há corte. */
  grossVolume: number;
}

export interface Quantities {
  layers: LayerQuantity[];
  walls: WallQuantity[];
  /** Volume total por material. */
  volumeByMaterial: Record<Id, number>;
  /** Área de face por material (volume ÷ espessura somado das camadas). */
  faceAreaByMaterial: Record<Id, number>;
}

/**
 * Quantitativos por camada: o acabamento vem da própria parede (docs/02 §1). O volume é líquido: a parede perde a parte
 * que está dentro de piso ou laje (do mesmo nível ou do pavimento de cima que alcança a parede; padrão por tipo, decisão 0023 §1.3 e §4). A regra é par a par
 * (decisão 0023 §1, B): quem tem prioridade maior fica com a zona comum, inclusive laje ou piso de outro nível que alcance a parede.
 */
export function quantifyLevel(p: Project, r: ResolvedLevel): Quantities {
  // Nível com vão por contorno ou vão de componente hospedado: o Rust (cena com vão retangular) não vale; o desconto é
  // medido aqui (camadaFurada / vaosComponente).
  const comContorno = Object.values(r.walls).some((w) => w.furosContorno?.length);
  const comVaoComponente = Object.values(r.walls).some((w) => w.vaosComponente?.length);
  return quantifyLevelCom(p, r, comContorno || comVaoComponente ? null : (despachanteDeQuantidades()?.(p, r.levelId, 'paredes') ?? null));
}

/** Camada que recebe o volume da cunha de transição (a de maior área em planta): quantitativos e 3D usam a mesma. */
export const camadaDaCunha = (rw: ResolvedLevel['walls'][Id]): ResolvedLevel['walls'][Id]['layers'][number] | undefined =>
  rw.layers.reduce<ResolvedLevel['walls'][Id]['layers'][number] | undefined>((m, l) => (!m || multiArea(l.cut) > multiArea(m.cut) ? l : m), undefined);

/** O motor TypeScript das quantidades de parede, sem despacho: só a referência (oráculo) dos testes do Rust. */
export const quantifyLevelTs = (p: Project, r: ResolvedLevel): Quantities => quantifyLevelCom(p, r, null);

/** `rust`: as quantidades que o Rust calculou (volume bruto, líquido e altura); sem elas, o cálculo TypeScript. */
function quantifyLevelCom(p: Project, r: ResolvedLevel, rust: QuantidadesRust | null): Quantities {
  const layers: LayerQuantity[] = [];
  const walls: WallQuantity[] = [];
  const volumeByMaterial: Record<Id, number> = {};
  const faceAreaByMaterial: Record<Id, number> = {};
  const cutters = rust ? [] : [...floorCutters(p, r.levelId), ...slabCutters(p, r.levelId)];
  for (const rw of Object.values(r.walls)) {
    const w = p.elements[rw.wallId];
    if (!w || w.kind !== 'wall') continue;
    const profiled = w.topProfile && w.sag === 0 ? w.topProfile : null;
    // Altura resolvida (com a base e o topo anexados a piso); sem anexos é a altura do modelo. Com base por trecho
    // (decisão 0023 §6, P9), a altura média é o topo médio menos a base média.
    const comprimento = wallLength(w);
    const H0 = rust ? 0 : profiled ? profileMean(profiled, comprimento) : rw.height;
    const H = rust ? rust.altura(rw.wallId) : rw.profileBottom ? (rw.profileTop ? profileMean(rw.profileTop, comprimento) : H0) - profileMean(rw.profileBottom, comprimento) : H0;
    // Parede inclinada (F2.7): volume e face reais; vertical = null, números idênticos aos de antes.
    const tf = tiltFactors(w, rw, H, comprimento);
    const juncao = juncaoInclinadaDaParede(p, r.levelId, rw.wallId);
    const furos = tf ? openingsOfWall(p, w.id).filter((o) => openingIsTilted(p, rw, o, openingType(p, o).width)) : [];
    let total = 0;
    let grossTotal = 0;
    for (const l of rw.layers) {
      const q = rust?.camada(rw.wallId, l.layerIndex);
      // Vão por contorno: volume = faixas inteiras - o que a malha furada removeu + retorno do acabamento (camada furada).
      const fc = q ? null : camadaFurada(rw, l, l.bands);
      let grossVol = q ? q.bruto : fc ? fc.volume : l.bands.reduce((s, b) => s + bandVolume(b), 0);
      // Vão de componente hospedado: desconta a parte da camada dentro da profundidade do vão (ficha parede-vao-componente).
      const removidoVao = rw.vaosComponente?.length ? vaosRemovidoNaCamada(rw, l.raw, rw.vaosComponente) : 0;
      if (removidoVao > 0) grossVol = Math.max(0, grossVol - removidoVao);
      let ajusteVao = 0;
      // Junção exata de arco inclinado (J4): o volume é o da malha do 3D (anéis por nível); senão, o fator de sempre.
      const ex = juncao ? tiltJoinLayerVolume(rw, l, juncao) : undefined;
      if (ex && !tf) grossVol *= ex.factor;
      // Vão por contorno na inclinada já traz o volume no mundo (`camadaFurada`): não aplicar de novo o fator do retângulo.
      if (tf && !fc) {
        // Furo vertical sai escalado; furo perpendicular (plano inclinado) mantém w·h·t: devolve (f − 1) do furo vertical.
        const wtl = p.wallTypes[w.typeId];
        const esp = (l.layerIndex >= 0 ? wtl?.layers[l.layerIndex]?.thickness : wtl?.strips[-l.layerIndex - 1]?.thickness) ?? 0;
        for (const o of furos) {
          const t = openingType(p, o);
          ajusteVao += ((ex?.factor ?? tf.layer(l.fragment)) - 1) * t.width * Math.max(0, Math.min(openingHeight(t, o), H - openingSill(t, o))) * esp;
        }
        grossVol = grossVol * (ex?.factor ?? tf.layer(l.fragment)) + ajusteVao;
      }
      // Líquido da camada: o corte soma por faixa, e o zero (sem volume negativo) vale uma vez por camada. Com o clamp por faixa,
      // a partição em faixas (que muda entre motores) alterava o resultado: uma faixa fina com corte maior que o bruto criava volume.
      const cortado = (q ? q.cortado : (fc?.bands ?? l.bands).reduce((s, b) => s + cutVolume(bandPiece(rw, b, { priority: l.priority, core: l.core }), 'wall', cutters), 0)) * (ex?.factor ?? (tf ? tf.layer(l.fragment) : 1));
      const vol = q ? q.liquido : Math.max(0, grossVol - cortado);
      total += vol;
      grossTotal += grossVol;
      layers.push({ wallId: rw.wallId, layerIndex: l.layerIndex, materialId: l.materialId, planArea: multiArea(l.cut), volume: vol, grossVolume: grossVol });
      volumeByMaterial[l.materialId] = (volumeByMaterial[l.materialId] ?? 0) + vol;
      const wt = p.wallTypes[w.typeId];
      const thick = (l.layerIndex >= 0 ? wt?.layers[l.layerIndex]?.thickness : wt?.strips[-l.layerIndex - 1]?.thickness) ?? 0;
      // Com o Rust, a área de face é a dele (volume líquido ÷ espessura da camada).
      // Camada com vão por contorno: área de face REAL = faixas inteiras menos o corte de piso/laje, ÷ espessura, menos a área do
      // contorno na face (`furo_quant_parede`, medida na malha); sem a medição, o que a malha removeu ÷ espessura. O retorno do
      // acabamento NÃO entra: é a reveal do vão, não a face da parede (volume ÷ espessura somava `retorno ÷ espessura` à face).
      const faceCorte = fc ? cortado : 0;
      const areaDeFace = q ? q.areaDeFace : fc && thick > 0 ? Math.max(0, fc.areaFuroNaFace !== null ? (fc.volumeBruto - faceCorte) / thick - fc.areaFuroNaFace : (fc.volumeBruto - fc.removido - faceCorte) / thick) : vol / thick;
      if (thick > 0) faceAreaByMaterial[l.materialId] = (faceAreaByMaterial[l.materialId] ?? 0) + areaDeFace;
    }
    for (const m of rw.membranes) {
      const len = Math.hypot(m.pts[1]!.x - m.pts[0]!.x, m.pts[1]!.y - m.pts[0]!.y);
      faceAreaByMaterial[m.materialId] = (faceAreaByMaterial[m.materialId] ?? 0) + len * H * (tf?.face ?? 1);
    }
    const gross = tf ? tf.grossFace : wallLength(w) * H;
    const openings = openingsOfWall(p, w.id).reduce((s, o) => {
      const t = openingType(p, o);
      const top = profiled ? profileHeightAt(profiled, o.offset) : H;
      const forma = rw.furosContorno?.find((f) => f.g.openingId === o.id)?.g.forma;
      if (forma) return s + areaPerimetroDoContorno(forma).area; // área REAL do contorno, não W x H
      const clipped = Math.max(0, Math.min(openingHeight(t, o), top - openingSill(t, o)));
      return s + t.width * clipped * (tf && !openingIsTilted(p, rw, o, t.width) ? tf.face : 1);
    }, 0);
    walls.push({
      wallId: w.id,
      length: wallLength(w),
      height: H,
      grossFaceArea: gross,
      openingsArea: openings,
      netFaceArea: gross - openings,
      volume: total,
      grossVolume: grossTotal,
    });
  }
  // Cunhas de transição (etapa R): o volume do prisma entra na parede dona e no material da camada mais espessa.
  for (const c of cunhasDoNivel(p, r.levelId)) {
    const wq = walls.find((x) => x.wallId === c.wallId);
    const rw = r.walls[c.wallId];
    const main = rw && camadaDaCunha(rw);
    if (!wq || !main) continue;
    wq.volume += c.volume;
    wq.grossVolume += c.volume;
    volumeByMaterial[main.materialId] = (volumeByMaterial[main.materialId] ?? 0) + c.volume;
  }
  if (
    Object.values(r.walls).some((rw) => {
      const w = p.elements[rw.wallId];
      return w?.kind === 'wall' && Boolean(w.facePaints?.length);
    })
  ) {
    applyFacePaintAdjustments(p, r.levelId, 'wall', faceAreaByMaterial, volumeByMaterial);
  }
  return { layers, walls, volumeByMaterial, faceAreaByMaterial };
}
