import {
  familiaDaBiblioteca,
  isComponent,
  materiaisDosQuadrosDoProjeto,
  listarQuadros,
  posicoesDoQuadro,
  ROTULO_TIPO_CIRCUITO,
  tamanhoCaixaEmbutida,
  totalDoCircuito,
  type CircuitoEletrico,
  type MateriaisQuadroProjeto,
  type Component,
  type Id,
  type Project,
  type TipoCircuito,
} from '@hestia/model';
import { resolverComponente } from '../componentes/instancia.ts';
import { comprimentoBarraDoTipo, empacotarBarras } from '../componentes/barras.ts';
import { tipoDaFamiliaDeTubo } from '../componentes/tiposTubulacao.ts';
import { pecasDoCircuito } from './comprimentoCircuito.ts';
import { classeDoPonto, classeEletrica, type ClasseEletrica } from './classeEletrica.ts';
import { cabosPorSecaoECor, type LinhaCabo } from './fiacao.ts';

export type { LinhaCabo };

export { classeDoPonto, classeEletrica, type ClasseEletrica };

/*
 * Quantitativos elétricos (ficha C6): TRAÇADO, não dimensionamento. Conta eletrodutos por bitola (com o comprimento de cada peça
 * cortada, `L`, uma vez por peça), curvas e luvas por bitola, caixas por tipo, quadros, pontos por tipo e total de VA por circuito.
 * Por circuito, as peças são as do caminho quadro → ponto (união, sem repetir). Peça sem família reconhecida entra como `outros`.
 * Puro e determinístico. Não lê corpos nem fórmulas além do que `resolverComponente` já dá. Nenhum valor de norma aqui.
 */

/** Medidas do texto da família vêm em mm; o resolvido em m. */
const MM_PARA_M = 1e-3;

/** Classe elétrica de uma peça; `null` = peça de outra disciplina (fica fora do quantitativo). */

export interface LinhaEletrodutoBitola {
  /** Bitola (DN ou `bitola`) da peça; `null` quando a família não tem medida de bitola. */
  bitola: number | null;
  /** Número de trechos. */
  trechos: number;
  /** Soma do comprimento (m) das peças cortadas, pelo parâmetro `L` de cada uma. */
  comprimentoM: number;
}

/** Eletroduto corrugado (ficha F2): por família (amarelo, reforçado) e bitola, com o comprimento do trecho reto (`L`). Sem curvas nem luvas. */
export interface LinhaCorrugado extends LinhaEletrodutoBitola {
  familiaId: Id;
  nome: string;
}

/**
 * Barras reais do eletroduto rígido (ficha F6b): os cortes (`L` de cada trecho) empacotados em barras do comprimento do tipo (first-fit
 * decreasing). `sobraM` é o que sobra das barras compradas. As luvas de emenda já entram em `luvas`; a bolsa direta não é peça.
 */
export interface LinhaBarras {
  familiaId: Id;
  nome: string;
  bitola: number | null;
  /** Comprimento da barra (m) do tipo. */
  comprimentoBarraM: number;
  /** Quantas barras. */
  barras: number;
  /** Sobra total (m) das barras. */
  sobraM: number;
  /** Cortes (m), do maior para o menor. */
  cortesM: number[];
}

export interface LinhaPecaBitola {
  bitola: number | null;
  quantidade: number;
}

export interface LinhaTipo {
  familiaId: Id;
  nome: string;
  quantidade: number;
}

export interface ContagemPontos {
  tomadas: number;
  interruptores: number;
  luminarias: number;
  /** Dispositivos elétricos que não são tomada, interruptor nem luminária (ex.: caixa usada como ponto). */
  outros: number;
}

export interface QuadroQuantitativo {
  id: Id;
  nome: string;
  /** Posições de disjuntor, quando a família tem o parâmetro `posicoes`. */
  posicoes: number | null;
}

export interface QuantitativosCircuito {
  circuitoId: Id;
  nome: string;
  tipo: TipoCircuito;
  rotuloTipo: string;
  /** Nome do quadro que alimenta o circuito; `null` = sem quadro (ou quadro que não existe mais). */
  quadroNome: string | null;
  /** Total (VA) dos pontos válidos (potência × fator). */
  totalVA: number;
  /** Pontos válidos do circuito (componente existe). */
  pontos: ContagemPontos;
  /** Pontos que a rede de eletrodutos não liga ao quadro. */
  semCaminho: number;
  /** Eletrodutos do caminho quadro → pontos, por bitola (cada peça uma vez). */
  eletrodutos: LinhaEletrodutoBitola[];
  curvas: LinhaPecaBitola[];
  luvas: LinhaPecaBitola[];
  caixas: LinhaTipo[];
  /** Eletroduto corrugado do caminho (ficha F2); ausente = nenhum. */
  corrugados?: LinhaCorrugado[];
  /** Barras reais e sobras do eletroduto rígido (ficha F6b); ausente = nenhum eletroduto com barra. */
  barras?: LinhaBarras[];
  /** Cabos do circuito por seção e cor, com a sobra configurada (fiação); ausente = nenhum condutor. */
  cabos?: LinhaCabo[];
}

export interface QuantitativosEletricos {
  /** Eletrodutos do projeto inteiro, por bitola. */
  eletrodutos: LinhaEletrodutoBitola[];
  /** Eletroduto corrugado do projeto inteiro, por família e bitola (ficha F2); a chave só existe quando há corrugado (o resultado dos projetos sem ele não muda). */
  corrugados?: LinhaCorrugado[];
  /** Barras reais e sobras do eletroduto rígido do projeto (ficha F6b); a chave só existe quando há eletroduto com barra. */
  barras?: LinhaBarras[];
  /** Cabos do projeto por seção e cor, com a sobra configurada (fiação); a chave só existe quando há condutor. */
  cabos?: LinhaCabo[];
  curvas: LinhaPecaBitola[];
  luvas: LinhaPecaBitola[];
  caixas: LinhaTipo[];
  quadros: QuadroQuantitativo[];
  /** Pontos do projeto inteiro (com ou sem circuito). */
  pontos: ContagemPontos;
  /** Peças sem família reconhecida. */
  outros: LinhaTipo[];
  circuitos: QuantitativosCircuito[];
  /** Lista de materiais dos quadros (módulos por tipo/corrente), presente quando há quadros montados. */
  materiaisQuadros?: MateriaisQuadroProjeto[];
}

const VAZIO_PONTOS = (): ContagemPontos => ({ tomadas: 0, interruptores: 0, luminarias: 0, outros: 0 });

/** Número do parâmetro resolvido (mm, DN...); `null` se ausente ou não numérico. */
function numeroDoEnv(env: Readonly<Record<string, unknown>>, nome: string): number | null {
  const v = env[nome];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Bitola da peça: `bitola`, depois `DN`; `null` quando nenhum dos dois existe. */
function bitolaDaPeca(p: Project, c: Component): number | null {
  const env = resolverComponente(p, c).env as Readonly<Record<string, unknown>>;
  return numeroDoEnv(env, 'bitola') ?? numeroDoEnv(env, 'DN');
}

/** Comprimento (m) da peça cortada: parâmetro `L` (mm) resolvido; 0 quando ausente. */
function comprimentoDaPeca(p: Project, c: Component): number {
  const env = resolverComponente(p, c).env as Readonly<Record<string, unknown>>;
  return (numeroDoEnv(env, 'L') ?? 0) * MM_PARA_M;
}

const ordemBitola = (a: number | null, b: number | null): number => {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
};

const nomeDaFamilia = (p: Project, familiaId: Id): string => p.componentFamilies?.[familiaId]?.nome ?? familiaDaBiblioteca(familiaId)?.nome ?? familiaId;

/** Caixa embutida da peça nova (ficha elet-caixa-encaixe): a família declara o tamanho e o componente veio no modo conjunto. */
function caixaEmbutidaDaPeca(p: Project, c: Component): Id | null {
  if (c.caixaEmbutida !== true) return null;
  if (c.caixaId !== undefined && isComponent(p.elements[c.caixaId])) return null;
  const f = p.componentFamilies?.[c.familyId];
  if (!f || f.caixaEmbutida === undefined) return null;
  const env = resolverComponente(p, c).env as Readonly<Record<string, unknown>>;
  const L = typeof env['L'] === 'number' ? env['L'] : undefined;
  const tamanho = tamanhoCaixaEmbutida(f, L);
  if (tamanho === null) return null;
  return tamanho === '4x2' ? 'fam_caixa_4x2' : 'fam_caixa_4x4';
}

/** Acumula as peças de uma lista de componentes nas linhas de eletroduto, curva, luva, caixa e outros. */
interface Acumulador {
  eletrodutos: Map<number | null, LinhaEletrodutoBitola>;
  cortes: Map<string, { familiaId: Id; bitola: number | null; cortesM: number[] }>;
  corrugados: Map<string, LinhaCorrugado>;
  curvas: Map<number | null, LinhaPecaBitola>;
  luvas: Map<number | null, LinhaPecaBitola>;
  caixas: Map<Id, LinhaTipo>;
  outros: Map<Id, LinhaTipo>;
  pontos: ContagemPontos;
}

const novoAcumulador = (): Acumulador => ({ eletrodutos: new Map(), cortes: new Map(), corrugados: new Map(), curvas: new Map(), luvas: new Map(), caixas: new Map(), outros: new Map(), pontos: VAZIO_PONTOS() });

function somaTipo(mapa: Map<Id, LinhaTipo>, p: Project, familiaId: Id): void {
  const linha = mapa.get(familiaId) ?? { familiaId, nome: nomeDaFamilia(p, familiaId), quantidade: 0 };
  linha.quantidade += 1;
  mapa.set(familiaId, linha);
}

function somaBitola(mapa: Map<number | null, LinhaPecaBitola>, bitola: number | null): void {
  const linha = mapa.get(bitola) ?? { bitola, quantidade: 0 };
  linha.quantidade += 1;
  mapa.set(bitola, linha);
}

function acumula(a: Acumulador, p: Project, c: Component, classe: ClasseEletrica): void {
  switch (classe) {
    case 'eletroduto': {
      const bitola = bitolaDaPeca(p, c);
      const linha = a.eletrodutos.get(bitola) ?? { bitola, trechos: 0, comprimentoM: 0 };
      linha.trechos += 1;
      linha.comprimentoM += comprimentoDaPeca(p, c);
      a.eletrodutos.set(bitola, linha);
      const chaveCorte = `${c.familyId}|${bitola ?? ''}`;
      const grupo = a.cortes.get(chaveCorte) ?? { familiaId: c.familyId, bitola, cortesM: [] };
      grupo.cortesM.push(comprimentoDaPeca(p, c));
      a.cortes.set(chaveCorte, grupo);
      return;
    }
    case 'corrugado': {
      const bitola = bitolaDaPeca(p, c);
      const chave = `${c.familyId}|${bitola ?? ''}`;
      const linha = a.corrugados.get(chave) ?? { familiaId: c.familyId, nome: nomeDaFamilia(p, c.familyId), bitola, trechos: 0, comprimentoM: 0 };
      linha.trechos += 1;
      linha.comprimentoM += comprimentoDaPeca(p, c);
      a.corrugados.set(chave, linha);
      return;
    }
    case 'curva':
      return somaBitola(a.curvas, bitolaDaPeca(p, c));
    case 'luva':
      return somaBitola(a.luvas, bitolaDaPeca(p, c));
    case 'caixa':
      return somaTipo(a.caixas, p, c.familyId);
    case 'tomada':
      a.pontos.tomadas += 1;
      return;
    case 'interruptor':
      a.pontos.interruptores += 1;
      return;
    case 'luminaria':
      a.pontos.luminarias += 1;
      return;
    case 'outros':
      return somaTipo(a.outros, p, c.familyId);
    case 'quadro':
      return;
  }
}

const listaCorrugados = (m: Map<string, LinhaCorrugado>): LinhaCorrugado[] => [...m.values()].sort((x, y) => x.nome.localeCompare(y.nome) || ordemBitola(x.bitola, y.bitola));
const listaBitola = (m: Map<number | null, LinhaPecaBitola>): LinhaPecaBitola[] => [...m.values()].sort((x, y) => ordemBitola(x.bitola, y.bitola));
const listaEletrodutos = (m: Map<number | null, LinhaEletrodutoBitola>): LinhaEletrodutoBitola[] => [...m.values()].sort((x, y) => ordemBitola(x.bitola, y.bitola));
const listaTipo = (m: Map<Id, LinhaTipo>): LinhaTipo[] => [...m.values()].sort((x, y) => x.nome.localeCompare(y.nome) || (x.familiaId < y.familiaId ? -1 : x.familiaId > y.familiaId ? 1 : 0));

/** Barras reais por família e bitola: empacota os cortes na barra do tipo (`barras.ts`); família sem tipo ou sem barra fica de fora. */
function listaBarras(p: Project, m: Acumulador['cortes']): LinhaBarras[] {
  const saida: LinhaBarras[] = [];
  for (const g of m.values()) {
    const max = p.componentFamilies?.[g.familiaId]?.parametros.find((q) => q.id === 'L')?.max;
    const barraMm = comprimentoBarraDoTipo(tipoDaFamiliaDeTubo(g.familiaId, p), g.bitola ?? 0, max);
    if (barraMm === null) continue;
    const e = empacotarBarras(g.cortesM, barraMm * MM_PARA_M);
    saida.push({ familiaId: g.familiaId, nome: nomeDaFamilia(p, g.familiaId), bitola: g.bitola, comprimentoBarraM: barraMm * MM_PARA_M, barras: e.barras, sobraM: e.sobra, cortesM: [...g.cortesM].sort((x, y) => y - x) });
  }
  return saida.sort((x, y) => x.nome.localeCompare(y.nome) || ordemBitola(x.bitola, y.bitola));
}

const barrasSeHouver = (p: Project, m: Acumulador['cortes']): { barras?: LinhaBarras[] } => {
  const l = listaBarras(p, m);
  return l.length > 0 ? { barras: l } : {};
};

const cabosSeHouver = (l: LinhaCabo[]): { cabos?: LinhaCabo[] } => (l.length > 0 ? { cabos: l } : {});

/** Quantitativos elétricos do projeto: por projeto e por circuito. Nunca lança. Circuito sem quadro ou ponto órfão é contado com o que existe. */
function compararNomeDeCircuito(a: string, b: string): number {
  const ax = a.match(/\d+|\D+/g) ?? [];
  const bx = b.match(/\d+|\D+/g) ?? [];
  for (let i = 0; i < Math.min(ax.length, bx.length); i++) {
    const x = ax[i]!, y = bx[i]!;
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx && ny) { const d = Number(x) - Number(y); if (d !== 0) return d; }
    else { const d = x.localeCompare(y); if (d !== 0) return d; }
  }
  return ax.length - bx.length;
}

export function quantitativosEletricosDoProjeto(p: Project): QuantitativosEletricos {
  const geral = novoAcumulador();
  const componentes: Component[] = Object.values(p.elements).filter(isComponent).sort((x, y) => x.id.localeCompare(y.id));
  for (const c of componentes) {
    const classe = classeDoPonto(p, c);
    if (classe !== null) acumula(geral, p, c, classe);
    const caixaEmbutida = caixaEmbutidaDaPeca(p, c);
    if (caixaEmbutida !== null) somaTipo(geral.caixas, p, caixaEmbutida);
  }

  const quadros: QuadroQuantitativo[] = listarQuadros(p).map((q) => ({ id: q.id, nome: q.nome, posicoes: posicoesDoQuadro(p, q.componente) ?? null }));

  const circuitos = Object.values(p.circuitosEletricos ?? {})
    .sort((x, y) => compararNomeDeCircuito(x.nome, y.nome) || (x.id < y.id ? -1 : 1))
    .map((c) => quantitativosDoCircuito(p, c, quadros));

  const materiaisQuadros = materiaisDosQuadrosDoProjeto(p);
  return {
    ...(materiaisQuadros.length > 0 ? { materiaisQuadros } : {}),
    eletrodutos: listaEletrodutos(geral.eletrodutos),
    ...(geral.corrugados.size > 0 ? { corrugados: listaCorrugados(geral.corrugados) } : {}),
    ...(geral.cortes.size > 0 ? barrasSeHouver(p, geral.cortes) : {}),
    ...cabosSeHouver(cabosPorSecaoECor(p)),
    curvas: listaBitola(geral.curvas),
    luvas: listaBitola(geral.luvas),
    caixas: listaTipo(geral.caixas),
    quadros,
    pontos: geral.pontos,
    outros: listaTipo(geral.outros),
    circuitos,
  };
}

function quantitativosDoCircuito(p: Project, c: CircuitoEletrico, quadros: readonly QuadroQuantitativo[]): QuantitativosCircuito {
  const validos = c.pontos.filter((pt) => isComponent(p.elements[pt.componenteId]));
  const { pecas, semCaminho } = pecasDoCircuito(p, { quadroId: c.quadroId, pontos: validos });
  const acc = novoAcumulador();
  for (const pt of validos) {
    const comp = p.elements[pt.componenteId];
    if (!isComponent(comp)) continue;
    const classe = classeDoPonto(p, comp);
    if (classe === 'tomada') acc.pontos.tomadas += 1;
    else if (classe === 'interruptor') acc.pontos.interruptores += 1;
    else if (classe === 'luminaria') acc.pontos.luminarias += 1;
    else acc.pontos.outros += 1;
    const caixaEmbutida = caixaEmbutidaDaPeca(p, comp);
    if (caixaEmbutida !== null) somaTipo(acc.caixas, p, caixaEmbutida);
  }
  for (const id of pecas) {
    const comp = p.elements[id];
    if (!isComponent(comp)) continue;
    const classe = classeEletrica(p, comp);
    if (classe === null || classe === 'quadro' || classe === 'tomada' || classe === 'interruptor' || classe === 'luminaria') continue;
    acumula(acc, p, comp, classe);
  }
  const quadro = quadros.find((q) => q.id === c.quadroId);
  return {
    circuitoId: c.id,
    nome: c.nome,
    tipo: c.tipo,
    rotuloTipo: ROTULO_TIPO_CIRCUITO[c.tipo],
    quadroNome: quadro?.nome ?? null,
    totalVA: totalDoCircuito({ pontos: validos }),
    pontos: acc.pontos,
    semCaminho: semCaminho.length,
    eletrodutos: listaEletrodutos(acc.eletrodutos),
    ...(acc.corrugados.size > 0 ? { corrugados: listaCorrugados(acc.corrugados) } : {}),
    ...(acc.cortes.size > 0 ? barrasSeHouver(p, acc.cortes) : {}),
    ...cabosSeHouver(cabosPorSecaoECor(p, c.id)),
    curvas: listaBitola(acc.curvas),
    luvas: listaBitola(acc.luvas),
    caixas: listaTipo(acc.caixas),
  };
}
