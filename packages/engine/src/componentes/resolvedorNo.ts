import type { Familia } from '@hestia/model';
import type { AlinhamentoExcentrica } from './alinhamentoExcentrica.ts';
import { avaliarPecaNoCatalogo, catalogoDaSerie, familiaAceitaDn, familiaDaPecaNoCatalogo, motivoDaPecaEmTexto, type CatalogoDaSerie, type MotivoPecaFaltante, type PecaDaComposicao } from './catalogoConexoes.ts';
import { conferirLinha, empacotarLinha, rotuloDaCategoria, type CategoriaPeca, type PecaNaLinha, type RegraConformidade } from './conformidadeConexoes.ts';
import { curvaDoPlano } from './rolagemDeSecao.ts';
import { posicionarConexao, TOLERANCIA_ANGULO, type ConexaoEncontro, type RegrasConexao, type SecaoDuto, type TipoConexao } from './posicaoConexao.ts';

/*
 * Resolvedor de nó (fase 3, ficha B1): dado um nó da rede de tubulação (encontro de dois trechos ou derivação), decide qual peça entra.
 * Função PURA e determinística: sem estado, relógio nem aleatoriedade; a mesma entrada dá sempre a mesma solução. É o ponto único de
 * decisão para todo evento que muda a rede (traçar, trocar bitola, mover, mudar cota, apagar); `avaliarEncontro` e `avaliarDerivacao`
 * são camadas finas sobre ele. Unidades: direções adimensionais (unitárias), DN em mm, cota em m, ângulos em graus.
 */

type V3 = readonly [number, number, number];

/** Trecho que chega ao nó. */
export interface TrechoNo {
  /** Direção saindo do nó rumo ao trecho. Pode vir sem normalizar; o resolvedor normaliza. Vetor nulo = trecho de comprimento nulo. */
  direcao: V3;
  /** Diâmetro nominal (mm). */
  dn: number;
  /** Sistema/domínio do trecho (m³? não: ex.: agua_fria, esgoto, eletroduto). Dois trechos de domínios diferentes não formam nó. */ // units-ok: comentário do código, não é texto de interface
  dominio?: string;
  /** Cota do nó neste trecho (m). Informativa por ora (reservada para prumadas, B4); não altera a decisão. */
  cota?: number;
  /** Duto: seção real L × A (mm), aditivo; ausente nos tubos comuns. */
  secao?: SecaoDuto;
  /**
   * Peça de tubulação que fecha este trecho no OUTRO extremo, quando conhecida (ficha F1). Com ela (e com `familias`) o resolvedor
   * confere se a conexão do nó ficaria colada nela: tubo restante menor que o mínimo do tipo vira `sem_solucao` `conexoes_coladas`.
   */
  vizinha?: VizinhaNo;
}

/** Peça vizinha ao longo de um trecho: categoria, distância centro a centro até o nó (mm) e recuo (mm) dela rumo ao nó. */
export interface VizinhaNo {
  categoria: CategoriaPeca;
  distancia: number;
  recuo: number;
}

/** Tipo de tubulação visto pelo resolvedor: o subconjunto de `TipoTubulacao` de que a decisão precisa. */
export interface TipoParaNo extends RegraConformidade {
  /** Famílias das peças; id vazio = o tipo não oferece a peça. */
  regras: RegrasConexao;
  /** DN (mm) permitidos; `null` ou ausente = qualquer. */
  bitolas?: readonly number[] | null;
  /** Nome curto da linha de produto, usado no motivo de bitola fora da lista. */
  linha?: string;
  /** Alinhamento da redução excêntrica do tipo (ficha B6b); ausente = o padrão do motor. */
  alinhamentoExcentrica?: AlinhamentoExcentrica;
  /**
   * Catálogo de peças da série (ficha catálogo). Com ele, o encontro é casado com o que a série vende de verdade; ausente, vale
   * `catalogoDaSerie(regras.tubo)` quando o tipo declara bitolas (tipo sem série não é restringido).
   */
  catalogo?: CatalogoDaSerie;
}

/** Nó de encontro: as pontas de dois trechos se tocam. */
export interface EncontroNo {
  tipo: 'encontro';
  trechos: readonly [TrechoNo, TrechoNo];
}

/** Nó de derivação: o ramal toca o meio do principal (que será dividido em dois sentidos, `a` e `b`). */
export interface DerivacaoNo {
  tipo: 'derivacao';
  /** Direções saindo do nó rumo a cada ponta do principal; o DN é o mesmo nos dois. */
  principal: { rumoA: V3; rumoB: V3; dn: number; dominio?: string; cota?: number; secao?: SecaoDuto };
  ramal: TrechoNo;
}

/** Entrada do resolvedor. */
export interface EntradaNo {
  /** Tipo de tubulação (regras de conexão e bitolas). */
  tipo: TipoParaNo;
  no: EncontroNo | DerivacaoNo;
  /**
   * Famílias do projeto por id, opcional. Com ela o resolvedor posiciona a peça e devolve os recuos reais (bolsa); sem ela, ou se a
   * família da peça não está no mapa, `recuos` vem zerado (um zero por trecho do nó).
   */
  familias?: Readonly<Record<string, Familia>>;
}

/** Peça de uma solução ajustada (ficha B3). */
export interface PecaAjuste {
  tipo: TipoConexao;
  familiaId: string;
  /** DN (mm) das bocas, na ordem das direções do nó (curva: as duas bocas; redução: a do lado da curva e a do trecho reduzido). */
  diametros: number[];
}

/** Códigos estáveis de `sem_solucao`. Nunca renomear: a interface e os testes dependem deles. */
export type CodigoSemSolucao = 'angulo_sem_peca' | 'bitola_fora_da_lista' | 'tipo_sem_peca' | 'trecho_nulo' | 'bitolas_diferentes_em_curva' | 'conexoes_coladas' | 'peca_fora_do_catalogo' | 'sistemas_diferentes';

/**
 * Solução do nó:
 * - `ok`: uma peça resolve; `conexao` é a decisão e `recuos` (m) quanto cada trecho recua do nó, na ordem das direções da conexão;
 * - `direto`: trechos colineares do mesmo DN num tipo sem luva: os trechos se emendam sem peça;
 * - `ajustada` (ficha B3): curva entre bitolas diferentes num tipo que TEM redução. `pecas` = [curva na bitola do PRIMEIRO trecho do
 *   encontro, redução (bitola do primeiro trecho → bitola do segundo) a colocar no trecho reto do SEGUNDO, junto à curva], com o
 *   `motivo` do ajuste. Só o encontro de dois trechos produz este status;
 * - `sem_solucao`: nenhuma peça serve; `codigo` fixo e `motivo` em português, com o texto dos avisos da ferramenta Tubo.
 */
export type SolucaoNo =
  | {
      status: 'ok';
      conexao: ConexaoEncontro;
      recuos: number[];
      /** Catálogo (ficha catálogo): a peça inteira não é vendida, mas a combinação abaixo resolve o encontro. */
      composicao?: readonly PecaDaComposicao[];
      /** Texto da combinação, quando `composicao` existe. */
      motivoComposicao?: string;
    }
  | { status: 'direto' }
  | { status: 'ajustada'; pecas: PecaAjuste[]; motivo: string }
  | { status: 'sem_solucao'; codigo: CodigoSemSolucao; motivo: string; motivoPeca?: MotivoPecaFaltante };

const TOLERANCIA_DN = 0.5;
const RAD = Math.PI / 180;

const NOME_DO_TIPO: Record<TipoConexao, string> = { luva: 'luva', curva90: 'joelho ou curva de 90°', curva45: 'joelho ou curva de 45°', reducao: 'redução', te: 'tê', juncao45: 'junção de 45°' };

const semSolucao = (codigo: CodigoSemSolucao, motivo: string, motivoPeca?: MotivoPecaFaltante): SolucaoNo => ({
  status: 'sem_solucao',
  codigo,
  motivo,
  ...(motivoPeca === undefined ? {} : { motivoPeca }),
});

/** Ângulo próprio da peça decidida (graus), para o catálogo conferir se a série vende aquele ângulo. */
const anguloDaPeca = (tipo: TipoConexao): number | undefined =>
  tipo === 'curva90' ? 90 : tipo === 'curva45' ? 45 : tipo === 'te' ? 90 : tipo === 'juncao45' ? 45 : undefined;

/** Catálogo que vale para a entrada: o do tipo, senão o da série do tubo quando o tipo declara bitolas. */
function catalogoDaEntrada(entrada: EntradaNo): CatalogoDaSerie | undefined {
  if (entrada.tipo.catalogo !== undefined) return entrada.tipo.catalogo;
  if (entrada.tipo.bitolas === undefined) return undefined;
  return catalogoDaSerie(entrada.tipo.regras.tubo);
}

function unitario(u: V3): [number, number, number] | null {
  const n = Math.hypot(u[0], u[1], u[2]);
  return n < 1e-12 ? null : [u[0] / n, u[1] / n, u[2] / n];
}

/** Ângulo (graus) entre dois vetores unitários. */
function anguloGraus(u: V3, v: V3): number {
  return Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]))) / RAD;
}

const iguais = (x: number, y: number): boolean => Math.abs(x - y) <= TOLERANCIA_DN;

/** Primeiro DN fora da lista do tipo (ou `undefined` se todos servem). */
function bitolaInvalida(tipo: TipoParaNo, dns: readonly number[]): string | undefined {
  const lista = tipo.bitolas;
  if (!lista) return undefined;
  const ruim = dns.find((d) => !lista.includes(d));
  return ruim === undefined ? undefined : `DN ${ruim} não existe na linha ${tipo.linha ?? 'deste tipo'}. Bitolas: ${lista.join(', ')}.`;
}

/** Duas seções de duto coincidem (tolerância de 0,5 mm, a mesma das bitolas)? */
function mesmaSecao(a: SecaoDuto | undefined, b: SecaoDuto | undefined): boolean {
  if (!a || !b) return true;
  return Math.abs(a.L - b.L) <= TOLERANCIA_DN && Math.abs(a.A - b.A) <= TOLERANCIA_DN;
}

/** Área da seção (proxy para ordenar a boca maior e a menor da redução). */
const areaSecao = (s: SecaoDuto): number => s.L * s.A;

/** Valores de seção (L, A e, na redução retangular, L2/A2) que a peça resolve para o par de seções; `undefined` sem seção. */
function valoresDeSecao(tipo: TipoConexao, familiaId: string, entrada: EntradaNo, secoes: (SecaoDuto | undefined)[]): Record<string, number> | undefined {
  const definidas = secoes.filter((s): s is SecaoDuto => s !== undefined);
  if (definidas.length === 0) return undefined;
  if (tipo === 'reducao' && definidas.length >= 2) {
    const [a, b] = definidas;
    const maior = areaSecao(a as SecaoDuto) >= areaSecao(b as SecaoDuto) ? (a as SecaoDuto) : (b as SecaoDuto);
    const menor = maior === a ? (b as SecaoDuto) : (a as SecaoDuto);
    const fam = entrada.familias?.[familiaId];
    const retangular = fam ? fam.parametros.some((p) => p.id === 'L2' || p.id === 'A2') : /retangular/i.test(familiaId);
    return retangular ? { L: maior.L, A: maior.A, L2: menor.L, A2: menor.A } : { L: maior.L, A: menor.L };
  }
  const s = definidas[0] as SecaoDuto;
  return { L: s.L, A: s.A };
}

/** Fecha a decisão: id de família vazio = peça que o tipo não tem; senão `ok` com os recuos (zerados sem `familias`). */
function fecha(entrada: EntradaNo, tipo: TipoConexao, familiaId: string, direcoes: [number, number, number][], diametros: number[], angulo = anguloDaPeca(tipo), secoes?: (SecaoDuto | undefined)[]): SolucaoNo {
  if (familiaId === '') return semSolucao('tipo_sem_peca', `Este tipo de tubulação não tem ${NOME_DO_TIPO[tipo]}: o trecho fica sem essa conexão.`);
  const catalogo = catalogoDaEntrada(entrada);
  const par = `${Math.max(...diametros)}x${Math.min(...diametros)}`;
  let idEfetivo = tipo === 'reducao' && catalogo?.reducaoPorPar?.[par] !== undefined ? (catalogo.reducaoPorPar[par] as string) : familiaId;
  if (idEfetivo === '') return semSolucao('tipo_sem_peca', `Este tipo de tubulação não tem ${NOME_DO_TIPO[tipo]}: o trecho fica sem essa conexão.`);
  const catalogoResultado = catalogo ? avaliarPecaNoCatalogo(catalogo, tipo, diametros, angulo) : ({ status: 'ok' } as const);
  // Luva: se a família pedida não tem a medida, usa a alternativa compatível do catálogo (ex.: roscável no DN 32).
  if (tipo === 'luva' && catalogo && catalogoResultado.status !== 'sem_peca') {
    const escolhida = familiaDaPecaNoCatalogo(catalogo, 'luva', diametros, idEfetivo, entrada.familias);
    if (escolhida !== null) idEfetivo = escolhida;
  }
  const valores = secoes ? valoresDeSecao(tipo, idEfetivo, entrada, secoes) : undefined;
  const secoesDef = secoes && secoes.length === direcoes.length && secoes.every((s): s is SecaoDuto => s !== undefined) ? secoes : undefined;
  const conexao: ConexaoEncontro = { tipo, familiaId: idEfetivo, direcoes, diametros, ...(valores ? { valores } : {}), ...(secoesDef ? { secoes: secoesDef } : {}) };
  const familia = entrada.familias?.[idEfetivo];
  const ponto = [0, 0, 0] as [number, number, number];
  const posicao = familia ? posicionarConexao(familia, ponto, conexao) : null;
  // Família de bitola composta (COD, sem DN) sem tipo para o par: não há peça dessa bitola no catálogo, então não se inventa nada.
  // O motivo do catálogo (quando ele também recusa o par) acompanha a solução para o painel e a conferência, sem trocar o texto histórico.
  if (familia && posicao === null && !familia.parametros.some((p) => p.id === 'DN') && familia.parametros.some((p) => p.id === 'COD')) {
    return semSolucao(
      'bitola_fora_da_lista',
      `Não há ${NOME_DO_TIPO[tipo]} DN ${Math.max(...diametros)} x ${Math.min(...diametros)} na linha ${entrada.tipo.linha ?? 'deste tipo'}: o trecho fica sem essa conexão.`,
      catalogoResultado.status === 'sem_peca' ? catalogoResultado.motivo : undefined,
    );
  }
  if (catalogoResultado.status === 'sem_peca') {
    return semSolucao('peca_fora_do_catalogo', motivoDaPecaEmTexto(catalogoResultado.motivo), catalogoResultado.motivo);
  }
  // Família que existe no projeto mas não declara a medida pedida (arquivo antigo/defeituoso): nunca vira peça invisível.
  if (familia && tipo !== 'reducao' && tipo !== 'te' && tipo !== 'juncao45') {
    const dnMedida = diametros[0] ?? Math.max(...diametros);
    if (!familiaAceitaDn(familia, dnMedida)) {
      const motivoPeca: MotivoPecaFaltante = { codigo: 'bitola_fora_da_serie', peca: tipo, nome: `${NOME_DO_TIPO[tipo]} DN ${dnMedida}`, serie: catalogo?.serie ?? 'da série', dn: dnMedida };
      return semSolucao('peca_fora_do_catalogo', motivoDaPecaEmTexto(motivoPeca), motivoPeca);
    }
  }
  return {
    status: 'ok',
    conexao,
    recuos: posicao ? posicao.recuos : direcoes.map(() => 0),
    ...(catalogoResultado.status === 'composicao' ? { composicao: catalogoResultado.pecas, motivoComposicao: catalogoResultado.motivo } : {}),
  };
}

/** Curva entre DN diferentes com redução disponível: curva na bitola do trecho A e redução no trecho B (ver `SolucaoNo.ajustada`). */
function ajustar(entrada: EntradaNo, curva: 'curva90' | 'curva45', dns: [number, number]): SolucaoNo {
  const regras = entrada.tipo.regras;
  const [a, b] = dns;
  const nome = NOME_DO_TIPO[curva];
  return { status: 'ajustada', pecas: [{ tipo: curva, familiaId: regras[curva], diametros: [a, a] }, { tipo: 'reducao', familiaId: regras.reducao, diametros: [a, b] }], motivo: `Curva entre bitolas diferentes (DN ${a} e DN ${b}): ${nome} fica em DN ${a} e entra uma redução de DN ${a} para DN ${b} no trecho reto junto a ela.` };
}

function resolverEncontro(entrada: EntradaNo, no: EncontroNo): SolucaoNo {
  const [ta, tb] = no.trechos;
  const ua = unitario(ta.direcao);
  const ub = unitario(tb.direcao);
  if (!ua || !ub) return semSolucao('trecho_nulo', 'Trecho de comprimento nulo: nada a conectar.');
  if (ta.dominio !== undefined && tb.dominio !== undefined && ta.dominio !== tb.dominio) {
    return semSolucao('sistemas_diferentes', 'Trechos de sistemas diferentes não se conectam: cada um passa sem junção.');
  }
  const fora = bitolaInvalida(entrada.tipo, [ta.dn, tb.dn]);
  if (fora) return semSolucao('bitola_fora_da_lista', fora);
  const regras = entrada.tipo.regras;
  const angulo = anguloGraus(ua, ub);
  const diametros = [ta.dn, tb.dn];
  const secoes = [ta.secao, tb.secao];
  const mesmoDn = iguais(ta.dn, tb.dn) && mesmaSecao(ta.secao, tb.secao);
  const faz = (tipo: TipoConexao, id: string): SolucaoNo => fecha(entrada, tipo, id, [ua, ub], diametros, anguloDaPeca(tipo), secoes);
  if (angulo >= 180 - TOLERANCIA_ANGULO) {
    if (!mesmoDn) return faz('reducao', regras.reducao);
    return regras.luva === '' ? { status: 'direto' } : faz('luva', regras.luva);
  }
  const curva: TipoConexao | null = Math.abs(angulo - 90) <= TOLERANCIA_ANGULO ? 'curva90' : Math.abs(angulo - 135) <= TOLERANCIA_ANGULO ? 'curva45' : null;
  if (!mesmoDn) return curva !== null && regras[curva] !== '' && regras.reducao !== '' ? ajustar(entrada, curva, [ta.dn, tb.dn]) : semSolucao('bitolas_diferentes_em_curva', 'Curva entre bitolas diferentes: coloque uma redução num trecho reto antes da curva.');
  if (curva !== null) return faz(curva, regras[curva] === '' ? '' : curvaDoPlano(regras[curva], ua, ub));
  return semSolucao('angulo_sem_peca', `Ângulo de ${Math.round(180 - angulo)}° sem conexão automática (só 0°, 45° e 90°).`);
}

function resolverDerivacao(entrada: EntradaNo, no: DerivacaoNo): SolucaoNo {
  const ua = unitario(no.principal.rumoA);
  const ub = unitario(no.principal.rumoB);
  const ur = unitario(no.ramal.direcao);
  if (!ua || !ub || !ur) return semSolucao('trecho_nulo', 'Derivação sobre a ponta do trecho ou trecho nulo: nada a dividir.');
  if (no.principal.dominio !== undefined && no.ramal.dominio !== undefined && no.principal.dominio !== no.ramal.dominio) {
    return semSolucao('sistemas_diferentes', 'Trechos de sistemas diferentes não se conectam: não há derivação entre eles.');
  }
  const fora = bitolaInvalida(entrada.tipo, [no.principal.dn, no.ramal.dn]);
  if (fora) return semSolucao('bitola_fora_da_lista', fora);
  const regras = entrada.tipo.regras;
  const angulo = Math.min(anguloGraus(ur, ua), anguloGraus(ur, ub));
  const secoes = [no.principal.secao, no.principal.secao, no.ramal.secao];
  const faz = (tipo: TipoConexao, id: string): SolucaoNo => fecha(entrada, tipo, id, [ua, ub, ur], [no.principal.dn, no.principal.dn, no.ramal.dn], anguloDaPeca(tipo), secoes);
  if (no.principal.dominio === 'eletrocalha' && (Math.abs(ur[2]) > 0.1 || Math.abs(ua[2]) > 0.1)) return semSolucao('angulo_sem_peca', 'Não há tê vertical de calha: faça a subida ou a descida a partir de uma ponta do trecho.');
  if (Math.abs(anguloGraus(ur, ua) - 90) <= TOLERANCIA_ANGULO) return faz('te', regras.te);
  if (Math.abs(angulo - 45) <= TOLERANCIA_ANGULO) return faz('juncao45', regras.juncao45);
  return semSolucao('angulo_sem_peca', 'Derivação só a 90° (tê) ou 45° (junção): outro ângulo fica sem conexão.');
}

/**
 * Resolve o nó. Encontro: ângulo interno entre os trechos 180° (colinear) = luva (ou `direto` se o tipo não tem luva) ou redução se o DN
 * muda; 90° = curva 90°; 135° (desvio de 45°) = curva 45°; curva com DN diferente, ou outro ângulo, não tem solução. Derivação: ramal
 * a 90° do principal = tê; a 45° de um dos sentidos = junção 45°; outro ângulo não tem solução. Antes disso: trecho nulo e DN fora da
 * lista de bitolas do tipo (`bitolas`, quando declarada) são recusados com código próprio.
 */
export function resolverNo(entrada: EntradaNo): SolucaoNo {
  if (entrada.no.tipo !== 'encontro') return resolverDerivacao(entrada, entrada.no);
  return conferirVizinhas(entrada, entrada.no, resolverEncontro(entrada, entrada.no));
}

/**
 * Ficha F1: com a peça vizinha de um trecho conhecida, monta a SEQUÊNCIA real ao longo dele (peças do nó, tubo, vizinha) com os recuos
 * reais e recusa a solução se duas conexões ficarem coladas (tubo restante menor que o mínimo do tipo, ou par fora de `paresDiretos`).
 * Na `ajustada` a sequência do segundo trecho é curva, redução, vizinha. Sem `familias` ou sem vizinha, nada a conferir.
 */
function conferirVizinhas(entrada: EntradaNo, no: EncontroNo, s: SolucaoNo): SolucaoNo {
  if ((s.status !== 'ok' && s.status !== 'ajustada') || !no.trechos.some((t) => t.vizinha) || !entrada.familias) return s;
  const [ta, tb] = no.trechos;
  const dirs = [unitario(ta.direcao), unitario(tb.direcao)];
  const nomeViz = (t: TrechoNo): PecaNaLinha => ({ rotulo: rotuloDaCategoria(t.vizinha?.categoria ?? 'luva'), categoria: t.vizinha?.categoria ?? 'luva', recuoAntes: t.vizinha?.recuo ?? 0, recuoDepois: 0 });
  const peca = (tipo: TipoConexao, antes: number, depois: number): PecaNaLinha => ({ rotulo: NOME_DO_TIPO[tipo], categoria: tipo, recuoAntes: antes, recuoDepois: depois });
  const linhas: Array<{ trecho: TrechoNo; pecas: PecaNaLinha[] }> = [];
  if (s.status === 'ok') {
    s.recuos.forEach((r, k) => linhas.push({ trecho: no.trechos[k] as TrechoNo, pecas: [peca(s.conexao.tipo, 0, r * 1000)] }));
  } else {
    const [curva, red] = s.pecas;
    const fc = curva && entrada.familias[curva.familiaId];
    const fr = red && entrada.familias[red.familiaId];
    const ua = dirs[0];
    const ub = dirs[1];
    if (!curva || !red || !fc || !fr || !ua || !ub) return s;
    const pc = posicionarConexao(fc, [0, 0, 0], { tipo: curva.tipo, familiaId: curva.familiaId, direcoes: [ua, ub], diametros: curva.diametros });
    const pr = posicionarConexao(fr, [0, 0, 0], { tipo: 'reducao', familiaId: red.familiaId, direcoes: [[-ub[0], -ub[1], -ub[2]], ub], diametros: red.diametros });
    if (!pc || !pr) return s;
    linhas.push({ trecho: ta, pecas: [peca(curva.tipo, 0, (pc.recuosComSinal[0] ?? 0) * 1000)] });
    linhas.push({ trecho: tb, pecas: [peca(curva.tipo, 0, (pc.recuosComSinal[1] ?? 0) * 1000), peca('reducao', (pr.recuosComSinal[0] ?? 0) * 1000, (pr.recuosComSinal[1] ?? 0) * 1000)] });
  }
  for (const { trecho, pecas } of linhas) {
    if (!trecho.vizinha) continue;
    const todas = [...pecas, nomeViz(trecho)];
    const centros = [...empacotarLinha(entrada.tipo, pecas).centros, trecho.vizinha.distancia];
    const colada = conferirLinha(entrada.tipo, todas, centros);
    if (colada) return semSolucao('conexoes_coladas', colada.motivo);
  }
  return s;
}
