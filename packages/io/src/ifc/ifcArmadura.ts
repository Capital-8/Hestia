import {
  barrasDoElemento,
  chavePosicaoBarra,
  elementosEstruturaisComArmadura,
  posicoesComBarrasDoElemento,
  separadorDecimalDetalhamento,
  tabelaFerrosDoProjeto,
  type ArmaduraPapel,
  type Element,
  type Id,
  type PosicaoBarra,
  type Project,
} from '@hestia/model';
import { gid, materialOf, storeyOf, type IfcCtx } from './ifcCtx.ts';
import { axis3, localPlacement } from './ifcSolids.ts';
import { en, list, num, OMIT, ref, stepString } from './ifcStep.ts';
import { t, type Lang } from '../i18n.ts';

type ElementoComBarras = ReturnType<typeof elementosEstruturaisComArmadura>[number];

/** PredefinedType de `IfcReinforcingBarType` pelo papel da barra e pelo elemento de concreto. */
export function reinforcingBarKindOf(papel: ArmaduraPapel, elementKind: Element['kind']): string {
  switch (papel) {
    case 'longitudinal':
      return 'MAIN';
    case 'estribo':
      return elementKind === 'beam' ? 'SHEAR' : 'LIGATURE';
    case 'estriboVertical':
      return 'LIGATURE';
    case 'malha':
      return 'MAIN';
    case 'borda':
      return 'EDGE';
    case 'abertura':
      return 'EDGE';
    case 'conector':
      return 'STUD';
    case 'arranque':
      return 'ANCHORING';
    case 'pele':
      return 'MAIN';
    case 'diagonalX':
      return 'SHEAR';
    default:
      return 'NOTDEFINED';
  }
}

/** Nome da posição no padrão `N12 Ø10`, com a vírgula decimal do idioma quando houver casa decimal. */
export function reinforcementPositionName(posicao: number, bitolaMm: number, lang: Lang = 'pt'): string {
  // units-ok: nome STEP da posição, não é texto de interface
  const fixed = (Number.isFinite(bitolaMm) ? bitolaMm : 0).toFixed(1).replace(/\.0$/, '');
  // units-ok: vírgula decimal do nome da posição no arquivo exportado
  const bitola = separadorDecimalDetalhamento(lang) === ',' ? fixed.replace('.', ',') : fixed;
  return `N${posicao} Ø${bitola}`;
}

/** Material de aço para as barras: o `mat_aco` do projeto quando existe; senão, um aço localizado. */
function steelMaterial(c: IfcCtx): number {
  const p = c.p;
  if (p.materials?.['mat_aco']) return materialOf(c, 'mat_aco');
  const norm = (s: string): string =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  const achado = Object.entries(p.materials ?? {}).find(([, m]) => ['aco', 'steel', 'acero', 'stahl', 'acier', 'acciaio', 'stal'].includes(norm(m.name ?? '')));
  if (achado) return materialOf(c, achado[0]);
  const conhecido = c.materials.get('__armadura_aco');
  if (conhecido !== undefined) return conhecido;
  const id = c.w.add('IFCMATERIAL', [stepString(t(c.lang ?? 'pt', 'io_ifc_material_steel')), OMIT, OMIT]);
  c.materials.set('__armadura_aco', id);
  return id;
}

/** Round a 1 µm (a mesma resolução do texto STEP): a chave da forma normalizada é exata. */
const r6 = (v: number): number => Math.round(v * 1e6) / 1e6;

type Ponto3 = [number, number, number];

interface FormaCompartilhada {
  pds: number;
}

interface FormasDaExportacao {
  formas: Map<string, FormaCompartilhada>;
  identidade?: number;
}

/**
 * Formas compartilhadas por posição/repetição: a curva local (primeiro ponto na origem) é escrita uma vez em
 * `IfcRepresentationMap` (`IfcSweptDiskSolid` com `IfcIndexedPolyCurve`) e cada barra usa `IfcMappedItem` com a
 * translação do seu primeiro ponto. Assim as repetições não multiplicam o corpo no arquivo e a geometria é a mesma
 * polilinha 3D da geração (dobras e ganchos inclusos).
 */
function shapeMap(c: IfcCtx, pontos: readonly Ponto3[], raioM: number, cache: FormasDaExportacao): FormaCompartilhada | null {
  const [p0, ...resto] = pontos;
  if (!p0 || resto.length === 0) return null;
  const local: Ponto3[] = pontos.map((p) => [r6(p[0] - p0[0]), r6(p[1] - p0[1]), r6(p[2] - p0[2])]);
  // units-ok: chave interna de reuso de geometria
  const chave = `${r6(raioM).toFixed(6)}|${local.map((p) => p.map((v) => v.toFixed(6)).join(',')).join(';')}`;
  const existente = cache.formas.get(chave);
  if (existente) return existente;

  let identidade = cache.identidade;
  if (identidade === undefined) {
    const origemZero = c.w.add('IFCCARTESIANPOINT', [list([num(0), num(0), num(0)])]);
    identidade = c.w.add('IFCCARTESIANTRANSFORMATIONOPERATOR3D', [OMIT, OMIT, ref(origemZero), OMIT, OMIT]);
    cache.identidade = identidade;
  }
  const pontosId = c.w.add('IFCCARTESIANPOINTLIST3D', [list(local.map((p) => list(p.map(num))))]);
  const segmentos: string[] = [];
  for (let i = 1; i < local.length; i++) segmentos.push(`IFCLINEINDEX((${i},${i + 1}))`);
  const directriz = c.w.add('IFCINDEXEDPOLYCURVE', [ref(pontosId), list(segmentos), OMIT]);
  const swept = c.w.add('IFCSWEPTDISKSOLID', [ref(directriz), num(raioM), OMIT, OMIT, OMIT]);
  const rep = c.w.add('IFCSHAPEREPRESENTATION', [ref(c.ctx), stepString('Body'), stepString('AdvancedSweptSolid'), list([ref(swept)])]);
  const origem = axis3(c.w, [0, 0, 0]);
  const mapa = c.w.add('IFCREPRESENTATIONMAP', [ref(origem), ref(rep)]);
  const mapped = c.w.add('IFCMAPPEDITEM', [ref(mapa), ref(identidade)]);
  const repMapeada = c.w.add('IFCSHAPEREPRESENTATION', [ref(c.ctx), stepString('Body'), stepString('MappedRepresentation'), list([ref(mapped)])]);
  const pds = c.w.add('IFCPRODUCTDEFINITIONSHAPE', [OMIT, OMIT, list([ref(repMapeada)])]);
  const entrada: FormaCompartilhada = { pds };
  cache.formas.set(chave, entrada);
  return entrada;
}

/** Posições do elemento e o grupo (peças de mesma marca) que compartilha a numeração `N`. */
interface PosicoesDoElemento {
  grupo: Id;
  posicoes: ReadonlyMap<string, PosicaoBarra>;
}

/** A numeração é a da tabela de ferros; elemento ainda sem marca (fora dela) usa a numeração própria do detalhe. */
function posicoesDaTabela(p: Project, lang: Lang): Map<Id, PosicoesDoElemento> {
  const out = new Map<Id, PosicoesDoElemento>();
  for (const g of tabelaFerrosDoProjeto(p, { lang }).grupos) {
    const info: PosicoesDoElemento = { grupo: g.elementoIds[0]!, posicoes: new Map(g.posicoes.map((x) => [x.chave, x])) };
    for (const id of g.elementoIds) out.set(id, info);
  }
  return out;
}

interface TipoArmadura {
  posicao: PosicaoBarra;
  kind: Element['kind'];
  membros: number[];
}

function addElementReinforcement(c: IfcCtx, element: ElementoComBarras, info: PosicoesDoElemento, shapes: FormasDaExportacao, tipos: Map<string, TipoArmadura>, acos: Map<string, number[]>): void {
  const product = c.products?.get(element.id) ?? c.walls.get(element.id);
  const parentPlace = c.placements?.get(element.id);
  const st = storeyOf(c, element.levelId);
  if (product === undefined || parentPlace === undefined || !st) return;

  const lang = c.lang ?? 'pt';
  const members: number[] = [];
  for (const [i, barra] of barrasDoElemento(c.p, element.id).entries()) {
    const posicao = info.posicoes.get(chavePosicaoBarra(barra));
    if (!posicao || barra.pontos.length < 2) continue;
    const pontosLocal: Ponto3[] = barra.pontos.map((p) => [p[0], p[1], p[2] - st.elev]);
    const raioM = barra.raioM ?? (barra.diametroM ?? posicao.bitolaMm / 1000) / 2;
    if (!(raioM > 0)) continue;
    const forma = shapeMap(c, pontosLocal, raioM, shapes);
    if (!forma) continue;
    const p0 = pontosLocal[0]!;
    // Parte agregada: colocação relativa à do elemento de concreto (que está na origem do pavimento).
    const barPlace = localPlacement(c.w, parentPlace, [r6(p0[0]), r6(p0[1]), r6(p0[2])]);
    const barId = c.w.add('IFCREINFORCINGBAR', [
      gid(`rebar:${element.id}:${barra.id}:${i}`),
      OMIT,
      stepString(reinforcementPositionName(posicao.numero, posicao.bitolaMm, lang)),
      OMIT,
      OMIT,
      ref(barPlace),
      ref(forma.pds),
      stepString(posicao.posicao),
      // `SteelGrade` é atributo obsoleto na ocorrência (IFC102): a classe do aço vai no conjunto de propriedades.
      OMIT,
      OMIT,
      OMIT,
      OMIT,
      // O PredefinedType fica no IfcReinforcingBarType (OJT001).
      OMIT,
      OMIT,
    ]);
    const key = `rebar_type:${info.grupo}:${posicao.numero}`;
    let tipo = tipos.get(key);
    if (!tipo) tipos.set(key, (tipo = { posicao, kind: element.kind, membros: [] }));
    tipo.membros.push(barId);
    members.push(barId);
    if (barra.material) acos.set(barra.material, [...(acos.get(barra.material) ?? []), barId]);
  }

  if (members.length > 0) {
    c.w.add('IFCRELAGGREGATES', [gid(`rebaragg:${element.id}`), OMIT, OMIT, OMIT, ref(product), list(members.map(ref))]);
    c.w.add('IFCRELASSOCIATESMATERIAL', [
      gid(`mat:rebar:${element.id}`),
      OMIT,
      OMIT,
      OMIT,
      list(members.map(ref)),
      ref(steelMaterial(c)),
    ]);
  }
}

/**
 * Exporta a armadura dos elementos de concreto como `IfcReinforcingBar`, um `IfcReinforcingBarType` por posição, com o
 * corpo `IfcSweptDiskSolid` em representação mapeada e material de aço. Usa a MESMA geração/cache da tabela de ferros e
 * do 3D (`barrasDoElemento`); o comprimento do tipo é o da tabela (soma das cotas impressas).
 */
export function addReinforcement(c: IfcCtx): void {
  const daTabela = posicoesDaTabela(c.p, c.lang ?? 'pt');
  const shapes: FormasDaExportacao = { formas: new Map() };
  const tipos = new Map<string, TipoArmadura>();
  const acos = new Map<string, number[]>();
  for (const element of elementosEstruturaisComArmadura(c.p)) {
    const info = daTabela.get(element.id) ?? { grupo: element.id, posicoes: new Map(posicoesComBarrasDoElemento(c.p, element.id).map((x) => [x.posicao.chave, x.posicao])) };
    addElementReinforcement(c, element, info, shapes, tipos, acos);
  }
  for (const [key, tipo] of tipos) {
    const { posicao } = tipo;
    const diameter = posicao.bitolaMm / 1000;
    const typeId = c.w.add('IFCREINFORCINGBARTYPE', [
      gid(key),
      OMIT,
      stepString(reinforcementPositionName(posicao.numero, posicao.bitolaMm, c.lang ?? 'pt')),
      OMIT,
      OMIT,
      OMIT,
      OMIT,
      OMIT,
      OMIT,
      en(reinforcingBarKindOf(posicao.papel, tipo.kind)),
      num(diameter),
      num((Math.PI * diameter * diameter) / 4),
      num(posicao.comprimentoUnitarioM),
      OMIT,
      OMIT,
      OMIT,
    ]);
    c.w.add('IFCRELDEFINESBYTYPE', [gid(`rebar_typerel:${key}`), OMIT, OMIT, OMIT, list(tipo.membros.map(ref)), ref(typeId)]);
  }
  for (const [aco, barras] of [...acos].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const prop = c.w.add('IFCPROPERTYSINGLEVALUE', [stepString('SteelGrade'), OMIT, `IFCLABEL(${stepString(aco)})`, OMIT]);
    const set = c.w.add('IFCPROPERTYSET', [gid(`pset:rebar:${aco}`), OMIT, stepString('Hestia_Armadura'), OMIT, list([ref(prop)])]);
    c.w.add('IFCRELDEFINESBYPROPERTIES', [gid(`pset:rebar:${aco}:rel`), OMIT, OMIT, OMIT, list(barras.map(ref)), ref(set)]);
  }
}
