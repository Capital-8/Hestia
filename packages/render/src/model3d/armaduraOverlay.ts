/* eslint-disable max-lines -- camada nativa de armaduras: coleta no projeto, conversão barra→segmentos e desenho 3D no mesmo módulo. */
import * as THREE from 'three';
import {
  gerarArmaduraEstrutural,
  type ArmaduraBarra,
  type ArmaduraPapel,
  type Project,
} from '@hestia/model';

/**
 * Visualização nativa das armaduras paramétricas (`gerarArmaduraEstrutural`) no viewport 3D.
 *
 * A camada fica num `THREE.Group` próprio, irmão do grupo do modelo e da camada de plugins, marcada com
 * `userData.semPick = true` (e `userData.armaduraOverlay = true`): não entra no modelo, no picking, no enquadramento,
 * no `bounds()` nem no `exportarVetores()`. As barras são convertidas em segmentos e agrupadas por papel (uma
 * `LineSegments` por papel presente) para poucos draw calls. Como as barras ficam embutidas no concreto, o material
 * usa `depthTest: false` (aparecem por cima do modelo em modo sobreposição; no modo isolar o modelo é ocultado só
 * durante o render).
 */

/** Ordem de desenho: depois do modelo, dos realces e do datum (24/25). */
export const ORDEM_ARMADURAS = 26;
/** Teto de barras coletadas no projeto inteiro (proteção contra modelos enormes). */
export const MAX_BARRAS_ARMADURA = 20_000;
/** Teto de segmentos convertidos (cada barra pode ter vários segmentos). */
export const MAX_SEGMENTOS_ARMADURA = 200_000;

export type ModoArmaduras = 'off' | 'sobrepor' | 'isolar';

/** Papéis na ordem estável de legenda e de criação das camadas. */
export const PAPEIS_ARMADURA: readonly ArmaduraPapel[] = [
  'longitudinal',
  'estribo',
  'malha',
  'conector',
  'borda',
  'arranque',
  'abertura',
  'pele',
];

/** Cor de cada papel (hex válido para `THREE.Color` e para a legenda HTML). */
export const CORES_PAPEL_ARMADURA: Record<ArmaduraPapel, string> = {
  longitudinal: '#e11d48',
  estribo: '#f59e0b',
  malha: '#10b981',
  conector: '#8b5cf6',
  borda: '#3b82f6',
  arranque: '#06b6d4',
  abertura: '#ec4899',
  pele: '#a3e635',
};

const COR_FALLBACK = '#94a3b8';

export function corDoPapelArmadura(papel: ArmaduraPapel): string {
  return CORES_PAPEL_ARMADURA[papel] ?? COR_FALLBACK;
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

export interface DadosArmadurasProjeto {
  barras: ArmaduraBarra[];
  totalBarras: number;
  totalPesoKg: number;
  porPapel: Partial<Record<ArmaduraPapel, ResumoPapelArmadura>>;
  porBitola: Record<string, ResumoBitolaArmadura>;
  truncado: boolean;
}

const zeroDados = (): DadosArmadurasProjeto => ({
  barras: [],
  totalBarras: 0,
  totalPesoKg: 0,
  porPapel: {},
  porBitola: {},
  truncado: false,
});

function tipoDoElemento(project: Project, element: { kind: string; typeId: string }): { estrutural?: boolean; armadura?: unknown } | undefined {
  switch (element.kind) {
    case 'column':
      return project.columnTypes?.[element.typeId];
    case 'beam':
      return project.beamTypes?.[element.typeId];
    case 'footing':
      return project.footingTypes?.[element.typeId];
    case 'wall':
      return project.wallTypes[element.typeId];
    case 'slab':
      return project.slabTypes[element.typeId];
    case 'floor':
      return project.floorTypes[element.typeId];
    default:
      return undefined;
  }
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
  const elementos = Object.values(project.elements).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const element of elementos) {
    if (dados.truncado) break;
    if (
      element.kind !== 'column' &&
      element.kind !== 'beam' &&
      element.kind !== 'footing' &&
      element.kind !== 'wall' &&
      element.kind !== 'slab' &&
      element.kind !== 'floor'
    ) {
      continue;
    }
    const tipo = tipoDoElemento(project, element);
    if (!tipo || !Array.isArray(tipo.armadura) || tipo.armadura.length === 0) continue;
    if ((element.kind === 'wall' || element.kind === 'slab' || element.kind === 'floor') && tipo.estrutural !== true) continue;
    const gerado = gerarArmaduraEstrutural(project, element);
    for (const barra of gerado.barras) {
      if (dados.barras.length >= maxBarras) {
        dados.truncado = true;
        break;
      }
      dados.barras.push(barra);
      dados.totalBarras += 1;
      const peso = Number.isFinite(barra.pesoKg) ? barra.pesoKg : 0;
      const metros = Number.isFinite(barra.comprimentoM) ? barra.comprimentoM : 0;
      dados.totalPesoKg += peso;
      const papel = dados.porPapel[barra.papel] ?? (dados.porPapel[barra.papel] = { barras: 0, metros: 0, pesoKg: 0 });
      papel.barras += 1;
      papel.metros += metros;
      papel.pesoKg += peso;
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
  cor: string;
  /** Pares [a, b] achatados (x,y,z por ponto), prontos para `Float32BufferAttribute`. */
  posicoes: number[];
  segmentos: number;
}

export interface SegmentosArmadura {
  grupos: GrupoSegmentosArmadura[];
  totalSegmentos: number;
  truncado: boolean;
}

const pontoFinito = (p: readonly number[] | undefined): p is [number, number, number] =>
  Array.isArray(p) && p.length >= 3 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);

/**
 * Converte as polilinhas das barras em segmentos agrupados por papel/cor. Limita o total de segmentos (proteção de
 * memória/tempo) e marca `truncado` quando corta. Nunca lança: entradas inválidas são ignoradas.
 */
export function converterBarrasEmSegmentos(
  barras: readonly ArmaduraBarra[],
  maxSegmentos: number = MAX_SEGMENTOS_ARMADURA,
): SegmentosArmadura {
  const limite =
    typeof maxSegmentos === 'number' && Number.isFinite(maxSegmentos) && maxSegmentos >= 0
      ? Math.floor(maxSegmentos)
      : MAX_SEGMENTOS_ARMADURA;
  const porPapel = new Map<ArmaduraPapel, GrupoSegmentosArmadura>();
  let totalSegmentos = 0;
  let truncado = false;
  if (!Array.isArray(barras)) return { grupos: [], totalSegmentos: 0, truncado: false };
  loop: for (const barra of barras) {
    if (!barra || typeof barra !== 'object' || !Array.isArray(barra.pontos) || barra.pontos.length < 2) continue;
    const papel = barra.papel;
    if (!PAPEIS_ARMADURA.includes(papel)) continue;
    let grupo = porPapel.get(papel);
    if (!grupo) {
      grupo = { papel, cor: corDoPapelArmadura(papel), posicoes: [], segmentos: 0 };
      porPapel.set(papel, grupo);
    }
    for (let i = 1; i < barra.pontos.length; i++) {
      if (totalSegmentos >= limite) {
        truncado = true;
        break loop;
      }
      const a = barra.pontos[i - 1];
      const b = barra.pontos[i];
      if (!pontoFinito(a) || !pontoFinito(b)) continue;
      grupo.posicoes.push(a[0], a[1], a[2], b[0], b[1], b[2]);
      grupo.segmentos += 1;
      totalSegmentos += 1;
    }
  }
  const grupos = PAPEIS_ARMADURA.map((p) => porPapel.get(p)).filter((g): g is GrupoSegmentosArmadura => !!g && g.segmentos > 0);
  return { grupos, totalSegmentos, truncado };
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

/** Camada 3D nativa das armaduras (fora do modelo, do picking e do enquadramento). */
export class CamadaArmaduras {
  readonly grupo = new THREE.Group();
  quantidadeObjetos = 0;
  totalBarras = 0;
  totalSegmentos = 0;
  truncado = false;
  papeisPresentes: ArmaduraPapel[] = [];

  constructor() {
    this.grupo.name = 'armaduras';
    this.grupo.userData = { armaduraOverlay: true, semPick: true };
  }

  /** Refaz a camada a partir dos dados coletados; `null` ou vazio limpa. */
  atualizar(dados: DadosArmadurasProjeto | null | undefined): void {
    this.limpar();
    if (!dados || dados.barras.length === 0) return;
    const convertido = converterBarrasEmSegmentos(dados.barras);
    for (const g of convertido.grupos) {
      if (g.posicoes.length === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(g.posicoes, 3));
      const mat = new THREE.LineBasicMaterial({
        color: new THREE.Color(g.cor),
        linewidth: 2,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
      const linhas = new THREE.LineSegments(geo, mat);
      linhas.renderOrder = ORDEM_ARMADURAS;
      linhas.matrixAutoUpdate = false;
      linhas.frustumCulled = false;
      linhas.userData = { armaduraOverlay: true, semPick: true, armaduraPapel: g.papel };
      this.grupo.add(linhas);
    }
    this.quantidadeObjetos = this.grupo.children.length;
    this.totalBarras = dados.totalBarras || dados.barras.length;
    this.totalSegmentos = convertido.totalSegmentos;
    this.truncado = dados.truncado || convertido.truncado;
    this.papeisPresentes = convertido.grupos.map((g) => g.papel);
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
    this.truncado = false;
    this.papeisPresentes = [];
  }

  /** Libera tudo e tira o grupo da cena (fim do `ModelScene`). */
  dispose(): void {
    this.limpar();
    this.grupo.removeFromParent();
  }
}
