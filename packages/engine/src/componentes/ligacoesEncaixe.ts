import { matrizDoComponente, type Component } from '@hestia/model';
import type { LigacaoResolvida } from './corposTipos.ts';
import type { ResolucaoFamilia } from './pecas.ts';

/*
 * Compatibilidade e encaixe de LIGAÇÕES (CONTRATO §3, ficha C4). Funções puras e determinísticas: sem estado, sem relógio,
 * sem aleatoriedade. Entram ligações já no mundo (`LigacaoNoMundo`): posição em metros e direção unitária já girada pela
 * matriz do componente (`matrizDoComponente`, ordem de coluna; a translação vai nos índices 12, 13 e 14).
 * Os motivos são textos fixos (N8): os testes e a interface dependem deles.
 */

/** Ligação resolvida com a posição (m) e a direção (unitária, para fora) já no mundo. */
export type LigacaoNoMundo = LigacaoResolvida & {
  posicaoMundo: [number, number, number];
  direcaoMundo: [number, number, number];
  /**
   * DN nominal (mm) deste lado, quando a família o declara: o tubo de catálogo tem diâmetro externo 101,6 mm no DN 100, mas a
   * conexão é feita pelo DN. Ausente = compare a medida resolvida (seção sem DN, peça de bitola ambígua).
   */
  dnNominal?: number;
  /** Entrada de nocaute escalonado (caixa e quadro elétricos): recebe eletroduto de qualquer DN até este (mm). */
  dnMaximo?: number;
};

/** Resultado de `ligacoesCompativeis`: `ok` ou o motivo fixo da primeira regra que recusa (ordem do CONTRATO §3). */
export type ResultadoCompatibilidade = { ok: true } | { ok: false; motivo: string };

/** Tolerância (m) das medidas de seção: 0,5 mm (CONTRATO §3, regra 3). */
const TOLERANCIA_MEDIDA = 0.0005;
/** Tolerância (mm) da comparação de DN nominal (mesma folga da troca de bitola). */
const TOLERANCIA_DN_MM = 0.5;
/** Folga (m) para o erro de ponto flutuante na comparação com a tolerância de medidas; 1 nm, não muda a regra. */
const FOLGA_NUMERICA = 1e-9;
/** Produto escalar mínimo de direções opostas: −0,999 ≈ 2,56° de desvio (CONTRATO §3, regra 4). */
const OPOSTO_MINIMO = -0.999;

/** Verdadeiro se a ligação `b` está entre as que `a` aceita. */
function aceitaDominio(a: LigacaoNoMundo, b: LigacaoNoMundo): boolean {
  return a.aceita.includes(b.dominio);
}

/** Verdadeiro se as duas medidas diferem no máximo a tolerância de 0,5 mm. */
function mesmaMedida(x: number, y: number): boolean {
  return Math.abs(x - y) <= TOLERANCIA_MEDIDA + FOLGA_NUMERICA;
}

/**
 * Verdadeiro se as medidas de seção coincidem (diâmetro, ou largura e altura). Quando as duas pontas declaram DN nominal,
 * é o DN que manda: o diâmetro da ligação é o EXTERNO nas séries de catálogo (ex.: DN 100 = 101,6 mm) e não pode ser
 * comparado com o DN declarado de uma porta de aparelho. Sem DN de um dos lados, vale a medida resolvida de sempre.
 */
function mesmasBitolas(a: LigacaoNoMundo, b: LigacaoNoMundo): boolean {
  if (a.secao === 'redonda') {
    if (cabeNaEntrada(a, b) || cabeNaEntrada(b, a)) return true;
    if (typeof a.dnNominal === 'number' && typeof b.dnNominal === 'number') {
      return Math.abs(a.dnNominal - b.dnNominal) <= TOLERANCIA_DN_MM;
    }
    return mesmaMedida(a.diametro, b.diametro);
  }
  return mesmaMedida(a.largura, b.largura) && mesmaMedida(a.altura, b.altura);
}

const cabeNaEntrada = (entrada: LigacaoNoMundo, tubo: LigacaoNoMundo): boolean =>
  entrada.dnMaximo !== undefined && tubo.dnMaximo === undefined && (tubo.dnNominal ?? tubo.diametro * 1000) <= entrada.dnMaximo + TOLERANCIA_DN_MM;

/**
 * Maior eletroduto (DN, mm) que as entradas da caixa ou do quadro recebem: os nocautes são escalonados, um mesmo furo serve a mais
 * de uma bitola, e cada entrada de uma mesma caixa pode levar um DN diferente.
 */
const DN_MAXIMO_DA_ENTRADA: Readonly<Record<string, number>> = {
  fam_caixa_4x2: 32,
  fam_caixa_4x4: 32,
  fam_caixa_octogonal: 32,
  fam_caixa_passagem: 50,
  fam_quadro_distribuicao_eletrico: 32,
};

export const dnMaximoDaEntrada = (familyId: string): number | undefined => DN_MAXIMO_DA_ENTRADA[familyId];

/** Valor numérico do ambiente resolvido (mm ou número), ou `null`. */
function numeroDoEnv(env: Record<string, unknown>, chave: string): number | null {
  const v = env[chave];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Bitolas nominais escritas no nome do tipo (`DN 100`, `DN 100x75`, `DN 100 × 75`), em mm. */
function nominaisDoTipo(nome: string | undefined): number[] {
  if (!nome) return [];
  const m = /\bDN\s+([0-9]+(?:[.,][0-9]+)?)(?:\s*[x×]\s*([0-9]+(?:[.,][0-9]+)?))?/i.exec(nome);
  if (!m) return [];
  const n = (s: string | undefined): number | null => (s === undefined ? null : Number(s.replace(',', '.')));
  const a = n(m[1]);
  const b = n(m[2]);
  return [a, b].filter((x): x is number => x !== null && Number.isFinite(x));
}

/**
 * DN nominal (mm) de uma porta resolvida, quando a família o declara. Família de uma bitola: `DN` (ou o DN do nome do tipo,
 * para a bitola composta do catálogo, que não tem parâmetro `DN`). Família de duas bitolas (redução, tê de redução): o lado é
 * identificado pela medida externa da porta (`De`/`Db` na bitola maior, `De2`/`Db2` ou a bolsa pequena na menor). Família sem
 * `DN` (aparelho que declara o diâmetro da porta): o próprio diâmetro já é o nominal.
 */
export function dnNominalDaPorta(res: ResolucaoFamilia, lig: LigacaoResolvida): number | undefined {
  if (lig.secao !== 'redonda') return undefined;
  const medida = Math.round(lig.diametro * 1000);
  // Duto redondo: a seção nominal é o diâmetro externo L (as bocas medem L − 2e por dentro). A redução usa L na entrada e A na saída.
  if (res.categoria === 'duto') {
    const e = numeroDoEnv(res.env, 'e') ?? 0;
    const nominal = lig.diametro * 1000 + 2 * e;
    return Number.isFinite(nominal) && nominal > 0 ? Math.round(nominal * 1000) / 1000 : undefined;
  }
  const nominais = nominaisDoTipo(res.tipoNome);
  const ehTubo = res.categoria === 'tubulacao' || res.categoria === 'eletroduto';
  const dn = numeroDoEnv(res.env, 'DN') ?? nominais[0] ?? null;
  if (dn === null) return medida > 0 ? medida : undefined;
  const casa = (chave: string): boolean => {
    const v = numeroDoEnv(res.env, chave);
    return v !== null && Math.abs(v - medida) <= TOLERANCIA_DN_MM;
  };
  const dn2 = numeroDoEnv(res.env, 'DN2') ?? nominais[1] ?? null;
  if (dn2 === null) {
    // Tubo/eletroduto: o DN do tipo manda, mesmo com diâmetro externo diferente (ex.: DN 100 = 101,6 mm). Dispositivo
    // elétrico (caixa de parede, quadro, tomada): a porta é a entrada do eletroduto e o DN nominal da instância manda, mesmo
    // quando a expressão do diâmetro é o `De` do tipo (caixa 4×2 no DN 20 tem porta medida em 25 mm). A exceção é a porta com
    // diâmetro próprio declarado (`dEntrada` da caixa de passagem): aí vale a medida do conector. Fora disso, só usa o DN
    // quando a própria porta é declarada nele ou medida pelo `De` derivado do próprio DN (caixa e dispositivo elétricos: DN 20
    // mede 25 mm de fora); uma porta medida por um diâmetro independente do DN continua comparada pela medida.
    const entradaPropria = numeroDoEnv(res.env, 'dEntrada');
    const portaComMedidaPropria = entradaPropria !== null && entradaPropria > 0;
    const dispositivoComDnDaInstancia = res.categoria === 'dispositivo_eletrico' && !portaComMedidaPropria;
    const de = numeroDoEnv(res.env, 'De');
    const deDerivadoDoDn = !portaComMedidaPropria && de !== null && Math.abs(medida - de) <= TOLERANCIA_DN_MM;
    if (ehTubo || dispositivoComDnDaInstancia || Math.abs(medida - dn) <= TOLERANCIA_DN_MM || deDerivadoDoDn) return dn;
    return undefined;
  }
  // Bitola composta: associa as duas nominais às duas medidas externas POR TAMANHO, não pela ordem das colunas do catálogo
  // (há linha em que a bolsa maior é a `Db2` e a menor é a `Db`, e há peça em que a porta da bitola maior é a `De`).
  const parNominal = [dn, dn2].sort((a, b) => a - b);
  const grupos: number[] = [];
  for (const chave of ['De', 'Db', 'De2', 'Db2']) {
    const m = numeroDoEnv(res.env, chave);
    if (m !== null && !grupos.some((g) => Math.abs(g - m) <= TOLERANCIA_DN_MM)) grupos.push(m);
  }
  grupos.sort((a, b) => a - b);
  if (grupos.length === 2) {
    const [menor, maior] = grupos as [number, number];
    if (Math.abs(medida - menor) <= TOLERANCIA_DN_MM) return parNominal[0];
    if (Math.abs(medida - maior) <= TOLERANCIA_DN_MM) return parNominal[1];
    return undefined;
  }
  // Sem duas medidas externas distintas, cai na leitura das chaves (a peça que só tem a bolsa menor em `Db` é a redução
  // excêntrica; sem `De`, a `Db` é a bolsa maior da luva de redução); sem certeza, deixa a comparação pela medida.
  if (casa('De')) return dn;
  if (casa('De2') || casa('Db2')) return dn2;
  if (casa('Db')) return numeroDoEnv(res.env, 'De') !== null ? dn2 : dn;
  return undefined;
}

/** Produto escalar das direções no mundo (unitárias: −1 = uma de frente para a outra). */
function produtoDirecoes(a: LigacaoNoMundo, b: LigacaoNoMundo): number {
  return a.direcaoMundo[0] * b.direcaoMundo[0] + a.direcaoMundo[1] * b.direcaoMundo[1] + a.direcaoMundo[2] * b.direcaoMundo[2];
}

/** Verdadeiro se o fluxo das duas ligações pode casar: nunca entrada com entrada nem saída com saída; `ambos` casa com tudo. */
function fluxosCasam(a: LigacaoNoMundo, b: LigacaoNoMundo): boolean {
  if (a.fluxo === 'ambos' || b.fluxo === 'ambos') return true;
  return a.fluxo !== b.fluxo;
}

/**
 * Regra 6 (fase 2, P1): se as duas ligações declaram encaixe, têm de ser bolsa × ponta, salvo se uma delas aceitar o mesmo tipo
 * (luva dupla, manga de correr). Sem encaixe em alguma das duas, a regra não se aplica (ligações antigas continuam casando).
 */
function encaixesCasam(a: LigacaoNoMundo, b: LigacaoNoMundo): boolean {
  if (!a.encaixe || !b.encaixe) return true;
  if (a.encaixe.tipo !== b.encaixe.tipo) return true;
  return a.encaixe.aceitaMesmoTipo || b.encaixe.aceitaMesmoTipo;
}

/**
 * Compatibilidade de duas ligações (CONTRATO §3, regras 1 a 5, mais a regra 6 de encaixe), na ordem: domínio, seção, bitola, direção e fluxo.
 * Devolve o motivo da primeira regra que recusa. Pura: não olha posição, só domínio, seção, medidas, direção e fluxo.
 */
export function ligacoesCompativeis(a: LigacaoNoMundo, b: LigacaoNoMundo): ResultadoCompatibilidade {
  if (!aceitaDominio(a, b) || !aceitaDominio(b, a)) return { ok: false, motivo: 'domínios incompatíveis' };
  if (a.secao !== b.secao) return { ok: false, motivo: 'seções diferentes' };
  if (!mesmasBitolas(a, b)) return { ok: false, motivo: 'bitolas diferentes' };
  // Ponta flexível (F2): a direção de chegada é livre; o raio mínimo de curvatura é conferido à parte (`curvaturaFlexivel.ts`).
  if (!a.flexivel && !b.flexivel && !(produtoDirecoes(a, b) <= OPOSTO_MINIMO)) return { ok: false, motivo: 'ligações precisam apontar uma para a outra' };
  if (!fluxosCasam(a, b)) return { ok: false, motivo: 'fluxos incompatíveis' };
  if (!encaixesCasam(a, b)) return { ok: false, motivo: a.encaixe?.tipo === 'bolsa' ? 'bolsa não encaixa em bolsa' : 'ponta não encaixa em ponta' };
  return { ok: true };
}

/** Distância euclidiana (m) entre as posições no mundo de duas ligações. */
function distancia(a: LigacaoNoMundo, b: LigacaoNoMundo): number {
  const dx = b.posicaoMundo[0] - a.posicaoMundo[0];
  const dy = b.posicaoMundo[1] - a.posicaoMundo[1];
  const dz = b.posicaoMundo[2] - a.posicaoMundo[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Posição (m) onde a PONTA de `ponta` deve estar quando entra na BOLSA de `bolsa`: a abertura da bolsa recuada, para dentro,
 * pela profundidade (a direção da ligação aponta para fora do corpo, então "para dentro" é o sentido contrário).
 */
export function posicaoDaPontaNaBolsa(bolsa: LigacaoNoMundo): [number, number, number] {
  const p = bolsa.encaixe?.profundidade ?? 0;
  return [bolsa.posicaoMundo[0] - bolsa.direcaoMundo[0] * p, bolsa.posicaoMundo[1] - bolsa.direcaoMundo[1] * p, bolsa.posicaoMundo[2] - bolsa.direcaoMundo[2] * p];
}

/** O par é bolsa × ponta (nesta ordem ou na outra)? Devolve qual é a bolsa e qual é a ponta, ou `null`. */
function parBolsaPonta(a: LigacaoNoMundo, b: LigacaoNoMundo): { bolsa: LigacaoNoMundo; ponta: LigacaoNoMundo } | null {
  if (a.encaixe?.tipo === 'bolsa' && b.encaixe?.tipo === 'ponta') return { bolsa: a, ponta: b };
  if (b.encaixe?.tipo === 'bolsa' && a.encaixe?.tipo === 'ponta') return { bolsa: b, ponta: a };
  return null;
}

/**
 * Afastamento (m) de uma conexão (ficha P2). Em bolsa × ponta com profundidade, a ponta tem de estar DENTRO da bolsa: o afastamento
 * é a distância da ponta até `posicaoDaPontaNaBolsa` (0 = encaixada na profundidade certa; a ponta parada na abertura dá a
 * profundidade inteira). Sem encaixe declarado nas duas, é a distância simples entre as ligações (comportamento de sempre).
 */
export function afastamentoDoPar(a: LigacaoNoMundo, b: LigacaoNoMundo): number {
  const par = parBolsaPonta(a, b);
  if (!par || (par.bolsa.encaixe?.profundidade ?? 0) <= 0) return distancia(a, b);
  const alvo = posicaoDaPontaNaBolsa(par.bolsa);
  return Math.hypot(par.ponta.posicaoMundo[0] - alvo[0], par.ponta.posicaoMundo[1] - alvo[1], par.ponta.posicaoMundo[2] - alvo[2]);
}

/**
 * Comprimento de corte (m) de um tubo entre duas peças: a distância entre as ligações das peças (aberturas de bolsa ou pontas)
 * mais o que entra em cada bolsa (profundidade; 0 onde a outra ponta é lisa). O tubo vendido tem de cobrir a parte que entra.
 */
export function comprimentoDeCorte(distanciaEntreAberturas: number, profundidadeBolsaA = 0, profundidadeBolsaB = 0): number {
  return distanciaEntreAberturas + Math.max(0, profundidadeBolsaA) + Math.max(0, profundidadeBolsaB);
}

/**
 * Melhor encaixe da ligação `alvo` entre as `candidatas`: a compatível mais próxima (posição no mundo), dentro de `tolerancia`
 * (m; 50 mm por padrão). Empate fica com a primeira na ordem da lista. `deslocamento` é o vetor de `alvo.posicaoMundo` até
 * `candidata.posicaoMundo`, o quanto a instância arrastada deve andar para casar as ligações.
 *
 * TODO (primeira versão): a ficha prevê também `rotacaoZ` e `inclinacao` (alinhar a direção de uma ligação à outra). Ficam de
 * fora porque o giro em torno de Z e a inclinação dependem do modelo de inclinação 3D (ADR 0061 §D6) e de como a instância
 * arrastada absorve a rotação; esta versão devolve só o deslocamento, que basta para a posição.
 */
export function encaixarLigacoes(
  alvo: LigacaoNoMundo,
  candidatas: LigacaoNoMundo[],
  tolerancia = 0.05,
): { candidata: LigacaoNoMundo; deslocamento: [number, number, number] } | null {
  let melhor: LigacaoNoMundo | null = null;
  let melhorDistancia = Infinity;
  for (const candidata of candidatas) {
    if (!ligacoesCompativeis(alvo, candidata).ok) continue;
    const d = afastamentoDoPar(alvo, candidata);
    if (d > tolerancia || d >= melhorDistancia) continue;
    melhor = candidata;
    melhorDistancia = d;
  }
  if (melhor === null) return null;
  const par = parBolsaPonta(alvo, melhor);
  const profundidade = par?.bolsa.encaixe?.profundidade ?? 0;
  // Bolsa × ponta com profundidade: o alvo vai até onde a ponta fica dentro da bolsa (ver `afastamentoDoPar`).
  const destino: [number, number, number] = par && profundidade > 0
    ? par.bolsa === alvo
      ? [melhor.posicaoMundo[0] + alvo.direcaoMundo[0] * profundidade, melhor.posicaoMundo[1] + alvo.direcaoMundo[1] * profundidade, melhor.posicaoMundo[2] + alvo.direcaoMundo[2] * profundidade]
      : posicaoDaPontaNaBolsa(melhor)
    : melhor.posicaoMundo;
  const deslocamento: [number, number, number] = [destino[0] - alvo.posicaoMundo[0], destino[1] - alvo.posicaoMundo[1], destino[2] - alvo.posicaoMundo[2]];
  return { candidata: melhor, deslocamento };
}

function transformarLigacao(lig: LigacaoResolvida, m: readonly number[], familyId: string, dnNominal?: number): LigacaoNoMundo {
  const dnMaximo = lig.dominio === 'eletroduto' ? dnMaximoDaEntrada(familyId) : undefined;
  const px = lig.posicao[0], py = lig.posicao[1], pz = lig.posicao[2];
  // Ligação interna marcada como `corpoParaDentro` (ex.: soquete dentro do bojo/corpo): a direção da família aponta para
  // fora da caixa (auditoria geométrica) e a direção efetiva no mundo é a oposta, que é por onde a lâmpada entra.
  const sinal = (lig.propriedades?.corpoParaDentro ?? 0) > 0 ? -1 : 1;
  const dx = lig.direcao[0] * sinal || 0, dy = lig.direcao[1] * sinal || 0, dz = lig.direcao[2] * sinal || 0;
  const g = (i: number): number => m[i] ?? 0;
  return {
    ...lig,
    ...(dnNominal !== undefined ? { dnNominal } : {}),
    ...(dnMaximo !== undefined ? { dnMaximo } : {}),
    posicaoMundo: [g(0) * px + g(4) * py + g(8) * pz + g(12), g(1) * px + g(5) * py + g(9) * pz + g(13), g(2) * px + g(6) * py + g(10) * pz + g(14)],
    direcaoMundo: [g(0) * dx + g(4) * dy + g(8) * dz, g(1) * dx + g(5) * dy + g(9) * dz, g(2) * dx + g(6) * dy + g(10) * dz],
  };
}

/**
 * Leva uma ligação resolvida ao mundo pela matriz do componente (calculada uma vez). `dnNominal` (mm) vai junto quando quem
 * chama já resolveu o DN da porta (ver `dnNominalDaPorta`); sem ele, a compatibilidade cai na medida externa.
 */
export function ligacaoNoMundo(lig: LigacaoResolvida, componente: Component, dnNominal?: number): LigacaoNoMundo {
  return transformarLigacao(lig, matrizDoComponente(componente), componente.familyId, dnNominal);
}

const LIGACOES_CACHE = new WeakMap<ResolucaoFamilia, WeakMap<Component, LigacaoNoMundo[]>>();

/**
 * Todas as ligações resolvidas do componente no mundo, cacheadas por `(ResolucaoFamilia, Component)`.
 */
export function ligacoesDoComponenteNoMundo(res: ResolucaoFamilia, componente: Component): LigacaoNoMundo[] {
  let porComp = LIGACOES_CACHE.get(res);
  if (porComp) {
    const hit = porComp.get(componente);
    if (hit) return hit;
  } else {
    porComp = new WeakMap();
    LIGACOES_CACHE.set(res, porComp);
  }
  const bruto = res.ligacoes ?? [];
  if (bruto.length === 0) {
    const vazio: LigacaoNoMundo[] = [];
    porComp.set(componente, vazio);
    return vazio;
  }
  const m = matrizDoComponente(componente);
  const saida = bruto.map((l) => transformarLigacao(l, m, componente.familyId, dnNominalDaPorta(res, l)));
  porComp.set(componente, saida);
  return saida;
}
