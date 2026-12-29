/**
 * Programa de necessidades das ações `casa.criar`, `sobrado.criar` e `fluxo.propor`: campos aceitos (com apelidos),
 * leitura com padrões declarados, envelope construível (terreno e recuos) e escolha da solução. Quando o pedido não
 * cabe, relaxa recuos, vagas e varanda nessa ordem e conta cada mudança nas premissas; quando nem assim cabe, o
 * erro informa as medidas mínimas.
 */

import { ActionError, type JsonValue, type ParamSchema } from '@hestia/action-api';
import { riserCountFor, treadFor, treadRuleOf } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
import { isLot, isTerrain, localizacaoDe, makeLot, type Command, type Project, formatQuantity, unitsOf } from '@hestia/model';
import { gerarPlantas, type Solucao } from './gerar.ts';
import { medidasPossiveis } from './gerarEntrada.ts';
import { r4, type Programa } from './tipos.ts';

export type Params = Readonly<Record<string, JsonValue>>;

const bool: ParamSchema = { type: 'boolean' };
const inteiro = (min: number, max: number, pt: string): ParamSchema => ({ type: 'number', minimum: min, maximum: max, description: { pt, en: pt } });
const metros = (min: number, max: number, pt: string): ParamSchema => ({ type: 'number', minimum: min, maximum: max, description: { pt, en: pt } });

/** Campos do programa, comuns às três ações. Os apelidos evitam uma rodada de erro só por causa do nome. */
export const CAMPOS_PROGRAMA: Readonly<Record<string, ParamSchema>> = {
  quartos: inteiro(0, 6, 'Total de quartos da casa térrea (com suítes).'),
  suites: inteiro(0, 6, 'Quantos quartos são suítes.'),
  banheiros: inteiro(0, 6, 'Total de banheiros (com os das suítes).'),
  quartosTerreo: inteiro(0, 2, 'Sobrado: quartos no térreo.'),
  quartosSuperior: inteiro(1, 4, 'Sobrado: quartos no pavimento superior.'),
  banheirosSuperior: inteiro(1, 5, 'Sobrado: banheiros no pavimento superior.'),
  cozinhaIntegrada: bool,
  salaJantarIntegradas: bool,
  lavanderia: bool,
  areaServico: bool,
  lavabo: bool,
  closet: bool,
  escritorio: bool,
  varanda: bool,
  garagem: { description: { pt: 'Vagas cobertas (0, 1 ou 2); true vale 1. Padrão 1.', en: 'Covered parking spaces.' } },
  garagemVagas: inteiro(0, 2, 'Apelido de "garagem".'),
  largura: metros(3, 200, 'Largura da casa pelo eixo (m); ausente = pelo terreno.'),
  profundidade: metros(5, 200, 'Profundidade da casa pelo eixo (m); ausente = pelo terreno.'),
  terrenoLargura: metros(4, 300, 'Frente do lote (m), quando o pedido informar.'),
  terrenoProfundidade: metros(8, 500, 'Fundo do lote (m).'),
  recuoFrontal: metros(0, 30, 'Recuo da frente (m); padrão 5.'),
  norte: metros(-360, 360, 'Direção do norte em graus, a partir do fundo do lote no sentido horário; 0 = a rua fica ao sul.'),
  recuoLateral: metros(0, 30, 'Recuo lateral (m); padrão 1,5.'),
  recuoFundos: metros(0, 30, 'Recuo dos fundos (m); padrão 2.'),
  variacao: inteiro(0, 5, 'Escolhe outra solução gerada (0 = a melhor).'),
};

/** Os mesmos campos embrulhados em "programa" (como em `fluxo.propor`), para um engano de formato não custar uma rodada. */
export const PROGRAMA_EMBRULHADO: ParamSchema = { type: 'object', properties: { ...CAMPOS_PROGRAMA }, additionalProperties: false };

/** Traz para o nível de cima o que veio dentro de "programa". */
export function semEmbrulho(params: Params): Params {
  const { programa, ...soltos } = params;
  return typeof programa === 'object' && programa !== null && !Array.isArray(programa) ? { ...soltos, ...(programa as Params) } : soltos;
}

function numero(p: Params, ...nomes: string[]): number | undefined {
  for (const nome of nomes) {
    const v = p[nome];
    if (v === undefined || v === null) continue;
    const n = typeof v === 'string' ? Number(v) : v;
    if (typeof n !== 'number' || !Number.isFinite(n)) throw new ActionError('invalid_params', `"${nome}" deve ser um número`);
    return n;
  }
  return undefined;
}

function logico(p: Params, padrao: boolean, ...nomes: string[]): boolean {
  for (const nome of nomes) {
    const v = p[nome];
    if (v === undefined || v === null) continue;
    if (typeof v !== 'boolean') throw new ActionError('invalid_params', `"${nome}" deve ser true ou false`);
    return v;
  }
  return padrao;
}

function inteiroEntre(valor: number, campo: string, min: number, max: number): number {
  if (!Number.isInteger(valor) || valor < min || valor > max) {
    throw new ActionError('invalid_params', `"${campo}" deve ser um inteiro entre ${min} e ${max}`);
  }
  return valor;
}

function vagasDe(p: Params): number | undefined {
  const v = p['garagem'] ?? p['garagemVagas'];
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = Number(v);
  return inteiroEntre(n, 'garagem', 0, 2);
}

interface Pedido {
  readonly programa: Omit<Programa, 'larguraMax' | 'profundidadeMax' | 'larguraFixa' | 'comprimentoEscada'>;
  readonly premissas: string[];
}

/** Lê o programa e aplica os padrões (cada padrão que muda a casa vira premissa declarada). */
export function lerProgramaDaCasa(params: Params, pavimentos: 1 | 2): Pedido {
  const premissas: string[] = [];
  const sobrado = pavimentos === 2;
  const quartosTerreo = sobrado ? inteiroEntre(numero(params, 'quartosTerreo') ?? 0, 'quartosTerreo', 0, 2) : 0;
  let quartos: number;
  if (sobrado) {
    const total = numero(params, 'quartos');
    quartos = inteiroEntre(numero(params, 'quartosSuperior') ?? (total !== undefined ? Math.max(1, total - quartosTerreo) : 3), 'quartosSuperior', 1, 4);
  } else {
    quartos = inteiroEntre(numero(params, 'quartos') ?? 2, 'quartos', 0, 4);
  }
  const pedidos = numero(params, ...(sobrado ? ['banheirosSuperior', 'banheiros'] : ['banheiros']));
  // Sem dizer banheiros, casa de família (3 quartos ou mais) sai com uma suíte e um banheiro social.
  const familia = !sobrado && quartos >= 3 && pedidos === undefined;
  const suites = inteiroEntre(numero(params, 'suites') ?? (sobrado ? Math.min(1, quartos) : familia ? 1 : 0), 'suites', 0, quartos);
  if (familia && numero(params, 'suites') === undefined) premissas.push('1 suíte e 1 banheiro social (informe "suites" e "banheiros" para mudar)');
  const minimoBanheiros = quartos === 0 ? 0 : Math.max(1, suites);
  const banheiros = pedidos ?? (quartos === 0 ? 1 : suites > 0 ? suites + (quartos > suites ? 1 : 0) : 1);
  if (!Number.isInteger(banheiros) || banheiros < minimoBanheiros || banheiros > 5) {
    throw new ActionError('invalid_params', `"${sobrado ? 'banheirosSuperior' : 'banheiros'}" deve ser um inteiro entre ${minimoBanheiros} e 5 (há ${suites} suíte(s))`);
  }
  // Visita não atravessa quarto: com todos os banheiros dentro de suítes, a casa ganha um lavabo.
  const socialEmCima = banheiros > suites || quartos > suites;
  let lavabo = logico(params, sobrado, 'lavabo');
  if (!lavabo && quartos > 0 && !socialEmCima && quartosTerreo === 0) {
    lavabo = true;
    premissas.push('lavabo social incluído: todos os banheiros pedidos ficam dentro das suítes');
  }
  // Toda casa tem lugar próprio e ventilado para a lavadora, mesmo quando o pedido não pede lavanderia.
  const lavanderia = true;
  if (!logico(params, true, 'lavanderia', 'areaServico')) {
    premissas.push('nicho de serviço incluído: toda casa tem lugar ventilado para a lavadora');
  }
  const vagas = vagasDe(params);
  if (vagas === undefined) premissas.push('garagem coberta para 1 carro (informe "garagem": 0 para não ter)');
  return {
    programa: {
      pavimentos,
      quartos,
      quartosTerreo,
      suites,
      banheiros,
      closet: logico(params, false, 'closet'),
      lavabo,
      lavanderia,
      escritorio: logico(params, false, 'escritorio'),
      cozinhaIntegrada: logico(params, false, 'cozinhaIntegrada'),
      garagem: vagas ?? 1,
      varanda: logico(params, true, 'varanda'),
    },
    premissas,
  };
}

interface Lote {
  readonly x0: number;
  readonly y0: number;
  readonly largura: number;
  readonly profundidade: number;
}

/** Retângulo envolvente do terreno do nível (ou o primeiro do projeto). */
function terrenoDoProjeto(p: Project, levelId: string): Lote | null {
  const terrenos = Object.values(p.elements).filter(isTerrain);
  const t = terrenos.find((x) => x.levelId === levelId) ?? terrenos[0];
  if (!t) return null;
  const borda = (t as unknown as { borda?: readonly number[] }).borda;
  if (!borda || borda.length < 6) return null;
  const xs = borda.filter((_, i) => i % 2 === 0);
  const ys = borda.filter((_, i) => i % 2 === 1);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return { x0, y0, largura: Math.max(...xs) - x0, profundidade: Math.max(...ys) - y0 };
}

/** Comprimento do lance da escada em U (degraus do primeiro lance mais o patamar). */
export function comprimentoEscadaU(p: Project, desnivel: number, escadaTipoId?: string): number {
  const tipo = (escadaTipoId ? p.stairTypes[escadaTipoId] : undefined) ?? Object.values(p.stairTypes)[0];
  if (!tipo) return 3.19;
  const espelhos = riserCountFor(desnivel, tipo.maxRiser);
  const piso = treadFor(desnivel / espelhos, treadRuleOf(tipo));
  return r4((Math.ceil(espelhos / 2) - 1) * piso + 0.95);
}

interface Envelope {
  readonly largura: number;
  readonly profundidade: number;
  readonly larguraFixa: boolean;
  /** Canto da área construível (frente à esquerda). */
  readonly x0: number;
  readonly y0: number;
  readonly centrar: boolean;
  readonly nota?: string;
  /** Lote que deu origem ao envelope (ausente quando o pedido não informou terreno). */
  readonly lote?: Lote;
  readonly recuos: Recuos;
}

export interface Recuos {
  readonly frente: number;
  readonly lateralEsquerda: number;
  readonly lateralDireita: number;
  readonly fundos: number;
}

export const RECUO_FRENTE = 5;
export const RECUO_LATERAL = 1.5;
export const RECUO_FUNDOS = 2;

/** Comprimento na unidade do projeto, para as premissas e a recusa. */
const medida = (p: Project) => (v: number, withUnit = true): string => formatQuantity(unitsOf(p), 'length', v, { decimals: 2, withUnit });

/** Envelopes a tentar, do pedido às concessões de recuo. */
function envelopes(p: Project, params: Params, levelId: string): Envelope[] {
  const origem = params['origem'] as { x?: number; y?: number } | undefined;
  const largura = numero(params, 'largura');
  const profundidade = numero(params, 'profundidade');
  const informado = numero(params, 'terrenoLargura');
  const fundoInformado = numero(params, 'terrenoProfundidade');
  const doProjeto = terrenoDoProjeto(p, levelId);
  const lote: Lote | null =
    informado !== undefined || fundoInformado !== undefined
      ? {
          x0: doProjeto?.x0 ?? 0,
          y0: doProjeto?.y0 ?? 0,
          largura: informado ?? doProjeto?.largura ?? 20,
          profundidade: fundoInformado ?? doProjeto?.profundidade ?? 30,
        }
      : doProjeto;
  const frontal = numero(params, 'recuoFrontal') ?? RECUO_FRENTE;
  const lateral = numero(params, 'recuoLateral');
  const fundos = numero(params, 'recuoFundos') ?? RECUO_FUNDOS;
  const fixo = (v: Envelope): Envelope => ({
    ...v,
    largura: largura ?? v.largura,
    profundidade: profundidade ?? v.profundidade,
    larguraFixa: largura !== undefined,
    ...(origem ? { x0: origem.x ?? 0, y0: origem.y ?? 0, centrar: false } : {}),
  });
  if (!lote) {
    const recuos = { frente: frontal, lateralEsquerda: lateral ?? RECUO_LATERAL, lateralDireita: lateral ?? RECUO_LATERAL, fundos };
    return [fixo({ largura: 16, profundidade: 24, larguraFixa: false, x0: 0, y0: 0, centrar: false, recuos })];
  }

  const laterais: { e: number; d: number; nota?: string }[] =
    lateral !== undefined
      ? [{ e: lateral, d: lateral }]
      : [
          { e: 1.5, d: 1.5 },
          { e: 0.9, d: 0.9, nota: 'recuos laterais reduzidos para 0,90 m (lote estreito)' },
          { e: 0, d: 1.5, nota: 'casa encostada numa divisa lateral, com 1,50 m no outro lado (lote estreito)' },
        ];
  return laterais.map((l) =>
    fixo({
      largura: r4(lote.largura - l.e - l.d),
      profundidade: r4(lote.profundidade - frontal - fundos),
      larguraFixa: false,
      x0: r4(lote.x0 + l.e),
      y0: r4(lote.y0 + frontal),
      centrar: true,
      lote,
      recuos: { frente: frontal, lateralEsquerda: l.e, lateralDireita: l.d, fundos },
      ...(l.nota && largura === undefined ? { nota: l.nota } : {}),
    }),
  );
}

export interface Escolha {
  readonly solucao: Solucao;
  /** Deslocamento que leva a planta (coordenadas locais) ao projeto. */
  readonly desloca: Vec2;
  readonly programa: Programa;
  readonly premissas: string[];
  readonly alternativas: number;
  /** Lote informado (ou `null`: o lote é suposto em torno da casa) e os recuos usados. */
  readonly lote: Lote | null;
  readonly recuos: Recuos;
}

/** Recuo frontal (m) em que um carro para fora da casa. */
const VAGA_DESCOBERTA = 5;

/** Gera e escolhe a solução; relaxa o pedido em etapas e, se nada couber, explica as medidas mínimas. */
export function escolherSolucao(
  p: Project,
  params: Params,
  opcoes: { levelId: string; pavimentos: 1 | 2; comprimentoEscada: number },
): Escolha {
  const pedido = lerProgramaDaCasa(params, opcoes.pavimentos);
  const base = pedido.programa;
  const variacao = inteiroEntre(numero(params, 'variacao') ?? 0, 'variacao', 0, 5);

  // Garagem que ninguém pediu não pode custar a planta: sem ela, se só assim sair uma aprovada.
  const garagemPadrao = vagasDe(params) === undefined && base.garagem > 0;
  const concessoes: { programa: typeof base; nota?: string }[] = [{ programa: base }];
  if (garagemPadrao) concessoes.push({ programa: { ...base, garagem: 0 }, nota: 'sem garagem coberta: não coube com o resto do programa (informe "garagem" para exigir)' });
  if (base.garagem === 2) concessoes.push({ programa: { ...base, garagem: 1 }, nota: 'só 1 vaga coberta cabe no lote' });
  if (base.varanda) concessoes.push({ programa: { ...base, garagem: Math.min(1, base.garagem), varanda: false }, nota: 'sem varanda: não coube' });
  if (base.garagem > 0) concessoes.push({ programa: { ...base, garagem: 0, varanda: false }, nota: 'sem garagem coberta: não coube' });

  const lista = envelopes(p, params, opcoes.levelId);
  const reprovada = (s: Solucao): boolean => s.nota.reprovado === true;
  // Planta que largou a garagem no caminho também passa pela rodada sem ela, em que o espaço é de quem mora.
  const semVaga = (s: Solucao): boolean => !s.planta.pavimentos[0]!.comodos.some((c) => c.uso === 'garagem');
  let comGaragemReprovada: Escolha | null = null;
  for (const concessao of concessoes) {
    for (const env of lista) {
      const programa: Programa = {
        ...concessao.programa,
        unidades: unitsOf(p),
        larguraMax: env.largura,
        profundidadeMax: env.profundidade,
        ...(env.larguraFixa ? { larguraFixa: true } : {}),
        comprimentoEscada: opcoes.comprimentoEscada,
      };
      const solucoes = gerarPlantas(programa);
      if (!solucoes.length) continue;
      const solucao = solucoes[variacao % solucoes.length]!;
      const caixaX = Math.min(...solucao.planta.pavimentos.flatMap((pav) => pav.comodos.flatMap((c) => c.rets.map((r) => r.x0))));
      const caixaY = Math.min(...solucao.planta.pavimentos.flatMap((pav) => pav.comodos.flatMap((c) => c.rets.map((r) => r.y0))));
      const folga = env.centrar ? Math.max(0, (env.largura - solucao.largura) / 2) : 0;
      const escolha: Escolha = {
        solucao,
        desloca: { x: r4(env.x0 + folga - caixaX), y: r4(env.y0 - caixaY) },
        programa,
        premissas: [...pedido.premissas.filter((t) => programa.garagem > 0 || !t.startsWith('garagem coberta')), ...(concessao.nota ? [concessao.nota] : []), ...(env.nota ? [env.nota] : [])],
        alternativas: solucoes.length,
        lote: env.lote ?? null,
        recuos: env.recuos,
      };
      if (!garagemPadrao || programa.garagem === 0 || !(reprovada(solucao) || semVaga(solucao))) return comGaragemReprovada && reprovada(solucao) ? comGaragemReprovada : escolha;
      comGaragemReprovada ??= escolha;
      const semGaragem = gerarPlantas({ ...programa, garagem: 0 });
      const aprovada = semGaragem.find((s) => !reprovada(s) && s.violacao <= solucao.violacao);
      if (!aprovada) return comGaragemReprovada;
      const vaga = env.recuos.frente >= VAGA_DESCOBERTA ? 'vaga descoberta no recuo da frente' : 'sem vaga no terreno';
      const x = Math.min(...aprovada.planta.pavimentos.flatMap((pav) => pav.comodos.flatMap((c) => c.rets.map((r) => r.x0))));
      const y = Math.min(...aprovada.planta.pavimentos.flatMap((pav) => pav.comodos.flatMap((c) => c.rets.map((r) => r.y0))));
      return {
        ...escolha,
        solucao: aprovada,
        desloca: { x: r4(env.x0 + (env.centrar ? Math.max(0, (env.largura - aprovada.largura) / 2) : 0) - x), y: r4(env.y0 - y) },
        programa: { ...programa, garagem: 0 },
        premissas: [...escolha.premissas.filter((t) => !t.startsWith('garagem coberta')), `sem garagem fechada, para a planta não perder a sala: ${vaga} (informe "garagem" para exigir)`],
        alternativas: semGaragem.length,
      };
    }
  }
  if (comGaragemReprovada) return comGaragemReprovada;

  const m = medida(p);
  const livre = medidasPossiveis({ ...base, larguraMax: 60, profundidadeMax: 60, comprimentoEscada: opcoes.comprimentoEscada });
  const env = lista[lista.length - 1]!;
  const minimo = livre.length
    ? `; este programa precisa de pelo menos ${m(Math.min(...livre.map((s) => s.largura)))} de largura construível e de pelo menos ${m(Math.min(...livre.map((s) => s.profundidade)))} de profundidade`
    : '';
  throw new ActionError(
    'invalid_params',
    `nenhuma planta coube em ${m(env.largura, false)} × ${m(env.profundidade)}${minimo}. ` +
      'Aumente "largura"/"profundidade" ou o lote, reduza recuos ou o programa.',
  );
}

/**
 * O lote do projeto: o informado, ou um suposto em volta da casa com os recuos usados. A rua é o lado da frente
 * (menor `y`) e o norte, o fundo do lote, salvo `norte` no pedido. Projeto que já tem lote não ganha outro.
 */
export function implantar(
  p: Project,
  params: Params,
  escolha: Escolha,
  levelId: string,
  newId: (prefixo: string) => string,
): { commands: Command[]; premissas: string[] } {
  const m = medida(p);
  const commands: Command[] = [];
  const premissas: string[] = [];
  const norte = numero(params, 'norte');
  if (norte !== undefined) commands.push({ type: 'setLocalizacao', localizacao: { ...localizacaoDe(p), norteVerdadeiro: (norte * Math.PI) / 180 } });
  if (Object.values(p.elements).some(isLot)) return { commands, premissas };
  const { recuos, solucao, desloca } = escolha;
  let lote = escolha.lote;
  if (!lote) {
    const rets = solucao.planta.pavimentos.flatMap((pav) => pav.comodos.flatMap((c) => c.rets));
    const x0 = Math.min(...rets.map((r) => r.x0)) + desloca.x - recuos.lateralEsquerda;
    const y0 = Math.min(...rets.map((r) => r.y0)) + desloca.y - recuos.frente;
    lote = {
      x0: r4(x0),
      y0: r4(y0),
      largura: r4(Math.max(...rets.map((r) => r.x1)) + desloca.x + recuos.lateralDireita - x0),
      profundidade: r4(Math.max(...rets.map((r) => r.y1)) + desloca.y + recuos.fundos - y0),
    };
    premissas.push(`lote suposto de ${m(lote.largura, false)} × ${m(lote.profundidade)} (frente ${m(recuos.frente, false)}, laterais ${m(recuos.lateralEsquerda, false)}, fundos ${m(recuos.fundos)} de recuo): informe o terreno real`);
  }
  premissas.push(norte === undefined ? 'rua na frente da casa e norte para os fundos (informe "norte" para mudar)' : 'rua na frente da casa');
  const { x0, y0 } = lote;
  const x1 = r4(x0 + lote.largura);
  const y1 = r4(y0 + lote.profundidade);
  commands.push({
    type: 'addLot',
    lot: makeLot({
      id: newId('lot'),
      levelId,
      contorno: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }],
      lados: [
        { papel: 'frente', recuo: recuos.frente },
        { papel: 'lateral', recuo: recuos.lateralDireita },
        { papel: 'fundo', recuo: recuos.fundos },
        { papel: 'lateral', recuo: recuos.lateralEsquerda },
      ],
    }),
  });
  return { commands, premissas };
}
