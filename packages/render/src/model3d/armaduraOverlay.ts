/* eslint-disable max-lines -- camada nativa de armaduras: coleta no projeto, conversão barra→segmentos e desenho 3D sólido no mesmo módulo. */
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
 * no `bounds()` nem no `exportarVetores()`. As polilinhas das barras (já densificadas com dobras/ganchos pelo modelo)
 * viram **cilindros sólidos** com raio real `bitolaMm / 2000` m e **esferas de junta** nos vértices, agrupados por papel
 * em `InstancedMesh` (um de cilindros e um de juntas por papel presente) para poucos draw calls.
 *
 * Material: `MeshStandardMaterial` iluminado, opaco, cor por papel, com mapinha de materiais por papel na atualização
 * (reaproveitado entre cilindros e juntas do mesmo papel). Profundidade depende do modo:
 * - `sobrepor` (raio-X): `depthTest: false` e `depthWrite: false`, `renderOrder = ORDEM_ARMADURAS` — as barras sólidas
 *   ficam visíveis por cima do concreto/modelo sem poluir o depth buffer dos passes seguintes;
 * - `isolar` (modelo oculto durante o quadro): `depthTest: true` e `depthWrite: true` — sólidos normais, com oclusão
 *   correta entre barras e sem vazar pelo fundo.
 */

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
 * papel/cor. Limita o total de segmentos e de juntas (proteção de memória/tempo) e marca `truncado` quando corta.
 * Nunca lança: entradas inválidas são ignoradas.
 */
export function converterBarrasEmSegmentos(
  barras: readonly ArmaduraBarra[],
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
  const porPapel = new Map<ArmaduraPapel, GrupoSegmentosArmadura>();
  let totalSegmentos = 0;
  let totalJuntas = 0;
  let truncado = false;
  if (!Array.isArray(barras)) return { grupos: [], totalSegmentos: 0, totalJuntas: 0, truncado: false };
  loop: for (const barra of barras) {
    if (!barra || typeof barra !== 'object' || !Array.isArray(barra.pontos) || barra.pontos.length < 2) continue;
    const papel = barra.papel;
    if (!PAPEIS_ARMADURA.includes(papel)) continue;
    let grupo = porPapel.get(papel);
    if (!grupo) {
      grupo = {
        papel,
        cor: corDoPapelArmadura(papel),
        posicoes: [],
        bitolas: [],
        juntas: [],
        bitolasJuntas: [],
        segmentos: 0,
      };
      porPapel.set(papel, grupo);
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
  const grupos = PAPEIS_ARMADURA.map((p) => porPapel.get(p)).filter((g): g is GrupoSegmentosArmadura => !!g && g.segmentos > 0);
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
  /** Modo global (`sobrepor` raio-X por padrão ou `isolar` com profundidade normal; `off` limpa). */
  modo?: ModoArmaduras;
  /** Override de teto de segmentos sólidos (testes/diagnóstico). */
  maxSegmentos?: number;
  /** Override de teto de juntas (testes/diagnóstico). */
  maxJuntas?: number;
}

function inteiroNaoNegativo(v: unknown, padrao: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : padrao;
}

/** Camada 3D nativa das armaduras (fora do modelo, do picking e do enquadramento). */
export class CamadaArmaduras {
  readonly grupo = new THREE.Group();
  /** Número de malhas instanciadas na camada (cilindros e juntas por papel). */
  quantidadeObjetos = 0;
  totalBarras = 0;
  totalSegmentos = 0;
  totalJuntas = 0;
  /** Instâncias efetivamente gravadas nos `InstancedMesh` (pode ser menor se algum segmento for degenerado). */
  segmentosInstanciados = 0;
  juntasInstanciadas = 0;
  truncado = false;
  papeisPresentes: ArmaduraPapel[] = [];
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
    const maxJuntas = inteiroNaoNegativo(opcoes.maxJuntas, MAX_JUNTAS_ARMADURA);
    const convertido = converterBarrasEmSegmentos(dados.barras, maxSegmentos, maxJuntas);
    const raioX = modo === 'sobrepor';
    const materiais = new Map<ArmaduraPapel, THREE.MeshStandardMaterial>();

    const materialDoPapel = (papel: ArmaduraPapel, cor: string): THREE.MeshStandardMaterial => {
      let mat = materiais.get(papel);
      if (mat) return mat;
      const c = new THREE.Color(cor);
      mat = new THREE.MeshStandardMaterial({
        color: c,
        emissive: c,
        emissiveIntensity: 0.08,
        roughness: 0.45,
        metalness: 0.35,
        transparent: false,
        opacity: 1,
        depthTest: !raioX,
        depthWrite: !raioX,
      });
      materiais.set(papel, mat);
      return mat;
    };

    const y = new THREE.Vector3(0, 1, 0);
    const dir = new THREE.Vector3();
    const meio = new THREE.Vector3();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const escala = new THREE.Vector3();
    const matriz = new THREE.Matrix4();
    const semRotacao = new THREE.Quaternion();

    for (const g of convertido.grupos) {
      if (g.segmentos === 0) continue;
      const mat = materialDoPapel(g.papel, g.cor);

      // Conta segmentos válidos (comprimento > 0) para dimensionar o InstancedMesh exatamente.
      let validos = 0;
      for (let s = 0; s < g.segmentos; s++) {
        const o = s * 6;
        const dx = g.posicoes[o + 3]! - g.posicoes[o]!;
        const dy = g.posicoes[o + 4]! - g.posicoes[o + 1]!;
        const dz = g.posicoes[o + 5]! - g.posicoes[o + 2]!;
        if (Math.hypot(dx, dy, dz) > 1e-9) validos += 1;
      }
      if (validos > 0) {
        const geo = new THREE.CylinderGeometry(1, 1, 1, SEGMENTOS_RADIAIS_CILINDRO, 1, false);
        const malha = new THREE.InstancedMesh(geo, mat, validos);
        malha.name = `armadura:${g.papel}:cilindros`;
        malha.renderOrder = ORDEM_ARMADURAS;
        malha.frustumCulled = false;
        malha.matrixAutoUpdate = false;
        malha.userData = {
          armaduraOverlay: true,
          semPick: true,
          armaduraPapel: g.papel,
          armaduraPrimitiva: 'cilindro',
        };
        let i = 0;
        for (let s = 0; s < g.segmentos; s++) {
          const o = s * 6;
          a.set(g.posicoes[o]!, g.posicoes[o + 1]!, g.posicoes[o + 2]!);
          b.set(g.posicoes[o + 3]!, g.posicoes[o + 4]!, g.posicoes[o + 5]!);
          dir.subVectors(b, a);
          const comprimento = dir.length();
          if (comprimento <= 1e-9) continue;
          dir.divideScalar(comprimento);
          quat.setFromUnitVectors(y, dir);
          meio.addVectors(a, b).multiplyScalar(0.5);
          const raio = raioArmaduraM(g.bitolas[s] ?? 0);
          escala.set(raio, comprimento, raio);
          matriz.compose(meio, quat, escala);
          malha.setMatrixAt(i, matriz);
          i += 1;
        }
        malha.count = i;
        malha.instanceMatrix.needsUpdate = true;
        this.grupo.add(malha);
        this.segmentosInstanciados += i;
      }

      // Esferas de junta em cada vértice (fecham dobras/ganchos e pontas sem fresta).
      const totalJuntasGrupo = Math.floor(g.juntas.length / 3);
      let juntasValidas = 0;
      for (let j = 0; j < totalJuntasGrupo; j++) {
        const o = j * 3;
        if (Number.isFinite(g.juntas[o]) && Number.isFinite(g.juntas[o + 1]) && Number.isFinite(g.juntas[o + 2])) {
          juntasValidas += 1;
        }
      }
      if (juntasValidas > 0) {
        const geoJunta = new THREE.SphereGeometry(1, SEGMENTOS_RADIAIS_JUNTA, ALTURA_SEGMENTOS_JUNTA);
        const malhaJuntas = new THREE.InstancedMesh(geoJunta, mat, juntasValidas);
        malhaJuntas.name = `armadura:${g.papel}:juntas`;
        malhaJuntas.renderOrder = ORDEM_ARMADURAS;
        malhaJuntas.frustumCulled = false;
        malhaJuntas.matrixAutoUpdate = false;
        malhaJuntas.userData = {
          armaduraOverlay: true,
          semPick: true,
          armaduraPapel: g.papel,
          armaduraPrimitiva: 'junta',
        };
        let j = 0;
        for (let k = 0; k < totalJuntasGrupo; k++) {
          const o = k * 3;
          const px = g.juntas[o]!;
          const py = g.juntas[o + 1]!;
          const pz = g.juntas[o + 2]!;
          if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) continue;
          const raio = raioArmaduraM(g.bitolasJuntas[k] ?? 0);
          meio.set(px, py, pz);
          escala.set(raio, raio, raio);
          matriz.compose(meio, semRotacao, escala);
          malhaJuntas.setMatrixAt(j, matriz);
          j += 1;
        }
        malhaJuntas.count = j;
        malhaJuntas.instanceMatrix.needsUpdate = true;
        this.grupo.add(malhaJuntas);
        this.juntasInstanciadas += j;
      }
    }

    this.modo = this.grupo.children.length > 0 ? modo : 'off';
    this.quantidadeObjetos = this.grupo.children.length;
    this.totalBarras = dados.totalBarras || dados.barras.length;
    this.totalSegmentos = convertido.totalSegmentos;
    this.totalJuntas = convertido.totalJuntas;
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
    this.totalJuntas = 0;
    this.segmentosInstanciados = 0;
    this.juntasInstanciadas = 0;
    this.truncado = false;
    this.papeisPresentes = [];
    this.modo = 'off';
  }

  /** Libera tudo e tira o grupo da cena (fim do `ModelScene`). */
  dispose(): void {
    this.limpar();
    this.grupo.removeFromParent();
  }
}
