import { isGuardaCorpo, normaDe, type GuardaCorpo, type Id, type TipoGuardaCorpo } from '@hestia/model';
import { gid, materialOf, storeyOf, type IfcCtx } from './ifcCtx.ts';
import { faceSetOf, tessellatedShape } from './ifcGeneric.ts';
import { ifcGuid } from './ifcGuid.ts';
import { addPropertySet, type PropInput, type PropValue } from './ifcProperties.ts';
import { localPlacement } from './ifcSolids.ts';
import { en, list, num, OMIT, ref, stepString } from './ifcStep.ts';
import type { IfcGeometry, IfcGuardaCorpoGeo, IfcPapelGC, IfcParteGC } from './ifcTypes.ts';

/**
 * Guarda-corpo no IFC4 (ADR 0055 §7.2): um `IFCRAILING` por guarda-corpo, contido no pavimento, agregando uma entidade por
 * grupo de malha do kernel (papel + material). A geometria é a da consulta `guarda_malha`, em `IFCTRIANGULATEDFACESET`.
 */

/** `IfcRailingTypeEnum` pela composição do tipo (ADR §7.2), quando `tipo.ifcPredefinido` é nulo. */
export function railingKindOf(tipo: TipoGuardaCorpo): NonNullable<TipoGuardaCorpo['ifcPredefinido']> {
  if (tipo.ifcPredefinido) return tipo.ifcPredefinido;
  const balaustres = tipo.preenchimentos.some((f) => f.tipo === 'balaustres');
  const paineis = tipo.preenchimentos.some((f) => f.tipo === 'painel');
  const corrimao = tipo.corrimaos.some((r) => r.funcao === 'corrimao');
  if (balaustres && !paineis && !corrimao) return 'BALUSTRADE';
  if (balaustres || paineis) return 'GUARDRAIL';
  if (corrimao) return 'HANDRAIL';
  return 'USERDEFINED';
}

interface ParteIfc {
  entity: 'IFCRAILING' | 'IFCMEMBER' | 'IFCPLATE';
  predefined: string;
  /** `ObjectType` quando o predefinido é `USERDEFINED`. */
  objectType?: string;
}

/** Entidade IFC4 de cada papel (ADR §7.2; trilho e suporte não estão na ADR: ver o registro da exportação IFC). */
function parteIfc(p: IfcParteGC): ParteIfc {
  switch (p.papel) {
    case 'corrimao':
    case 'travessa':
      return { entity: 'IFCRAILING', predefined: 'HANDRAIL' };
    case 'poste':
      return { entity: 'IFCMEMBER', predefined: 'POST' };
    case 'trilho':
      return { entity: 'IFCMEMBER', predefined: 'USERDEFINED', objectType: 'RAIL' };
    case 'balaustre':
      return { entity: 'IFCMEMBER', predefined: 'USERDEFINED', objectType: 'BALUSTER' };
    case 'suporte':
      return { entity: 'IFCMEMBER', predefined: 'USERDEFINED', objectType: 'HANDRAIL_SUPPORT' };
    case 'cabo':
      return { entity: 'IFCMEMBER', predefined: 'USERDEFINED', objectType: 'CABLE' };
    case 'painel':
      return { entity: 'IFCPLATE', predefined: p.vidro ? 'CURTAIN_PANEL' : 'SHEET' };
  }
}

const PAPEL_NOME: Record<IfcPapelGC, { pt: string; en: string }> = {
  poste: { pt: 'poste', en: 'post' },
  balaustre: { pt: 'balaústre', en: 'baluster' },
  trilho: { pt: 'trilho', en: 'rail' },
  corrimao: { pt: 'corrimão', en: 'handrail' },
  suporte: { pt: 'suporte', en: 'support' },
  painel: { pt: 'painel', en: 'panel' },
  cabo: { pt: 'cabo', en: 'cable' },
  travessa: { pt: 'travessa superior', en: 'top rail' },
};

const papelNome = (papel: IfcPapelGC, lang: string): string => (lang === 'pt' || lang === 'es' ? PAPEL_NOME[papel].pt : PAPEL_NOME[papel].en);

/** Descrição dos lados ligados do hospedeiro (`esquerdo:lance+patamar;direito:lance`). */
function ladosTexto(g: GuardaCorpo): string {
  const h = g.hospedeiro;
  if (h.tipo === 'manual') return h.ladoDeslocamento;
  return (['esquerdo', 'direito'] as const)
    .map((lado) => {
      const partes = [h.lados[lado].lance ? 'lance' : '', h.lados[lado].patamar ? 'patamar' : ''].filter(Boolean);
      return `${lado}:${partes.length > 0 ? partes.join('+') : 'nenhum'}`;
    })
    .join(';');
}

/** Id STEP do produto de escada/rampa já escrito (mapa de produtos ou GlobalId determinístico). */
function hostProduct(c: IfcCtx, hostId: Id, prefix: 'stair' | 'ramp'): number | undefined {
  const known = c.products?.get(hostId);
  if (known !== undefined) return known;
  const guid = ifcGuid(`${prefix}:${hostId}`);
  for (const line of c.w.written) {
    if (line.includes(`('${guid}'`)) {
      const m = /^#(\d+)=/.exec(line);
      if (m) return Number(m[1]);
    }
  }
  return undefined;
}

interface TypeEntry {
  id: number;
  members: number[];
}

/** `IFCRAILINGTYPE` do tipo do guarda-corpo, criado uma vez por tipo. */
function railingType(c: IfcCtx, types: Map<Id, TypeEntry>, tipo: TipoGuardaCorpo): TypeEntry {
  const known = types.get(tipo.id);
  if (known) return known;
  const id = c.w.add('IFCRAILINGTYPE', [
    gid(`railingtype:${tipo.id}`),
    OMIT,
    stepString(tipo.name),
    tipo.description ? stepString(tipo.description) : OMIT,
    OMIT,
    OMIT,
    OMIT,
    OMIT,
    OMIT,
    en(railingKindOf(tipo)),
  ]);
  const entry: TypeEntry = { id, members: [] };
  types.set(tipo.id, entry);
  return entry;
}

function addRailing(c: IfcCtx, types: Map<Id, TypeEntry>, hospedados: Map<number, { chave: Id; produtos: number[] }>, geo: IfcGuardaCorpoGeo): void {
  const el = c.p.elements[geo.guardaId];
  if (!isGuardaCorpo(el)) return;
  const st = storeyOf(c, el.levelId);
  const tipo = c.p.tiposGuardaCorpo?.[el.typeId];
  if (!st || !tipo) return;
  const lang = c.lang ?? 'pt';
  const name = tipo.name;
  const kind = railingKindOf(tipo);
  // Hospedeiro escada/rampa: o guarda-corpo é parte do conjunto (`IfcRelAggregates`, escrito em `addRailings`) e a
  // colocação dele é relativa à do hospedeiro (OJP001), na mesma cota de antes.
  const h = el.hospedeiro;
  const hostId = h.tipo === 'escada' ? h.escadaId : h.tipo === 'rampa' ? h.rampaId : undefined;
  const host = hostId === undefined ? undefined : hostProduct(c, hostId, h.tipo === 'escada' ? 'stair' : 'ramp');
  const hostPlace = hostId === undefined ? undefined : c.placements?.get(hostId);
  const hostElement = hostId === undefined ? undefined : c.p.elements[hostId];
  const hostStorey = hostElement && 'levelId' in hostElement ? storeyOf(c, hostElement.levelId) : undefined;
  const parte = host !== undefined && hostPlace !== undefined && hostStorey !== undefined;
  const place = localPlacement(c.w, parte ? hostPlace : st.place, [0, 0, parte ? st.elev - hostStorey.elev : 0]);
  const railing = c.w.add('IFCRAILING', [
    gid(`railing:${el.id}`),
    OMIT,
    stepString(el.mark ? `${name} ${el.mark}` : name),
    el.comments ? stepString(el.comments) : OMIT,
    kind === 'USERDEFINED' ? stepString('GUARDA-CORPO') : OMIT,
    ref(place),
    OMIT,
    el.mark ? stepString(el.mark) : OMIT,
    // PredefinedType fica no IfcRailingType: a ocorrência tipada o deixa vazio (OJT001).
    OMIT,
  ]);
  c.products?.set(el.id, railing);
  st.contained.push(railing);
  c.w.add('IFCRELASSOCIATESMATERIAL', [gid(`mat:railing:${el.id}`), OMIT, OMIT, OMIT, list([ref(railing)]), ref(materialOf(c, tipo.materialPadraoId))]);
  railingType(c, types, tipo).members.push(railing);

  const parts: number[] = [];
  geo.partes.forEach((pedaco, i) => {
    const faceSet = faceSetOf(c.w, pedaco.mesh, st.elev);
    if (faceSet === null) return;
    const info = parteIfc(pedaco);
    // Estilo no próprio sólido: sem ele, há visualizadores que mostram o vidro opaco ou não o mostram.
    c.itemStyles?.push({ item: faceSet, materialId: pedaco.materialId });
    // Parte agregada: o placement é relativo ao do todo (OJP001).
    const pPlace = localPlacement(c.w, place, [0, 0, 0]);
    const shape = tessellatedShape(c.w, c.ctx, faceSet);
    const label = `${name} - ${papelNome(pedaco.papel, lang)}${pedaco.pecas && pedaco.pecas > 1 ? ` (${pedaco.pecas})` : ''}`;
    const part = c.w.add(info.entity, [
      gid(`railing:${el.id}:part:${i}`),
      OMIT,
      stepString(label),
      OMIT,
      info.objectType ? stepString(info.objectType) : OMIT,
      ref(pPlace),
      ref(shape),
      OMIT,
      en(info.predefined),
    ]);
    c.w.add('IFCRELASSOCIATESMATERIAL', [gid(`mat:railing:${el.id}:part:${i}`), OMIT, OMIT, OMIT, list([ref(part)]), ref(materialOf(c, pedaco.materialId))]);
    parts.push(part);
  });
  if (parts.length > 0) c.w.add('IFCRELAGGREGATES', [gid(`railingagg:${el.id}`), OMIT, OMIT, OMIT, ref(railing), list(parts.map(ref))]);

  // Altura da instância ou do tipo; Diameter: o do primeiro corrimão de perfil circular.
  const altura = el.altura ?? tipo.altura;
  const circular = tipo.corrimaos.find((r) => r.perfil.forma === 'circular');
  const comprimento = (value: number): PropInput => ({ ifc: 'IFCPOSITIVELENGTHMEASURE', value });
  const common: Array<readonly [string, PropInput]> = [['Reference', tipo.code || tipo.name], ['Height', comprimento(altura)]];
  if (circular) common.push(['Diameter', comprimento(circular.perfil.largura)]);
  addPropertySet(c, `pset:railing:${el.id}:common`, 'Pset_RailingCommon', common, railing);

  const norma = normaDe(c.p, tipo);
  const hestia: Array<readonly [string, PropValue]> = [
    ['Hospedeiro', el.hospedeiro.tipo],
    ['Lados', ladosTexto(el)],
    ['Norma', norma.name],
    ['NormaConferida', norma.verificado],
    ['Tipo', tipo.id],
  ];
  if (el.hospedeiro.tipo === 'escada') hestia.push(['HospedeiroId', el.hospedeiro.escadaId]);
  if (el.hospedeiro.tipo === 'rampa') hestia.push(['HospedeiroId', el.hospedeiro.rampaId]);
  addPropertySet(c, `pset:railing:${el.id}:hestia`, 'Hestia_GuardaCorpo', hestia, railing);

  if (geo.comprimentoDesenvolvido !== undefined && Number.isFinite(geo.comprimentoDesenvolvido)) {
    const q = c.w.add('IFCQUANTITYLENGTH', [stepString('Length'), OMIT, OMIT, num(geo.comprimentoDesenvolvido), OMIT]);
    const set = c.w.add('IFCELEMENTQUANTITY', [gid(`qto:railing:${el.id}`), OMIT, stepString('Qto_RailingBaseQuantities'), OMIT, stepString('BaseQuantities'), list([ref(q)])]);
    c.w.add('IFCRELDEFINESBYPROPERTIES', [gid(`qto:railing:${el.id}:rel`), OMIT, OMIT, OMIT, list([ref(railing)]), ref(set)]);
  }

  if (!parte) return;
  const doHospedeiro = hospedados.get(host);
  if (doHospedeiro) doHospedeiro.produtos.push(railing);
  else hospedados.set(host, { chave: hostId!, produtos: [railing] });
  // Parte agregada não entra também na contenção do pavimento.
  st.contained.splice(st.contained.indexOf(railing), 1);
}

/** Guarda-corpos do projeto com malha em `geo.railings`; chamar depois de `addStairs`/`addRamps` (para achar o hospedeiro). */
export function addRailings(c: IfcCtx, geo: IfcGeometry): void {
  const types = new Map<Id, TypeEntry>();
  const hospedados = new Map<number, { chave: Id; produtos: number[] }>();
  for (const r of geo.railings ?? []) addRailing(c, types, hospedados, r);
  for (const [host, grupo] of [...hospedados].sort(([a], [b]) => a - b)) {
    c.w.add('IFCRELAGGREGATES', [gid(`railinghost:${grupo.chave}`), OMIT, stepString('Host'), OMIT, ref(host), list(grupo.produtos.map(ref))]);
  }
  for (const [tipoId, t] of [...types.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    c.w.add('IFCRELDEFINESBYTYPE', [gid(`railingtyperel:${tipoId}`), OMIT, OMIT, OMIT, list(t.members.map(ref)), ref(t.id)]);
  }
}
