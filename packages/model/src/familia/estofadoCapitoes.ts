import { LIMITE_FACES_CONTROLE } from './malhaEditavel.ts';

/*
 * Capitonê do estofado inflado: grade de botões em uma das faces (topo ou frente), com puxão (profundidade e raio),
 * vincos entre os botões e botão como pequena calota fechada, com material próprio opcional. As posições são normalizadas
 * em [0, 1]³ pelas medidas do corpo, como no resto de `estofadoInflar.ts`.
 */

export type FaceCapitone = 'topo' | 'frente';
export type PadraoCapitone = 'alinhado' | 'losango';

/** Teto de triângulos acrescentados pelo capitonê (botões, subdivisão da frente e vincos). */
export const LIMITE_TRIANGULOS_CAPITONE = 2400;
const SEGMENTOS_CALOTA = 8;
/** Cada calota tem 8 quads (16 triângulos), 8 triângulos no topo e 8 na base: 24 faces e 32 triângulos. */
export const CAPITONE_FACES_POR_BOTAO = 3 * SEGMENTOS_CALOTA;
export const CAPITONE_TRIANGULOS_POR_BOTAO = 4 * SEGMENTOS_CALOTA;

export interface ParametrosCapitone {
  padrao: PadraoCapitone;
  linhas: number;
  colunas: number;
  margemM: number;
  puxaoM: number;
  raioM: number;
  botoes: boolean;
  botaoMaterial: string;
}

export interface PontoGradeCapitone {
  /** Coordenada horizontal na face, de -1 a 1. */
  s: number;
  /** Coordenada vertical na face, de -1 a 1. */
  t: number;
}

export interface GradeCapitone {
  pontos: PontoGradeCapitone[];
  /** Pares de índices de botões vizinhos, para os vincos entre eles. */
  arestas: Array<[number, number]>;
}

const limitar = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
const numeroFinito = (v: number, reserva: number): number => (Number.isFinite(v) ? v : reserva);

/**
 * Grade de botões em coordenadas paramétricas da face ([-1, 1] em cada eixo), com margem em metros a partir da borda.
 * No padrão alinhado todas as fileiras têm as mesmas colunas; no losango as fileiras ímpares ficam deslocadas para o
 * ponto médio entre duas colunas, formando o losango.
 */
export function gerarGradeCapitone(larguraFaceM: number, alturaFaceM: number, p: ParametrosCapitone): GradeCapitone {
  const largura = Math.max(1e-6, numeroFinito(larguraFaceM, 0.5));
  const altura = Math.max(1e-6, numeroFinito(alturaFaceM, 0.5));
  const linhas = Math.max(1, Math.floor(numeroFinito(p.linhas, 3)));
  const colunas = Math.max(1, Math.floor(numeroFinito(p.colunas, 3)));
  const meiaL = largura / 2;
  const meiaA = altura / 2;
  const margem = Math.max(0, numeroFinito(p.margemM, 0));
  const margemS = limitar(margem / meiaL, 0, 0.95);
  const margemT = limitar(margem / meiaA, 0, 0.95);
  const sMin = -1 + margemS;
  const sMax = 1 - margemS;
  const tMin = -1 + margemT;
  const tMax = 1 - margemT;
  const posicoesS: number[] = [];
  if (colunas <= 1) posicoesS.push(0);
  else for (let j = 0; j < colunas; j++) posicoesS.push(sMin + ((sMax - sMin) * j) / (colunas - 1));
  const posicoesT: number[] = [];
  if (linhas <= 1) posicoesT.push(0);
  else for (let i = 0; i < linhas; i++) posicoesT.push(tMin + ((tMax - tMin) * i) / (linhas - 1));

  const pontos: PontoGradeCapitone[] = [];
  const linhasDePontos: number[][] = [];
  for (let i = 0; i < linhas; i++) {
    const t = posicoesT[i]!;
    const deslocada = p.padrao === 'losango' && i % 2 === 1;
    const indices: number[] = [];
    if (deslocada && colunas >= 2) {
      for (let j = 0; j + 1 < colunas; j++) {
        const s = (posicoesS[j]! + posicoesS[j + 1]!) / 2;
        indices.push(pontos.length);
        pontos.push({ s, t });
      }
    } else {
      for (const s of posicoesS) {
        indices.push(pontos.length);
        pontos.push({ s, t });
      }
    }
    linhasDePontos.push(indices);
  }

  const arestas: Array<[number, number]> = [];
  const vistas = new Set<string>();
  const ligar = (a: number, b: number): void => {
    const chave = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (vistas.has(chave)) return;
    vistas.add(chave);
    arestas.push([Math.min(a, b), Math.max(a, b)]);
  };
  for (const fila of linhasDePontos) {
    for (let k = 0; k + 1 < fila.length; k++) ligar(fila[k]!, fila[k + 1]!);
  }
  const passo = colunas >= 2 ? (sMax - sMin) / (colunas - 1) : 2;
  for (let i = 0; i + 1 < linhasDePontos.length; i++) {
    const cima = linhasDePontos[i]!;
    const baixo = linhasDePontos[i + 1]!;
    for (const a of cima) {
      const pa = pontos[a]!;
      let melhor = -1;
      let melhorD = Infinity;
      if (colunas <= 1) {
        melhor = baixo[0]!;
      } else {
        for (const b of baixo) {
          const d = Math.abs(pontos[b]!.s - pa.s);
          if (d < melhorD) {
            melhorD = d;
            melhor = b;
          }
        }
        if (melhorD > passo * 0.55 + 1e-9) melhor = -1;
      }
      if (melhor >= 0) ligar(a, melhor);
      if (colunas > 1 && p.padrao === 'losango' && i % 2 === 0) {
        for (const b of baixo) {
          if (Math.abs(pontos[b]!.s - pa.s) <= passo * 0.55 + 1e-9) ligar(a, b);
        }
      }
    }
    if (colunas > 1 && p.padrao === 'losango' && i % 2 === 1) {
      for (const b of cima) {
        const pb = pontos[b]!;
        for (const a of baixo) {
          if (Math.abs(pontos[a]!.s - pb.s) <= passo * 0.55 + 1e-9) ligar(a, b);
        }
      }
    }
  }
  return { pontos, arestas };
}

/** Fator do puxão em (px, py), de 0 a 1: máximo no centro do botão e nulo fora do raio. */
export function fatorPuxaoCapitone(
  px: number,
  py: number,
  centros: readonly [number, number][],
  raioM: number,
): number {
  if (!(raioM > 0)) return 0;
  let maior = 0;
  for (const c of centros) {
    const d = Math.hypot(px - c[0], py - c[1]);
    if (d >= raioM) continue;
    const t = d / raioM;
    const u = 1 - t * t;
    const f = u * u;
    if (f > maior) maior = f;
  }
  return maior;
}

function distanciaSegmento(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const comp2 = dx * dx + dy * dy;
  if (comp2 <= 1e-18) return Math.hypot(px - ax, py - ay);
  const t = limitar(((px - ax) * dx + (py - ay) * dy) / comp2, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/** Fator do vinco entre botões em (px, py), de 0 a 1: máximo sobre a linha entre vizinhos e nulo fora da faixa. */
export function fatorVincoCapitone(
  px: number,
  py: number,
  centros: readonly [number, number][],
  arestas: readonly [number, number][],
  raioM: number,
): number {
  const largura = Math.max(1e-6, raioM * 0.16);
  let maior = 0;
  for (const [ia, ib] of arestas) {
    const a = centros[ia];
    const b = centros[ib];
    if (a === undefined || b === undefined) continue;
    const d = distanciaSegmento(px, py, a[0], a[1], b[0], b[1]);
    if (d >= largura) continue;
    const t = 1 - d / largura;
    const f = t * t * (3 - 2 * t);
    if (f > maior) maior = f;
  }
  return maior;
}

export interface DimensoesCapitone {
  larguraM: number;
  profundidadeM: number;
  altura: number;
}

export interface BotaoCapitoneGeom {
  /** Centro em metros: x,y centralizados e z a partir da base. */
  centro: [number, number, number];
  /** Normal para fora da face (unitária). */
  normal: [number, number, number];
  /** Eixos tangentes unitários da face, com u × v = normal. */
  tangenteU: [number, number, number];
  tangenteV: [number, number, number];
}

/**
 * Acrescenta à malha os botões como calotas fechadas (lente: aro, anel intermediário, ápice e centro da base), com
 * material próprio nas faces quando informado. Respeita o teto de triângulos do capitonê e o limite de faces da malha.
 */
export function adicionarCalotasBotoes(
  vertices: number[],
  faces: number[][],
  botoes: readonly BotaoCapitoneGeom[],
  raioM: number,
  alturaM: number,
  dims: DimensoesCapitone,
  maxTriangulos: number,
): { inicio: number; fim: number; quantidade: number } {
  const inicio = faces.length;
  const raio = Math.max(0.0005, numeroFinito(raioM, 0.005));
  const altura = Math.max(0.0002, numeroFinito(alturaM, 0.002));
  const porTriangulos = Math.floor(Math.max(0, numeroFinito(maxTriangulos, 0)) / CAPITONE_TRIANGULOS_POR_BOTAO);
  const facesLivres = Math.max(0, LIMITE_FACES_CONTROLE - faces.length);
  const porFaces = Math.floor(facesLivres / CAPITONE_FACES_POR_BOTAO);
  const quantidade = Math.min(botoes.length, porTriangulos, porFaces);
  const largura = Math.max(1e-9, dims.larguraM);
  const profundidade = Math.max(1e-9, dims.profundidadeM);
  const alturaTotal = Math.max(1e-9, dims.altura);
  const normalizar = (p: [number, number, number]): [number, number, number] => [
    (p[0] + largura / 2) / largura,
    (p[1] + profundidade / 2) / profundidade,
    p[2] / alturaTotal,
  ];
  for (let bi = 0; bi < quantidade; bi++) {
    const b = botoes[bi]!;
    const ponto = (du: number, dv: number, dn: number): [number, number, number] => [
      b.centro[0] + b.tangenteU[0] * du + b.tangenteV[0] * dv + b.normal[0] * dn,
      b.centro[1] + b.tangenteU[1] * du + b.tangenteV[1] * dv + b.normal[1] * dn,
      b.centro[2] + b.tangenteU[2] * du + b.tangenteV[2] * dv + b.normal[2] * dn,
    ];
    const primeiro = vertices.length / 3;
    const pRim: Array<[number, number, number]> = [];
    const pMeio: Array<[number, number, number]> = [];
    for (let s = 0; s < SEGMENTOS_CALOTA; s++) {
      const ang = (2 * Math.PI * s) / SEGMENTOS_CALOTA;
      const c = Math.cos(ang);
      const sn = Math.sin(ang);
      pRim.push(normalizar(ponto(raio * c, raio * sn, 0)));
      pMeio.push(normalizar(ponto(raio * 0.62 * c, raio * 0.62 * sn, altura * 0.75)));
    }
    for (const p of pRim) vertices.push(p[0], p[1], p[2]);
    for (const p of pMeio) vertices.push(p[0], p[1], p[2]);
    const indiceApex = vertices.length / 3;
    const pApex = normalizar(ponto(0, 0, altura));
    vertices.push(pApex[0], pApex[1], pApex[2]);
    const indiceBase = vertices.length / 3;
    const pBase = normalizar(ponto(0, 0, -altura * 0.25));
    vertices.push(pBase[0], pBase[1], pBase[2]);
    for (let s = 0; s < SEGMENTOS_CALOTA; s++) {
      const s2 = (s + 1) % SEGMENTOS_CALOTA;
      const rim0 = primeiro + s;
      const rim1 = primeiro + s2;
      const meio0 = primeiro + SEGMENTOS_CALOTA + s;
      const meio1 = primeiro + SEGMENTOS_CALOTA + s2;
      faces.push([rim0, rim1, meio1, meio0]);
      faces.push([indiceApex, meio0, meio1]);
      faces.push([indiceBase, rim1, rim0]);
    }
  }
  return { inicio, fim: faces.length, quantidade };
}
