import { curtainPanelTypesOf, isCurtainType, isWall, mullionTypesOf, openingFamilyName, openingTypeById, type CurtainPanelType, type Id, type MullionType, type Opening } from '@hestia/model';
import { gid, langOf, materialOf, optStr, storeyOf, type IfcCtx } from './ifcCtx.ts';
import { faceSetOf, tessellatedShape } from './ifcGeneric.ts';
import { openingPartSolid } from './ifcOpeningParts.ts';
import { addOpeningQto } from './ifcOpeningLining.ts';
import { addPropertySet, type PropValue } from './ifcProperties.ts';
import { addSet } from './ifcQuantities.ts';
import { bodyShape, localPlacement } from './ifcSolids.ts';
import { en, list, num, OMIT, ref, stepString } from './ifcStep.ts';
import { MIRRORED_SUFFIX, openingCommonProps, openingGlazingProps, openingTypeEntity, precisaDeTipoEspelhado } from './ifcOpeningTypes.ts';
import type { IfcCurtainGeo, IfcCurtainOpeningGeo, IfcCurtainPrototypeGeo, IfcCurtainWallGeo, IfcGeometry, IfcOpeningGeo, IfcWallGeo } from './ifcTypes.ts';
import { t } from '../i18n.ts';

/**
 * Parede cortina no IFC4 (decisão 0056, §11, fase 6). Uma `IFCCURTAINWALL` por parede, contida no pavimento, agregando por `IFCRELAGGREGATES`
 * um `IFCMEMBER` por montante (`MULLION`; `USERDEFINED` com `ObjectType` `CORNER` na forma `corner`), um `IFCPLATE` por painel de vidro
 * (`CURTAIN_PANEL`) ou sólido (`SHEET`) e um `IFCDOOR`/`IFCWINDOW` por esquadria de célula. Vão vazio não gera peça.
 *
 * A geometria de montantes e painéis vem do kernel (`cortina_malha`), mas já é escrita na medida real: a matriz da instância é aplicada
 * aos vértices do protótipo (com o espelhamento no sentido dos triângulos para manter as normais para fora) e a translação fica no placement
 * da peça. Não há escala não uniforme. Todo sólido de painel/vidro recebe `IFCSTYLEDITEM` com o estilo do seu material.
 *
 * A esquadria de célula é a mesma do modelo único das esquadrias comuns (`IfcCurtainOpeningGeo`): entra agregada à cortina, sem
 * `IFCOPENINGELEMENT` e sem contenção espacial própria, com o seu tipo (`IFCDOORTYPE`/`IFCWINDOWTYPE`), conjuntos de propriedades e peças.
 *
 * Tipos (`IFCCURTAINWALLTYPE`, `IFCMEMBERTYPE`, `IFCPLATETYPE`) ligam as ocorrências por `IFCRELDEFINESBYTYPE`. Sem geometria do kernel
 * para uma cortina, ela NÃO entra aqui: o exportador a escreve como parede genérica (`IFCWALL`) e registra o aviso.
 */

/** Entidade de tipo IFC (uma por tipo do modelo) e as ocorrências que a usam, para o `IFCRELDEFINESBYTYPE` do fim. */
interface TypeEntry {
  id: number;
  members: number[];
}

/** Estado da montagem das cortinas: tipos já escritos e os tipos do modelo lidos uma vez. */
interface CurtainEstado {
  tiposParede: Map<Id, TypeEntry>;
  tiposMontante: Map<Id, TypeEntry>;
  tiposPainel: Map<Id, TypeEntry>;
  montantes: Record<Id, MullionType>;
  paineis: Record<Id, CurtainPanelType>;
}

const EPS_ESCALA = 1e-6;
const EPS_PECA = 1e-9;

/** Coluna `i` da matriz 3 × 4 linha-maior (`[r0 r1 r2 t]` por linha): para onde vai o eixo `i` do protótipo. */
const coluna = (m: readonly number[], i: number): [number, number, number] => [m[i]!, m[4 + i]!, m[8 + i]!];

const comprimento = (v: readonly number[]): number => Math.hypot(v[0]!, v[1]!, v[2]!);

/**
 * Malha do protótipo na medida real da instância: aplica só a parte linear da matriz (rotação, escala e espelhamento) aos vértices; a
 * translação fica no placement do produto. Matriz não finita/ortogonal degenerada ou malha inválida devolve `null`. Determinante
 * negativo inverte o sentido dos triângulos para as normais continuarem para fora.
 */
function malhaNaMedidaReal(proto: IfcCurtainPrototypeGeo, matrix: readonly number[]): { positions: number[]; indices: number[] } | null {
  if (matrix.length !== 12 || !matrix.every(Number.isFinite)) return null;
  const { positions, indices } = proto.mesh;
  if (positions.length < 9 || positions.length % 3 !== 0 || indices.length < 3) return null;
  for (let i = 0; i < positions.length; i++) if (!Number.isFinite(positions[i])) return null;
  const c0 = coluna(matrix, 0);
  const c1 = coluna(matrix, 1);
  const c2 = coluna(matrix, 2);
  if ([c0, c1, c2].some((v) => !(comprimento(v) >= EPS_ESCALA))) return null;
  const det =
    c0[0] * (c1[1] * c2[2] - c1[2] * c2[1]) -
    c0[1] * (c1[0] * c2[2] - c1[2] * c2[0]) +
    c0[2] * (c1[0] * c2[1] - c1[1] * c2[0]);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-18) return null;
  const outPositions = new Array<number>(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!;
    const y = positions[i + 1]!;
    const z = positions[i + 2]!;
    outPositions[i] = matrix[0]! * x + matrix[1]! * y + matrix[2]! * z;
    outPositions[i + 1] = matrix[4]! * x + matrix[5]! * y + matrix[6]! * z;
    outPositions[i + 2] = matrix[8]! * x + matrix[9]! * y + matrix[10]! * z;
  }
  const invertido = det < 0;
  const outIndices: number[] = [];
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i]!;
    const b = indices[i + 1]!;
    const c = indices[i + 2]!;
    if (invertido) outIndices.push(a, c, b);
    else outIndices.push(a, b, c);
  }
  return { positions: outPositions, indices: outIndices };
}

/**
 * Quantidades da parede cortina. `Qto_CurtainWallQuantities` (padrão IFC4) leva `Length` e `GrossSideArea`; o que o padrão
 * não prevê (vidro, sólido visível e comprimento de montante) vai em `Hestia_CurtainWallQuantities` (QTY001). Valor não finito sai.
 */
function quantidadesDaCortina(c: IfcCtx, curtain: number, key: string, g: IfcCurtainWallGeo): void {
  const q = g.quantities;
  addSet(c, key, 'Qto_CurtainWallQuantities', curtain, [
    ['length', 'Length', q.length],
    ['area', 'GrossSideArea', q.grossArea],
  ]);
  addSet(c, `${key}:hestia`, 'Hestia_CurtainWallQuantities', curtain, [
    ['area', 'GlassArea', q.glassArea],
    ['area', 'SolidArea', q.solidArea],
    ['length', 'MullionLength', q.mullionLength],
  ]);
}

/** Entidade de tipo: criada na primeira ocorrência e reaproveitada pelas demais do mesmo tipo do modelo. */
function tipoDe(mapa: Map<Id, TypeEntry>, typeId: Id, criar: () => number): TypeEntry {
  const known = mapa.get(typeId);
  if (known) return known;
  const entry: TypeEntry = { id: criar(), members: [] };
  mapa.set(typeId, entry);
  return entry;
}

/** Nome da peça no idioma da exportação (PT e ES em português; os demais em inglês, como no guarda-corpo). */
const nomeDaPeca = (lang: string, chave: 'montante' | 'canto' | 'vidro' | 'solido'): string => {
  const nomes = { montante: ['montante', 'mullion'], canto: ['canto', 'corner'], vidro: ['painel de vidro', 'glass panel'], solido: ['painel sólido', 'solid panel'] } as const;
  return nomes[chave][lang === 'pt' || lang === 'es' ? 0 : 1];
};

/** Montante em canto (`corner`): sai como `USERDEFINED` com `ObjectType` `CORNER`. */
const ehCanto = (mont: MullionType | undefined): boolean => mont?.profile.shape === 'corner';

/** Aviso de uma peça (montante/painel) ou esquadria da cortina que não pôde ser exportada. */
function avisoParteSemGeometria(c: IfcCtx, nome: string, peca: string): void {
  c.avisos?.push(t(langOf(c), 'io_ifc_curtain_part_without_geometry', { name: nome, piece: peca }));
}

function avisoEsquadriaSemGeometria(c: IfcCtx, nome: string, esquadria: string): void {
  c.avisos?.push(t(langOf(c), 'io_ifc_curtain_opening_without_geometry', { name: nome, opening: esquadria }));
}

/** Esquadria de célula: `IFCDOOR`/`IFCWINDOW` agregada à cortina, com as mesmas peças, tipo e conjuntos das esquadrias comuns. */
function addCurtainOpening(
  c: IfcCtx,
  g: IfcCurtainWallGeo,
  op: IfcCurtainOpeningGeo,
  curtainName: string,
  st: { elev: number },
  place: number,
  external: boolean,
): number | null {
  const ot = openingTypeById(c.p, op.typeId);
  const vaoParts = op.parts.filter((part) => part.t1 - part.t0 > EPS_PECA && part.s1 - part.s0 > EPS_PECA && part.z1 - part.z0 > EPS_PECA);
  const uOk = Math.hypot(op.u.x, op.u.y) > EPS_PECA;
  const valida =
    !!ot &&
    op.kind === ot.kind &&
    uOk &&
    Number.isFinite(op.center.x) &&
    Number.isFinite(op.center.y) &&
    Number.isFinite(op.sillZ) &&
    Number.isFinite(op.thickness) &&
    op.width > 0 &&
    op.height > 0 &&
    vaoParts.length > 0;
  if (!ot || !valida) {
    avisoEsquadriaSemGeometria(c, curtainName, op.mark?.trim() || ot?.name || op.openingId);
    return null;
  }
  const items: number[] = [];
  for (const part of vaoParts) {
    (c.styleOnly ??= new Set()).add(part.materialId);
    const solid = openingPartSolid(c.w, part);
    c.itemStyles?.push({ item: solid, materialId: part.materialId });
    items.push(solid);
  }
  const shape = bodyShape(c.w, c.ctx, 'SweptSolid', items);
  const placeOpening = localPlacement(c.w, place, [op.center.x, op.center.y, op.sillZ - st.elev], op.u);
  const family = stepString(openingFamilyName(ot) ?? ot.name);
  const name = stepString(ot.name);
  const fillId =
    op.kind === 'door'
      ? c.w.add('IFCDOOR', [gid(`door:${op.openingId}`), OMIT, name, OMIT, family, ref(placeOpening), ref(shape), optStr(op.mark), num(op.height), num(op.width), OMIT, OMIT, OMIT])
      : c.w.add('IFCWINDOW', [gid(`window:${op.openingId}`), OMIT, name, OMIT, family, ref(placeOpening), ref(shape), optStr(op.mark), num(op.height), num(op.width), OMIT, OMIT, OMIT]);
  const og: IfcOpeningGeo = {
    openingId: op.openingId,
    center: op.center,
    u: op.u,
    width: op.width,
    height: op.height,
    roughWidth: op.width,
    roughHeight: op.height,
    roughBottomZ: op.sillZ,
    sillZ: op.sillZ,
    thickness: op.thickness,
    parts: op.parts,
  };
  addOpeningQto(c, og, ot, fillId);
  // Material de fallback na ocorrência, como nas esquadrias comuns; as peças com IFCSTYLEDITEM mantêm a cor específica.
  c.w.add('IFCRELASSOCIATESMATERIAL', [gid(`mat:${op.kind}:${op.openingId}`), OMIT, OMIT, OMIT, list([ref(fillId)]), ref(materialOf(c, ot.frameMaterialId))]);
  const flipHand = op.flipHand ?? false;
  const mirrored = precisaDeTipoEspelhado(ot, flipHand);
  openingTypeEntity(c, ot, mirrored);
  const typeKey = mirrored ? `${ot.id}${MIRRORED_SUFFIX}` : ot.id;
  const members = c.openingTypeMembers.get(typeKey);
  if (members) members.push(fillId);
  else c.openingTypeMembers.set(typeKey, [fillId]);
  const pseudo: Opening = {
    id: op.openingId,
    kind: op.kind,
    typeId: op.typeId,
    hostId: g.wallId,
    offset: 0,
    flipHand,
    flipFacing: false,
    sillOverride: null,
    ...(Math.abs(op.height - ot.height) > EPS_PECA ? { heightOverride: op.height } : {}),
    mark: op.mark ?? '',
  };
  addPropertySet(c, `pset:${op.kind}:${op.openingId}`, op.kind === 'door' ? 'Pset_DoorCommon' : 'Pset_WindowCommon', openingCommonProps(pseudo, ot, external), fillId);
  addPropertySet(c, `pset:glazing:${op.openingId}`, 'Pset_DoorWindowGlazingType', openingGlazingProps(ot), fillId);
  return fillId;
}

/** Uma parede cortina: o `IFCCURTAINWALL`, as peças e as suas relações. Parede sem nível, sem tipo de cortina ou sem geometria não sai. */
function addCurtainWall(c: IfcCtx, g: IfcCurtainWallGeo, protos: ReadonlyMap<number, IfcCurtainPrototypeGeo>, estado: CurtainEstado): void {
  const wall = c.p.elements[g.wallId];
  if (!isWall(wall)) return;
  const type = c.p.wallTypes[wall.typeId];
  const st = storeyOf(c, wall.levelId);
  if (!st || !isCurtainType(type)) return;
  const lang = langOf(c);
  const name = wall.mark ? `${type.name} ${wall.mark}` : type.name;
  const place = localPlacement(c.w, st.place, [0, 0, 0]);
  const curtain = c.w.add('IFCCURTAINWALL', [gid(`curtain:${g.wallId}`), OMIT, stepString(name), OMIT, OMIT, ref(place), OMIT, optStr(wall.mark), OMIT]);
  c.products?.set(g.wallId, curtain);
  st.contained.push(curtain);
  tipoDe(estado.tiposParede, type.id, () =>
    c.w.add('IFCCURTAINWALLTYPE', [gid(`curtainwalltype:${type.id}`), OMIT, stepString(type.name), OMIT, OMIT, OMIT, OMIT, OMIT, OMIT, en('NOTDEFINED')]),
  ).members.push(curtain);

  const external = c.external.has(g.wallId);
  const wallProps: Array<[string, PropValue]> = [['Reference', type.code?.trim() || type.name], ['IsExternal', external]];
  if (type.fireRating != null) wallProps.push(['FireRating', `${type.fireRating} min`]);
  if (type.thermalU != null) wallProps.push(['ThermalTransmittance', type.thermalU]);
  if (type.acousticRw != null) wallProps.push(['AcousticRating', `${type.acousticRw} dB`]);
  addPropertySet(c, `pset:curtain:${g.wallId}`, 'Pset_CurtainWallCommon', wallProps, curtain);
  quantidadesDaCortina(c, curtain, `curtain:${g.wallId}`, g);

  const parts: number[] = [];
  const porProto = new Map<number, number[]>();
  let indice = 0;
  for (const inst of g.instances) {
    const proto = protos.get(inst.proto);
    if (!proto) {
      avisoParteSemGeometria(c, name, `#${inst.proto}`);
      continue;
    }
    const mont = proto.typeId !== null ? estado.montantes[proto.typeId] : undefined;
    const pn = proto.typeId !== null ? estado.paineis[proto.typeId] : undefined;
    const canto = proto.papel === 0 && ehCanto(mont);
    const pieceName = nomeDaPeca(lang, proto.papel === 0 ? (canto ? 'canto' : 'montante') : proto.papel === 1 ? 'vidro' : 'solido');
    const malha = malhaNaMedidaReal(proto, inst.matrix);
    const face = malha ? faceSetOf(c.w, malha, 0) : null;
    if (!malha || face === null) {
      avisoParteSemGeometria(c, name, pieceName);
      continue;
    }
    const shape = tessellatedShape(c.w, c.ctx, face);
    const materialId = proto.materialId ?? (proto.papel === 0 ? mont?.materialId ?? null : pn?.materialId ?? null);
    if (materialId !== null) {
      (c.styleOnly ??= new Set()).add(materialId);
      c.itemStyles?.push({ item: face, materialId });
    }
    // Parte agregada: o placement é relativo ao do todo (OJP001); a translação da matriz fica aqui e a geometria já está na medida real.
    const pPlace = localPlacement(c.w, place, [inst.matrix[3]!, inst.matrix[7]!, inst.matrix[11]! - st.elev]);
    const id = indice++;
    let entidade: number;
    if (proto.papel === 0) {
      const peca = `${name} - ${pieceName}`;
      entidade = c.w.add('IFCMEMBER', [
        gid(`curtain:${g.wallId}:member:${id}`),
        OMIT,
        stepString(peca),
        OMIT,
        canto ? stepString('CORNER') : OMIT,
        ref(pPlace),
        ref(shape),
        OMIT,
        // Com tipo, o `PredefinedType` é dele (OJT001).
        proto.typeId !== null && mont ? OMIT : en(canto ? 'USERDEFINED' : 'MULLION'),
      ]);
      if (proto.typeId !== null && mont) {
        const tipo = proto.typeId;
        // O montante de canto tem tipo próprio (`USERDEFINED` + `CORNER`).
        const chave = canto ? `${tipo}:canto` : tipo;
        tipoDe(estado.tiposMontante, chave, () =>
          c.w.add('IFCMEMBERTYPE', [gid(`membertype:${chave}`), OMIT, stepString(mont.name), OMIT, OMIT, OMIT, OMIT, OMIT, canto ? stepString('CORNER') : OMIT, en(canto ? 'USERDEFINED' : 'MULLION')]),
        ).members.push(entidade);
      }
      const props: Array<[string, PropValue]> = [['Reference', mont?.code?.trim() || mont?.name || 'montante'], ['IsExternal', external], ['LoadBearing', false]];
      addPropertySet(c, `pset:curtain:${g.wallId}:member:${id}`, 'Pset_MemberCommon', props, entidade);
    } else {
      const vidro = proto.papel === 1;
      const peca = `${name} - ${pieceName}`;
      entidade = c.w.add('IFCPLATE', [
        gid(`curtain:${g.wallId}:plate:${id}`),
        OMIT,
        stepString(peca),
        OMIT,
        OMIT,
        ref(pPlace),
        ref(shape),
        OMIT,
        proto.typeId !== null && pn ? OMIT : en(vidro ? 'CURTAIN_PANEL' : 'SHEET'),
      ]);
      if (proto.typeId !== null && pn) {
        const tipo = proto.typeId;
        tipoDe(estado.tiposPainel, tipo, () =>
          c.w.add('IFCPLATETYPE', [gid(`platetype:${tipo}`), OMIT, stepString(pn.name), OMIT, OMIT, OMIT, OMIT, OMIT, OMIT, en(pn.kind === 'glass' ? 'CURTAIN_PANEL' : 'SHEET')]),
        ).members.push(entidade);
      }
      const props: Array<[string, PropValue]> = [['Reference', pn?.code?.trim() || pn?.name || 'painel'], ['IsExternal', external]];
      if (pn?.fireRating?.trim()) props.push(['FireRating', pn.fireRating.trim()]);
      if (typeof pn?.uValue === 'number' && Number.isFinite(pn.uValue)) props.push(['ThermalTransmittance', pn.uValue]);
      addPropertySet(c, `pset:curtain:${g.wallId}:plate:${id}`, 'Pset_PlateCommon', props, entidade);
    }
    parts.push(entidade);
    const lista = porProto.get(inst.proto) ?? [];
    lista.push(entidade);
    porProto.set(inst.proto, lista);
  }
  for (const op of g.openings ?? []) {
    const opening = addCurtainOpening(c, g, op, name, st, place, external);
    if (opening !== null) parts.push(opening);
  }
  if (parts.length > 0) c.w.add('IFCRELAGGREGATES', [gid(`curtainagg:${g.wallId}`), OMIT, OMIT, OMIT, ref(curtain), list(parts.map(ref))]);
  // Material por protótipo: uma associação com todas as peças dele (cor e transparência do vidro vêm do material).
  for (const [protoId, members] of porProto) {
    const proto = protos.get(protoId);
    if (!proto) continue;
    const materialId = proto.materialId ?? (proto.papel === 0 ? (proto.typeId !== null ? estado.montantes[proto.typeId]?.materialId ?? null : null) : proto.typeId !== null ? estado.paineis[proto.typeId]?.materialId ?? null : null);
    if (materialId === null) continue;
    c.w.add('IFCRELASSOCIATESMATERIAL', [gid(`mat:curtain:${g.wallId}:${protoId}`), OMIT, OMIT, OMIT, list(members.map(ref)), ref(materialOf(c, materialId))]);
  }
}

/**
 * Paredes cortina resolvidas pelo kernel: `IFCCURTAINWALL` contido no pavimento, com as peças agregadas e as relações de tipo. Chamar depois dos
 * pavimentos e antes de `addQuantities`. Sem cortina resolvida, não escreve nada.
 */
export function addCurtainWalls(c: IfcCtx, geo: IfcCurtainGeo): void {
  const protos = new Map(geo.prototypes.map((p) => [p.proto, p] as const));
  const estado: CurtainEstado = {
    tiposParede: new Map(),
    tiposMontante: new Map(),
    tiposPainel: new Map(),
    montantes: mullionTypesOf(c.p),
    paineis: curtainPanelTypesOf(c.p),
  };
  for (const g of geo.walls) addCurtainWall(c, g, protos, estado);
  for (const [prefixo, mapa] of [
    ['curtainwalltyperel', estado.tiposParede],
    ['membertyperel', estado.tiposMontante],
    ['platetyperel', estado.tiposPainel],
  ] as const) {
    for (const [typeId, entry] of mapa) {
      if (entry.members.length === 0) continue;
      c.w.add('IFCRELDEFINESBYTYPE', [gid(`${prefixo}:${typeId}`), OMIT, OMIT, OMIT, list(entry.members.map(ref)), ref(entry.id)]);
    }
  }
}

/** Aviso de exportação: a cortina sem geometria do kernel saiu como parede genérica (`IFCWALL`). */
export function avisoCortinaSemKernel(c: IfcCtx, nome: string): void {
  c.avisos?.push(t(langOf(c), 'io_ifc_curtain_without_kernel', { name: nome }));
}

/** Contorno das cortinas do kernel para decidir a face externa: as paredes comuns e as cortinas entram juntas no teste de vizinhança. */
export const footprintsDaCortina = (geo: IfcGeometry): IfcWallGeo[] =>
  (geo.curtains?.walls ?? []).map((w) => ({ wallId: w.wallId, footprints: [w.footprint], baseZ: 0, height: 0 }));
