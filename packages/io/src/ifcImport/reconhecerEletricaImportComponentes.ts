import {
  familiaDaBiblioteca,
  matrizDoComponente,
  type Component,
  type Familia,
  type Id,
  type IfcProperty,
  type Wall,
} from '@hestia/model';
import { levelAt } from './genericImport.ts';
import { withoutHestiaProperties } from './hestia.ts';
import type { Ctx } from './mapping.ts';
import { guid } from './mappingUtil.ts';
import { componenteDeLuz } from './luzImport.ts';
import { propertiesOf, storedPropertiesOf } from './psets.ts';
import type { StepEntity } from './step.ts';
import {
  normalizarTexto,
  type ConfiancaReconhecimento,
  type MedidasReconhecimento,
  type ResultadoReconhecimento,
  type ValorReconhecimento,
} from './reconhecerEletricaRegras.ts';
import {
  limitesLocais,
  localizarParede,
  placementDoProduto,
  poseNaFace,
  rotacionar2D,
  valorDoParametro,
  type Limites3D,
  type SegmentoReta,
} from './reconhecerEletricaGeometria.ts';
import { len3, mul3, pt3, sub3, type Pt3 } from './ifc.ts';

/** Escolha do usuário para um grupo de reconhecimento (chave estável texto+classe). */
export type EscolhaReconhecimento = { familyId: string; typeId?: string | null } | 'generico';
export type EscolhasReconhecimento = Readonly<Record<string, EscolhaReconhecimento>>;

/** Grupo do relatório de reconhecimento elétrico. */
export interface GrupoReconhecimento {
  chave: string;
  texto: string;
  exemplo: string;
  classe: string;
  quantidade: number;
  elementoIds: Id[];
  familyId: string | null;
  typeId: string | null;
  confianca: ConfiancaReconhecimento;
  motivo: string;
}

interface ProdutoLido {
  props: IfcProperty[];
  textos: string[];
  textoPrincipal: string;
  bruto: string;
}

function nomeDePropriedade(nome: string): string {
  return normalizarTexto(nome);
}

export function lerProduto(ctx: Ctx, e: StepEntity): ProdutoLido {
  const tipo = ctx.typeOf.get(e.id);
  const props = propertiesOf(ctx.f, e, tipo);
  const textos = [
    ctx.f.text(e, 2),
    ctx.f.text(e, 3),
    ctx.f.text(e, 4),
    tipo ? ctx.f.text(tipo, 2) : '',
    tipo ? ctx.f.text(tipo, 3) : '',
    tipo ? ctx.f.text(tipo, 4) : '',
  ].filter((x) => x.trim().length > 0);
  let desc = '';
  let nome = '';
  const brutos: string[] = [...textos];
  for (const p of props) {
    const nk = nomeDePropriedade(p.name);
    if (nk === 'descricao' || nk === 'description' || nk === 'descripcion') {
      if (!desc && typeof p.value === 'string') desc = p.value.trim();
      if (typeof p.value === 'string') brutos.push(p.value);
    } else if (nk === 'nome' || nk === 'name' || nk === 'nombre') {
      if (!nome && typeof p.value === 'string') nome = p.value.trim();
      if (typeof p.value === 'string') brutos.push(p.value);
    } else if (typeof p.value === 'string') {
      brutos.push(p.value);
    }
  }
  const textoPrincipal = desc || nome || textos.find((t) => t.trim().length > 0)?.trim() || '';
  return { props, textos, textoPrincipal, bruto: brutos.join(' ') };
}

export function medidasDeLimites(limites: Limites3D | null): MedidasReconhecimento {
  if (!limites) return {};
  const dx = limites.max.x - limites.min.x;
  const dy = limites.max.y - limites.min.y;
  const dz = limites.max.z - limites.min.z;
  return {
    largura: dx,
    profundidade: dy,
    altura: dz,
    comprimento: Math.max(dx, dy, dz),
  };
}

function garantirFamiliaNoProjeto(ctx: Ctx, familia: Familia): void {
  ctx.p.componentFamilies ??= {};
  if (!ctx.p.componentFamilies[familia.id]) ctx.p.componentFamilies[familia.id] = structuredClone(familia);
}

function idUnico(ctx: Ctx, base: string): Id {
  if (!ctx.p.elements[base]) return base;
  let n = 1;
  while (ctx.p.elements[`${base}_${n}`]) n++;
  return `${base}_${n}`;
}

/** Grava, dos nomes em `props`, o valor de cada conjunto (o reconhecimento usa um por nome). */
function propsIfc(ctx: Ctx, e: StepEntity, props: IfcProperty[]): { ifcProperties?: IfcProperty[] } {
  const nomes = new Set(props.map((p) => p.name));
  const limpos = withoutHestiaProperties(storedPropertiesOf(ctx.f, e, ctx.typeOf.get(e.id))).filter((p) => nomes.has(p.name));
  return limpos.length ? { ifcProperties: limpos } : {};
}

function valoresLimpos(familia: Familia, typeId: string | null, valores: Record<string, ValorReconhecimento>): Record<string, ValorReconhecimento> {
  const ids = new Set(familia.parametros.map((p) => p.id));
  const out: Record<string, ValorReconhecimento> = {};
  for (const [k, v] of Object.entries(valores)) {
    if (!ids.has(k)) continue;
    if (typeof v === 'number' && !Number.isFinite(v)) continue;
    out[k] = v;
  }
  void typeId;
  return out;
}

function aplicarHospedeiro(
  ctx: Ctx,
  paredes: readonly Wall[],
  nivelId: Id,
  nivelElev: number,
  familia: Familia,
  typeId: string | null,
  valores: Record<string, ValorReconhecimento>,
  alvo: Pt3,
): {
  x: number;
  y: number;
  z: number;
  rotation: number;
  valores: Record<string, ValorReconhecimento>;
  hospedeiro?: Component['hospedeiro'];
} | null {
  if (familia.hospedagem !== 'parede') return null;
  const face = localizarParede(ctx.p, paredes, nivelId, { x: alvo.x, y: alvo.y });
  if (!face) return null;
  const larguraMm = valorDoParametro(familia, typeId, 'L', 80);
  const pose = poseNaFace(face, face.aoLongo, larguraMm);
  const temHInst = familia.parametros.some((p) => p.id === 'hInst');
  const novos = { ...valores };
  let z = 0;
  if (temHInst) {
    const base = limitesLocais(ctx.p, familia, typeId, { ...novos, hInst: 0 });
    const bruto = Math.round((alvo.z - nivelElev - base.centro.z) * 1000);
    novos.hInst = Math.max(0, bruto);
    z = 0;
  } else {
    const base = limitesLocais(ctx.p, familia, typeId, novos);
    z = alvo.z - nivelElev - base.centro.z;
  }
  return {
    x: pose.x,
    y: pose.y,
    z,
    rotation: pose.rotation,
    valores: novos,
    hospedeiro: { tipo: 'parede', id: face.parede.id, lado: face.lado, aoLongo: face.aoLongo, profundidadeMm: 0 },
  };
}

export function criarComponenteDispositivo(
  ctx: Ctx,
  e: StepEntity,
  familia: Familia,
  typeId: string | null,
  result: ResultadoReconhecimento,
  lim: Limites3D | null,
  paredes: readonly Wall[],
  props: IfcProperty[],
): Component {
  garantirFamiliaNoProjeto(ctx, familia);
  const mat = placementDoProduto(ctx.f, e);
  const alvo = lim?.centro ?? mat.o;
  const nivel = levelAt(ctx, lim ? lim.min.z : mat.o.z);
  let valores = valoresLimpos(familia, typeId, result.valores);
  const temHInst = familia.parametros.some((p) => p.id === 'hInst');
  const baseLimites = limitesLocais(ctx.p, familia, typeId, temHInst ? { ...valores, hInst: 0 } : valores);

  let x: number;
  let y: number;
  let z: number;
  let rotation: number;
  let hospedeiro: Component['hospedeiro'];

  const hospedado = aplicarHospedeiro(ctx, paredes, nivel.id, nivel.elevation, familia, typeId, valores, alvo);
  if (hospedado) {
    x = hospedado.x;
    y = hospedado.y;
    z = hospedado.z;
    rotation = hospedado.rotation;
    valores = hospedado.valores;
    hospedeiro = hospedado.hospedeiro;
  } else {
    rotation = Math.atan2(mat.x.y, mat.x.x);
    if (!Number.isFinite(rotation)) rotation = 0;
    if (temHInst) {
      const bruto = Math.round((alvo.z - nivel.elevation - baseLimites.centro.z) * 1000);
      valores.hInst = Math.max(0, bruto);
      z = 0;
    } else {
      z = alvo.z - nivel.elevation - baseLimites.centro.z;
    }
    const atuais = temHInst ? limitesLocais(ctx.p, familia, typeId, valores) : baseLimites;
    const centroGirado = rotacionar2D({ x: atuais.centro.x, y: atuais.centro.y }, rotation);
    x = alvo.x - centroGirado.x;
    y = alvo.y - centroGirado.y;
  }

  const id = idUnico(ctx, `el_${guid(ctx.f, e)}`);
  const comp: Component = {
    id,
    kind: 'component',
    familyId: familia.id,
    typeId,
    levelId: nivel.id,
    order: ctx.order++,
    x,
    y,
    z,
    rotation,
    mirrored: false,
    ...(Object.keys(valores).length > 0 ? { values: valores } : {}),
    mark: ctx.f.text(e, 7).trim(),
    ...(familia.caixaEmbutida !== undefined ? { caixaEmbutida: true } : {}),
    ...(hospedeiro ? { hospedeiro } : {}),
    ...propsIfc(ctx, e, props),
  };
  return comp;
}

export function criarComponenteSegmento(
  ctx: Ctx,
  e: StepEntity,
  familia: Familia,
  typeId: string | null,
  result: ResultadoReconhecimento,
  seg: SegmentoReta,
  props: IfcProperty[],
): Component {
  garantirFamiliaNoProjeto(ctx, familia);
  const a = seg.a;
  const b = seg.b;
  const d = sub3(b, a);
  const L = len3(d);
  const u = mul3(d, 1 / Math.max(1e-12, L));
  const vertical = Math.hypot(u.x, u.y) < 1e-9;
  const inc = Math.max(0, Math.min(Math.PI, Math.acos(Math.max(-1, Math.min(1, u.z)))));
  const rotation = vertical ? 0 : Math.atan2(u.y, u.x);
  const nivel = levelAt(ctx, Math.min(a.z, b.z));
  const valores = valoresLimpos(familia, typeId, result.valores);
  valores.L = Math.round(seg.comprimento * 1000 * 10) / 10;
  if (typeof valores.DN !== 'number') {
    const tipo = familia.tipos.find((t) => t.id === typeId);
    if (typeof tipo?.valores.DN === 'number') valores.DN = tipo.valores.DN;
  }
  // Conduítes, calhas e leitos são centrados em X/Y no eixo local (z = 0 é a ponta A): não há deslocamento a compensar.
  const off = pt3(0, 0, 0);
  const m = matrizDoComponente({ x: 0, y: 0, z: 0, rotation, inclinacao: [inc, 0], mirrored: false });
  const w = pt3(
    m[0]! * off.x + m[4]! * off.y + m[8]! * off.z,
    m[1]! * off.x + m[5]! * off.y + m[9]! * off.z,
    m[2]! * off.x + m[6]! * off.y + m[10]! * off.z,
  );
  const id = idUnico(ctx, `el_${guid(ctx.f, e)}`);
  return {
    id,
    kind: 'component',
    familyId: familia.id,
    typeId,
    levelId: nivel.id,
    order: ctx.order++,
    x: a.x - w.x,
    y: a.y - w.y,
    z: a.z - nivel.elevation - w.z,
    rotation,
    mirrored: false,
    inclinacao: [inc, 0],
    values: valores,
    mark: ctx.f.text(e, 7).trim(),
    ...propsIfc(ctx, e, props),
  };
}

function ajustarCentroDaLuz(ctx: Ctx, comp: Component, alvo: Pt3): void {
  const familia = ctx.p.componentFamilies?.[comp.familyId] ?? familiaDaBiblioteca(comp.familyId);
  if (!familia) return;
  const local = limitesLocais(ctx.p, familia, comp.typeId, undefined);
  const c = rotacionar2D({ x: local.centro.x, y: local.centro.y }, comp.rotation);
  const elev = ctx.levels.find((l) => l.id === comp.levelId)?.elevation ?? 0;
  const centro = pt3(comp.x + c.x, comp.y + c.y, elev + comp.z + local.centro.z);
  const dx = alvo.x - centro.x;
  const dy = alvo.y - centro.y;
  const dz = alvo.z - centro.z;
  if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) <= 1e-7) return;
  comp.x += dx;
  comp.y += dy;
  comp.z += dz;
}

export function criarComponenteLuz(
  ctx: Ctx,
  e: StepEntity,
  result: ResultadoReconhecimento,
  escolha: EscolhaReconhecimento | undefined,
  lim: Limites3D | null,
  props: IfcProperty[],
): Component {
  const propsMapa = new Map<string, string | number | boolean>();
  for (const p of props) propsMapa.set(p.name, p.value);
  let familia: Familia | undefined;
  let typeId: string | null = result.typeId;
  if (escolha && escolha !== 'generico') {
    familia = ctx.p.componentFamilies?.[escolha.familyId] ?? familiaDaBiblioteca(escolha.familyId);
    typeId = escolha.typeId ?? familia?.tipoPadrao ?? null;
  } else if (result.familyId) {
    familia = ctx.p.componentFamilies?.[result.familyId] ?? familiaDaBiblioteca(result.familyId);
    typeId = result.typeId;
  }
  const comp = familia ? componenteDeLuz(ctx, e, { familia, typeId }, propsMapa) : componenteDeLuz(ctx, e, undefined, propsMapa);
  if (result.familyId && result.familyId !== comp.familyId) {
    // Escolha explícita ou regra mais específica: o componente tem de sair com a família decidida.
    if (escolha && escolha !== 'generico') {
      const fam = ctx.p.componentFamilies?.[escolha.familyId] ?? familiaDaBiblioteca(escolha.familyId);
      if (fam) {
        garantirFamiliaNoProjeto(ctx, fam);
        comp.familyId = fam.id;
        comp.typeId = escolha.typeId && fam.tipos.some((t) => t.id === escolha.typeId) ? escolha.typeId : (fam.tipoPadrao ?? fam.tipos[0]?.id ?? null);
      }
    }
  }
  if (lim) ajustarCentroDaLuz(ctx, comp, lim.centro);
  return { ...comp, ...propsIfc(ctx, e, props) };
}
