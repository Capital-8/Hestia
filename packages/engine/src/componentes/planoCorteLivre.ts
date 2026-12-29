import type { ChapaCortada, ChapaParaCorte, PecaParaCorte, PlanoCorte, Posicionada } from './planoCorte.ts';

/*
 * Plano de corte para peças com contorno livre (curvas, recortes, formas livres). O arranjo usa a CAIXA ENVOLVENTE de cada
 * peça: o retângulo mínimo do contorno real. A peça só gira 0/90° conforme o veio (`orientacoesPermitidas`), e a folga entre
 * duas caixas é a largura da serra (`kerf`) mais a margem configurável (`margem`). As peças retas NÃO passam por aqui: elas
 * continuam no plano de guilhotina de `planoCorte.ts`, com resultado inalterado.
 * Medidas em milímetros; origem da chapa no canto inferior esquerdo. Funções puras e determinísticas.
 */

const TOL = 1e-9;

export interface CaixaEnvolventeDaPeca {
  /** Largura e altura da caixa envolvente (mm). */
  largura: number;
  altura: number;
  /** Contorno real normalizado (mm, pares x,y, canto mínimo em 0,0); `null` quando a peça é retangular. */
  contorno: number[] | null;
  /** Área real da peça (mm2): a do polígono quando há contorno, senão a da caixa. */
  area: number;
}

export interface OpcoesPlanoLivre {
  /** Margem mínima entre caixas envolventes, somada à serra (mm). Ausente = `chapa.margem` ou 0. */
  margem?: number;
  /** Índices originais das peças (usado pelo plano misto); ausente = 0..n−1. */
  origem?: readonly number[];
}

function areaDoPoligono(pts: readonly number[]): number {
  let soma = 0;
  const n = Math.floor(pts.length / 2);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    soma += pts[i * 2]! * pts[j * 2 + 1]! - pts[j * 2]! * pts[i * 2 + 1]!;
  }
  return Math.abs(soma / 2);
}

/** Caixa envolvente (retângulo mínimo alinhado ao quadro da peça) e área real; aceita peça retangular ou com contorno. */
export function caixaEnvolventeDaPeca(peca: Pick<PecaParaCorte, 'comprimento' | 'largura' | 'contorno'>): CaixaEnvolventeDaPeca {
  const c = peca.contorno;
  if (Array.isArray(c) && c.length >= 6 && c.length % 2 === 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let valido = true;
    for (let i = 0; i + 1 < c.length; i += 2) {
      const x = c[i]!;
      const y = c[i + 1]!;
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        valido = false;
        break;
      }
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const largura = maxX - minX;
    const altura = maxY - minY;
    if (valido && largura > TOL && altura > TOL) {
      const pontos: number[] = [];
      for (let i = 0; i + 1 < c.length; i += 2) pontos.push(c[i]! - minX, c[i + 1]! - minY);
      const area = areaDoPoligono(pontos);
      if (area > TOL) return { largura, altura, contorno: pontos, area };
    }
  }
  return {
    largura: peca.comprimento,
    altura: peca.largura,
    contorno: null,
    area: peca.comprimento * peca.largura,
  };
}

interface RetanguloLivre {
  x: number;
  y: number;
  w: number;
  h: number;
  idade: number;
}

interface ChapaAberta {
  livres: RetanguloLivre[];
  posicoes: Posicionada[];
  areaUsada: number;
  areaEnvolventes: number;
}

interface Orientacao {
  girada: boolean;
  sobraCurta: number;
  sobraLonga: number;
}

interface Escolha {
  chapa: number;
  retangulo: number;
  girada: boolean;
  sobraCurta: number;
  sobraLonga: number;
  idade: number;
}

interface ItemLivre {
  indice: number;
  caixa: CaixaEnvolventeDaPeca;
  peca: PecaParaCorte;
  orientacoes: readonly boolean[];
}

function orientacoesPermitidasLivre(p: PecaParaCorte, chapa: ChapaParaCorte): boolean[] {
  if (!chapa.veio) return [false, true];
  if (p.veio === 'comprimento') return [false];
  if (p.veio === 'largura') return [true];
  return [false, true];
}

function melhorOrientacao(item: ItemLivre, wLivre: number, hLivre: number): Orientacao | null {
  let melhor: Orientacao | null = null;
  for (const girada of item.orientacoes) {
    const w = girada ? item.caixa.altura : item.caixa.largura;
    const h = girada ? item.caixa.largura : item.caixa.altura;
    if (!(w > TOL && h > TOL) || w > wLivre + TOL || h > hLivre + TOL) continue;
    const sobraCurta = Math.min(wLivre - w, hLivre - h);
    const sobraLonga = Math.max(wLivre - w, hLivre - h);
    if (melhor === null
      || sobraCurta < melhor.sobraCurta - TOL
      || (Math.abs(sobraCurta - melhor.sobraCurta) <= TOL && (sobraLonga < melhor.sobraLonga - TOL
        || (Math.abs(sobraLonga - melhor.sobraLonga) <= TOL && !girada && melhor.girada)))) {
      melhor = { girada, sobraCurta, sobraLonga };
    }
  }
  return melhor;
}

function escolhaMelhor(candidata: Escolha, atual: Escolha | null): boolean {
  if (atual === null) return true;
  if (candidata.sobraCurta < atual.sobraCurta - TOL) return true;
  if (atual.sobraCurta < candidata.sobraCurta - TOL) return false;
  if (candidata.sobraLonga < atual.sobraLonga - TOL) return true;
  if (atual.sobraLonga < candidata.sobraLonga - TOL) return false;
  if (candidata.girada !== atual.girada) return !candidata.girada;
  return candidata.idade < atual.idade;
}

function melhorPosicao(item: ItemLivre, chapas: readonly ChapaAberta[]): Escolha | null {
  let melhor: Escolha | null = null;
  for (let ci = 0; ci < chapas.length; ci++) {
    const aberta = chapas[ci]!;
    for (let ri = 0; ri < aberta.livres.length; ri++) {
      const retangulo = aberta.livres[ri]!;
      const orientacao = melhorOrientacao(item, retangulo.w, retangulo.h);
      if (orientacao === null) continue;
      const candidata: Escolha = {
        chapa: ci,
        retangulo: ri,
        girada: orientacao.girada,
        sobraCurta: orientacao.sobraCurta,
        sobraLonga: orientacao.sobraLonga,
        idade: retangulo.idade,
      };
      if (escolhaMelhor(candidata, melhor)) melhor = candidata;
    }
  }
  return melhor;
}

function contornoPosicionado(contorno: readonly number[], caixa: CaixaEnvolventeDaPeca, girada: boolean): number[] {
  const saida: number[] = [];
  for (let i = 0; i + 1 < contorno.length; i += 2) {
    const x = contorno[i]!;
    const y = contorno[i + 1]!;
    if (!girada) saida.push(x, y);
    else saida.push(caixa.altura - y, x);
  }
  return saida;
}

function ordenarItens(itens: ItemLivre[]): ItemLivre[] {
  return [...itens].sort((a, b) => {
    const areaA = a.caixa.largura * a.caixa.altura;
    const areaB = b.caixa.largura * b.caixa.altura;
    if (Math.abs(areaA - areaB) > TOL) return areaB - areaA;
    const maiorA = Math.max(a.caixa.largura, a.caixa.altura);
    const maiorB = Math.max(b.caixa.largura, b.caixa.altura);
    if (Math.abs(maiorA - maiorB) > TOL) return maiorB - maiorA;
    return a.indice - b.indice;
  });
}

/**
 * Arranja peças (retangulares ou com contorno) por caixa envolvente em chapas iguais às de `chapa`, respeitando veio, refilo,
 * serra e margem. O tamanho de cada lote é o das peças recebidas; o plano misto chama esta função só para as peças livres.
 * Determinístico: a mesma entrada dá exatamente as mesmas posições.
 */
export function planoDeCorteLivre(
  pecas: readonly PecaParaCorte[],
  chapa: ChapaParaCorte,
  opcoes: OpcoesPlanoLivre = {},
): PlanoCorte {
  const wUtil = chapa.largura - 2 * chapa.refilo;
  const hUtil = chapa.altura - 2 * chapa.refilo;
  const util = Math.max(0, wUtil) * Math.max(0, hUtil);
  const valorMargem = opcoes.margem ?? chapa.margem ?? 0;
  const margem = Number.isFinite(valorMargem) && valorMargem > 0 ? valorMargem : 0;
  const kerf = Number.isFinite(chapa.kerf) && chapa.kerf > 0 ? chapa.kerf : 0;
  const folga = kerf + margem;

  const itens: ItemLivre[] = pecas.map((peca, indice) => ({
    indice,
    peca,
    caixa: caixaEnvolventeDaPeca(peca),
    orientacoes: orientacoesPermitidasLivre(peca, chapa),
  }));
  const abertas: ChapaAberta[] = [];
  const naoCouberam: number[] = [];
  let contador = 0;
  const origem = (indice: number): number => opcoes.origem?.[indice] ?? indice;

  for (const item of ordenarItens(itens)) {
    let escolha = melhorPosicao(item, abertas);
    if (escolha === null) {
      const orientacao = melhorOrientacao(item, wUtil, hUtil);
      if (orientacao === null) {
        naoCouberam.push(origem(item.indice));
        continue;
      }
      const nova: ChapaAberta = {
        livres: [{ x: chapa.refilo, y: chapa.refilo, w: wUtil, h: hUtil, idade: contador++ }],
        posicoes: [],
        areaUsada: 0,
        areaEnvolventes: 0,
      };
      abertas.push(nova);
      escolha = {
        chapa: abertas.length - 1,
        retangulo: 0,
        girada: orientacao.girada,
        sobraCurta: orientacao.sobraCurta,
        sobraLonga: orientacao.sobraLonga,
        idade: nova.livres[0]!.idade,
      };
    }

    const aberta = abertas[escolha.chapa]!;
    const livre = aberta.livres[escolha.retangulo]!;
    const caixa = item.caixa;
    const w = escolha.girada ? caixa.altura : caixa.largura;
    const h = escolha.girada ? caixa.largura : caixa.altura;
    aberta.livres.splice(escolha.retangulo, 1);
    const contorno = caixa.contorno === null ? undefined : contornoPosicionado(caixa.contorno, caixa, escolha.girada);
    aberta.posicoes.push({
      peca: origem(item.indice),
      x: livre.x,
      y: livre.y,
      w,
      h,
      girada: escolha.girada,
      ...(contorno !== undefined ? { contorno } : {}),
    });
    aberta.areaUsada += caixa.area;
    aberta.areaEnvolventes += w * h;

    const sobraW = livre.w - w - folga;
    const sobraH = livre.h - h - folga;
    if (sobraW > TOL) aberta.livres.push({ x: livre.x + w + folga, y: livre.y, w: sobraW, h, idade: contador++ });
    if (sobraH > TOL) aberta.livres.push({ x: livre.x, y: livre.y + h + folga, w: livre.w, h: sobraH, idade: contador++ });
  }

  const chapas: ChapaCortada[] = abertas.map((aberta) => ({
    posicoes: aberta.posicoes,
    areaUsada: aberta.areaUsada,
    areaEnvolventes: aberta.areaEnvolventes,
    areaUtil: util,
    sobra: Math.max(0, util - aberta.areaUsada),
    aproveitamento: util > 0 ? aberta.areaUsada / util : 0,
  }));
  const areaPecas = chapas.reduce((soma, cortada) => soma + cortada.areaUsada, 0);
  const areaEnvolventes = chapas.reduce((soma, cortada) => soma + (cortada.areaEnvolventes ?? 0), 0);
  const areaChapas = chapas.length * util;
  naoCouberam.sort((a, b) => a - b);
  return {
    chapas,
    naoCouberam,
    areaPecas,
    areaChapas,
    aproveitamento: areaChapas > 0 ? areaPecas / areaChapas : 0,
    sobra: Math.max(0, areaChapas - areaPecas),
    areaEnvolventes,
  };
}
