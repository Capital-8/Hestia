/*
 * Quebra e ajuste do texto das placas: escolhe 1 a 3 linhas centradas para a principal e até 2 para a segunda,
 * aumentando a maiúscula até caber na região reservada sem sobrepor a figura.
 */
import { formasDoTexto, larguraTextoPlaca } from './placaFaceFonte.ts';
import { caixaDasFormas, mapearFormas, type CaixaFace } from './placaFaceGeom.ts';
import type { FormaFace } from './placaFaceTipos.ts';

interface BlocoLinhas {
  formas: FormaFace[];
  largura: number;
  altura: number;
}

function construirBloco(linhas: readonly string[], cor: string): BlocoLinhas {
  const preparadas = linhas
    .map((texto) => {
      const formas = formasDoTexto(texto, cor);
      const caixa = caixaDasFormas(formas);
      return caixa ? { formas, caixa, largura: caixa.x1 - caixa.x0, altura: caixa.y1 - caixa.y0 } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  if (preparadas.length === 0) return { formas: [], largura: 0, altura: 0 };
  const largura = Math.max(...preparadas.map((p) => p.largura));
  const lancamento = 0.2;
  const altura = preparadas.reduce((s, p) => s + p.altura, 0) + lancamento * (preparadas.length - 1);
  const saida: FormaFace[] = [];
  let topo = altura;
  for (const p of preparadas) {
    const dx = (largura - p.largura) / 2 - p.caixa.x0;
    const dy = topo - p.caixa.y1;
    saida.push(...mapearFormas(p.formas, ([x, y]) => [x + dx, y + dy]));
    topo -= p.altura + lancamento;
  }
  return { formas: saida, largura, altura };
}

function melhorParticaoPorPalavras(texto: string, n: number): string[] | null {
  const palavras = texto.trim().split(/\s+/).filter((w) => w.length > 0);
  if (n <= 1) return palavras.length > 0 ? [palavras.join(' ')] : null;
  if (palavras.length >= n) {
    // Escolhe as n-1 quebras que minimizam a largura da linha mais larga, com desempate pela soma dos quadrados.
    let melhor: { linhas: string[]; max: number; soma: number } | null = null;
    const rec = (inicio: number, restam: number, quebras: number[]): void => {
      if (restam === 1) {
        const linhas = [] as string[];
        let de = 0;
        for (const q of quebras) {
          linhas.push(palavras.slice(de, q).join(' '));
          de = q;
        }
        linhas.push(palavras.slice(de).join(' '));
        const larguras = linhas.map((l) => larguraTextoPlaca(l));
        const max = Math.max(...larguras);
        const soma = larguras.reduce((s, w) => s + w * w, 0);
        if (!melhor || max < melhor.max - 1e-9 || (Math.abs(max - melhor.max) <= 1e-9 && soma < melhor.soma)) {
          melhor = { linhas, max, soma };
        }
        return;
      }
      for (let q = inicio + 1; q <= palavras.length - restam + 1; q++) rec(q, restam - 1, [...quebras, q]);
    };
    rec(0, n, []);
    return melhor ? (melhor as { linhas: string[] }).linhas : null;
  }
  if (palavras.length === 1) {
    const caracteres = [...palavras[0]!];
    if (caracteres.length < 2 * n) return null;
    let melhor: { linhas: string[]; max: number } | null = null;
    const rec = (inicio: number, restam: number, quebras: number[]): void => {
      if (restam === 1) {
        const cortes = [0, ...quebras, caracteres.length];
        const linhas = cortes.slice(0, -1).map((de, i) => caracteres.slice(de, cortes[i + 1]).join(''));
        const max = Math.max(...linhas.map((l) => larguraTextoPlaca(l)));
        if (!melhor || max < melhor.max - 1e-9) melhor = { linhas, max };
        return;
      }
      for (let q = inicio + 1; q <= caracteres.length - restam + 1; q++) rec(q, restam - 1, [...quebras, q]);
    };
    rec(0, n, []);
    return melhor ? (melhor as { linhas: string[] }).linhas : null;
  }
  return null;
}

interface CandidatoTexto {
  principal: string[];
  segunda: string[];
  escala: number;
}

export interface TextoAjustado {
  principal: FormaFace[];
  segunda: FormaFace[];
  escala: number;
  linhas: string[];
}

const FATOR_SEGUNDA = 0.62;
/** Planta (papel pequeno): a segunda linha fica um pouco maior para continuar legível. */
const FATOR_SEGUNDA_PRIORIDADE = 0.72;
/** Planta: só troca para mais linhas se a maiúscula crescer pelo menos esta fração (evita quebrar à toa). */
const GANHO_MINIMO_MAIS_LINHAS = 1.1;

/**
 * Ajusta o texto (principal e segunda linha) na região. Com `prioridadeTexto` (desenho em planta, papel de poucos mm) a prioridade é a
 * maiúscula MAIOR: só quebra nas palavras (nunca no meio de uma palavra), escolhe o número de linhas que mais cresce a maiúscula e usa a
 * segunda linha um pouco maior.
 */
export function ajustarTexto(
  texto: string,
  texto2: string | undefined,
  cor: string,
  regiao: CaixaFace,
  alturaPlaca: number,
  prioridadeTexto = false,
): TextoAjustado {
  if (prioridadeTexto) {
    // Primeiro só quebrando nas palavras; se mesmo assim a maiúscula ficar abaixo do mínimo (palavra única muito longa), cai no ajuste da placa real.
    const porPalavras = ajustarTextoInterno(texto, texto2, cor, regiao, alturaPlaca, true);
    if (porPalavras.escala >= Math.max(0.08 * alturaPlaca, 0.1 * alturaPlaca) - 1e-9) return porPalavras;
    return ajustarTextoInterno(texto, texto2, cor, regiao, alturaPlaca, false);
  }
  return ajustarTextoInterno(texto, texto2, cor, regiao, alturaPlaca, false);
}

function ajustarTextoInterno(
  texto: string,
  texto2: string | undefined,
  cor: string,
  regiao: CaixaFace,
  alturaPlaca: number,
  prioridadeTexto: boolean,
): TextoAjustado {
  const fatorSegunda = prioridadeTexto ? FATOR_SEGUNDA_PRIORIDADE : FATOR_SEGUNDA;
  const larguraRegiao = regiao.x1 - regiao.x0;
  const alturaRegiao = regiao.y1 - regiao.y0;
  const minimo = Math.max(0.08 * alturaPlaca, 0.1 * alturaPlaca);

  const candidatos = (t: string, maxLinhas: number): string[][] => {
    const saida: string[][] = [];
    const palavras = t.trim().split(/\s+/).filter((w) => w.length > 0).length;
    for (let n = 1; n <= maxLinhas; n++) {
      if (prioridadeTexto && n > Math.max(palavras, 1)) break;
      const linhas = melhorParticaoPorPalavras(t, n);
      if (linhas) saida.push(linhas);
    }
    return saida;
  };

  const opcoesPrincipal = candidatos(texto, 3);
  if (opcoesPrincipal.length === 0) return { principal: [], segunda: [], escala: 0, linhas: [] };
  const opcoesSegunda = texto2 !== undefined && texto2.trim() !== '' ? candidatos(texto2, 2) : [[]];

  let melhor: CandidatoTexto | null = null;
  let atingiuMinimo: CandidatoTexto | null = null;
  for (const linhas of opcoesPrincipal) {
    let melhorParaPrincipal: CandidatoTexto | null = null;
    for (const linhas2 of opcoesSegunda) {
      const bloco1 = construirBloco(linhas, cor);
      const bloco2 = linhas2.length > 0 ? construirBloco(linhas2, cor) : null;
      const tem2 = bloco2 !== null && bloco2.formas.length > 0;
      const gap = 0.3;
      const larguraEfetiva = Math.max(bloco1.largura, tem2 ? bloco2.largura * fatorSegunda : 0);
      const alturaEfetiva = bloco1.altura + (tem2 ? gap + bloco2.altura * fatorSegunda : 0);
      if (larguraEfetiva <= 0 || alturaEfetiva <= 0) continue;
      const escala = Math.min(larguraRegiao / larguraEfetiva, alturaRegiao / alturaEfetiva);
      const candidato = { principal: linhas, segunda: linhas2, escala };
      if (!melhorParaPrincipal || escala > melhorParaPrincipal.escala + 1e-9) melhorParaPrincipal = candidato;
    }
    if (!melhorParaPrincipal) continue;
    if (!atingiuMinimo && melhorParaPrincipal.escala >= minimo - 1e-9) atingiuMinimo = melhorParaPrincipal;
    const exigido = prioridadeTexto && melhor ? GANHO_MINIMO_MAIS_LINHAS : 1;
    if (!melhor || melhorParaPrincipal.escala > melhor.escala * exigido + 1e-9) melhor = melhorParaPrincipal;
  }
  const escolhido = prioridadeTexto ? melhor : (atingiuMinimo ?? melhor);
  if (!escolhido) return { principal: [], segunda: [], escala: 0, linhas: [] };

  const bloco1 = construirBloco(escolhido.principal, cor);
  const bloco2 = escolhido.segunda.length > 0 ? construirBloco(escolhido.segunda, cor) : null;
  const tem2 = bloco2 !== null && bloco2.formas.length > 0;
  const escala = escolhido.escala;
  const gap = 0.3;
  const alturaTotal = (bloco1.altura + (tem2 ? gap + bloco2.altura * fatorSegunda : 0)) * escala;
  const xBase = regiao.x0 + (larguraRegiao - bloco1.largura * escala) / 2;
  const yBase = regiao.y0 + (alturaRegiao - alturaTotal) / 2;
  const deslocamentoPrincipal = tem2 ? (gap + bloco2.altura * fatorSegunda) * escala : 0;
  const principal = mapearFormas(bloco1.formas, ([x, y]) => [
    xBase + x * escala,
    yBase + y * escala + deslocamentoPrincipal,
  ]);
  let segunda: FormaFace[] = [];
  if (tem2 && bloco2) {
    const escala2 = escala * fatorSegunda;
    const xBase2 = regiao.x0 + (larguraRegiao - bloco2.largura * escala2) / 2;
    segunda = mapearFormas(bloco2.formas, ([x, y]) => [xBase2 + x * escala2, yBase + y * escala2]);
  }
  return { principal, segunda, escala, linhas: escolhido.principal };
}

