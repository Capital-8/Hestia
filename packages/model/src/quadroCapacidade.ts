/*
 * Capacidade física dos trilhos e fileiras do quadro de distribuição (ficha elet-trilhos-capacidade).
 *
 * Fontes de verdade puras para: largura útil do trilho (largura do espelho menos margens laterais e faixa lateral de
 * fiação/barramento), posições DIN que cabem por fileira, passo vertical mínimo entre fileiras (altura do módulo +
 * canal de fio acima e abaixo), altura mínima para N fileiras com as faixas de barramento de topo e base, capacidade
 * total e sugestão inversa de L/A mínimos. Todas as medidas em milímetros e valores típicos de mercado (conferir),
 * sem marcas nem nomes de normas. A tabela típica de tamanhos é gerada por estas funções a partir de (fileiras,
 * posições por fileira) e folgas de projeto; os valores de referência locais estão em docs/familias-parametricas/
 * QUADRO-CAPACIDADE.md.
 */

/** Largura de um módulo DIN (1 polo), em mm. CONFERIR: valor típico de mercado. */
export const LARGURA_MODULO_DIN_MM = 18;
/** Altura instalada típica do disjuntor de 1 a 3 polos, em mm. CONFERIR: valor típico de mercado. */
export const ALTURA_MODULO_PADRAO_MM = 83;
/** Altura instalada típica de DR/DPS/seccionador/contator, em mm. CONFERIR: valor típico de mercado. */
export const ALTURA_MODULO_ALTA_MM = 90;
/** Altura instalada típica de módulos altos (geral/medidor/voltímetro), em mm. CONFERIR: valor típico de mercado. */
export const ALTURA_MODULO_MAXIMO_MM = 100;
/** Profundidade instalada típica do módulo DIN, em mm. CONFERIR: valor típico de mercado. */
export const PROFUNDIDADE_MODULO_MM = 70;
/** Alias legível da profundidade do módulo DIN. */
export const PROFUNDIDADE_MODULO_DIN_MM = PROFUNDIDADE_MODULO_MM;

/** Margem lateral mínima do espelho até o início da faixa de fiação/barramento, de cada lado, em mm. CONFERIR. */
export const MARGEM_LATERAL_MINIMA_QUADRO_MM = 8;
/** Faixa lateral reservada a fiação/barramento vertical, de cada lado, em mm. CONFERIR: valor típico de mercado. */
export const FAIXA_LATERAL_FIACAO_QUADRO_MM = 18;
/** Canal de fio mínimo acima e abaixo de cada fileira, em mm; editável por projeto. CONFERIR: valor típico de mercado. */
export const CANAL_FIO_FILEIRA_MM = 30;
/** Faixa de barramento/bornes reservada de cada lado (topo e base), em mm; editável. CONFERIR: valor típico de mercado. */
export const FAIXA_BARRAMENTO_LADO_MM = 45;
/** Profundidade da caixa de embutir (corpo 90 + tampa 18) e de sobrepor, em mm. CONFERIR: valor típico de mercado. */
export const PROFUNDIDADE_QUADRO_EMBUTIR_MM = 108;
export const PROFUNDIDADE_QUADRO_SOBREPOR_MM = 100;
/** Diâmetro típico do condutor e folga entre fios paralelos no canal, em mm (relatório de ocupação). CONFERIR. */
export const DIAMETRO_CABO_TIPICO_MM = 3.5;
export const FOLGA_ENTRE_CABOS_MM = 1.5;

export interface MargensLateraisQuadroMm {
  /** Margem lateral mínima de cada lado (mm). */
  margemLateralMm?: number;
  /** Faixa lateral de fiação/barramento de cada lado (mm). */
  faixaFiacaoMm?: number;
  /** Alias de `margemLateralMm`. */
  margemLateral?: number;
  /** Alias de `faixaFiacaoMm`. */
  faixaFiacao?: number;
}

export const MARGENS_LATERAIS_PADRAO_QUADRO: Required<Pick<MargensLateraisQuadroMm, 'margemLateralMm' | 'faixaFiacaoMm'>> = {
  margemLateralMm: MARGEM_LATERAL_MINIMA_QUADRO_MM,
  faixaFiacaoMm: FAIXA_LATERAL_FIACAO_QUADRO_MM,
};

function margensEfetivas(margens: MargensLateraisQuadroMm | number = {}): { margemLateralMm: number; faixaFiacaoMm: number } {
  if (typeof margens === 'number') {
    return { margemLateralMm: Math.max(0, Number.isFinite(margens) ? margens : MARGEM_LATERAL_MINIMA_QUADRO_MM), faixaFiacaoMm: 0 };
  }
  const lateral = margens.margemLateralMm ?? margens.margemLateral ?? MARGEM_LATERAL_MINIMA_QUADRO_MM;
  const faixa = margens.faixaFiacaoMm ?? margens.faixaFiacao ?? FAIXA_LATERAL_FIACAO_QUADRO_MM;
  return {
    margemLateralMm: Math.max(0, Number.isFinite(lateral) ? lateral : MARGEM_LATERAL_MINIMA_QUADRO_MM),
    faixaFiacaoMm: Math.max(0, Number.isFinite(faixa) ? faixa : FAIXA_LATERAL_FIACAO_QUADRO_MM),
  };
}

/**
 * Largura útil do trilho (mm): `L − 2 × (margem lateral + faixa lateral de fiação/barramento)`.
 * É a largura do espelho tirando as margens laterais mínimas e as faixas laterais reservadas de cada lado.
 */
export function larguraUtilDoTrilho(L: number, margens: MargensLateraisQuadroMm | number = {}): number {
  const { margemLateralMm, faixaFiacaoMm } = margensEfetivas(margens);
  const total = 2 * (margemLateralMm + faixaFiacaoMm);
  return Math.max(0, (Number.isFinite(L) ? L : 0) - total);
}

/** Margem total consumida pelos dois lados (margem lateral + faixa de fiação, ida e volta), em mm. */
export function margemLateralTotalQuadroMm(margens: MargensLateraisQuadroMm | number = {}): number {
  const { margemLateralMm, faixaFiacaoMm } = margensEfetivas(margens);
  return 2 * (margemLateralMm + faixaFiacaoMm);
}

/** Posições DIN de 18 mm que cabem na largura útil do espelho: `floor(larguraUtil(L, margens) / 18)`. */
export function posicoesQueCabemNoTrilho(L: number, margens: MargensLateraisQuadroMm | number = {}): number {
  return Math.max(0, Math.floor((larguraUtilDoTrilho(L, margens) + 1e-9) / LARGURA_MODULO_DIN_MM));
}

export interface OpcoesFileiraQuadroMm {
  /** Altura do módulo considerada (padrão 83 mm; use 90/100 para módulos mais altos). */
  alturaModuloMm?: number;
  /** Canal de fio acima da fileira (mm); padrão 30. */
  canalAcimaMm?: number;
  /** Canal de fio abaixo da fileira (mm); padrão 30. */
  canalAbaixoMm?: number;
}

function numeroOu(valor: unknown, padrao: number): number {
  const n = typeof valor === 'number' ? valor : Number(valor);
  return Number.isFinite(n) ? n : padrao;
}

/**
 * Passo vertical mínimo entre eixos de fileiras (mm):
 * `altura do módulo + canal de fio acima + canal de fio abaixo` (padrão 83 + 30 + 30 = 143 mm).
 */
export function passoMinimoEntreFileiras(opcoes: number | OpcoesFileiraQuadroMm = {}): number {
  const o: OpcoesFileiraQuadroMm = typeof opcoes === 'number' ? { alturaModuloMm: opcoes } : opcoes;
  const altura = Math.max(0, numeroOu(o.alturaModuloMm, ALTURA_MODULO_PADRAO_MM));
  const acima = Math.max(0, numeroOu(o.canalAcimaMm, CANAL_FIO_FILEIRA_MM));
  const abaixo = Math.max(0, numeroOu(o.canalAbaixoMm, CANAL_FIO_FILEIRA_MM));
  return altura + acima + abaixo;
}

export interface BandasBarramentoQuadroMm {
  /** Faixa superior (mm); ausente = `FAIXA_BARRAMENTO_LADO_MM`. */
  topo?: number;
  /** Faixa inferior (mm); ausente = `FAIXA_BARRAMENTO_LADO_MM`. */
  base?: number;
  /** Aliases. */
  superior?: number;
  inferior?: number;
  /** Faixa igual dos dois lados (mm). */
  cadaLado?: number;
}

function bandasEfetivas(bandas: number | BandasBarramentoQuadroMm | undefined): { topo: number; base: number } {
  if (typeof bandas === 'number') {
    const v = Math.max(0, numeroOu(bandas, FAIXA_BARRAMENTO_LADO_MM));
    return { topo: v, base: v };
  }
  const b = bandas ?? {};
  const cada = b.cadaLado !== undefined ? Math.max(0, numeroOu(b.cadaLado, FAIXA_BARRAMENTO_LADO_MM)) : undefined;
  const topo = b.topo ?? b.superior ?? cada ?? FAIXA_BARRAMENTO_LADO_MM;
  const base = b.base ?? b.inferior ?? cada ?? FAIXA_BARRAMENTO_LADO_MM;
  return { topo: Math.max(0, numeroOu(topo, FAIXA_BARRAMENTO_LADO_MM)), base: Math.max(0, numeroOu(base, FAIXA_BARRAMENTO_LADO_MM)) };
}

/**
 * Altura mínima do espelho para `fileiras` fileiras de módulos (mm):
 * `bandaTopo + bandaBase + alturaMódulo + (fileiras − 1) × passoMinimoEntreFileiras`.
 * As faixas de topo/base já acomodam o canal externo; entre fileiras ficam os dois canais (acima e abaixo).
 */
export function alturaMinimaParaFileiras(
  fileiras: number,
  bandas: number | BandasBarramentoQuadroMm = FAIXA_BARRAMENTO_LADO_MM,
  opcoes: OpcoesFileiraQuadroMm = {},
): number {
  const n = Math.max(1, Math.round(numeroOu(fileiras, 1)));
  const { topo, base } = bandasEfetivas(bandas);
  const altura = Math.max(0, numeroOu(opcoes.alturaModuloMm, ALTURA_MODULO_PADRAO_MM));
  const passo = passoMinimoEntreFileiras(opcoes);
  return topo + base + altura + (n - 1) * passo;
}

/** Quantas fileiras cabem na altura A (mm) com as faixas e o passo mínimo; 0 quando nem uma fileira cabe. */
export function fileirasQueCabemNaAltura(
  A: number,
  bandas: number | BandasBarramentoQuadroMm = FAIXA_BARRAMENTO_LADO_MM,
  opcoes: OpcoesFileiraQuadroMm = {},
): number {
  const min1 = alturaMinimaParaFileiras(1, bandas, opcoes);
  const a = Number.isFinite(A) ? A : 0;
  if (a + 1e-6 < min1) return 0;
  const passo = passoMinimoEntreFileiras(opcoes);
  if (!(passo > 0)) return 1;
  return 1 + Math.floor((a - min1 + 1e-6) / passo);
}

/** Largura mínima do espelho para `posicoes` posições DIN numa fileira: `posicoes × 18 + margens totais`. */
export function larguraMinimaParaPosicoes(posicoes: number, margens: MargensLateraisQuadroMm | number = {}): number {
  const n = Math.max(0, Math.round(numeroOu(posicoes, 0)));
  return n * LARGURA_MODULO_DIN_MM + margemLateralTotalQuadroMm(margens);
}

export interface TrilhoComprimentoLike {
  comprimentoModulos?: number;
  comprimento?: number;
}

export interface OpcoesCapacidadeQuadroMm extends OpcoesFileiraQuadroMm {
  margens?: MargensLateraisQuadroMm | number;
  bandas?: number | BandasBarramentoQuadroMm;
  /** Comprimentos explícitos por trilho (módulos). */
  trilhosConfig?: readonly (number | TrilhoComprimentoLike)[];
}

/**
 * Capacidade total de posições DIN (fonte única): `min(trilhos, fileirasQueCabemNaAltura(A)) ×
 * min(comprimentos, posicoesQueCabemNoTrilho(L))` somando cada fileira. `trilhos` pode ser o número de fileiras, uma
 * lista de comprimentos em módulos ou a lista de trilhos configurados (`comprimentoModulos`).
 */
export function capacidadeTotal(
  L: number,
  A: number,
  trilhos: number | readonly (number | TrilhoComprimentoLike)[],
  opcoes: OpcoesCapacidadeQuadroMm = {},
): number {
  const larguraCap = posicoesQueCabemNoTrilho(L, opcoes.margens ?? {});
  const maxFileiras = fileirasQueCabemNaAltura(A, opcoes.bandas ?? FAIXA_BARRAMENTO_LADO_MM, opcoes);
  const lista: number[] = Array.isArray(trilhos)
    ? trilhos.map((t) => {
        if (typeof t === 'number') return Math.max(0, Math.round(t));
        const c = t.comprimentoModulos ?? t.comprimento ?? 0;
        return Math.max(0, Math.round(numeroOu(c, 0)));
      })
    : Array.from({ length: Math.max(0, Math.round(numeroOu(trilhos, 0))) }, () => larguraCap);
  if (lista.length === 0) return 0;
  const usar = Math.min(lista.length, maxFileiras);
  let total = 0;
  for (let i = 0; i < usar; i++) total += Math.min(larguraCap, lista[i]!);
  return total;
}

/** Capacidade por trilho (posições efetivas que cabem em largura e altura), na ordem dos trilhos. */
export function capacidadesPorTrilho(
  L: number,
  A: number,
  trilhos: number | readonly (number | TrilhoComprimentoLike)[],
  opcoes: OpcoesCapacidadeQuadroMm = {},
): number[] {
  const larguraCap = posicoesQueCabemNoTrilho(L, opcoes.margens ?? {});
  const maxFileiras = fileirasQueCabemNaAltura(A, opcoes.bandas ?? FAIXA_BARRAMENTO_LADO_MM, opcoes);
  const lista: number[] = Array.isArray(trilhos)
    ? trilhos.map((t) => {
        if (typeof t === 'number') return Math.max(0, Math.round(t));
        const c = t.comprimentoModulos ?? t.comprimento ?? 0;
        return Math.max(0, Math.round(numeroOu(c, 0)));
      })
    : Array.from({ length: Math.max(0, Math.round(numeroOu(trilhos, 0))) }, () => larguraCap);
  return lista.map((c, i) => (i < maxFileiras ? Math.min(larguraCap, c) : 0));
}

export interface SugestaoDimensoesQuadro {
  /** Largura mínima sugerida, em mm. */
  L: number;
  /** Altura mínima sugerida, em mm. */
  A: number;
  fileiras: number;
  posicoesPorFileira: number;
  posicoesPorTrilho: number;
  capacidade: number;
}

/** Inverso: sugere L e A mínimos (mm) a partir de (fileiras × posições por fileira). */
export function sugerirDimensoesMinimas(
  fileiras: number,
  posicoesPorFileira: number,
  opcoes: OpcoesCapacidadeQuadroMm & { folgaLateralMm?: number; folgaVerticalMm?: number } = {},
): SugestaoDimensoesQuadro {
  const n = Math.max(1, Math.round(numeroOu(fileiras, 1)));
  const p = Math.max(1, Math.round(numeroOu(posicoesPorFileira, 1)));
  const margens = opcoes.margens ?? {};
  const bandas = opcoes.bandas ?? FAIXA_BARRAMENTO_LADO_MM;
  const L = Math.ceil(larguraMinimaParaPosicoes(p, margens) + Math.max(0, numeroOu(opcoes.folgaLateralMm, 0)));
  const A = Math.ceil(alturaMinimaParaFileiras(n, bandas, opcoes) + Math.max(0, numeroOu(opcoes.folgaVerticalMm, 0)));
  return { L, A, fileiras: n, posicoesPorFileira: p, posicoesPorTrilho: p, capacidade: n * p };
}

/** Alias descritivo do inverso. */
export function dimensoesMinimasParaFileirasEPosicoes(
  fileiras: number,
  posicoesPorFileira: number,
  opcoes: OpcoesCapacidadeQuadroMm & { folgaLateralMm?: number; folgaVerticalMm?: number } = {},
): SugestaoDimensoesQuadro {
  return sugerirDimensoesMinimas(fileiras, posicoesPorFileira, opcoes);
}

export interface FolgasDimensoesTipicasQuadroMm {
  folgaLateralMm?: number;
  folgaVerticalMm?: number;
  profundidadeMm?: number;
  margens?: MargensLateraisQuadroMm | number;
  bandas?: number | BandasBarramentoQuadroMm;
  opcoesFileira?: OpcoesFileiraQuadroMm;
}

export interface DimensoesTipicasGeradas {
  L: number;
  A: number;
  P: number;
  trilhos: number;
  posicoesPorTrilho: number;
  posicoes: number;
}

/** Gera L/A/P, fileiras e posições por fileira a partir de (fileiras, posições por fileira) e folgas de projeto. */
export function dimensoesTipicasPorFileiras(
  fileiras: number,
  posicoesPorFileira: number,
  folgas: FolgasDimensoesTipicasQuadroMm = {},
): DimensoesTipicasGeradas {
  const n = Math.max(1, Math.round(numeroOu(fileiras, 1)));
  const p = Math.max(1, Math.round(numeroOu(posicoesPorFileira, 1)));
  const margens = folgas.margens ?? {};
  const bandas = folgas.bandas ?? FAIXA_BARRAMENTO_LADO_MM;
  const opcoesFileira = folgas.opcoesFileira ?? {};
  const L = Math.ceil(larguraMinimaParaPosicoes(p, margens) + Math.max(0, numeroOu(folgas.folgaLateralMm, 0)));
  const A = Math.ceil(alturaMinimaParaFileiras(n, bandas, opcoesFileira) + Math.max(0, numeroOu(folgas.folgaVerticalMm, 0)));
  const P = numeroOu(folgas.profundidadeMm, PROFUNDIDADE_QUADRO_EMBUTIR_MM);
  return { L, A, P, trilhos: n, posicoesPorTrilho: p, posicoes: n * p };
}

export interface EspecificacaoTipicaQuadro {
  fileiras: number;
  posicoesPorFileira: number;
  folgaLateralMm: number;
  folgaVerticalMm: number;
}

/*
 * Especificações da tabela típica: cada tamanho vem de (fileiras, posições por fileira) + folga de projeto, e o
 * resultado são as medidas da tampa de um quadro de embutir (o corpo é 20 mm menor em largura e altura): largura
 * 130 + 18 × posições por fileira; altura 286, 436 e 626 mm com 1, 2 e 3 fileiras (776 com 4: 150 mm entre trilhos).
 */
export const ESPECIFICACOES_TIPICAS_QUADRO: Readonly<Record<number, EspecificacaoTipicaQuadro>> = {
  4: { fileiras: 1, posicoesPorFileira: 4, folgaLateralMm: 78, folgaVerticalMm: 113 },
  8: { fileiras: 1, posicoesPorFileira: 8, folgaLateralMm: 78, folgaVerticalMm: 113 },
  12: { fileiras: 1, posicoesPorFileira: 12, folgaLateralMm: 78, folgaVerticalMm: 113 },
  18: { fileiras: 1, posicoesPorFileira: 18, folgaLateralMm: 78, folgaVerticalMm: 113 },
  24: { fileiras: 2, posicoesPorFileira: 12, folgaLateralMm: 78, folgaVerticalMm: 120 },
  36: { fileiras: 2, posicoesPorFileira: 18, folgaLateralMm: 78, folgaVerticalMm: 120 },
  54: { fileiras: 3, posicoesPorFileira: 18, folgaLateralMm: 78, folgaVerticalMm: 167 },
  72: { fileiras: 4, posicoesPorFileira: 18, folgaLateralMm: 78, folgaVerticalMm: 174 },
  96: { fileiras: 4, posicoesPorFileira: 24, folgaLateralMm: 78, folgaVerticalMm: 174 },
};

/** Altura típica (tampa) por número de fileiras, com os trilhos centrados a 150 mm entre eixos. */
export const ALTURA_TIPICA_POR_FILEIRAS_QUADRO_MM: Readonly<Record<number, number>> = { 1: 286, 2: 436, 3: 626, 4: 776 };
/** Distância entre eixos de trilhos nos quadros de medida típica, em mm. */
export const PASSO_TIPICO_TRILHOS_QUADRO_MM = 150;

/** Tabela típica gerada (L, A, P=108, trilhos, posições por trilho e total) para os tamanhos de catálogo. */
export const DIMENSOES_TIPICAS_GERADAS_QUADRO: Readonly<Record<number, DimensoesTipicasGeradas>> = Object.fromEntries(
  Object.entries(ESPECIFICACOES_TIPICAS_QUADRO).map(([chave, spec]) => [
    Number(chave),
    { ...dimensoesTipicasPorFileiras(spec.fileiras, spec.posicoesPorFileira, { folgaLateralMm: spec.folgaLateralMm, folgaVerticalMm: spec.folgaVerticalMm, profundidadeMm: PROFUNDIDADE_QUADRO_EMBUTIR_MM }), posicoes: Number(chave) },
  ]),
);

export interface CapacidadeGeometricaQuadro {
  L: number;
  A: number;
  trilhos: number;
  posicoesPorTrilho: number;
}

export interface ResultadoCapacidadeGeometricaQuadro {
  ok: boolean;
  L: number;
  A: number;
  fileiras: number;
  posicoesPorTrilho: number;
  /** Capacidade total efetiva (posições DIN) das fileiras que cabem. */
  capacidade: number;
  /** Dimensões mínimas sugeridas (mm). */
  sugestao: { L: number; A: number };
  /** Mensagem padronizada de aviso quando a geometria não comporta as fileiras/posições. */
  mensagem?: string;
}

/**
 * Confere se L × A comporta `trilhos` fileiras de `posicoesPorTrilho` posições dentro da largura útil, do passo
 * mínimo entre fileiras e das faixas de barramento. Devolve também a sugestão de L/A mínimos.
 */
export function conferirCapacidadeGeometricaQuadro(
  dim: CapacidadeGeometricaQuadro,
  opcoes: OpcoesCapacidadeQuadroMm = {},
): ResultadoCapacidadeGeometricaQuadro {
  const fileiras = Math.max(1, Math.round(numeroOu(dim.trilhos, 1)));
  const p = Math.max(1, Math.round(numeroOu(dim.posicoesPorTrilho, 1)));
  const L = Number.isFinite(dim.L) ? dim.L : 0;
  const A = Number.isFinite(dim.A) ? dim.A : 0;
  const margens = opcoes.margens ?? {};
  const bandas = opcoes.bandas ?? FAIXA_BARRAMENTO_LADO_MM;
  const Lmin = Math.ceil(larguraMinimaParaPosicoes(p, margens));
  const Amin = Math.ceil(alturaMinimaParaFileiras(fileiras, bandas, opcoes));
  const ok = L + 1e-6 >= Lmin && A + 1e-6 >= Amin;
  const sugestao = { L: Lmin, A: Amin };
  const capacidade = capacidadeTotal(L, A, fileiras, opcoes);
  if (ok) return { ok, L, A, fileiras, posicoesPorTrilho: p, capacidade, sugestao };
  return {
    ok,
    L,
    A,
    fileiras,
    posicoesPorTrilho: p,
    capacidade,
    sugestao,
    mensagem: `Este quadro não comporta ${fileiras} fileiras de ${p} posições com ${Math.round(L)} × ${Math.round(A)} mm; sugestão: L >= ${Lmin}, A >= ${Amin}.`,
  };
}

/** Número máximo de fios paralelos num canal de fio: `floor(canal / (diâmetro + folga))`. */
export function fiosParalelosNoCanal(canalMm: number, diametroMm = DIAMETRO_CABO_TIPICO_MM, folgaMm = FOLGA_ENTRE_CABOS_MM): number {
  const passo = Math.max(1e-6, numeroOu(diametroMm, DIAMETRO_CABO_TIPICO_MM) + Math.max(0, numeroOu(folgaMm, FOLGA_ENTRE_CABOS_MM)));
  return Math.max(0, Math.floor(Math.max(0, numeroOu(canalMm, CANAL_FIO_FILEIRA_MM)) / passo));
}

/**
 * Relatório de ocupação dos canais de fio (não bloqueia): máximo de fios paralelos por canal e quanto isso representa
 * por módulo da fileira, para o condutor típico.
 */
export function relatorioCanalDeFios(
  posicoesPorFileira: number,
  canalMm = CANAL_FIO_FILEIRA_MM,
  diametroMm = DIAMETRO_CABO_TIPICO_MM,
  folgaMm = FOLGA_ENTRE_CABOS_MM,
): { canalMm: number; fiosPorCanal: number; posicoesPorFileira: number; fiosPorModulo: number; atendeDoisPorModulo: boolean } {
  const p = Math.max(1, Math.round(numeroOu(posicoesPorFileira, 1)));
  const fios = fiosParalelosNoCanal(canalMm, diametroMm, folgaMm);
  const fiosPorModulo = fios / p;
  return { canalMm, fiosPorCanal: fios, posicoesPorFileira: p, fiosPorModulo, atendeDoisPorModulo: fios >= 2 * p };
}
