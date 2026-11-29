import type { FormaFonteDeLuz, TipoFonteDeLuz } from '@hestia/model';
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Object3D,
  Quaternion,
  Vector3,
} from 'three';

/*
 * Auxiliar 3D da fonte de luz da família (ficha L5, `LUMINARIA §4`): o cone do spot, a forma da luz de área ou o raio da
 * pontual, na posição e direção locais. É SÓ do editor — não é peça, não entra em `buildSceneContent` nem no orçamento.
 *
 * Unidades: metros, como a cena do visualizador da família. O grupo recebe a posição da fonte e gira +Z para a direção do
 * feixe; as formas são construídas em volta de +Z. Geometria determinística: 48 segmentos, sem tempo nem aleatoriedade.
 */

/** Dados do auxiliar já em metros (o editor aplica fórmulas e converte mm antes de montar). */
export interface DadosAuxiliarLuz {
  tipo: TipoFonteDeLuz;
  posicao: readonly [number, number, number];
  direcao: { x: number; y: number; z: number };
  /** Comprimento do cone/eixo (m). */
  alcanceM: number;
  conesGraus?: { interno: number; externo: number };
  forma?: FormaFonteDeLuz;
  tamanhoMm?: { largura: number; altura?: number; raio?: number };
}

type Ponto = [number, number, number];

export const SEGMENTOS_DO_AUXILIAR = 48;
export const COR_DO_AUXILIAR = 0xffb000;
const COR_INTERNA = 0xffd27a;
const OPACIDADE = 0.95;
const OPACIDADE_INTERNA = 0.5;

/** Segmentos de um anel no plano XY, em `z`, com `n` lados. */
function anel(raio: number, z: number, n = SEGMENTOS_DO_AUXILIAR): Array<[Ponto, Ponto]> {
  const pares: Array<[Ponto, Ponto]> = [];
  for (let i = 0; i < n; i += 1) {
    const a = (2 * Math.PI * i) / n;
    const b = (2 * Math.PI * (i + 1)) / n;
    pares.push([
      [raio * Math.cos(a), raio * Math.sin(a), z],
      [raio * Math.cos(b), raio * Math.sin(b), z],
    ]);
  }
  return pares;
}

/** Círculo em um plano de coordenadas: 0 = XY, 1 = XZ, 2 = YZ. Meio círculo quando `metade` (só `z` ≥ 0). */
function circulo(raio: number, plano: 0 | 1 | 2, metade = false): Array<[Ponto, Ponto]> {
  const n = SEGMENTOS_DO_AUXILIAR;
  const total = metade ? Math.ceil(n / 2) : n;
  const pares: Array<[Ponto, Ponto]> = [];
  const ponto = (angulo: number): Ponto => {
    const u = raio * Math.cos(angulo);
    const v = raio * Math.sin(angulo);
    if (plano === 0) return [u, v, 0];
    if (plano === 1) return [u, 0, v];
    return [0, u, v];
  };
  for (let i = 0; i < total; i += 1) {
    // Meio círculo de 0 a π: no plano XZ/YZ isso é o lado do feixe (+Z); inteiro de 0 a 2π.
    const passo = metade ? Math.PI : 2 * Math.PI;
    const a = (passo * i) / total;
    const b = (passo * (i + 1)) / total;
    pares.push([ponto(a), ponto(b)]);
  }
  return pares;
}

/** Cone de abertura `graus` (total) ao longo de +Z, do ápice na origem até `alcance`. */
function cone(graus: number, alcance: number): Array<[Ponto, Ponto]> {
  const raio = Math.tan((graus * Math.PI) / 360) * alcance;
  const pares = anel(raio, alcance);
  for (let i = 0; i < 4; i += 1) {
    const a = (2 * Math.PI * i) / 4;
    pares.push([[0, 0, 0], [raio * Math.cos(a), raio * Math.sin(a), alcance]]);
  }
  return pares;
}

/** Retângulo centrado em XY, no plano z = 0. */
function retangulo(largura: number, altura: number): Array<[Ponto, Ponto]> {
  const x = largura / 2;
  const y = altura / 2;
  const cantos: Ponto[] = [[-x, -y, 0], [x, -y, 0], [x, y, 0], [-x, y, 0]];
  return cantos.map((canto, i) => [canto, cantos[(i + 1) % cantos.length]!]);
}

/** Cruz pequena na origem da fonte (independe do tipo). */
function cruz(tamanho: number): Array<[Ponto, Ponto]> {
  return [
    [[-tamanho, 0, 0], [tamanho, 0, 0]],
    [[0, -tamanho, 0], [0, tamanho, 0]],
    [[0, 0, -tamanho], [0, 0, tamanho]],
  ];
}

function linhas(pares: Array<[Ponto, Ponto]>, cor: number, opacidade: number): LineSegments {
  const posicoes: number[] = [];
  for (const [a, b] of pares) posicoes.push(...a, ...b);
  const geometria = new BufferGeometry();
  geometria.setAttribute('position', new Float32BufferAttribute(posicoes, 3));
  const material = new LineBasicMaterial({ color: cor, transparent: true, opacity: opacidade, depthWrite: false });
  const objeto = new LineSegments(geometria, material);
  objeto.name = 'auxiliar-luz-linhas';
  return objeto;
}

/** Geometria do auxiliar por tipo. Pura e determinística (sem three para os pontos). */
export function segmentosDoAuxiliar(dados: DadosAuxiliarLuz): { externos: Array<[Ponto, Ponto]>; internos: Array<[Ponto, Ponto]> } {
  const externos: Array<[Ponto, Ponto]> = [];
  const internos: Array<[Ponto, Ponto]> = [];
  const alcance = Number.isFinite(dados.alcanceM) && dados.alcanceM > 0 ? dados.alcanceM : 1;
  const tamanho = dados.tamanhoMm;
  if (dados.tipo === 'spot') {
    externos.push(...cone(dados.conesGraus?.externo ?? 45, alcance));
    if (dados.conesGraus !== undefined) internos.push(...cone(dados.conesGraus.interno, alcance));
    return { externos, internos };
  }
  if (dados.tipo === 'area') {
    const largura = Math.max(0.001, (tamanho?.largura ?? 600) / 1000);
    const altura = Math.max(0.001, (tamanho?.altura ?? largura * 1000) / 1000);
    const raio = Math.max(0.001, (tamanho?.raio ?? (tamanho?.largura ?? 600) / 2) / 1000);
    switch (dados.forma ?? 'retangulo') {
      case 'linha':
        externos.push([[-largura / 2, 0, 0], [largura / 2, 0, 0]]);
        break;
      case 'disco':
        externos.push(...anel(largura / 2, 0));
        break;
      case 'esfera':
        externos.push(...circulo(raio, 0), ...circulo(raio, 1), ...circulo(raio, 2));
        break;
      default:
        externos.push(...retangulo(largura, altura));
    }
    externos.push([[0, 0, 0], [0, 0, alcance]]);
    externos.push(...cruz(0.03));
    return { externos, internos };
  }
  if (dados.tipo === 'hemisferica') {
    externos.push(...circulo(0.2, 0), ...circulo(0.2, 1, true), ...circulo(0.2, 2, true));
    externos.push([[0, 0, 0], [0, 0, alcance]]);
    return { externos, internos };
  }
  const raio = Math.max(0.001, (tamanho?.raio ?? 40) / 1000);
  externos.push(...circulo(raio, 0), ...circulo(raio, 1), ...circulo(raio, 2));
  externos.push([[0, 0, 0], [0, 0, alcance]]);
  externos.push(...cruz(0.03));
  return { externos, internos };
}

/** Grupo three.js do auxiliar, posicionado na fonte e alinhado ao feixe. Quem chama guarda e libera com `liberarAuxiliarLuz`. */
export function montarAuxiliarLuz(dados: DadosAuxiliarLuz): Group {
  const grupo = new Group();
  grupo.name = 'auxiliar-luz';
  grupo.position.set(dados.posicao[0], dados.posicao[1], dados.posicao[2]);
  const direcao = new Vector3(dados.direcao.x, dados.direcao.y, dados.direcao.z);
  if (direcao.lengthSq() > 1e-12) {
    direcao.normalize();
    grupo.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), direcao));
  }
  const { externos, internos } = segmentosDoAuxiliar(dados);
  if (externos.length > 0) grupo.add(linhas(externos, COR_DO_AUXILIAR, OPACIDADE));
  if (internos.length > 0) grupo.add(linhas(internos, COR_INTERNA, OPACIDADE_INTERNA));
  return grupo;
}

/** Libera geometrias e materiais do auxiliar (idempotente). */
export function liberarAuxiliarLuz(grupo: Object3D): void {
  grupo.traverse((filho) => {
    const objeto = filho as Partial<LineSegments>;
    objeto.geometry?.dispose();
    const material = objeto.material;
    if (Array.isArray(material)) material.forEach((m) => m.dispose());
    else material?.dispose();
  });
  grupo.clear();
}

/** Tira `atual` de `raiz` (liberando-o) e monta o auxiliar de `dados` nela; devolve o novo grupo, ou `null` sem dados. */
export function trocarAuxiliarLuz(raiz: Object3D, atual: Group | null, dados: DadosAuxiliarLuz | null): Group | null {
  if (atual !== null) {
    raiz.remove(atual);
    liberarAuxiliarLuz(atual);
  }
  if (dados === null) return null;
  const novo = montarAuxiliarLuz(dados);
  raiz.add(novo);
  return novo;
}
