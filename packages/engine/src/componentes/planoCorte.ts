import type { LinhaLista, VeioNaLista } from './listaPecas.ts';
import { planoDeCorteLivre } from './planoCorteLivre.ts';

/*
 * Plano de corte (arranjo das peças nas chapas). FICHA E6-corte: implementar as funções abaixo. Testes em `planoCorte.test.ts`
 * (invariantes: nada fora da chapa, nada sobreposto, kerf respeitado, veio respeitado, cada peça uma vez). Puras, numéricas e
 * DETERMINÍSTICAS (o Rust vai reproduzir posições idênticas a 1 µm: use sempre o mesmo desempate). Medidas em milímetros.
 * Sistema da chapa: origem no canto inferior esquerdo, X ao longo de `largura`, Y ao longo de `altura`; a área útil é
 * `[refilo, largura − refilo] × [refilo, altura − refilo]`. O veio da chapa corre ao longo de X.
 */

export interface PecaParaCorte {
  /** Identificação para a interface (por exemplo o nome da peça e o número da unidade). */
  id: string;
  /** Maior e menor dimensão da peça (mm). */
  comprimento: number;
  largura: number;
  veio: VeioNaLista;
  /** Contorno real da peça com contorno livre (mm, pares x,y, origem no canto mínimo); ausente/null = retângulo. */
  contorno?: number[] | null;
}

export interface ChapaParaCorte {
  largura: number;
  altura: number;
  refilo: number;
  /** A chapa tem veio: peça com veio 'comprimento' fica com o comprimento ao longo de X, com 'largura' fica com a largura ao longo de X. */
  veio: boolean;
  /** Espessura da serra (mm): folga mínima entre duas peças vizinhas. */
  kerf: number;
  /** Margem adicional entre caixas envolventes das peças livres, somada à serra (mm); ausente = 0. */
  margem?: number;
}

export interface Posicionada {
  /** Índice da peça na lista de entrada. */
  peca: number;
  /** Canto inferior esquerdo e tamanho ocupado na chapa (mm). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** `true` quando o comprimento da peça ficou ao longo de Y (peça girada 90°). */
  girada: boolean;
  /** Contorno real posicionado dentro da caixa envolvente (mm, pares x,y relativos a `x,y`); só em peças livres. */
  contorno?: number[];
}

export interface ChapaCortada {
  posicoes: Posicionada[];
  /** Soma das áreas das peças desta chapa (mm2). */
  areaUsada: number;
  /** Área das caixas envolventes posicionadas (mm2); presente quando o plano tem peças livres. */
  areaEnvolventes?: number;
  /** Área útil da chapa (mm2); presente quando o plano tem peças livres. */
  areaUtil?: number;
  /** `areaUtil − areaUsada` (mm2); presente quando o plano tem peças livres. */
  sobra?: number;
  /** `areaUsada / areaUtil`; presente quando o plano tem peças livres. */
  aproveitamento?: number;
}

export interface PlanoCorte {
  chapas: ChapaCortada[];
  /** Peças que não cabem nem na chapa vazia (índices na lista de entrada, em ordem crescente). */
  naoCouberam: number[];
  /** Soma das áreas das peças colocadas (mm2) e `n × (área útil)` (mm2). */
  areaPecas: number;
  areaChapas: number;
  /** `areaPecas / areaChapas`; 0 quando não há chapa. */
  aproveitamento: number;
  /** Soma das áreas das caixas envolventes (mm2); presente quando o plano tem peças livres. */
  areaEnvolventes?: number;
  /** `areaChapas − areaPecas` (mm2); presente quando o plano tem peças livres. */
  sobra?: number;
}

/** Tolerância para comparar medidas e sobras (mm). */
const TOL = 1e-9;

/** Ordem em que as peças entram na chapa. `area` é a do método original (a que o Rust reproduz). */
export type OrdemDeCorte = 'area' | 'comprimento' | 'largura' | 'perimetro';

/**
 * Como o retângulo livre é dividido depois de colocar a peça (sempre guilhotina, descontando o kerf):
 * `direita` (original): sobra à direita só com a altura da peça e sobra acima com a largura toda;
 * `acima`: sobra à direita com a altura toda e sobra acima só com a largura da peça;
 * `curta`: `direita` quando a sobra de largura é menor que a de altura, senão `acima`; `longa`: o contrário.
 */
export type DivisaoDeCorte = 'direita' | 'acima' | 'curta' | 'longa';

/** Variante da heurística. Sem variante vale `{ ordem: 'area', divisao: 'direita' }`, o método original. */
export interface VarianteCorte {
  ordem?: OrdemDeCorte;
  divisao?: DivisaoDeCorte;
}

interface RetanguloLivre {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Ordem global de criação: desempate "retângulo mais antigo". */
  idade: number;
}

interface ChapaAberta {
  livres: RetanguloLivre[];
  posicoes: Posicionada[];
  areaUsada: number;
}

interface ContadorIdade {
  valor: number;
}

interface OrientacaoEscolhida {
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

function novoRetangulo(x: number, y: number, w: number, h: number, contador: ContadorIdade): RetanguloLivre {
  const retangulo: RetanguloLivre = { x, y, w, h, idade: contador.valor };
  contador.valor += 1;
  return retangulo;
}

function menorQue(a: number, b: number): boolean {
  return a < b - TOL;
}

/** Compara duas orientações dentro de um mesmo retângulo: lado curto, lado longo, depois não girada. */
function orientacaoMelhor(candidata: OrientacaoEscolhida, atual: OrientacaoEscolhida | null): boolean {
  if (atual === null) return true;
  if (menorQue(candidata.sobraCurta, atual.sobraCurta)) return true;
  if (menorQue(atual.sobraCurta, candidata.sobraCurta)) return false;
  if (menorQue(candidata.sobraLonga, atual.sobraLonga)) return true;
  if (menorQue(atual.sobraLonga, candidata.sobraLonga)) return false;
  if (candidata.girada !== atual.girada) return !candidata.girada;
  return false;
}

/** Compara duas posições entre retângulos: lado curto, lado longo, não girada, retângulo mais antigo. */
function escolhaMelhor(candidata: Escolha, atual: Escolha | null): boolean {
  if (atual === null) return true;
  if (menorQue(candidata.sobraCurta, atual.sobraCurta)) return true;
  if (menorQue(atual.sobraCurta, candidata.sobraCurta)) return false;
  if (menorQue(candidata.sobraLonga, atual.sobraLonga)) return true;
  if (menorQue(atual.sobraLonga, candidata.sobraLonga)) return false;
  if (candidata.girada !== atual.girada) return !candidata.girada;
  return candidata.idade < atual.idade;
}

/** Melhor orientação que cabe em um retângulo livre de `wLivre × hLivre`, ou `null` se nenhuma cabe. */
function melhorOrientacao(
  peca: PecaParaCorte,
  wLivre: number,
  hLivre: number,
  orientacoes: readonly boolean[],
): OrientacaoEscolhida | null {
  let melhor: OrientacaoEscolhida | null = null;
  for (const girada of orientacoes) {
    const w = girada ? peca.largura : peca.comprimento;
    const h = girada ? peca.comprimento : peca.largura;
    if (w > wLivre + TOL || h > hLivre + TOL) continue;
    const sobraCurta = Math.min(wLivre - w, hLivre - h);
    const sobraLonga = Math.max(wLivre - w, hLivre - h);
    const candidata: OrientacaoEscolhida = { girada, sobraCurta, sobraLonga };
    if (orientacaoMelhor(candidata, melhor)) melhor = candidata;
  }
  return melhor;
}

/** Procura a melhor posição nas chapas já abertas (da primeira à última, retângulos na ordem de criação). */
function melhorPosicao(
  peca: PecaParaCorte,
  chapas: readonly ChapaAberta[],
  orientacoes: readonly boolean[],
): Escolha | null {
  let melhor: Escolha | null = null;
  for (let ci = 0; ci < chapas.length; ci++) {
    const aberta = chapas[ci]!;
    for (let ri = 0; ri < aberta.livres.length; ri++) {
      const retangulo = aberta.livres[ri]!;
      const orientacao = melhorOrientacao(peca, retangulo.w, retangulo.h, orientacoes);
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

function abrirChapa(chapa: ChapaParaCorte, contador: ContadorIdade): ChapaAberta {
  const w = chapa.largura - 2 * chapa.refilo;
  const h = chapa.altura - 2 * chapa.refilo;
  return {
    livres: [novoRetangulo(chapa.refilo, chapa.refilo, w, h, contador)],
    posicoes: [],
    areaUsada: 0,
  };
}

/** Coloca a peça no canto inferior esquerdo do retângulo escolhido e o divide em DIREITA e ACIMA. Devolve a área ocupada. */
function colocarPeca(
  chapas: ChapaAberta[],
  escolha: Escolha,
  indice: number,
  peca: PecaParaCorte,
  kerf: number,
  contador: ContadorIdade,
  divisao: DivisaoDeCorte,
): number {
  const aberta = chapas[escolha.chapa]!;
  const livre = aberta.livres[escolha.retangulo]!;
  const girada = escolha.girada;
  const w = girada ? peca.largura : peca.comprimento;
  const h = girada ? peca.comprimento : peca.largura;

  aberta.livres.splice(escolha.retangulo, 1);
  aberta.posicoes.push({ peca: indice, x: livre.x, y: livre.y, w, h, girada });
  aberta.areaUsada += w * h;

  const sobraW = livre.w - w - kerf;
  const sobraH = livre.h - h - kerf;
  const direitaPrimeiro = divisaoDireita(divisao, livre.w - w, livre.h - h);
  if (direitaPrimeiro) {
    if (sobraW > 0) aberta.livres.push(novoRetangulo(livre.x + w + kerf, livre.y, sobraW, h, contador));
    if (sobraH > 0) aberta.livres.push(novoRetangulo(livre.x, livre.y + h + kerf, livre.w, sobraH, contador));
  } else {
    if (sobraW > 0) aberta.livres.push(novoRetangulo(livre.x + w + kerf, livre.y, sobraW, livre.h, contador));
    if (sobraH > 0) aberta.livres.push(novoRetangulo(livre.x, livre.y + h + kerf, w, sobraH, contador));
  }

  return w * h;
}

/** `true` quando a sobra da direita fica só com a altura da peça (divisão original). */
function divisaoDireita(divisao: DivisaoDeCorte, folgaW: number, folgaH: number): boolean {
  if (divisao === 'direita') return true;
  if (divisao === 'acima') return false;
  if (divisao === 'curta') return folgaW < folgaH;
  return !(folgaW < folgaH);
}

/** Índices por área decrescente, depois comprimento decrescente, depois índice crescente (ordem `area`); as outras ordens trocam a chave principal. */
function ordemDeCorte(pecas: readonly PecaParaCorte[], ordem: OrdemDeCorte): number[] {
  const indices = pecas.map((_, indice) => indice);
  const chave = (p: PecaParaCorte): number[] => {
    if (ordem === 'comprimento') return [p.comprimento, p.largura];
    if (ordem === 'largura') return [p.largura, p.comprimento];
    if (ordem === 'perimetro') return [p.comprimento + p.largura, p.comprimento * p.largura];
    return [p.comprimento * p.largura, p.comprimento];
  };
  indices.sort((a, b) => {
    const ka = chave(pecas[a]!);
    const kb = chave(pecas[b]!);
    for (let i = 0; i < ka.length; i++) {
      if (Math.abs(ka[i]! - kb[i]!) > TOL) return kb[i]! - ka[i]!;
    }
    return a - b;
  });
  return indices;
}

/**
 * Orientações permitidas de uma peça: sem veio na chapa (`chapa.veio` falso), ou peça com veio 'livre' ou `null`: as duas
 * (comprimento ao longo de X, e girada). Com veio na chapa: 'comprimento' só com o comprimento ao longo de X; 'largura' só girada
 * (comprimento ao longo de Y). Devolve as orientações como `girada: boolean`, a não girada primeiro.
 */
export function orientacoesPermitidas(p: PecaParaCorte, chapa: ChapaParaCorte): boolean[] {
  if (!chapa.veio) return [false, true];
  if (p.veio === 'comprimento') return [false];
  if (p.veio === 'largura') return [true];
  return [false, true];
}

function ehPecaDeContorno(peca: PecaParaCorte): boolean {
  return Array.isArray(peca.contorno) && peca.contorno.length >= 6;
}

function planoGuilhotina(
  pecas: readonly PecaParaCorte[],
  chapa: ChapaParaCorte,
  variante: VarianteCorte,
  indicesOriginais?: readonly number[],
): PlanoCorte {
  const ordem = variante.ordem ?? 'area';
  const divisao = variante.divisao ?? 'direita';
  const chapas: ChapaAberta[] = [];
  const naoCouberam: number[] = [];
  const contador: ContadorIdade = { valor: 0 };
  let areaPecas = 0;
  const original = (indice: number): number => indicesOriginais?.[indice] ?? indice;

  for (const indice of ordemDeCorte(pecas, ordem)) {
    const peca = pecas[indice]!;
    const orientacoes = orientacoesPermitidas(peca, chapa);
    let escolha = melhorPosicao(peca, chapas, orientacoes);

    if (escolha === null) {
      const wUtil = chapa.largura - 2 * chapa.refilo;
      const hUtil = chapa.altura - 2 * chapa.refilo;
      const orientacao = melhorOrientacao(peca, wUtil, hUtil, orientacoes);
      if (orientacao === null) {
        naoCouberam.push(original(indice));
        continue;
      }
      chapas.push(abrirChapa(chapa, contador));
      const aberta = chapas[chapas.length - 1]!;
      escolha = {
        chapa: chapas.length - 1,
        retangulo: 0,
        girada: orientacao.girada,
        sobraCurta: orientacao.sobraCurta,
        sobraLonga: orientacao.sobraLonga,
        idade: aberta.livres[0]!.idade,
      };
    }

    areaPecas += colocarPeca(chapas, escolha, original(indice), peca, chapa.kerf, contador, divisao);
  }

  const areaUtil = (chapa.largura - 2 * chapa.refilo) * (chapa.altura - 2 * chapa.refilo);
  const areaChapas = chapas.length * areaUtil;
  naoCouberam.sort((a, b) => a - b);

  return {
    chapas: chapas.map((aberta) => ({ posicoes: aberta.posicoes, areaUsada: aberta.areaUsada })),
    naoCouberam,
    areaPecas,
    areaChapas,
    aproveitamento: areaChapas > 0 ? areaPecas / areaChapas : 0,
  };
}

function planoMisto(pecas: readonly PecaParaCorte[], chapa: ChapaParaCorte, variante: VarianteCorte): PlanoCorte {
  const retas: PecaParaCorte[] = [];
  const retasIdx: number[] = [];
  const livres: PecaParaCorte[] = [];
  const livresIdx: number[] = [];
  pecas.forEach((peca, indice) => {
    if (ehPecaDeContorno(peca)) {
      livres.push(peca);
      livresIdx.push(indice);
    } else {
      retas.push(peca);
      retasIdx.push(indice);
    }
  });
  const base: PlanoCorte = retas.length > 0
    ? planoGuilhotina(retas, chapa, variante, retasIdx)
    : { chapas: [], naoCouberam: [], areaPecas: 0, areaChapas: 0, aproveitamento: 0 };
  const dasLivres = planoDeCorteLivre(livres, chapa, { origem: livresIdx, margem: chapa.margem });
  const wUtil = chapa.largura - 2 * chapa.refilo;
  const hUtil = chapa.altura - 2 * chapa.refilo;
  const util = Math.max(0, wUtil) * Math.max(0, hUtil);
  const baseChapas: ChapaCortada[] = base.chapas.map((cortada) => ({
    ...cortada,
    areaEnvolventes: cortada.areaUsada,
    areaUtil: util,
    sobra: Math.max(0, util - cortada.areaUsada),
    aproveitamento: util > 0 ? cortada.areaUsada / util : 0,
  }));
  const chapas = [...baseChapas, ...dasLivres.chapas];
  const naoCouberam = [...base.naoCouberam, ...dasLivres.naoCouberam].sort((a, b) => a - b);
  const areaPecas = base.areaPecas + dasLivres.areaPecas;
  const areaChapas = chapas.length * util;
  return {
    chapas,
    naoCouberam,
    areaPecas,
    areaChapas,
    aproveitamento: areaChapas > 0 ? areaPecas / areaChapas : 0,
    sobra: Math.max(0, areaChapas - areaPecas),
    areaEnvolventes: base.areaPecas + (dasLivres.areaEnvolventes ?? dasLivres.areaPecas),
  };
}

/**
 * Plano de corte guilhotina com kerf. Método (siga-o para a saída ser idêntica no Rust): ordene os índices por área decrescente (empate: comprimento
 * decrescente, depois índice crescente). Cada chapa nova começa com UM retângulo livre (a área útil). Para cada peça, na ordem, procure, nas chapas já
 * abertas (da primeira à última) e dentro de cada uma nos retângulos livres (na ordem em que foram criados), a melhor posição pelo critério "melhor
 * lado curto": para cada orientação permitida em que a peça cabe no retângulo, o sobrante do lado curto `min(Wlivre − w, Hlivre − h)`; vence o menor
 * sobrante, depois o menor sobrante do lado longo, depois a orientação não girada, depois o retângulo mais antigo. Se nenhuma chapa aberta serve, abra
 * uma nova; se a peça não cabe nem na chapa nova, vai para `naoCouberam`. A peça é colocada no canto inferior esquerdo do retângulo livre escolhido e
 * este é dividido em dois retângulos guilhotinados, descontando o kerf: DIREITA = `(x + w + kerf, y, Wlivre − w − kerf, h)` (se a largura sobrante for
 * maior que 0) e ACIMA = `(x, y + h + kerf, Wlivre, Hlivre − h − kerf)` (se a altura sobrante for maior que 0); a divisão é sempre nesta ordem
 * (primeiro DIREITA, depois ACIMA) e retângulos de largura ou altura ≤ 0 não são criados. O resultado lista as chapas na ordem de abertura e as posições na ordem de colocação.
 * Peças com `contorno` (contorno livre) não passam pela guilhotina: o plano misto mantém as peças retas com as mesmas posições
 * deste método e acrescenta as livres pelo nesting por caixa envolvente (`planoDeCorteLivre.ts`).
 */
export function planoDeCorte(pecas: readonly PecaParaCorte[], chapa: ChapaParaCorte, variante: VarianteCorte = {}): PlanoCorte {
  if (!pecas.some(ehPecaDeContorno)) return planoGuilhotina(pecas, chapa, variante);
  return planoMisto(pecas, chapa, variante);
}

/**
 * Medida de CORTE de uma linha: a medida final menos a espessura das fitas dos dois lados opostos. `espessurasFita`
 * mapeia id de fita → espessura em mm; fita sem espessura conhecida não desconta. Nunca devolve medida negativa.
 */
export function medidaDeCorteDaLinha(
  linha: Pick<LinhaLista, 'comprimento' | 'largura' | 'fita'>,
  espessurasFita: Readonly<Record<string, number>> = {},
): { comprimento: number; largura: number } {
  const espessura = (lado: 'c1' | 'c2' | 'l1' | 'l2'): number => {
    const id = linha.fita[lado];
    if (id === null) return 0;
    const valor = espessurasFita[id];
    return typeof valor === 'number' && Number.isFinite(valor) && valor > 0 ? valor : 0;
  };
  return {
    comprimento: Math.max(0, linha.comprimento - espessura('c1') - espessura('c2')),
    largura: Math.max(0, linha.largura - espessura('l1') - espessura('l2')),
  };
}

/**
 * Uma `PecaParaCorte` por UNIDADE de cada linha (`quantidade` vezes), com `id` = `<nome> #<k>` (k de 1 a quantidade), na ordem das linhas.
 * Com `espessurasFita` (id → mm), a medida de corte já desconta a fita dos lados opostos (ver `medidaDeCorteDaLinha`).
 */
export function pecasParaCorte(
  linhas: readonly LinhaLista[],
  espessurasFita: Readonly<Record<string, number>> = {},
): PecaParaCorte[] {
  const pecas: PecaParaCorte[] = [];
  for (const linha of linhas) {
    const medida = medidaDeCorteDaLinha(linha, espessurasFita);
    const contorno = linha.contorno !== undefined && linha.contorno !== null && linha.contorno.length >= 6
      ? [...linha.contorno]
      : undefined;
    for (let k = 1; k <= linha.quantidade; k++) {
      pecas.push({
        id: `${linha.nome} #${k}`,
        comprimento: medida.comprimento,
        largura: medida.largura,
        veio: linha.veio,
        ...(contorno !== undefined ? { contorno } : {}),
      });
    }
  }
  return pecas;
}
