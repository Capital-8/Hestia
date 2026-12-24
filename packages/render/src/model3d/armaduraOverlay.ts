/* eslint-disable max-lines -- camada nativa de armaduras: coleta no projeto, conversão barra→segmentos e desenho 3D sólido no mesmo módulo. */
import * as THREE from 'three';
import {
  armaduraEfetiva,
  findPileType,
  lajeTemArmaduraApoio,
  pileTypeMap,
  type ArmaduraBarra,
  type ArmaduraDef,
  type ArmaduraElemento,
  type ArmaduraPapel,
  type ArmaduraTipo,
  type FootingType,
  type Project,
} from '@hestia/model';
import { projetoComRampas } from '@hestia/model';
import { gerarArmaduraComCache } from '../armaduras/cache.ts';
import {
  CATEGORIAS_COR_ARMADURA,
  COR_LONGITUDINAL_PILAR,
  CORES_PAPEL_ARMADURA,
  PAPEIS_ARMADURA,
  categoriaCorArmadura,
  corDaBarraArmadura,
  corDaCategoriaArmadura,
  corDoPapelArmadura,
  elementoKindDaCategoriaCor,
  papelDaCategoriaCor,
  type CategoriaCorArmadura,
  type MapaCoresPapelArmadura,
  type TipoElementoArmadura,
} from '../armaduras/paleta.ts';

// Reexporta a paleta/categorias compartilhadas (mesmos nomes públicos do overlay 3D).
export {
  CATEGORIAS_COR_ARMADURA,
  COR_LONGITUDINAL_PILAR,
  CORES_PAPEL_ARMADURA,
  PAPEIS_ARMADURA,
  categoriaCorArmadura,
  corDaBarraArmadura,
  corDaCategoriaArmadura,
  corDoPapelArmadura,
  elementoKindDaCategoriaCor,
  papelDaCategoriaCor,
  type CategoriaCorArmadura,
  type MapaCoresPapelArmadura,
};

/**
 * Visualização nativa das armaduras paramétricas (`gerarArmaduraEstrutural`) no viewport 3D.
 *
 * A camada fica num `THREE.Group` próprio, irmão do grupo do modelo e da camada de plugins, marcada com
 * `userData.semPick = true` (e `userData.armaduraOverlay = true`): não entra no modelo, no picking, no enquadramento,
 * no `bounds()` nem no `exportarVetores()`. As polilinhas das barras (já densificadas com dobras/ganchos pelo modelo)
 * viram **tubos sólidos contínuos** (uma `BufferGeometry` por papel, varrida ao longo do eixo com seção circular de
 * raio real `bitolaMm / 2000` m, tampas planas nas pontas e sem esferas nos vértices). O tubo contínuo elimina as
 * "bolinhas" nas curvas e dá aspecto de vergalhão dobrado; o material é `MeshStandardMaterial` iluminado, opaco, cor
 * por papel. A profundidade é sempre testada/escrita (`depthTest: true`, `depthWrite: true`) para as barras se
 * ocultarem corretamente entre si (estribo atrás do longitudinal não aparece através dele).
 *
 * Modos:
 * - `sobrepor`: o `ModelScene` deixa o preenchimento do modelo translúcido (mantendo o estilo/arestas padrão) e as
 *   barras são desenhadas com profundidade normal; o concreto translúcido dá o efeito raio-X sem perder a oclusão
 *   entre barras;
 * - `isolar`: o modelo é ocultado durante o quadro e as barras ficam com oclusão sólida normal.
 */

/** Opacidade dos preenchimentos do modelo no modo `sobrepor` (mantém estilo/arestas e deixa ver as barras dentro). */
export const OPACIDADE_MODELO_ARMADURAS = 0.14;

/** Ordem de desenho: depois do modelo, dos realces e do datum (24/25). */
export const ORDEM_ARMADURAS = 26;
/** Teto de barras coletadas no projeto inteiro (proteção contra modelos enormes). */
export const MAX_BARRAS_ARMADURA = 20_000;
/** Teto de segmentos convertidos (cada barra pode ter vários segmentos). */
export const MAX_SEGMENTOS_ARMADURA = 200_000;
/** Teto de segmentos sólidos instanciados na camada 3D (cilindros; os testes podem baixar por opção). */
export const MAX_SEGMENTOS_SOLIDOS = 50_000;
/** Teto de esferas de junta (um vértice por ponto de barra; proteção extra de memória/tempo). */
export const MAX_JUNTAS_ARMADURA = 70_000;
/** Lados radiais do cilindro da barra (6–8 deixa o tubo redondo o bastante e barato em GPU). */
export const SEGMENTOS_RADIAIS_CILINDRO = 8;
/** Segmentos radiais/altura da esfera de junta (fecha dobras/ganchos e pontas com pouco custo). */
export const SEGMENTOS_RADIAIS_JUNTA = 6;
export const ALTURA_SEGMENTOS_JUNTA = 4;
/** Bitola de fallback (mm) apenas para dados inválidos/ausentes; bitolas válidas usam o valor real. */
export const BITOLA_FALLBACK_ARMADURA_MM = 10;

export type ModoArmaduras = 'off' | 'sobrepor' | 'isolar';

/** Raio real do vergalhão em metros: `bitolaMm / 2000` (diâmetro em mm → raio em m). */
export function raioArmaduraM(bitolaMm: number): number {
  const bitola =
    typeof bitolaMm === 'number' && Number.isFinite(bitolaMm) && bitolaMm > 0 ? bitolaMm : BITOLA_FALLBACK_ARMADURA_MM;
  return bitola / 2000;
}

export interface ResumoPapelArmadura {
  barras: number;
  metros: number;
  pesoKg: number;
}

export interface ResumoBitolaArmadura {
  barras: number;
  metros: number;
  pesoKg: number;
}

/** Barra coletada com o tipo do elemento dono (aditivo: barras manuais podem omitir `elementoKind`). */
export type BarraArmaduraComElemento = ArmaduraBarra & { elementoKind?: TipoElementoArmadura };

/** Resumo de um grupo de cor (papel + categoria de elemento, ex.: longitudinal de pilar azul vs viga vermelha). */
export interface ResumoGrupoCorArmadura {
  categoria: CategoriaCorArmadura;
  papel: ArmaduraPapel;
  /** Cor hex da categoria (pilar azul `#2563eb`, viga/outros vermelho `#e11d48`). */
  cor: string;
  barras: number;
  metros: number;
  pesoKg: number;
}

export interface DadosArmadurasProjeto {
  barras: BarraArmaduraComElemento[];
  totalBarras: number;
  totalPesoKg: number;
  porPapel: Partial<Record<ArmaduraPapel, ResumoPapelArmadura>>;
  porBitola: Record<string, ResumoBitolaArmadura>;
  /** Resumo por categoria de cor, para a legenda distinguir longitudinal de pilar (azul) e de viga (vermelho). */
  porGrupoCor?: Partial<Record<CategoriaCorArmadura, ResumoGrupoCorArmadura>>;
  truncado: boolean;
}

const zeroDados = (): DadosArmadurasProjeto => ({
  barras: [],
  totalBarras: 0,
  totalPesoKg: 0,
  porPapel: {},
  porBitola: {},
  porGrupoCor: {},
  truncado: false,
});

function tipoDoElemento(project: Project, element: { kind: string; typeId: string }): { estrutural?: boolean; armadura?: ArmaduraDef[]; shape?: string; piles?: Array<{ pileTypeId: string }> } | undefined {
  switch (element.kind) {
    case 'column':
      return project.columnTypes?.[element.typeId];
    case 'beam':
      return project.beamTypes?.[element.typeId];
    case 'footing':
      return project.footingTypes?.[element.typeId];
    case 'pile':
      return pileTypeMap(project)[element.typeId];
    case 'wall':
      return project.wallTypes[element.typeId];
    case 'slab':
      return project.slabTypes[element.typeId];
    case 'floor':
      return project.floorTypes[element.typeId];
    case 'stair':
      return project.stairTypes?.[element.typeId];
    default:
      return undefined;
  }
}

function tipoTemArmadura(project: Project, element: { kind: string; armadura?: ArmaduraDef[]; recobrimentoMm?: number }, tipo: { estrutural?: boolean; armadura?: ArmaduraDef[]; shape?: string; piles?: Array<{ pileTypeId: string }> }): boolean {
  const regras = armaduraEfetiva(element as unknown as ArmaduraElemento, tipo as ArmaduraTipo);
  if (Array.isArray(regras) && regras.length > 0) return true;
  if (element.kind === 'slab' && lajeTemArmaduraApoio(element)) return true;
  if (element.kind !== 'footing') return false;
  const ft = tipo as Partial<FootingType>;
  if (ft.shape !== 'blocoEstaca') return false;
  return (ft.piles ?? []).some((pl) => (findPileType(project, pl.pileTypeId).armadura?.length ?? 0) > 0);
}

/**
 * Coleta as barras de todos os elementos estruturais do projeto (pilar, viga, sapata, parede/piso/laje estruturais com
 * armadura no tipo). Ordenado por id para ser determinístico; respeita `maxBarras` e marca `truncado`.
 */
export function coletarArmadurasDoProjeto(project: Project, opts: { maxBarras?: number } = {}): DadosArmadurasProjeto {
  const maxBarras =
    typeof opts.maxBarras === 'number' && Number.isFinite(opts.maxBarras) && opts.maxBarras >= 0
      ? Math.floor(opts.maxBarras)
      : MAX_BARRAS_ARMADURA;
  const dados = zeroDados();
  project = projetoComRampas(project);
  const elementos = Object.values(project.elements).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const element of elementos) {
    if (dados.truncado) break;
    if (
      element.kind !== 'column' &&
      element.kind !== 'beam' &&
      element.kind !== 'footing' &&
      element.kind !== 'pile' &&
      element.kind !== 'wall' &&
      element.kind !== 'slab' &&
      element.kind !== 'floor' &&
      element.kind !== 'stair'
    ) {
      continue;
    }
    const tipo = tipoDoElemento(project, element);
    // A escada sem regras no tipo usa a malha padrão do gerador (a mesma da prancha).
    if (!tipo || (element.kind !== 'stair' && !tipoTemArmadura(project, element, tipo))) continue;
    if ((element.kind === 'wall' || element.kind === 'slab' || element.kind === 'floor') && tipo.estrutural !== true) continue;
    const gerado = gerarArmaduraComCache(project, element, tipo as ArmaduraTipo);
    const elementoKind = element.kind as TipoElementoArmadura;
    for (const barra of gerado.barras) {
      if (dados.barras.length >= maxBarras) {
        dados.truncado = true;
        break;
      }
      // Copia a barra com o tipo do elemento dono (não altera as barras do gerador/modelo).
      dados.barras.push({ ...barra, elementoKind });
      dados.totalBarras += 1;
      const peso = Number.isFinite(barra.pesoKg) ? barra.pesoKg : 0;
      const metros = Number.isFinite(barra.comprimentoM) ? barra.comprimentoM : 0;
      dados.totalPesoKg += peso;
      const papel = dados.porPapel[barra.papel] ?? (dados.porPapel[barra.papel] = { barras: 0, metros: 0, pesoKg: 0 });
      papel.barras += 1;
      papel.metros += metros;
      papel.pesoKg += peso;
      const categoria = categoriaCorArmadura(barra.papel, elementoKind);
      const porGrupoCor = (dados.porGrupoCor ??= {});
      const grupo =
        porGrupoCor[categoria] ??
        (porGrupoCor[categoria] = {
          categoria,
          papel: barra.papel,
          cor: corDaCategoriaArmadura(categoria),
          barras: 0,
          metros: 0,
          pesoKg: 0,
        });
      grupo.barras += 1;
      grupo.metros += metros;
      grupo.pesoKg += peso;
      const kb = String(barra.bitolaMm);
      const bitola = dados.porBitola[kb] ?? (dados.porBitola[kb] = { barras: 0, metros: 0, pesoKg: 0 });
      bitola.barras += 1;
      bitola.metros += metros;
      bitola.pesoKg += peso;
    }
  }
  return dados;
}

export interface GrupoSegmentosArmadura {
  papel: ArmaduraPapel;
  /** Categoria de cor (longitudinal de pilar/viga separados; demais = papel). */
  categoria: CategoriaCorArmadura;
  cor: string;
  /** Pares [a, b] achatados (x,y,z por ponto), prontos para `Float32BufferAttribute`/instâncias. */
  posicoes: number[];
  /** Bitola (mm) de cada segmento, paralela a `posicoes` (um valor por segmento). */
  bitolas: number[];
  /** Vértices (x,y,z por ponto) para as esferas de junta/fechamento das barras deste papel. */
  juntas: number[];
  /** Bitola (mm) de cada junta, paralela a `juntas` (um valor por vértice). */
  bitolasJuntas: number[];
  segmentos: number;
}

export interface SegmentosArmadura {
  grupos: GrupoSegmentosArmadura[];
  totalSegmentos: number;
  totalJuntas: number;
  truncado: boolean;
}

const pontoFinito = (p: readonly number[] | undefined): p is [number, number, number] =>
  Array.isArray(p) && p.length >= 3 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);

const bitolaValida = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;

/**
 * Converte as polilinhas das barras em segmentos (com bitola por segmento) e vértices de junta, agrupados por
 * papel/categoria de cor (longitudinal de pilar azul vs viga vermelha; barras sem tipo mantêm o vermelho padrão).
 * Limita o total de segmentos e de juntas (proteção de memória/tempo) e marca `truncado` quando corta.
 * Nunca lança: entradas inválidas são ignoradas.
 */
export function converterBarrasEmSegmentos(
  barras: readonly BarraArmaduraComElemento[],
  maxSegmentos: number = MAX_SEGMENTOS_ARMADURA,
  maxJuntas?: number,
): SegmentosArmadura {
  const limite =
    typeof maxSegmentos === 'number' && Number.isFinite(maxSegmentos) && maxSegmentos >= 0
      ? Math.floor(maxSegmentos)
      : MAX_SEGMENTOS_ARMADURA;
  const limiteJuntas =
    typeof maxJuntas === 'number' && Number.isFinite(maxJuntas) && maxJuntas >= 0
      ? Math.floor(maxJuntas)
      : limite;
  const porCategoria = new Map<CategoriaCorArmadura, GrupoSegmentosArmadura>();
  let totalSegmentos = 0;
  let totalJuntas = 0;
  let truncado = false;
  if (!Array.isArray(barras)) return { grupos: [], totalSegmentos: 0, totalJuntas: 0, truncado: false };
  loop: for (const barra of barras) {
    if (!barra || typeof barra !== 'object' || !Array.isArray(barra.pontos) || barra.pontos.length < 2) continue;
    const papel = barra.papel;
    if (!PAPEIS_ARMADURA.includes(papel)) continue;
    const categoria = categoriaCorArmadura(papel, barra.elementoKind);
    let grupo = porCategoria.get(categoria);
    if (!grupo) {
      grupo = {
        papel,
        categoria,
        cor: corDaCategoriaArmadura(categoria),
        posicoes: [],
        bitolas: [],
        juntas: [],
        bitolasJuntas: [],
        segmentos: 0,
      };
      porCategoria.set(categoria, grupo);
    }
    const bitola = bitolaValida(barra.bitolaMm);
    // Evita esfera duplicada no mesmo vértice compartilhado por segmentos consecutivos da mesma barra.
    let ultimaJunta: [number, number, number] | null = null;
    const adicionarJunta = (p: [number, number, number]): void => {
      if (ultimaJunta && ultimaJunta[0] === p[0] && ultimaJunta[1] === p[1] && ultimaJunta[2] === p[2]) return;
      ultimaJunta = p;
      if (totalJuntas >= limiteJuntas) {
        truncado = true;
        return;
      }
      grupo.juntas.push(p[0], p[1], p[2]);
      grupo.bitolasJuntas.push(bitola);
      totalJuntas += 1;
    };
    for (let i = 1; i < barra.pontos.length; i++) {
      if (totalSegmentos >= limite) {
        truncado = true;
        break loop;
      }
      const a = barra.pontos[i - 1];
      const b = barra.pontos[i];
      if (!pontoFinito(a) || !pontoFinito(b)) continue;
      grupo.posicoes.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      grupo.bitolas.push(bitola);
      grupo.segmentos += 1;
      totalSegmentos += 1;
      adicionarJunta(a);
      adicionarJunta(b);
    }
  }
  const grupos = CATEGORIAS_COR_ARMADURA.map((c) => porCategoria.get(c)).filter(
    (g): g is GrupoSegmentosArmadura => !!g && g.segmentos > 0,
  );
  return { grupos, totalSegmentos, totalJuntas, truncado };
}

function disposarObjeto(o: THREE.Object3D): void {
  o.traverse((x) => {
    const geo = (x as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    geo?.dispose();
    const mat = (x as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) for (const m of mat) m?.dispose();
    else mat?.dispose();
  });
}

export interface OpcoesAtualizarArmaduras {
  /** Modo global (`sobrepor` ou `isolar`; `off` limpa). */
  modo?: ModoArmaduras;
  /** Override de teto de segmentos sólidos (testes/diagnóstico). */
  maxSegmentos?: number;
  /** Mantido por compatibilidade (a geometria agora é um tubo contínuo, sem esferas de junta). */
  maxJuntas?: number;
}

function inteiroNaoNegativo(v: unknown, padrao: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : padrao;
}

type P3T = [number, number, number];

const sub3 = (a: P3T, b: P3T): P3T => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a: P3T, b: P3T): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a: P3T, b: P3T): P3T => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm3 = (a: P3T): number => Math.hypot(a[0], a[1], a[2]);

function normalInicial3(t: P3T): P3T {
  const ax = Math.abs(t[0]);
  const ay = Math.abs(t[1]);
  const az = Math.abs(t[2]);
  const u: P3T = ax <= ay && ax <= az ? [1, 0, 0] : ay <= az ? [0, 1, 0] : [0, 0, 1];
  const d = dot3(u, t);
  const n: P3T = [u[0] - t[0] * d, u[1] - t[1] * d, u[2] - t[2] * d];
  const l = norm3(n);
  return l > 1e-9 ? [n[0] / l, n[1] / l, n[2] / l] : [1, 0, 0];
}

interface GrupoTuboBuilder {
  papel: ArmaduraPapel;
  categoria: CategoriaCorArmadura;
  cor: string;
  posicoes: number[];
  normais: number[];
  indices: number[];
  segmentos: number;
  barras: number;
}

const novoGrupoTubo = (papel: ArmaduraPapel, categoria: CategoriaCorArmadura): GrupoTuboBuilder => ({
  papel,
  categoria,
  cor: corDaCategoriaArmadura(categoria),
  posicoes: [],
  normais: [],
  indices: [],
  segmentos: 0,
  barras: 0,
});

/** Remove pontos repetidos e vértices colineares intermediários (mantém as curvas densificadas). */
function simplificarCaminho(pontos: readonly P3T[]): P3T[] {
  const out: P3T[] = [];
  for (const p of pontos) {
    const last = out[out.length - 1];
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) <= 1e-9) continue;
    if (out.length >= 2) {
      const a = out[out.length - 2]!;
      const b = out[out.length - 1]!;
      const ab = sub3(b, a);
      const bc = sub3(p, b);
      const lab = norm3(ab);
      const lbc = norm3(bc);
      if (lab > 1e-12 && lbc > 1e-12) {
        const cosseno = dot3(ab, bc) / (lab * lbc);
        if (cosseno > 1 - 1e-12) {
          out[out.length - 1] = p;
          continue;
        }
      }
    }
    out.push(p);
  }
  return out;
}

/**
 * Anexa à geometria acumulada do grupo um tubo contínuo ao longo de `caminho` (polilinha já validada), com seção
 * circular de raio `raio` e `radial` lados, normais radiais suaves, transporte paralelo do quadro nos vértices e
 * tampas planas nas extremidades. Os vértices das dobras são compartilhados por anéis consecutivos: não há esferas
 * nem "bolinhas" nas curvas.
 */
function adicionarTubo(
  grupo: GrupoTuboBuilder,
  caminho: readonly P3T[],
  raio: number,
  radial: number = SEGMENTOS_RADIAIS_CILINDRO,
): void {
  const pts = simplificarCaminho(caminho);
  const m = pts.length;
  if (m < 2) return;
  const segs: P3T[] = [];
  for (let i = 0; i < m - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const d: P3T = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = norm3(d);
    if (!(l > 1e-12)) continue;
    segs.push([d[0] / l, d[1] / l, d[2] / l]);
  }
  if (segs.length === 0) return;
  // Se algum segmento degenerou, reconstrói os pontos usados (mantém o alinhamento com `segs`).
  const tangentes: P3T[] = [];
  for (let i = 0; i < m; i++) {
    if (i === 0) tangentes.push(segs[0]!);
    else if (i === m - 1) tangentes.push(segs[segs.length - 1]!);
    else {
      const s: P3T = [segs[i - 1]![0] + segs[i]![0], segs[i - 1]![1] + segs[i]![1], segs[i - 1]![2] + segs[i]![2]];
      const l = norm3(s);
      tangentes.push(l > 1e-9 ? [s[0] / l, s[1] / l, s[2] / l] : segs[i]!);
    }
  }
  const normais: P3T[] = [];
  let nAtual = normalInicial3(tangentes[0]!);
  for (let i = 0; i < m; i++) {
    const t = tangentes[i]!;
    const d = dot3(nAtual, t);
    const n: P3T = [nAtual[0] - t[0] * d, nAtual[1] - t[1] * d, nAtual[2] - t[2] * d];
    const l = norm3(n);
    nAtual = l > 1e-9 ? [n[0] / l, n[1] / l, n[2] / l] : normalInicial3(t);
    normais.push(nAtual);
  }

  const base = grupo.posicoes.length / 3;
  const dirRadial = (i: number, k: number): P3T => {
    const t = tangentes[i]!;
    const n = normais[i]!;
    const b = cross3(t, n);
    const ang = (2 * Math.PI * k) / radial;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    return [n[0] * c + b[0] * s, n[1] * c + b[1] * s, n[2] * c + b[2] * s];
  };
  // Anéis ao longo do caminho.
  for (let i = 0; i < m; i++) {
    const p = pts[i]!;
    for (let k = 0; k < radial; k++) {
      const r = dirRadial(i, k);
      grupo.posicoes.push(p[0] + r[0] * raio, p[1] + r[1] * raio, p[2] + r[2] * raio);
      grupo.normais.push(r[0], r[1], r[2]);
    }
  }
  // Ligação entre anéis consecutivos.
  for (let i = 0; i < m - 1; i++) {
    const a0 = base + i * radial;
    const b0 = base + (i + 1) * radial;
    for (let k = 0; k < radial; k++) {
      const k1 = (k + 1) % radial;
      grupo.indices.push(a0 + k, a0 + k1, b0 + k, a0 + k1, b0 + k1, b0 + k);
    }
  }
  // Tampas planas (ventilador) com normais ±tangente, sem esferas.
  const t0 = tangentes[0]!;
  const tLast = tangentes[m - 1]!;
  const centroIni = grupo.posicoes.length / 3;
  grupo.posicoes.push(pts[0]![0], pts[0]![1], pts[0]![2]);
  grupo.normais.push(-t0[0], -t0[1], -t0[2]);
  const anelIni = grupo.posicoes.length / 3;
  for (let k = 0; k < radial; k++) {
    const r = dirRadial(0, k);
    grupo.posicoes.push(pts[0]![0] + r[0] * raio, pts[0]![1] + r[1] * raio, pts[0]![2] + r[2] * raio);
    grupo.normais.push(-t0[0], -t0[1], -t0[2]);
  }
  for (let k = 0; k < radial; k++) {
    grupo.indices.push(centroIni, anelIni + ((k + 1) % radial), anelIni + k);
  }
  const ultimo = m - 1;
  const centroFim = grupo.posicoes.length / 3;
  grupo.posicoes.push(pts[ultimo]![0], pts[ultimo]![1], pts[ultimo]![2]);
  grupo.normais.push(tLast[0], tLast[1], tLast[2]);
  const anelFim = grupo.posicoes.length / 3;
  for (let k = 0; k < radial; k++) {
    const r = dirRadial(ultimo, k);
    grupo.posicoes.push(pts[ultimo]![0] + r[0] * raio, pts[ultimo]![1] + r[1] * raio, pts[ultimo]![2] + r[2] * raio);
    grupo.normais.push(tLast[0], tLast[1], tLast[2]);
  }
  for (let k = 0; k < radial; k++) {
    grupo.indices.push(centroFim, anelFim + k, anelFim + ((k + 1) % radial));
  }
}

interface TubosConstruidos {
  grupos: Array<{
    papel: ArmaduraPapel;
    categoria: CategoriaCorArmadura;
    cor: string;
    geometria: THREE.BufferGeometry;
    barras: number;
    segmentos: number;
  }>;
  totalSegmentos: number;
  segmentosDesenhados: number;
  truncado: boolean;
}

/**
 * Constrói os tubos contínuos por papel e categoria de cor (geometria própria por grupo: longitudinal de pilar azul
 * e de viga vermelho viram malhas/materiais distintos) a partir das polilinhas das barras.
 */
function construirTubosDasBarras(barras: readonly BarraArmaduraComElemento[], limiteSegmentos: number): TubosConstruidos {
  const porCategoria = new Map<CategoriaCorArmadura, GrupoTuboBuilder>();
  let totalSegmentos = 0;
  let segmentosDesenhados = 0;
  let truncado = false;
  if (!Array.isArray(barras)) return { grupos: [], totalSegmentos: 0, segmentosDesenhados: 0, truncado: false };
  const iniciar = (barra: BarraArmaduraComElemento): GrupoTuboBuilder | null => {
    if (!barra || typeof barra !== 'object' || !Array.isArray(barra.pontos) || barra.pontos.length < 2) return null;
    if (!PAPEIS_ARMADURA.includes(barra.papel)) return null;
    const categoria = categoriaCorArmadura(barra.papel, barra.elementoKind);
    let g = porCategoria.get(categoria);
    if (!g) {
      g = novoGrupoTubo(barra.papel, categoria);
      porCategoria.set(categoria, g);
    }
    return g;
  };
  loop: for (const barra of barras) {
    const grupo = iniciar(barra);
    if (!grupo) continue;
    const raio = raioArmaduraM(bitolaValida(barra.bitolaMm));
    const n = barra.pontos.length;
    let caminho: P3T[] = [];
    let marcouBarra = false;
    const fecharCaminho = (): void => {
      if (caminho.length >= 2) {
        adicionarTubo(grupo, caminho, raio);
        if (!marcouBarra) {
          grupo.barras += 1;
          marcouBarra = true;
        }
      }
      caminho = [];
    };
    for (let i = 1; i < n; i++) {
      if (totalSegmentos >= limiteSegmentos) {
        truncado = true;
        fecharCaminho();
        break loop;
      }
      const a = barra.pontos[i - 1];
      const b = barra.pontos[i];
      if (!pontoFinito(a) || !pontoFinito(b)) {
        fecharCaminho();
        continue;
      }
      totalSegmentos += 1;
      grupo.segmentos += 1;
      if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) <= 1e-9) continue;
      segmentosDesenhados += 1;
      const last = caminho[caminho.length - 1];
      if (!last || Math.hypot(last[0] - a[0], last[1] - a[1], last[2] - a[2]) > 1e-9) {
        fecharCaminho();
        caminho.push([a[0], a[1], a[2]]);
      }
      caminho.push([b[0], b[1], b[2]]);
    }
    fecharCaminho();
  }
  const grupos: TubosConstruidos['grupos'] = [];
  for (const categoria of CATEGORIAS_COR_ARMADURA) {
    const g = porCategoria.get(categoria);
    if (!g || g.indices.length === 0) continue;
    const geometria = new THREE.BufferGeometry();
    geometria.setAttribute('position', new THREE.Float32BufferAttribute(g.posicoes, 3));
    geometria.setAttribute('normal', new THREE.Float32BufferAttribute(g.normais, 3));
    geometria.setIndex(new THREE.BufferAttribute(new Uint32Array(g.indices), 1));
    geometria.computeBoundingSphere();
    grupos.push({
      papel: g.papel,
      categoria: g.categoria,
      cor: g.cor,
      geometria,
      barras: g.barras,
      segmentos: g.segmentos,
    });
  }
  return { grupos, totalSegmentos, segmentosDesenhados, truncado };
}

/** Camada 3D nativa das armaduras (fora do modelo, do picking e do enquadramento). */
export class CamadaArmaduras {
  readonly grupo = new THREE.Group();
  /** Número de malhas de tubos na camada (uma por papel presente). */
  quantidadeObjetos = 0;
  totalBarras = 0;
  totalSegmentos = 0;
  /** Mantido em 0: a geometria contínua não usa esferas de junta. */
  totalJuntas = 0;
  /** Segmentos não degenerados efetivamente desenhados nos tubos. */
  segmentosInstanciados = 0;
  /** Mantido em 0: não há esferas de junta. */
  juntasInstanciadas = 0;
  truncado = false;
  papeisPresentes: ArmaduraPapel[] = [];
  /** Grupos de cor presentes na camada (malhas/materiais separados por categoria, inclusive pilar × viga). */
  gruposCor: Array<{
    categoria: CategoriaCorArmadura;
    papel: ArmaduraPapel;
    cor: string;
    barras: number;
    segmentos: number;
  }> = [];
  modo: ModoArmaduras = 'off';

  constructor() {
    this.grupo.name = 'armaduras';
    this.grupo.userData = { armaduraOverlay: true, semPick: true };
  }

  /** Refaz a camada a partir dos dados coletados; `null`, `off` ou vazio limpa. */
  atualizar(dados: DadosArmadurasProjeto | null | undefined, opcoes: OpcoesAtualizarArmaduras = {}): void {
    this.limpar();
    const modo: ModoArmaduras = opcoes.modo === 'isolar' ? 'isolar' : opcoes.modo === 'off' ? 'off' : 'sobrepor';
    if (!dados || dados.barras.length === 0 || modo === 'off') return;
    const maxSegmentos = inteiroNaoNegativo(opcoes.maxSegmentos, MAX_SEGMENTOS_SOLIDOS);
    const construido = construirTubosDasBarras(dados.barras, maxSegmentos);
    for (const g of construido.grupos) {
      const c = new THREE.Color(g.cor);
      const material = new THREE.MeshStandardMaterial({
        color: c,
        emissive: c,
        emissiveIntensity: 0.08,
        roughness: 0.45,
        metalness: 0.35,
        transparent: false,
        opacity: 1,
        depthTest: true,
        depthWrite: true,
      });
      const malha = new THREE.Mesh(g.geometria, material);
      // Nomes legados preservados para categorias iguais ao papel (ex.: `armadura:longitudinal:tubos`);
      // longitudinal de pilar/viga usa a categoria (`armadura:longitudinal:column:tubos`, `...:beam:tubos`).
      malha.name = `armadura:${g.categoria}:tubos`;
      malha.renderOrder = ORDEM_ARMADURAS;
      malha.frustumCulled = false;
      malha.matrixAutoUpdate = false;
      malha.userData = {
        armaduraOverlay: true,
        semPick: true,
        armaduraPapel: g.papel,
        armaduraCategoria: g.categoria,
        armaduraCor: g.cor,
        armaduraPrimitiva: 'tubo',
      };
      this.grupo.add(malha);
    }
    this.modo = this.grupo.children.length > 0 ? modo : 'off';
    this.quantidadeObjetos = this.grupo.children.length;
    this.totalBarras = dados.totalBarras || dados.barras.length;
    this.totalSegmentos = construido.totalSegmentos;
    this.totalJuntas = 0;
    this.segmentosInstanciados = construido.segmentosDesenhados;
    this.juntasInstanciadas = 0;
    this.truncado = dados.truncado || construido.truncado;
    this.papeisPresentes = PAPEIS_ARMADURA.filter((p) => construido.grupos.some((g) => g.papel === p));
    this.gruposCor = construido.grupos.map((g) => ({
      categoria: g.categoria,
      papel: g.papel,
      cor: g.cor,
      barras: g.barras,
      segmentos: g.segmentos,
    }));
  }

  /** Remove e libera todos os objetos/geometrias/materiais (o grupo vazio continua no pai). */
  limpar(): void {
    for (const filho of [...this.grupo.children]) {
      this.grupo.remove(filho);
      disposarObjeto(filho);
    }
    this.quantidadeObjetos = 0;
    this.totalBarras = 0;
    this.totalSegmentos = 0;
    this.totalJuntas = 0;
    this.segmentosInstanciados = 0;
    this.juntasInstanciadas = 0;
    this.truncado = false;
    this.papeisPresentes = [];
    this.gruposCor = [];
    this.modo = 'off';
  }

  /** Libera tudo e tira o grupo da cena (fim do `ModelScene`). */
  dispose(): void {
    this.limpar();
    this.grupo.removeFromParent();
  }
}
