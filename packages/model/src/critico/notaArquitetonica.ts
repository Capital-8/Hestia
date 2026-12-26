/**
 * Nota arquitetônica de uma planta residencial, com as medidas que a justificam: proporção dos cômodos,
 * percentual de circulação, setorização, móveis que cabem, luz e ventilação, implantação e programa atendido.
 * Pura e barata: o gerador pontua muitas candidatas antes de construir, e o crítico pontua o projeto pronto com a
 * mesma função. Os limites são parâmetros recomendados, não regra legal.
 *
 * Geometria: cada ambiente é uma união de retângulos ortogonais medidos pelo EIXO das paredes.
 */

import { formatQuantity } from '../unitsFormat.ts';
import { defaultUnits, type ResolvedUnits } from '../units.ts';
import type { UsoAmbiente } from './tipos.ts';

export interface RetNota {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface AmbienteNota {
  readonly id: string;
  readonly nome: string;
  readonly uso: UsoAmbiente;
  readonly pavimento: number;
  readonly rets: readonly RetNota[];
  readonly suite?: boolean;
}

export interface LigacaoNota {
  readonly a: string;
  /** Id do outro ambiente, ou `exterior`. */
  readonly b: string;
  readonly tipo: 'porta' | 'vao' | 'aberta' | 'escada';
}

export interface JanelaNota {
  readonly ambienteId: string;
  /** Área do vão que ilumina (m²). */ // units-ok: comentário do código, não é texto de interface
  readonly area: number;
}

/** O que o cliente pediu; ausente = não se cobra. */
export interface PedidoNota {
  readonly quartos?: number;
  readonly suites?: number;
  readonly banheiros?: number;
  readonly garagem?: number;
  readonly varanda?: boolean;
  readonly closet?: boolean;
  readonly escritorio?: boolean;
  readonly lavabo?: boolean;
  readonly lavanderia?: boolean;
}

export interface ModeloNota {
  /** Unidades dos textos dos achados; ausente = padrão do programa. */
  unidades?: ResolvedUnits;
  readonly ambientes: readonly AmbienteNota[];
  readonly ligacoes: readonly LigacaoNota[];
  readonly janelas: readonly JanelaNota[];
  /** Área ocupada por escadas em cada pavimento (não conta como corredor). */
  readonly escadas?: readonly { readonly pavimento: number; readonly ret: RetNota }[];
  readonly pedido?: PedidoNota;
  /** Pilares de cada pavimento, para apontar os que ficam soltos no meio de um ambiente. */
  readonly pilares?: readonly { readonly pavimento: number; readonly x: number; readonly y: number }[];
  /** `true` quando os retângulos já são as medidas úteis (face interna), sem descontar paredes. */
  readonly medidasUteis?: boolean;
}

export type ItemNota = 'proporcao' | 'circulacao' | 'setorizacao' | 'mobiliario' | 'luz' | 'implantacao' | 'programa';

export interface AchadoNota {
  readonly item: ItemNota | 'eliminatorio';
  readonly texto: string;
  readonly ambienteIds: readonly string[];
}

export interface NotaArquitetonica {
  /** 0 a 10. Defeito eliminatório limita a 4; defeito que reprova, a `TETO_REPROVADO`; sem construção é 0. */
  readonly nota: number;
  /** A mesma média sem o teto de reprovação: o gerador compara com ela plantas que reprovam no mesmo ponto. */
  readonly semTeto?: number;
  /** Há um defeito que reprova, mesmo quando a média já fica abaixo do teto. */
  readonly reprovado?: boolean;
  readonly itens: Readonly<Record<ItemNota, number>>;
  readonly medidas: {
    readonly ambientes: number;
    readonly areaInterna: number;
    readonly areaCirculacao: number;
    readonly percentualCirculacao: number;
    readonly maiorCorredor: number;
    readonly piorProporcao: number;
    readonly ambientesAlongados: number;
    readonly moveisNaoCabem: number;
    readonly semJanela: number;
  };
  readonly achados: readonly AchadoNota[];
}

/** Peso de cada item na nota geral. */
export const PESOS_NOTA: Readonly<Record<ItemNota, number>> = {
  proporcao: 2,
  circulacao: 2,
  setorizacao: 2,
  programa: 2,
  mobiliario: 1.5,
  luz: 1,
  implantacao: 1.5,
};

/** Área de varanda (m²) a partir da qual se cobra proporção com a parte fechada. */ // units-ok: comentário do código, não é texto de interface
const VARANDA_FOLGADA = 24;

/** Meia espessura típica de parede: converte medida de eixo em medida útil. */
const PAREDE = 0.14;

/** Menor lado e maior lado úteis (m) para os móveis de cada uso com passagem, e área mínima (m²). */ // units-ok: comentário do código, não é texto de interface
const MOVEIS: Partial<Record<UsoAmbiente, { menor: number; maior: number; area: number; itens: string }>> = {
  quarto: { menor: 2.65, maior: 2.85, area: 8, itens: 'cama de casal, passagem e armário' },
  sala: { menor: 3.0, maior: 3.8, area: 15, itens: 'sofá, rack e mesa de jantar' },
  jantar: { menor: 2.6, maior: 2.9, area: 8, itens: 'mesa de seis lugares' },
  cozinha: { menor: 2.1, maior: 2.6, area: 6, itens: 'bancada, fogão, geladeira e passagem' },
  banho: { menor: 1.15, maior: 1.85, area: 2.6, itens: 'chuveiro, vaso e bancada' },
  lavabo: { menor: 0.9, maior: 1.3, area: 1.3, itens: 'vaso e cuba' },
  servico: { menor: 1.3, maior: 1.6, area: 2.4, itens: 'tanque e máquina de lavar' },
  escritorio: { menor: 2.1, maior: 2.3, area: 5.5, itens: 'mesa, cadeira e estante' },
  closet: { menor: 1.2, maior: 1.5, area: 2.2, itens: 'araras e passagem' },
  garagem: { menor: 2.75, maior: 4.9, area: 14, itens: 'carro com abertura de portas' },
  varanda: { menor: 1.4, maior: 1.8, area: 3.0, itens: 'duas poltronas' },
};

/** Área acima da qual o cômodo desperdiça construção (m²). */ // units-ok: comentário do código, não é texto de interface
const AREA_MAXIMA: Partial<Record<UsoAmbiente, number>> = {
  sala: 45,
  cozinha: 22,
  quarto: 24,
  banho: 8,
  lavabo: 4.5,
  closet: 11,
  servico: 10,
  circulacao: 24,
};

const PERMANENCIA: ReadonlySet<UsoAmbiente> = new Set(['quarto', 'sala', 'jantar', 'cozinha', 'escritorio']);
const ABERTOS: ReadonlySet<UsoAmbiente> = new Set(['varanda', 'garagem']);

const area = (r: RetNota): number => (r.x1 - r.x0) * (r.y1 - r.y0);
const areaDe = (a: AmbienteNota): number => a.rets.reduce((s, r) => s + area(r), 0);
const EPS = 1e-6;

const unicos = (v: number[]): number[] => [...v].sort((a, b) => a - b).filter((n, i, t) => i === 0 || n - t[i - 1]! > 1e-4);

/** Maior retângulo alinhado aos eixos contido na união dos retângulos (planta ortogonal). */
export function maiorRetangulo(rets: readonly RetNota[]): RetNota {
  if (rets.length === 1) return rets[0]!;
  const xs = unicos(rets.flatMap((r) => [r.x0, r.x1]));
  const ys = unicos(rets.flatMap((r) => [r.y0, r.y1]));
  const cheia = xs.slice(1).map((x1, i) => {
    const mx = (xs[i]! + x1) / 2;
    return ys.slice(1).map((y1, j) => {
      const my = (ys[j]! + y1) / 2;
      return rets.some((r) => mx > r.x0 && mx < r.x1 && my > r.y0 && my < r.y1);
    });
  });
  let melhor = rets[0]!;
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      let limite = ys.length - 1;
      for (let k = i; k < xs.length - 1; k++) {
        let l = j;
        while (l < limite && cheia[k]![l]) l++;
        limite = l;
        if (limite === j) break;
        const cand = { x0: xs[i]!, y0: ys[j]!, x1: xs[k + 1]!, y1: ys[limite]! };
        if (area(cand) > area(melhor) + EPS) melhor = cand;
      }
    }
  }
  return melhor;
}

/** Largura útil (m) abaixo da qual um pedaço de ambiente não serve para nada. */
export const LARGURA_APROVEITAVEL = 0.9;
/** Área estreita (m²) a partir da qual o braço do cômodo é sobra de planta. */ // units-ok: comentário do código, não é texto de interface
export const SOBRA_TOLERADA = 0.6;
/** Distância (m) das paredes a partir da qual um pilar está solto no ambiente. */
export const PILAR_SOLTO = 0.45;
/** Área do cômodo dividida pela do retângulo envolvente: abaixo disto o quarto é em L ou tem cauda. */
export const FORMA_QUARTO_MINIMA = 0.8;
/** Faixa mais estreita que isto dentro de um quarto é corredor, não quarto (m); e a área que já conta. */
export const LARGURA_CAUDA = 1.5;
export const AREA_CAUDA = 2.25;
/** Diferença entre a fração de circulação medida por eixo e pelas faces das paredes. */
const FOLGA_DO_EIXO = 0.006;

/** Fração do pavimento que a circulação pode ocupar sem a escada, e a área a partir da qual se cobra (m²). */ // units-ok: comentário do código, não é texto de interface
export const CIRCULACAO_MAXIMA = 0.12;
export const CIRCULACAO_COBRADA = 5;
/** Casa de um pavimento tolera um corredor curto: abaixo desta área a fração não se cobra (m²). */ // units-ok: comentário do código, não é texto de interface
export const CIRCULACAO_COBRADA_TERREA = 10;
/** Teto da nota quando há um defeito que um arquiteto reprovaria. */
export const TETO_REPROVADO = 6.5;

/** Área da união que nenhum retângulo `largura` × `largura` alcança: braços e nichos estreitos demais. */
export function areaEstreita(rets: readonly RetNota[], largura: number): number {
  const xs = unicos(rets.flatMap((r) => [r.x0, r.x1]));
  const ys = unicos(rets.flatMap((r) => [r.y0, r.y1]));
  const cheia = xs.slice(1).map((x1, i) => {
    const mx = (xs[i]! + x1) / 2;
    return ys.slice(1).map((y1, j) => {
      const my = (ys[j]! + y1) / 2;
      return rets.some((r) => mx > r.x0 && mx < r.x1 && my > r.y0 && my < r.y1);
    });
  });
  const util = cheia.map((coluna) => coluna.map(() => false));
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      let limite = ys.length - 1;
      for (let k = i; k < xs.length - 1; k++) {
        let l = j;
        while (l < limite && cheia[k]![l]) l++;
        limite = l;
        if (limite === j) break;
        if (xs[k + 1]! - xs[i]! < largura - 0.005 || ys[limite]! - ys[j]! < largura - 0.005) continue;
        for (let a = i; a <= k; a++) for (let b = j; b < limite; b++) util[a]![b] = true;
      }
    }
  }
  let soma = 0;
  cheia.forEach((coluna, i) => coluna.forEach((c, j) => {
    if (c && !util[i]![j]) soma += (xs[i + 1]! - xs[i]!) * (ys[j + 1]! - ys[j]!);
  }));
  return soma;
}

/** O ponto está dentro da união dos retângulos, a pelo menos `folga` das bordas (pelos quatro cantos). */
export function dentroComFolga(rets: readonly RetNota[], x: number, y: number, folga: number): boolean {
  return [-1, 1].every((dx) => [-1, 1].every((dy) => rets.some((r) => x + dx * folga > r.x0 && x + dx * folga < r.x1 && y + dy * folga > r.y0 && y + dy * folga < r.y1)));
}

/** Ambientes alcançáveis a partir de `origem` sem atravessar os ids de `bloqueados` (que podem ser destino). */
function alcancaveis(ligacoes: readonly LigacaoNota[], origem: string, bloqueados: ReadonlySet<string>): Set<string> {
  const vizinhos = new Map<string, string[]>();
  for (const l of ligacoes) {
    (vizinhos.get(l.a) ?? vizinhos.set(l.a, []).get(l.a)!).push(l.b);
    (vizinhos.get(l.b) ?? vizinhos.set(l.b, []).get(l.b)!).push(l.a);
  }
  const vistos = new Set<string>([origem]);
  const fila = [origem];
  while (fila.length > 0) {
    const atual = fila.shift()!;
    if (atual !== origem && bloqueados.has(atual)) continue;
    for (const v of vizinhos.get(atual) ?? []) {
      if (!vistos.has(v)) {
        vistos.add(v);
        fila.push(v);
      }
    }
  }
  return vistos;
}

const limitar = (v: number): number => Math.max(0, Math.min(10, v));
const r1 = (v: number): number => Math.round(v * 10) / 10;
const r2 = (v: number): number => Math.round(v * 100) / 100;
/** Textos dos achados na unidade e no separador decimal do projeto. */
function formatos(u: ResolvedUnits) {
  return {
    num: (v: number): string => v.toFixed(2).replace('.', u.decimalSymbol), // units-ok: proporção e percentual não têm unidade de projeto; só o separador
    comp: (v: number, withUnit = true): string => formatQuantity(u, 'length', v, { decimals: 2, withUnit }),
    area: (v: number): string => formatQuantity(u, 'area', v, { decimals: 2 }),
  };
}

const NOTA_VAZIA: NotaArquitetonica = {
  nota: 0,
  itens: { proporcao: 0, circulacao: 0, setorizacao: 0, mobiliario: 0, luz: 0, implantacao: 0, programa: 0 },
  medidas: {
    ambientes: 0,
    areaInterna: 0,
    areaCirculacao: 0,
    percentualCirculacao: 0,
    maiorCorredor: 0,
    piorProporcao: 0,
    ambientesAlongados: 0,
    moveisNaoCabem: 0,
    semJanela: 0,
  },
  achados: [{ item: 'eliminatorio', texto: 'Não há construção para avaliar: o projeto não tem ambientes.', ambienteIds: [] }],
};

/** Lado (m, de eixo a eixo) do quadrado que a sala precisa ter fora da projeção da escada. */
export const SALA_LIVRE = 2.75;
const PASSO_DA_BUSCA = 0.05;

interface Caixa {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** Há um quadrado de lado `lado` dentro dos retângulos e fora dos obstáculos? */
export function cabeQuadrado(rets: readonly Caixa[], obstaculos: readonly Caixa[], lado: number): boolean {
  const comum = (a: Caixa, b: Caixa): number => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  // Basta testar os quadrados encostados numa borda de retângulo ou de obstáculo, em x e em y.
  const xs = [...rets.map((r) => r.x0), ...rets.map((r) => r.x1 - lado), ...obstaculos.map((r) => r.x1), ...obstaculos.map((r) => r.x0 - lado)];
  const ys = [...rets.map((r) => r.y0), ...rets.map((r) => r.y1 - lado), ...obstaculos.map((r) => r.y1), ...obstaculos.map((r) => r.y0 - lado)];
  return xs.some((x) =>
    ys.some((y) => {
      const q = { x0: x + PASSO_DA_BUSCA, y0: y + PASSO_DA_BUSCA, x1: x + lado - PASSO_DA_BUSCA, y1: y + lado - PASSO_DA_BUSCA };
      const dentro = rets.reduce((s, r) => s + comum(q, r), 0);
      return dentro >= (q.x1 - q.x0) * (q.y1 - q.y0) - 0.01 && obstaculos.every((o) => comum(q, o) < 0.01);
    }),
  );
}

export function notaArquitetonica(m: ModeloNota): NotaArquitetonica {
  const { num, comp: emMetros, area: emArea } = formatos(m.unidades ?? defaultUnits());
  if (m.ambientes.length === 0) return NOTA_VAZIA;
  const achados: AchadoNota[] = [];
  const achar = (item: AchadoNota['item'], texto: string, ambienteIds: readonly string[] = []): void => {
    achados.push({ item, texto, ambienteIds });
  };
  const porId = new Map(m.ambientes.map((a) => [a.id, a] as const));
  let reprovado = false;
  const parede = m.medidasUteis ? 0 : PAREDE;
  const viz = (id: string): AmbienteNota[] =>
    m.ligacoes
      .flatMap((l) => (l.a === id ? [l.b] : l.b === id ? [l.a] : []))
      .flatMap((v) => (porId.has(v) ? [porId.get(v)!] : []));
  const ligaExterior = (id: string): boolean =>
    m.ligacoes.some((l) => (l.a === id && l.b === 'exterior') || (l.b === id && l.a === 'exterior'));
  const eliminatorios: string[] = [];

  // ---- proporção
  let pesoProp = 0;
  let pior = 1;
  let alongados = 0;
  const comForma = m.ambientes.filter((a) => a.uso !== 'circulacao' && !ABERTOS.has(a.uso) && a.uso !== 'escada');
  for (const a of comForma) {
    const r = maiorRetangulo(a.rets);
    const lados = [r.x1 - r.x0 - parede, r.y1 - r.y0 - parede];
    const razao = Math.max(...lados) / Math.max(0.1, Math.min(...lados));
    pior = Math.max(pior, razao);
    const permanencia = PERMANENCIA.has(a.uso);
    const livre = permanencia ? 1.6 : 2.0;
    if (razao > 2.05) {
      alongados++;
      pesoProp += permanencia ? Math.min(2, 1 + (razao - 2)) : Math.min(1, razao - 1.8);
      achar('proporcao', `${a.nome}: proporção ${num(razao)}:1, alongado (pior que 1:2).`, [a.id]);
    } else if (razao > livre) {
      pesoProp += (razao - livre) * (permanencia ? 1 : 0.5);
    }
  }
  const proporcao = limitar(10 - (pesoProp / Math.max(3, comForma.length)) * 30);

  // ---- circulação
  const internos = m.ambientes.filter((a) => !ABERTOS.has(a.uso));
  const areaInterna = internos.reduce((s, a) => s + areaDe(a), 0);
  const circulacoes = internos.filter((a) => a.uso === 'circulacao');
  const sobreposta = (a: RetNota, b: RetNota): number =>
    Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const escadasDe = (a: AmbienteNota): RetNota[] => (m.escadas ?? []).filter((e) => e.pavimento === a.pavimento).map((e) => e.ret);
  const areaCirc = circulacoes.reduce(
    (s, a) => s + areaDe(a) - a.rets.reduce((t, r) => t + escadasDe(a).reduce((u, e) => u + sobreposta(r, e), 0), 0),
    0,
  );
  const pct = areaInterna > 0 ? areaCirc / areaInterna : 0;
  const maiorCorredor = circulacoes.reduce((s, a) => {
    const semEscada = a.rets.filter((r) => !escadasDe(a).some((e) => sobreposta(r, e) > area(r) * 0.6));
    if (semEscada.length === 0) return s;
    const r = maiorRetangulo(semEscada);
    const comprido = Math.max(r.x1 - r.x0, r.y1 - r.y0);
    const estreito = Math.min(r.x1 - r.x0, r.y1 - r.y0);
    return estreito < 1.7 ? Math.max(s, comprido) : s;
  }, 0);
  let circulacao = pct <= 0.08 ? 10 : pct <= 0.12 ? 10 - (pct - 0.08) * 60 : 7.6 - (pct - 0.12) * 75;
  if (maiorCorredor > 6.5) circulacao -= (maiorCorredor - 6.5) * 0.8;
  circulacao = limitar(circulacao);
  if (pct > 0.12) achar('circulacao', `Circulação ocupa ${num(pct * 100)}% da área interna (recomendado até 12%).`, circulacoes.map((a) => a.id));
  if (maiorCorredor > 6.5) achar('circulacao', `Corredor de ${emMetros(maiorCorredor)}: longo demais.`, circulacoes.map((a) => a.id));

  // ---- setorização e privacidade
  let setor = 10;
  const social = (u: UsoAmbiente): boolean => u === 'sala' || u === 'cozinha' || u === 'jantar' || u === 'garagem';
  for (const a of m.ambientes) {
    const v = viz(a.id);
    if (a.uso === 'quarto') {
      const ruim = v.filter((o) => social(o.uso));
      if (ruim.length > 0) {
        setor -= 3.5;
        achar('setorizacao', `${a.nome} abre direto para ${ruim.map((o) => o.nome).join(', ')}, sem transição.`, [a.id]);
      }
    }
    if (a.uso === 'banho' && !a.suite) {
      const ruim = v.filter((o) => o.uso === 'sala' || o.uso === 'cozinha' || o.uso === 'jantar');
      if (ruim.length > 0) {
        setor -= 2.5;
        achar('setorizacao', `${a.nome} abre para ${ruim.map((o) => o.nome).join(', ')}.`, [a.id]);
      }
    }
    if (a.uso === 'lavabo' && !v.some((o) => o.uso === 'sala' || o.uso === 'circulacao' || o.uso === 'varanda')) {
      setor -= 1.5;
      achar('setorizacao', `${a.nome} não é acessível pela área social.`, [a.id]);
    }
    if (a.uso === 'servico' && !v.some((o) => o.uso === 'cozinha' || o.uso === 'garagem')) {
      setor -= 2;
      achar('setorizacao', `${a.nome} não se liga à cozinha.`, [a.id]);
    }
    if (a.uso === 'cozinha' && !v.some((o) => o.uso === 'sala' || o.uso === 'jantar')) {
      setor -= 2;
      achar('setorizacao', `${a.nome} não se liga à sala.`, [a.id]);
    }
    if (a.uso === 'garagem' && v.length === 0 && !ligaExterior(a.id)) setor -= 1;
  }
  const temEntradaSocial = m.ambientes.some(
    (a) => a.pavimento === 0 && (a.uso === 'sala' || a.uso === 'varanda' || a.uso === 'circulacao') && ligaExterior(a.id),
  );
  if (!temEntradaSocial) {
    setor -= 2;
    achar('setorizacao', 'Não há entrada pela sala, pela varanda ou por um hall.');
  }

  // ---- acesso (eliminatório): todo ambiente alcançável, sem atravessar quarto ou banho
  const privados = new Set(m.ambientes.filter((a) => a.uso === 'quarto' || a.uso === 'banho' || a.uso === 'lavabo' || a.uso === 'closet').map((a) => a.id));
  const todos = alcancaveis(m.ligacoes, 'exterior', new Set());
  const semPassar = alcancaveis(m.ligacoes, 'exterior', privados);
  for (const a of m.ambientes) {
    if (ABERTOS.has(a.uso)) continue;
    if (!todos.has(a.id)) {
      eliminatorios.push(a.id);
      achar('eliminatorio', `${a.nome} não tem acesso.`, [a.id]);
      continue;
    }
    const daSuite = a.uso === 'closet' || (a.uso === 'banho' && a.suite === true);
    if (!daSuite && !semPassar.has(a.id)) {
      eliminatorios.push(a.id);
      achar('eliminatorio', `Só se chega a ${a.nome} passando por quarto ou banheiro.`, [a.id]);
    }
  }

  // ---- sobras estreitas e pilares soltos (reprovam a planta)
  let sobras = 0;
  for (const a of m.ambientes) {
    if (a.rets.length < 2 || a.uso === 'circulacao' || a.uso === 'escada' || ABERTOS.has(a.uso)) continue;
    const estreita = areaEstreita(a.rets, LARGURA_APROVEITAVEL + parede);
    if (estreita <= SOBRA_TOLERADA) continue;
    sobras++;
    reprovado = true;
    achar('mobiliario', `${a.nome}: ${emArea(estreita)} em braço ou nicho estreito demais para usar.`, [a.id]);
  }
  for (const c of m.pilares ?? []) {
    const onde = m.ambientes.find((a) => a.pavimento === c.pavimento && dentroComFolga(a.rets, c.x, c.y, PILAR_SOLTO));
    if (!onde || !m.ambientes.some((a) => a.uso === 'quarto')) continue;
    reprovado = true;
    achar('implantacao', `Pilar solto no meio de ${onde.nome}.`, [onde.id]);
  }
  // Quarto em L ou com cauda de corredor.
  for (const a of m.ambientes) {
    if (a.uso !== 'quarto' || a.rets.length < 2) continue;
    const xs = a.rets.flatMap((r) => [r.x0, r.x1]);
    const ys = a.rets.flatMap((r) => [r.y0, r.y1]);
    const forma = areaDe(a) / ((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)));
    const cauda = areaEstreita(a.rets, LARGURA_CAUDA + parede);
    if (forma >= FORMA_QUARTO_MINIMA && cauda <= AREA_CAUDA) continue;
    reprovado = true;
    achar('proporcao', `${a.nome}: quarto recortado (em L ou com faixa de corredor).`, [a.id]);
  }

  // Mesma conta do crítico, por pavimento: circulação (sem a escada) acima de 12 % reprova.
  const pisos = [...new Set(m.ambientes.map((a) => a.pavimento))];
  const cobrada = pisos.length > 1 ? CIRCULACAO_COBRADA : CIRCULACAO_COBRADA_TERREA;
  const circulacaoDemais = pisos.some((pav) => {
    const doPavimento = m.ambientes.filter((a) => a.pavimento === pav);
    const livre = doPavimento
      .filter((a) => a.uso === 'circulacao')
      .reduce((s, a) => s + areaDe(a) - a.rets.reduce((t, r) => t + escadasDe(a).reduce((u, e) => u + sobreposta(r, e), 0), 0), 0);
    // Medindo por eixo a conta sai um pouco menor que a das faces das paredes: a folga evita escolher no limite.
    const limite = CIRCULACAO_MAXIMA - (m.medidasUteis ? 0 : FOLGA_DO_EIXO);
    return livre > cobrada && livre > doPavimento.reduce((s, a) => s + areaDe(a), 0) * limite;
  });
  if (circulacaoDemais) {
    reprovado = true;
    achar('circulacao', `Um pavimento tem mais de ${num(CIRCULACAO_MAXIMA * 100)} % da área só em circulação.`);
  }

  // A escada não pode tomar a sala: fora da projeção dela precisa sobrar um espaço de estar.
  const salasDoTerreo = m.ambientes.filter((a) => a.uso === 'sala' && a.pavimento === 0);
  const projecoes = (m.escadas ?? []).map((e) => e.ret);
  const comEscada = salasDoTerreo.filter((a) => projecoes.some((e) => dentroComFolga(a.rets, (e.x0 + e.x1) / 2, (e.y0 + e.y1) / 2, 0)));
  if (comEscada.length > 0 && !salasDoTerreo.some((a) => cabeQuadrado(a.rets, projecoes, SALA_LIVRE))) {
    reprovado = true;
    achar('mobiliario', `${comEscada[0]!.nome}: a escada toma a sala, sem espaço de estar fora da projeção dela.`, comEscada.map((a) => a.id));
  }

  // ---- móveis
  let naoCabem = 0;
  for (const a of m.ambientes) {
    const min = MOVEIS[a.uso];
    if (!min) continue;
    const r = maiorRetangulo(a.rets);
    const lados = [r.x1 - r.x0 - parede, r.y1 - r.y0 - parede];
    if (Math.min(...lados) < min.menor - 0.01 || Math.max(...lados) < min.maior - 0.01 || areaDe(a) < min.area) {
      naoCabem++;
      achar('mobiliario', `${a.nome} (${emMetros(lados[0]!, false)} × ${emMetros(lados[1]!)} úteis): não cabem ${min.itens}.`, [a.id]);
    }
  }
  // Do corredor não conta a área da escada.
  const areaUtil = (a: AmbienteNota): number =>
    areaDe(a) - (a.uso === 'circulacao' ? a.rets.reduce((t, r) => t + escadasDe(a).reduce((u, e) => u + sobreposta(r, e), 0), 0) : 0);
  const excessos = m.ambientes.filter((a) => areaUtil(a) > (AREA_MAXIMA[a.uso] ?? Infinity));
  for (const a of excessos) achar('mobiliario', `${a.nome}: ${emArea(areaUtil(a))}, área desperdiçada.`, [a.id]);
  // A sala é o maior cômodo de convívio: menor que a cozinha, a planta está mal repartida.
  const salas = m.ambientes.filter((a) => a.uso === 'sala');
  const areaSalas = salas.reduce((s, a) => s + areaDe(a), 0);
  const maiorCozinha = Math.max(0, ...m.ambientes.filter((a) => a.uso === 'cozinha').map(areaDe));
  const salaPequena = areaSalas > 0 && maiorCozinha > areaSalas * 1.02;
  if (salaPequena) achar('mobiliario', `Sala (${emArea(areaSalas)}) menor que a cozinha (${emArea(maiorCozinha)}).`, salas.map((a) => a.id));
  const mobiliario = limitar(
    10 - naoCabem * 3.5 - sobras * 2.5 - (salaPequena ? 2 : 0) - excessos.reduce((s, a) => s + Math.min(3, 1 + (areaUtil(a) / (AREA_MAXIMA[a.uso] ?? 1) - 1) * 4), 0),
  );

  // ---- luz e ventilação
  let exigidos = 0;
  let atendidos = 0;
  let semJanela = 0;
  for (const a of m.ambientes) {
    // Lavabo pode ficar no miolo da casa (ventilação mecânica).
    const precisa = PERMANENCIA.has(a.uso) || a.uso === 'banho' || a.uso === 'servico';
    if (!precisa) continue;
    exigidos++;
    const propria = m.janelas.filter((j) => j.ambienteId === a.id).reduce((s, j) => s + j.area, 0);
    // Sala e cozinha integradas recebem luz do vizinho aberto ou da porta envidraçada para a varanda.
    const integrada = m.ligacoes.some((l) => {
      if (l.tipo !== 'aberta') return false;
      const outro = l.a === a.id ? l.b : l.b === a.id ? l.a : null;
      return outro !== null && m.janelas.some((j) => j.ambienteId === outro);
    });
    const alvo = PERMANENCIA.has(a.uso) ? areaDe(a) / 9 : 0.25;
    if (propria >= alvo - 0.01 || (a.uso === 'servico' && ligaExterior(a.id))) atendidos++;
    else if (propria > 0) atendidos += 0.7;
    else if (integrada && (a.uso === 'sala' || a.uso === 'cozinha' || a.uso === 'jantar')) {
      // Luz só emprestada do vizinho aberto: vale pouco, sobretudo na sala.
      atendidos += a.uso === 'sala' ? 0.3 : 0.6;
      if (a.uso === 'sala') achar('luz', `${a.nome} não tem janela própria: depende da luz do ambiente vizinho.`, [a.id]);
    }
    else {
      semJanela++;
      achar('luz', `${a.nome} não tem janela para o exterior.`, [a.id]);
      if (a.uso === 'quarto') eliminatorios.push(a.id);
    }
  }
  const luz = exigidos > 0 ? limitar((atendidos / exigidos) * 10 - semJanela) : 10;

  // ---- programa
  const pedido = m.pedido ?? {};
  const conta = (u: UsoAmbiente): number => m.ambientes.filter((a) => a.uso === u).length;
  const faltas: string[] = [];
  const exigir = (rotulo: string, tem: number, quer: number): void => {
    if (tem < quer) faltas.push(`${rotulo} (${tem} de ${quer})`);
  };
  if (pedido.quartos !== undefined) exigir('quartos', conta('quarto'), pedido.quartos);
  if (pedido.suites !== undefined) exigir('suítes', m.ambientes.filter((a) => a.uso === 'quarto' && a.suite).length, pedido.suites);
  if (pedido.banheiros !== undefined) exigir('banheiros', conta('banho') + conta('lavabo'), pedido.banheiros);
  if (pedido.garagem) exigir('garagem', conta('garagem'), 1);
  if (pedido.varanda) exigir('varanda', conta('varanda'), 1);
  if (pedido.closet) exigir('closet', conta('closet'), 1);
  if (pedido.escritorio) exigir('escritório', conta('escritorio'), 1);
  if (pedido.lavabo) exigir('lavabo', conta('lavabo'), 1);
  if (pedido.lavanderia) exigir('área de serviço', conta('servico'), 1);
  if (conta('sala') === 0) faltas.push('sala');
  if (conta('cozinha') === 0) faltas.push('cozinha');
  if (conta('banho') + conta('lavabo') === 0) faltas.push('banheiro');
  if (faltas.length > 0) achar('programa', `Falta no programa: ${faltas.join(', ')}.`);
  const programa = limitar(10 - faltas.length * 3);

  // ---- implantação e volume
  let implantacao = 4;
  if (conta('garagem') > 0) implantacao += 2.5;
  else achar('implantacao', 'Sem garagem ou vaga coberta.');
  if (conta('varanda') > 0) implantacao += 2;
  else achar('implantacao', 'Sem varanda: a entrada e o convívio externo não têm abrigo.');
  // Há jogo de volumes quando a parte fechada de algum pavimento não enche o retângulo do contorno.
  const caixaDe = (rs: readonly RetNota[]): number =>
    (Math.max(...rs.map((r) => r.x1)) - Math.min(...rs.map((r) => r.x0))) * (Math.max(...rs.map((r) => r.y1)) - Math.min(...rs.map((r) => r.y0)));
  const contorno = caixaDe(m.ambientes.flatMap((a) => a.rets));
  const recortado = [...new Set(m.ambientes.map((a) => a.pavimento))].some((pav) => {
    const fechados = m.ambientes.filter((a) => a.pavimento === pav && !ABERTOS.has(a.uso)).flatMap((a) => a.rets);
    return fechados.reduce((s, r) => s + area(r), 0) < contorno * 0.95;
  });
  if (recortado) implantacao += 1.5;
  else achar('implantacao', 'Volume é uma caixa simples, sem recorte nem jogo de volumes.');
  const varandas = m.ambientes.filter((a) => a.uso === 'varanda');
  if (varandas.some((v) => viz(v.id).some((o) => o.uso === 'sala' || o.uso === 'cozinha' || o.uso === 'jantar'))) implantacao += 0.5;
  // Área aberta coberta muito grande perto da parte fechada é obra cara sem uso definido.
  const abertaDemais = [...new Set(m.ambientes.map((a) => a.pavimento))].some((pav) => {
    const doPavimento = m.ambientes.filter((a) => a.pavimento === pav);
    const aberta = doPavimento.filter((a) => a.uso === 'varanda').reduce((s, a) => s + areaDe(a), 0);
    const fechada = doPavimento.filter((a) => !ABERTOS.has(a.uso)).reduce((s, a) => s + areaDe(a), 0);
    return aberta > VARANDA_FOLGADA && aberta > fechada * 0.25;
  });
  if (abertaDemais) {
    implantacao -= 2;
    achar('implantacao', 'Varanda desproporcional à casa: área aberta grande sem uso definido.');
  }
  implantacao = limitar(implantacao);

  const itens: Record<ItemNota, number> = {
    proporcao: r1(proporcao),
    circulacao: r1(circulacao),
    setorizacao: r1(limitar(setor)),
    mobiliario: r1(mobiliario),
    luz: r1(luz),
    implantacao: r1(implantacao),
    programa: r1(programa),
  };
  const chaves = Object.keys(PESOS_NOTA) as ItemNota[];
  const somaPesos = chaves.reduce((s, k) => s + PESOS_NOTA[k], 0);
  let nota = chaves.reduce((s, k) => s + itens[k] * PESOS_NOTA[k], 0) / somaPesos;
  // Um item muito ruim não se compensa com os outros.
  const minimo = Math.min(itens.proporcao, itens.circulacao, itens.setorizacao, itens.mobiliario, itens.programa);
  nota = Math.min(nota, minimo + 3);
  if (eliminatorios.length > 0) nota = Math.min(nota, 4);
  const semTeto = nota;
  if (reprovado) nota = Math.min(nota, TETO_REPROVADO);

  return {
    nota: r1(nota),
    semTeto: r1(semTeto),
    ...(reprovado ? { reprovado: true } : {}),
    itens,
    medidas: {
      ambientes: m.ambientes.length,
      areaInterna: r2(areaInterna),
      areaCirculacao: r2(areaCirc),
      percentualCirculacao: r2(pct * 100),
      maiorCorredor: r2(maiorCorredor),
      piorProporcao: r2(pior),
      ambientesAlongados: alongados,
      moveisNaoCabem: naoCabem,
      semJanela,
    },
    achados,
  };
}
