/* eslint-disable max-lines -- a seção reúne a montagem do corte de todos os elementos numa passada só (o cálculo de cada um já vive em `section*.ts`); dividir perderia a ordem de oclusão e o contrato único de origem. */
import { difference, intersection, machineNumber, orientedRect, unionClipper, unirGruposSecaoWasm, type MultiPolygon, type Polygon, type Vec2 } from '@hestia/geom';
import { openingLineConvention, openingProfilesOf, openingType, openingsOfWall, materialEfetivoDoBatente, wallsOnLevel, type HatchKind, type LayerFunction, type Id, type OpeningGlassKind, type OpeningLineConvention, type Project } from '@hestia/model';
import { bandTopAt } from './profile.ts';
import { fuseBands } from './bandFuse.ts';
import { resolveFloors } from './floors.ts';
import { junctionLevel, layerPartsOf, wallLayerBandsAfterJunction } from './junctionLevel.ts';
import { resolveSlabs, slabRiseAt } from './slabs.ts';
import { sectionOfCeilings } from './sectionCeilings.ts';
import { resolveRoofs } from './roofs.ts';
import { sectionOfRoofs, type RoofEdgeCandidate } from './sectionRoofs.ts';

export { sectionOfRoofs, squareCutRun, type RoofSection, type RoofEdgeCandidate } from './sectionRoofs.ts';
import { frameOfWall, openingGeometry, resolveLevel } from './resolve.ts';
import { buildOpeningModel } from './openingModel.ts';
import type { OpeningModel } from './openingModelTypes.ts';
import { EPS_T, limpaAneis, lineIntervals, prismProjection, rect, sectionFrame, semFrestas, slabQuad, type SectionLine } from './sectionGeom.ts';
import { anexarParteDeslocada, comprimentoDaLinhaDeCorte, parteDeCorteVazia, segmentosDoCorte } from './sectionSegmented.ts';
import { resolveStairsOnLevel } from './stairs.ts';
import { sectionOfStairs } from './sectionStairs.ts';
import { resolveRampsOnLevel } from './ramps.ts';
import type { SectionSnapRing } from './sectionSnapRings.ts';
import { sectionOfRamps } from './sectionRamps.ts';
import { sectionOfStructural } from './sectionStructural.ts';
import { visibleRoofEdges } from './sectionRoofEdgesVis.ts';
import { sectionOfComponents } from './sectionComponents.ts';
import { sectionOfCortina } from './sectionCortina.ts';
import { sectionOfPools } from './pool.ts';
import { sectionOfBrise } from './sectionBrise.ts';
import { sectionOfFurniture } from './sectionFurniture.ts';
import { sectionOfGeneric } from './sectionGeneric.ts';
import { classificarAnelNaFaixa, classificarMultiPoligonoNaFaixa, registrarIntersecaoEvitada, registrarRejeicaoFora } from './sectionCacheElemento.ts';
import { OCCLUSION_RANK, secaoOclusaoWasmAtivo, visibleParts, type OcclusionItem } from './sectionOcclusion.ts';
import { funcaoDaCamada } from './camadaFuncao.ts';
import { uniqueOrigins, type CamadaNoCorte, type SectionPart } from './sectionParts.ts';
import { cutPieces, type CutEntry, cutRegions, type CutPiece } from './sectionCut.ts';
import { membraneCutsOf, type SectionMembrane } from './sectionMembrane.ts';
import { contornoDoOpeningNaSecao, faceComFuros, faixasNaVista, faixasSemVazio, geometriaDoVaoNaSecao, intervaloS, mapaDoFuroInclinado, recortaFurosInclinados, vazioDoVaoNaVista, vaosDeContornoDaParede, vaziosDoCorte, type SecaoSegmento } from './vaoContornoVistas.ts';
import { tiltBandBeyond, tiltBandCut, tiltSectionMap } from './wallTiltSection.ts';
import { projecaoDoVaoNaVista, recortarPorVaos, secaoDoVaoNaVista, vaoAfetaCamada } from './vaosComponenteParede.ts';
import { corposNoCorte, type CorposNoCorte } from './componentes/cortarCorpos.ts';

export { lineIntervals, limpaAneis, sectionFrame, semFrestas, type SectionLine } from './sectionGeom.ts';
export { anexarParteDeslocada, comprimentoDaLinhaDeCorte, emSegmentosDoCorte, parteDeCorteVazia, pontosDaLinhaDeCorte, recortarPolilinhaX, segmentosDoCorte, type SegmentoDoCorte } from './sectionSegmented.ts';
export { getRoofLinesMode, roofDrawingsOf, setRoofLinesMode, type RoofDrawing, type RoofFill, type RoofLinesMode } from './sectionRoofDraw.ts';
export { type CamadaNoCorte, type SectionPart } from './sectionParts.ts';

/**
 * Corte e elevação a partir da geometria já resolvida em faixas (bands).
 *
 * Convenção do desenho: x = distância ao longo da linha (a→b), y = cota (z absoluta). O observador olha para a
 * normal à esquerda da linha; assim x cresce para a direita. Uma elevação é o mesmo cálculo com a linha fora da
 * construção e `depth` grande, onde nada é cortado e tudo é projetado.
 *
 * Linha oculta (como Revit e Archicad): todo elemento opaco (paredes, pisos, lajes, telhados, escadas e aberturas, com
 * caixilho, folha e vidro) esconde o que está atrás dele. O resultado traz só a parte visível de cada item (ver
 * `sectionOcclusion.ts`); o plano de corte é o mais próximo, então o cortado oculta tudo o que está além.
 */

/**
 * Origem de um item da seção: o elemento do modelo de onde ele veio. Preenchido o campo do tipo de origem (parede,
 * piso, laje, telhado, escada ou abertura); os demais ficam ausentes.
 */
export interface SectionOrigin {
  wallId?: Id;
  floorId?: Id;
  slabId?: Id;
  ceilingId?: Id;
  roofId?: Id;
  stairId?: Id;
  rampId?: Id;
  componentId?: Id;
  furnitureId?: Id; // móvel importado (malha de arquivo)
  genericId?: Id; // objeto importado (malha triangular)
  openingId?: Id;
  columnId?: Id;
  beamId?: Id;
  footingId?: Id;
  pileId?: Id;
  poolId?: Id;
  briseId?: Id;
}

/**
 * Material cortado no plano de corte, unido por material. `polygons` é a parte visível em (t, z); `sources` lista os
 * elementos de origem que contribuíram (sem repetição) para que a seleção ache o elemento de volta.
 */
export interface SectionRegion {
  materialId: Id;
  /** Hachura própria do corte (forro, D3); sem valor, vale a do material. */
  hatch?: HatchKind;
  /** Polígonos em (t, z), já sem o que está na frente. */
  polygons: MultiPolygon;
  sources: SectionOrigin[];
  /** Peças por origem (decisão 0016 §7): a parte visível de cada elemento do corte unido, para a seleção achar o dono. */
  parts?: SectionPart[];
  /** Cortes de origem com a função da camada deles (penas por função); só dos elementos compostos. */
  camadas?: CamadaNoCorte[];
}

/**
 * Camada de elemento visto além do plano de corte (parede, piso, laje, telhado ou escada). `polygons` é só a parte
 * visível em (t, z); `depth` é a distância do plano ao ponto mais próximo do item inteiro (ordem de oclusão).
 * A lista vem do mais longe ao mais perto (ordem de pintura) e não traz itens totalmente ocultos.
 */
export interface SectionBeyond extends SectionOrigin {
  materialId: Id;
  /** Hachura própria da elevação (forro, D3); sem valor, sem hachura. */
  hatch?: HatchKind;
  layerIndex: number;
  /** Distância do plano de corte ao ponto mais próximo. */
  depth: number;
  /** Profundidade em cada ponto (t, z) para face inclinada (água de telhado): depth = c + a·t + b·z. Ausente = constante `depth`. */
  depthPlane?: { c: number; a: number; b: number };
  /** Água vista de perfil (de ponta): não esconde nada; só sobram as arestas dela onde nada a cobre. */
  passive?: boolean;
  polygons: MultiPolygon;
}

/** Vão de porta ou janela. `t0..z1` é a caixa do vão; `polygons` é a parte visível (sem o que está na frente). */
export interface SectionOpening {
  openingId: Id;
  kind: 'door' | 'window';
  t0: number;
  t1: number;
  z0: number;
  z1: number;
  depth: number;
  /** O plano de corte atravessa o vão. */
  cut: boolean;
  polygons: MultiPolygon;
  /** Modelo único da esquadria: a vista só desenha estas peças (E-spec §0). */
  model: OpeningModel;
  /** Convenção do V do projeto (`ProjectSettings.openingLine`). */
  openingLine: OpeningLineConvention;
  /** Observador da elevação no lado de `n` (+1) ou no oposto (−1); a tela usa `x = −viewSide·t`. */
  viewSide: 1 | -1;
  /** Sinal de `s` no eixo da seção transversal (o corte pela espessura). */
  sSign: 1 | -1;
  /** Posição `t` local em que o plano da seção transversal atravessa o vão. */
  cutT: number;
  /**
   * Parede inclinada (P1): plano efetivo do vão, inclinação (rad, + = topo para +n do vão), peitoril e espessura, para a vista
   * desenhar as peças no referencial inclinado como o 3D. Ausente em parede vertical.
   */
  tiltFrame?: { plane: 'vertical' | 'inclinado'; theta: number; sill: number; thickness: number };
  /** Vão com contorno (`OpeningShape`) nesta direção: os anéis em segmentos (arcos com `bulge`) para o DXF. Ausente = retângulo. */
  contorno?: { aneis: SecaoSegmento[][] };
  /** Materiais do tipo, para a cor e a hachura das peças do modelo. */
  frameMaterialId: Id;
  glassMaterialId: Id;
  /** Material da folha do tipo (ausente = o do batente): a peça de papel `leaf` usa este material. */
  leafMaterialId?: Id;
  /** Tipo de vidro do tipo (fumê, verde, bronze...): a elevação colorida usa a aparência; ausente = incolor. */
  glassKind?: OpeningGlassKind;
  /** Material das ferragens do tipo (ausente = acompanha o perfil): a peça de papel `metal` usa este material. */
  hardwareMaterialId?: Id;
}

/** Trecho visível de uma aresta 3D de telhado no desenho (t, z). */
export interface SectionRoofEdge {
  roofId: Id;
  kind: RoofEdgeCandidate['kind'];
  a: Vec2;
  b: Vec2;
  /** Profundidade média do trecho (peso de linha por proximidade). */
  depth: number;
}

export interface SectionLevelMark {
  levelId: Id;
  name: string;
  z: number;
}

export interface SectionResult {
  length: number;
  zMin: number;
  zMax: number;
  /** Cortes por material, visíveis (depth 0). */
  cut: SectionRegion[];
  /** União das regiões visíveis de cortes, paredes, pisos, lajes, telhados e escadas (não inclui os vãos). */
  silhouette: MultiPolygon;
  /** Além do plano, visível, do mais longe ao mais perto. */
  beyond: SectionBeyond[];
  /** Vãos visíveis, do mais longe ao mais perto. */
  openings: SectionOpening[];
  /** Membranas de piso e laje cortadas pelo plano: linha na cota da face (decisão 0023 §5). */
  membranes: SectionMembrane[];
  levels: SectionLevelMark[];
  /** Arestas 3D dos telhados visíveis (cumeeira, espigão, rincão, beiral, empena), em (t, z), já sem o que está coberto por outro elemento. */
  roofEdges?: SectionRoofEdge[];
  /** Aneis (t, z) de degraus, espelhos, patamares e rampas antes da uniao/envoltoria; so captura (snap). Ausente sem escada/rampa. */
  snapRings?: SectionSnapRing[];
  /**
   * A linha (plano) com que o corte foi montado. Viaja com o resultado: o corte sai do worker por clonagem estruturada, e a identidade
   * do objeto (chave do WeakMap) se perde no caminho. O guarda-corpo precisa do plano para pedir o corte ao kernel.
   */
  plano?: SectionLine;
  /**
   * Corpos das famílias cortados e projetados neste plano (calculados fora da thread principal no `resolveWorker`).
   * Ausente = quem desenha pode chamar `corposNoCorte(p, plano)` como reserva.
   */
  corpos?: CorposNoCorte;
}

/**
 * Peças de uma mesma camada da mesma parede, piso ou laje, na mesma profundidade, viram um item só (união): a parede
 * dividida em trechos pelas aberturas não deixa emendas falsas no desenho, e há menos itens na oclusão. Peças em
 * profundidades diferentes ficam separadas, pois a ordem é por profundidade; escadas e telhados não se agrupam.
 */
function groupBeyond(list: SectionBeyond[]): SectionBeyond[] {
  const byKey = new Map<string, SectionBeyond[]>();
  list.forEach((b, i) => {
    // Escadas e telhados ficam peça a peça (cada degrau, espelho e água é um item); paredes, pisos e lajes agrupam.
    const merge = b.wallId !== undefined || b.floorId !== undefined || b.slabId !== undefined || b.ceilingId !== undefined;
    const key = merge ? [b.wallId, b.floorId, b.slabId, b.ceilingId, b.materialId, b.layerIndex, machineNumber(b.depth, 6)].join('|') : `#${i}`;
    const group = byKey.get(key);
    if (group) group.push(b);
    else byKey.set(key, [b]);
  });
  const grupos = [...byKey.values()];
  if (secaoOclusaoWasmAtivo()) {
    const multiIdx: number[] = [];
    const lotes: MultiPolygon[][] = [];
    for (let i = 0; i < grupos.length; i++) {
      if (grupos[i]!.length > 1) {
        multiIdx.push(i);
        lotes.push(grupos[i]!.map((b) => b.polygons));
      }
    }
    if (lotes.length > 0) {
      const unidos = unirGruposSecaoWasm(lotes);
      if (unidos !== null) {
        const out = grupos.map((g) => g[0]!);
        for (let k = 0; k < multiIdx.length; k++) {
          const i = multiIdx[k]!;
          out[i] = { ...grupos[i]![0]!, polygons: unidos[k]! };
        }
        return out;
      }
    }
  }
  return grupos.map((g) => (g.length === 1 ? g[0]! : { ...g[0]!, polygons: unionClipper(...g.map((b) => b.polygons)) }));
}

/** Camada de laje entre as cotas de base (b0 em t0, b1 em t1) e de topo (u0 em t0, u1 em t1): trapézio se inclinada. */

/** Contribuição de um pavimento ao corte (antes da união e da oclusão); depende só do pavimento, dos vizinhos que ele lê e da linha. */
export interface SectionLevelPart {
  cuts: Array<{ materialId: Id; hatch?: HatchKind; polygon: Polygon; origin: SectionOrigin; funcao?: LayerFunction }>;
  beyond: SectionBeyond[];
  openings: SectionOpening[];
  membranes: SectionMembrane[];
  snapRings: SectionSnapRing[];
  /** Arestas 3D dos telhados do pavimento, ainda sem a oclusão por paredes e pisos (feita na montagem). */
  roofEdges?: RoofEdgeCandidate[];
  zMin: number;
  zMax: number;
}

/** Parte do corte vinda de um único pavimento: cortes por material, além do plano, vãos, membranas e capturas. */
function sectionLevelPartReto(p: Project, levelId: Id, line: SectionLine): SectionLevelPart {
  const { length, d, n, slab } = sectionFrame(line);
  const cuts: SectionLevelPart['cuts'] = [];
  const addCut = (materialId: Id, polygon: Polygon, origin: SectionOrigin, hatch?: HatchKind, funcao?: LayerFunction): void => {
    cuts.push({ materialId, hatch, polygon, origin, ...(funcao ? { funcao } : {}) });
  };
  const beyond: SectionBeyond[] = [];
  const snapRings: SectionSnapRing[] = [];
  const roofEdges: RoofEdgeCandidate[] = [];
  const membranes: SectionMembrane[] = []; const frame = { line, length, d, n };
  const openings: SectionOpening[] = [];
  let zMin = Infinity;
  let zMax = -Infinity;
  const dist = (v: Vec2): number => (v.x - line.a.x) * n.x + (v.y - line.a.y) * n.y;
  const along = (v: Vec2): number => (v.x - line.a.x) * d.x + (v.y - line.a.y) * d.y;
  const grow = (z0: number, z1: number): void => {
    zMin = Math.min(zMin, z0);
    zMax = Math.max(zMax, z1);
  };
  if (length < 1e-6) return { cuts, beyond, openings, membranes, snapRings, zMin, zMax };
  const resolved = resolveLevel(p, levelId);
  // Junção resolvida do nível (P7b e P7c): cada camada de piso, de laje e de parede corta só a parte que sobra dela
  // (`layerPartsOf` para piso e laje; `wallLayerBandsAfterJunction` para as paredes, 0023 §3 regra B). Sem corte, a
  // camada inteira. Pisos entram como as paredes: a linha corta cada camada (retângulo t×z) e a laje de visão mostra o
  // resto.
  const jl = junctionLevel(p, levelId);
  for (const f of resolveFloors(p, levelId)) {
    membranes.push(...membraneCutsOf(f.layers, { floorId: f.floorId }, null, frame));
    for (const layer of f.layers) {
      const parts = layerPartsOf(jl.elements.get(f.floorId), layer.layerIndex, [{ poly: layer.polygon, z0: layer.z0, z1: layer.z1 }]);
      for (const part of parts) {
        const clsPart = classificarMultiPoligonoNaFaixa(part.poly, line.a, d, n, length, line.depth);
        if (clsPart.classe === 'fora') {
          registrarRejeicaoFora();
          continue;
        }
        if (clsPart.classe !== 'dentro') {
          for (const poly of part.poly) {
            for (const [t0, t1] of lineIntervals(poly, line.a, d, n)) {
              const lo = Math.max(0, t0);
              const hi = Math.min(length, t1);
              if (hi - lo < EPS_T) continue;
              addCut(layer.materialId, [rect(lo, hi, part.z0, part.z1)], { floorId: f.floorId }, undefined, funcaoDaCamada(p, f.floorId, layer.layerIndex));
              grow(part.z0, part.z1);
            }
          }
        }
        // Só com uma parte: várias partes afastadas não podem virar um retângulo único.
        if (clsPart.classe === 'dentro' && part.poly.length === 1) {
          registrarIntersecaoEvitada();
          const tMin = Math.max(0, clsPart.tMin);
          const tMax = Math.min(length, clsPart.tMax);
          if (tMax - tMin >= EPS_T) {
            beyond.push({
              floorId: f.floorId,
              materialId: layer.materialId,
              layerIndex: layer.layerIndex,
              depth: Math.max(0, clsPart.wMin),
              polygons: [[rect(tMin, tMax, part.z0, part.z1)]],
            });
            grow(part.z0, part.z1);
          }
          continue;
        }
        for (const sp of intersection(part.poly, slab)) {
          const outer = sp[0];
          if (!outer || outer.length < 3) continue;
          const ts = outer.map(along);
          const tMin = Math.max(0, Math.min(...ts));
          const tMax = Math.min(length, Math.max(...ts));
          if (tMax - tMin < EPS_T) continue;
          beyond.push({
            floorId: f.floorId,
            materialId: layer.materialId,
            layerIndex: layer.layerIndex,
            depth: Math.max(0, Math.min(...outer.map(dist))),
            polygons: [[rect(tMin, tMax, part.z0, part.z1)]],
          });
          grow(part.z0, part.z1);
        }
      }
    }
  }
  // Lajes (D3): como os pisos, mas com inclinação; cada cota (base e topo) soma a subida no ponto da linha de corte.
  // Lajes com caimento não entram na junção (`junctionLevel`) e seguem como antes.
  for (const sl of resolveSlabs(p, levelId)) {
    membranes.push(...membraneCutsOf(sl.layers, { slabId: sl.slabId }, sl.slope, frame));
    for (const layer of sl.layers) {
      const parts = layerPartsOf(jl.elements.get(sl.slabId), layer.layerIndex, [{ poly: layer.polygon, z0: layer.z0, z1: layer.z1 }]);
      for (const part of parts) {
        const clsPart = classificarMultiPoligonoNaFaixa(part.poly, line.a, d, n, length, line.depth);
        if (clsPart.classe === 'fora') {
          registrarRejeicaoFora();
          continue;
        }
        if (clsPart.classe !== 'dentro') {
          for (const poly of part.poly) {
            for (const [t0, t1] of lineIntervals(poly, line.a, d, n)) {
              const lo = Math.max(0, t0);
              const hi = Math.min(length, t1);
              if (hi - lo < EPS_T) continue;
              const rl = slabRiseAt(sl.slope, { x: line.a.x + d.x * lo, y: line.a.y + d.y * lo });
              const rh = slabRiseAt(sl.slope, { x: line.a.x + d.x * hi, y: line.a.y + d.y * hi });
              addCut(layer.materialId, [slabQuad(lo, hi, part.z0 + rl, part.z0 + rh, part.z1 + rl, part.z1 + rh)], { slabId: sl.slabId }, undefined, funcaoDaCamada(p, sl.slabId, layer.layerIndex));
              grow(part.z0 + Math.min(rl, rh), part.z1 + Math.max(rl, rh));
            }
          }
        }
        if (clsPart.classe === 'dentro' && !sl.slope && part.poly.length === 1) {
          registrarIntersecaoEvitada();
          const tMin = Math.max(0, clsPart.tMin);
          const tMax = Math.min(length, clsPart.tMax);
          if (tMax - tMin >= EPS_T) {
            beyond.push({
              slabId: sl.slabId,
              materialId: layer.materialId,
              layerIndex: layer.layerIndex,
              depth: Math.max(0, clsPart.wMin),
              polygons: [[rect(tMin, tMax, part.z0, part.z1)]],
            });
            grow(part.z0, part.z1);
          }
          continue;
        }
        for (const sp of intersection(part.poly, slab)) {
          const outer = sp[0];
          if (!outer || outer.length < 3) continue;
          const ts = outer.map(along);
          const tMin = Math.max(0, Math.min(...ts));
          const tMax = Math.min(length, Math.max(...ts));
          if (tMax - tMin < EPS_T) continue;
          // Laje plana: retângulo. Inclinada: projeção exata do prisma (a cota sobe linear sobre o contorno).
          const rise = (v: Vec2): number => slabRiseAt(sl.slope, v);
          const zs = outer.map(rise);
          beyond.push({
            slabId: sl.slabId,
            materialId: layer.materialId,
            layerIndex: layer.layerIndex,
            depth: Math.max(0, Math.min(...outer.map(dist))),
            polygons: sl.slope ? prismProjection(outer, along, (v) => part.z0 + rise(v), (v) => part.z1 + rise(v)) : [[rect(tMin, tMax, part.z0, part.z1)]],
          });
          grow(part.z0 + Math.min(...zs), part.z1 + Math.max(...zs));
        }
      }
    }
  }
  // Forros (decisão 0021): mesmo tratamento dos pisos planos (`sectionCeilings.ts`).
  const ck = sectionOfCeilings(p, levelId, line);
  for (const c of ck.cut) addCut(c.materialId, c.polygon, c.origin, c.hatch, funcaoDaCamada(p, c.origin.ceilingId!, c.layerIndex));
  beyond.push(...ck.beyond);
  grow(ck.zMin, ck.zMax);
  // Telhados (D3): como as lajes, por água e por camada (cada faixa segue a cota da água menos `below`).
  const rf = sectionOfRoofs(resolveRoofs(p, levelId), line);
  roofEdges.push(...rf.edges);
  for (const c of rf.cut) addCut(c.materialId, c.polygon, { roofId: c.roofId }, undefined, funcaoDaCamada(p, c.roofId, c.layerIndex));
  beyond.push(...rf.beyond);
  grow(rf.zMin, rf.zMax);
  // Escadas (decisão 0011 §6) das que nascem neste nível: degraus, patamares e espelhos (`sectionStairs.ts`).
  const sk = sectionOfStairs(resolveStairsOnLevel(p, levelId), line, p);
  for (const c of sk.cut) addCut(c.materialId, c.polygon, { stairId: c.stairId });
  beyond.push(...sk.beyond);
  snapRings.push(...sk.snapRings);
  grow(sk.zMin, sk.zMax);
  // Rampas da rampa §4.3: mesma leitura das escadas monolíticas, com `rampId` na origem.
  const rk = sectionOfRamps(resolveRampsOnLevel(p, levelId), line, p);
  for (const c of rk.cut) addCut(c.materialId, c.polygon, { rampId: c.rampId });
  beyond.push(...rk.beyond);
  snapRings.push(...rk.snapRings);
  grow(rk.zMin, rk.zMax);
  // Piscinas do nível: caixa com espessura, revestimento, borda, água e fundo inclinado (decisão do dono, 13/12).
  const pl = sectionOfPools(p, levelId, line);
  for (const c of pl.cut) for (const poly of c.polygons) addCut(c.materialId, poly, { poolId: c.poolId }, c.hatch);
  for (const b of pl.beyond) for (const poly of b.polygons) beyond.push({ poolId: b.poolId, materialId: b.materialId, layerIndex: 0, depth: b.depth ?? 0, polygons: [poly] });
  if (pl.cut.length > 0 || pl.beyond.length > 0) grow(pl.zMin, pl.zMax);
  // Elementos estruturais: pilares, vigas e sapatas (corte e elevação).
  const st = sectionOfStructural(p, levelId, line);
  for (const c of st.cut) addCut(c.materialId, c.polygon, c.origin);
  beyond.push(...st.beyond);
  grow(st.zMin, st.zMax);
  for (const m of [sectionOfComponents(p, levelId, line), sectionOfFurniture(p, levelId, line), sectionOfGeneric(p, levelId, line)]) { // componentes, móveis e genéricos importados
    m.cut.forEach((c) => addCut(c.materialId, c.polygon, c.origin)); beyond.push(...m.beyond); grow(m.zMin, m.zMax);
  }
  for (const w of wallsOnLevel(p, levelId)) {
    const rw = resolved.walls[w.id];
    if (!rw) continue;
    // Vãos com contorno da parede (troca atômica, doc 29): o corte perpendicular abre o perfil; a face além do plano perde o vão.
    const vaosCont = vaosDeContornoDaParede(rw);
    const vaziosCorte = vaziosDoCorte(vaosCont, { a: line.a, d });
    // Vãos de componentes hospedados (ficha parede-vao-componente): o nicho aparece na seção e na face além do plano.
    const vaosComp = (rw.vaosComponente ?? []).filter((v) => !v.naoRecortado);
    const secoesVao = vaosComp.map((v) => secaoDoVaoNaVista(v, line)).filter((m) => m.length > 0);
    const projecoesVao = vaosComp.flatMap((v) => {
      const m = projecaoDoVaoNaVista(v, line);
      return m.length > 0 ? [{ v, m }] : [];
    });
    const addWallCut = (materialId: Id, polygon: Polygon, origin: SectionOrigin, funcao?: LayerFunction): void => {
      if (secoesVao.length > 0) {
        for (const pl of recortarPorVaos([polygon], secoesVao)) addCut(materialId, pl, origin, undefined, funcao);
      } else addCut(materialId, polygon, origin, undefined, funcao);
    };
    const subtrairProjecao = (polys: MultiPolygon, bandPoly: MultiPolygon): MultiPolygon => {
      let out = polys;
      for (const { v, m } of projecoesVao) if (vaoAfetaCamada(rw, bandPoly, v)) out = recortarPorVaos(out, [m]);
      return out;
    };
    for (const layer of rw.layers) {
      const funcao = funcaoDaCamada(p, w.id, layer.layerIndex);
      // Parede recortada pela junção (0023 §3, regra B): a faixa cortada entra só com as partes que sobram.
      // Faixas fundidas em prismas (bandFuse): sem contorno horizontal falso entre faixas da mesma região.
      for (const band of faixasNaVista(fuseBands(wallLayerBandsAfterJunction(jl, rw, layer)), vaosCont, { a: line.a, d })) {
        const z0 = rw.baseZ + band.z0;
        const z1 = rw.baseZ + band.z1;
        // Parede inclinada (F2.6): a seção é o paralelogramo regrado; vertical sem junção inclinada segue o caminho abaixo.
        const tm = band.slope ? undefined : tiltSectionMap(rw, layer.layerIndex, jl.walls.get(w.id)?.tilt);
        for (const poly of band.poly) {
          if (tm) {
            const cortes = recortaFurosInclinados(tiltBandCut(rw, tm, poly, { a: line.a, d, n, length }, band.z0, band.z1), vaosCont, { a: line.a, d }, mapaDoFuroInclinado(rw, tm), ...intervaloS([poly], rw));
            const finais = secoesVao.length > 0 ? recortarPorVaos(cortes, secoesVao) : cortes;
            for (const pl of finais) addCut(layer.materialId, pl, { wallId: w.id }, undefined, funcao);
            if (finais.length) grow(z0, z1);
            continue;
          }
          for (const [t0, t1] of lineIntervals(poly, line.a, d, n)) {
            const lo = Math.max(0, t0);
            const hi = Math.min(length, t1);
            if (hi - lo < EPS_T) continue;
            const at = (t: number): number => (band.slope ? rw.baseZ + bandTopAt(band, { x: line.a.x + d.x * t, y: line.a.y + d.y * t }) : z1);
            if (vaziosCorte.length > 0 && !band.slope) for (const [a, b] of faixasSemVazio(z0, z1, vaziosCorte)) addWallCut(layer.materialId, [rect(lo, hi, a, b)], { wallId: w.id }, funcao);
            else addWallCut(layer.materialId, [rect(lo, hi, z0, at(lo), at(hi))], { wallId: w.id }, funcao);
            grow(z0, z1);
          }
        }
        if (tm) {
          for (const bp of tiltBandBeyond(rw, tm, band.poly, slab, { a: line.a, d, n, length }, band.z0, band.z1)) {
            const polys = faceComFuros(bp.polygons, vaosCont, { a: line.a, d }, mapaDoFuroInclinado(rw, tm), intervaloS(band.poly, rw));
            beyond.push({ wallId: w.id, materialId: layer.materialId, layerIndex: layer.layerIndex, depth: bp.depth, polygons: subtrairProjecao(polys, band.poly) });
            grow(z0, z1);
          }
          continue;
        }
        for (const sp of intersection(band.poly, slab)) {
          const outer = sp[0];
          if (!outer || outer.length < 3) continue;
          const ts = outer.map(along);
          const tMin = Math.max(0, Math.min(...ts));
          const tMax = Math.min(length, Math.max(...ts));
          if (tMax - tMin < EPS_T) continue;
          const basePolys = band.slope ? prismProjection(outer, along, () => z0, (v) => rw.baseZ + bandTopAt(band, v)) : vaosCont.length > 0 ? difference([[rect(tMin, tMax, z0, z1)]], vazioDoVaoNaVista(vaosCont, { a: line.a, d }, tMin, tMax)) : [[rect(tMin, tMax, z0, z1)]];
          beyond.push({
            wallId: w.id,
            materialId: layer.materialId,
            layerIndex: layer.layerIndex,
            depth: Math.max(0, Math.min(...outer.map(dist))),
            // Topo plano: retângulo; topo inclinado: projeção exata do prisma (como as lajes inclinadas).
            polygons: subtrairProjecao(basePolys, band.poly),
          });
          grow(z0, z1);
        }
      }
    }
    const f = frameOfWall(p, w.id);
    if (!f) continue;
    for (const o of openingsOfWall(p, w.id)) {
      const g = openingGeometry(p, o, f);
      const foot = orientedRect(g.center.x, g.center.y, g.u.x, g.u.y, g.width / 2, g.thickness / 2);
      const clsOpen = classificarAnelNaFaixa(foot, line.a, d, n, length, line.depth);
      if (clsOpen.classe === 'fora') {
        registrarRejeicaoFora();
        continue;
      }
      const crossing = clsOpen.classe !== 'dentro' && lineIntervals([foot], line.a, d, n).some(([t0, t1]) => t1 > 0 && t0 < length);
      if (clsOpen.classe === 'dentro') registrarIntersecaoEvitada();
      if (clsOpen.classe === 'cruza' && !crossing && intersection([[foot]], slab).length === 0) continue;
      const t0 = Math.max(0, Math.min(...foot.map(along)));
      const t1 = Math.min(length, Math.max(...foot.map(along)));
      if (t1 - t0 < EPS_T) continue;
      const model = buildOpeningModel(p, o, g, f), ot = openingType(p, o);
      // Vão com contorno: o perfil no corte e o contorno na elevação; retangular (ou oblíquo) segue `rect`.
      const contornoVao = contornoDoOpeningNaSecao(vaosCont, o.id, { a: line.a, d }, t0, t1, rw);
      // Parede inclinada (F2.8): topo, recuo do caixilho e projeções de `d` (geometriaDoVaoNaSecao). Vertical: nada muda.
      const { z0, zTop, shiftDepth, du, dn } = geometriaDoVaoNaSecao(rw, g, d, n);
      openings.push({
        openingId: o.id,
        kind: g.kind,
        t0,
        t1,
        z0,
        z1: zTop,
        depth: Math.max(0, Math.min(...foot.map(dist)) + shiftDepth),
        cut: crossing,
        polygons: contornoVao ? contornoVao.polygons : [[rect(t0, t1, z0, zTop)]],
        ...(contornoVao ? { contorno: { aneis: contornoVao.aneis } } : {}),
        model,
        openingLine: openingLineConvention(p),
        // A tela cresce no sentido de `d`; `x = −viewSide·t` equivale a `x = sign(d·u)·t`.
        viewSide: du >= 0 ? -1 : 1,
        sSign: dn >= 0 ? 1 : -1,
        ...(rw.tilt ? { tiltFrame: { plane: g.tiltPlane ?? 'vertical', theta: (rw.tilt * Math.PI) / 180, sill: g.sill, thickness: g.thickness } } : {}),
        cutT: (line.a.x - g.center.x) * g.u.x + (line.a.y - g.center.y) * g.u.y,
        frameMaterialId: materialEfetivoDoBatente(ot, openingProfilesOf(p)),
        glassMaterialId: ot.glassMaterialId,
        leafMaterialId: ot.leafMaterialId,
        glassKind: ot.glassKind,
        hardwareMaterialId: ot.hardwareMaterialId,
      });
    }
  }
  // Brises / painéis de ripas do nível: ripas e montantes como prismas verticais no referencial do traçado.
  const br = sectionOfBrise(p, levelId, line);
  for (const c of br.cut) addCut(c.materialId, c.polygon, c.origin);
  beyond.push(...br.beyond);
  if (br.cut.length > 0 || br.beyond.length > 0) grow(br.zMin, br.zMax);
  // Paredes cortina do nível: grade, painéis, perfis e esquadrias virtuais (ficha d10-cortina).
  const ct = sectionOfCortina(p, levelId, line);
  for (const c of ct.cuts) addCut(c.materialId, c.polygon, c.origin, c.hatch);
  beyond.push(...ct.beyond);
  openings.push(...ct.openings);
  if (Number.isFinite(ct.zMin) && Number.isFinite(ct.zMax)) grow(ct.zMin, ct.zMax);
  return { cuts, beyond, openings, membranes, snapRings, roofEdges, zMin, zMax };
}

/**
 * Parte do corte de um pavimento: linha reta ou segmentada. Na segmentada, cada trecho corta no seu plano com a mesma
 * profundidade e a projeção é contínua ao longo do eixo do corte (os trechos entram lado a lado, somando comprimentos).
 */
export function sectionLevelPart(p: Project, levelId: Id, line: SectionLine): SectionLevelPart {
  if (!line.vertices || line.vertices.length === 0) return sectionLevelPartReto(p, levelId, line);
  const segmentos = segmentosDoCorte(line);
  if (segmentos.length <= 1) return sectionLevelPartReto(p, levelId, segmentos[0]!.line);
  const out = parteDeCorteVazia();
  for (const seg of segmentos) anexarParteDeslocada(out, sectionLevelPartReto(p, levelId, seg.line), seg.offset);
  return out;
}

export function computeSection(p: Project, line: SectionLine, levelIds: Id[] = p.levels.map((l) => l.id)): SectionResult {
  return assembleSection(p, line, levelIds.map((id) => sectionLevelPart(p, id, line)));
}

/** União, oclusão e acabamento das partes por pavimento (na ordem dos pavimentos) num `SectionResult`. */
const planosDasSecoes = new WeakMap<SectionResult, SectionLine>();

/** A linha (plano) com que um `SectionResult` foi montado: o guarda-corpo precisa dela para pedir o corte ao kernel. */
export const planoDaSecao = (s: SectionResult): SectionLine | undefined => s.plano ?? planosDasSecoes.get(s);

export function assembleSection(p: Project, line: SectionLine, parts: readonly SectionLevelPart[]): SectionResult {
  const r = assembleSectionBase(p, line, parts);
  planosDasSecoes.set(r, line);
  r.plano = line;
  if (r.length >= 1e-6) r.corpos = corposNoCorte(p, line);
  return r;
}

function assembleSectionBase(p: Project, line: SectionLine, parts: readonly SectionLevelPart[]): SectionResult {
  const length = comprimentoDaLinhaDeCorte(line);
  const empty: SectionResult = { length, zMin: 0, zMax: 3, cut: [], silhouette: [], beyond: [], openings: [], membranes: [], levels: [] };
  if (length < 1e-6) return empty;
  const cutBy = new Map<string, CutEntry>();
  const beyond: SectionBeyond[] = [], snapRings: SectionSnapRing[] = [], membranes: SectionMembrane[] = [], openings: SectionOpening[] = [];
  const edgeCands: RoofEdgeCandidate[] = [];
  let zMin = Infinity;
  let zMax = -Infinity;
  for (const part of parts) {
    if (part.roofEdges) edgeCands.push(...part.roofEdges);
    for (const c of part.cuts) {
      const key = `${c.materialId}|${c.hatch ?? ''}`;
      const entry = cutBy.get(key) ?? { materialId: c.materialId, hatch: c.hatch, items: [] };
      entry.items.push({ polygon: c.polygon, origin: c.origin, ...(c.funcao ? { funcao: c.funcao } : {}) });
      cutBy.set(key, entry);
    }
    for (const b of part.beyond) beyond.push(b);
    for (const o of part.openings) openings.push(o);
    for (const m of part.membranes) membranes.push(m);
    for (const r of part.snapRings) snapRings.push(r);
    zMin = Math.min(zMin, part.zMin);
    zMax = Math.max(zMax, part.zMax);
  }
  // Linha oculta: corte (depth 0), vãos e o além numa só ordem do mais perto ao mais longe; cada um vê o que sobra.
  // O corte é ocluído peça a peça (uma por origem em cada material), pela cota (`cotaKeys`), não pela ordem de inserção.
  const cutEntries = [...cutBy.values()];
  const cutSources = cutEntries.map((entry) => uniqueOrigins(entry.items.map((c) => c.origin)));
  const pieces = cutPieces(cutEntries, cutSources);
  type Ref = { cut: CutPiece } | { beyond: SectionBeyond } | { opening: SectionOpening };
  const refs: Ref[] = [];
  const items: OcclusionItem[] = [];
  for (const piece of pieces) {
    refs.push({ cut: piece });
    items.push(piece.item);
  }
  for (const b of groupBeyond(beyond)) {
    refs.push({ beyond: b });
    items.push({ depth: b.depth, rank: OCCLUSION_RANK.beyond, polygons: b.polygons, ...(b.depthPlane ? { plane: b.depthPlane } : {}), ...(b.passive ? { passive: true } : {}) });
  }
  for (const o of openings) {
    refs.push({ opening: o });
    items.push({ depth: o.depth, rank: OCCLUSION_RANK.opening, polygons: o.polygons });
  }
  const visible = visibleParts(items);
  const beyondVisible: SectionBeyond[] = [];
  const openingsVisible: SectionOpening[] = [];
  const cutVisible: SectionPart[][] = cutEntries.map((): SectionPart[] => []);
  refs.forEach((ref, i) => {
    const polygons = visible[i]!;
    if (polygons.length === 0) return;
    if ('cut' in ref) cutVisible[ref.cut.entry]!.push({ origin: ref.cut.part.origin, polygons });
    else if ('beyond' in ref) {
      const clean = limpaAneis(polygons);
      if (clean.length > 0) beyondVisible.push({ ...ref.beyond, polygons: clean });
    }
    else openingsVisible.push({ ...ref.opening, polygons });
  });
  const cut = cutRegions(cutEntries, cutSources, cutVisible);
  // Telhado: as camadas projetam na mesma área (a face é inclinada), então a de cima (índice menor) desenha por último.
  beyondVisible.sort((x, y) => y.depth - x.depth || (x.roofId || y.roofId ? y.layerIndex - x.layerIndex : x.layerIndex - y.layerIndex));
  openingsVisible.sort((x, y) => y.depth - x.depth);
  const silOps: MultiPolygon[] = [...cut.map((c) => c.polygons), ...beyondVisible.map((b) => b.polygons)];
  let silRaw: MultiPolygon | null = null;
  if (secaoOclusaoWasmAtivo() && silOps.length > 0) {
    const r = unirGruposSecaoWasm([silOps]);
    if (r !== null) silRaw = r[0]!;
  }
  const silhouette = semFrestas(silRaw ?? unionClipper(...silOps));
  const levels = p.levels.map((l) => ({ levelId: l.id, name: l.name, z: l.elevation }));
  if (!isFinite(zMin)) return { ...empty, levels };
  const roofEdges = visibleRoofEdges(edgeCands, cut, beyondVisible, openingsVisible);
  return { length, zMin, zMax, cut, silhouette, beyond: beyondVisible, openings: openingsVisible, membranes, levels, ...(roofEdges.length > 0 ? { roofEdges } : {}), ...(snapRings.length > 0 ? { snapRings } : {}) };
}
