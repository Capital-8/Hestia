import { circuitoDoComponente, isComponent, type CircuitoEletrico, type Component, type Id, type PapelCondutor, type Project } from '@hestia/model';
import { resolverComponente } from '../componentes/instancia.ts';
import { ligacaoNoMundo } from '../componentes/ligacoesEncaixe.ts';
import { classeDoPonto } from './classeEletrica.ts';
import { interruptoresDoComando } from './comandos.ts';
import { caminhosDoQuadro, comprimentoDaPeca } from './comprimentoCircuito.ts';
import { dimensionarProjeto } from './dimensionamento.ts';
import { tipoDoNoEletrico } from './redeEletrica.ts';

/*
 * FIAÇÃO como objeto (0.2.9): em cada trecho de eletroduto, os condutores que passam por ele (fase, neutro, terra, retorno e os
 * viajantes do paralelo), com seção, cor e circuito. Tudo é DERIVADO, e nada é gravado no arquivo: sai dos circuitos, dos comandos
 * de luz (interruptor → luminárias, paralelo com viajantes) e da rede física de eletrodutos e caixas. Quem muda o traçado, o
 * circuito ou o comando muda a fiação sozinho. Só os ajustes (sobra, ocupação máxima, cores) ficam em
 * `Project.dimensionamentoEletrico.fiacao`. Puro e determinístico; não lança e não altera o projeto. A seção vem do dimensionamento
 * do circuito (escolha manual, senão a sugestão) e os diâmetros externos do cabo são valores típicos (conferir).
 *
 * Roteamento: o condutor de um papel é a UNIÃO dos caminhos mais curtos da rede entre os pontos que ele liga (uma peça de
 * eletroduto leva um condutor de cada papel por circuito, mesmo que o ramo se divida numa caixa). Sem caminho até o QUADRO
 * não há condutor nenhum (nem retorno ou viajante), e o ponto vai para `semCaminho`.
 *  - tomadas e demais pontos: fase, neutro e terra do quadro até cada ponto.
 *  - iluminação: neutro e terra do quadro até cada luminária; fase do quadro até o primeiro interruptor do comando (ou direto até a
 *    luminária sem comando); retorno do último interruptor até as luminárias; no paralelo e no intermediário, 2 viajantes
 *    entre interruptores vizinhos.
 */

export const PADRAO_SOBRA_PCT = 10;
export const PADRAO_SOBRA_POR_CAIXA_M = 0.2;
/** Taxa de ocupação máxima do eletroduto (%) quando o projeto não define outra. Valor típico (conferir). */
export const PADRAO_OCUPACAO_MAX_PCT = 40;

/** Cor padrão (#rrggbb) e nome de cada papel. Valores típicos de mercado (conferir); o projeto troca a cor em `fiacao.cores`. */
export const COR_PADRAO_CONDUTOR: Readonly<Record<PapelCondutor, { cor: string; nome: string }>> = {
  fase: { cor: '#222222', nome: 'preto' },
  neutro: { cor: '#1c7ed6', nome: 'azul' },
  terra: { cor: '#2f9e44', nome: 'verde' },
  retorno: { cor: '#e8a400', nome: 'amarelo' },
  viajante: { cor: '#e03131', nome: 'vermelho' },
};

/** Diâmetro externo típico do condutor isolado (mm) por seção (milímetros quadrados). Valor típico de mercado (conferir). */
const DIAMETRO_CABO: readonly (readonly [number, number])[] = [[1.5, 3.0], [2.5, 3.7], [4, 4.3], [6, 5.0], [10, 6.5], [16, 7.7], [25, 9.8], [35, 11.0], [50, 11.6], [70, 14.0]];

/** Diâmetro interno típico do eletroduto (mm) por DN, quando a família não informa `De` e `e`. Valor típico (conferir). */
const DIAMETRO_INTERNO_DN: readonly (readonly [number, number])[] = [[20, 21], [25, 27.6], [32, 35], [40, 44.4], [50, 54]];

/** Diâmetro externo (mm) do condutor da seção: a linha da tabela (a maior, se passar da última). */
export function diametroDoCabo(secaoMm2: number): number {
  const linha = DIAMETRO_CABO.find(([s]) => s >= secaoMm2) ?? DIAMETRO_CABO[DIAMETRO_CABO.length - 1]!;
  return linha[1];
}

export interface CondutorDoProjeto {
  /** Estável: `<circuito>/<papel>` ou `<comando>/<papel>[n]`. */
  id: string;
  circuitoId: Id;
  comandoId?: Id;
  papel: PapelCondutor;
  /** Para os viajantes, 1 ou 2; para os demais, ausente. */
  indice?: number;
  secaoMm2: number;
  cor: string;
  corNome: string;
  /** Trechos de eletroduto, eletrocalha e peças (curva, luva) que o condutor atravessa, em ordem de id. */
  trechoIds: Id[];
  /** Caixas e quadros em que o condutor chega (sobra de cabo em cada um). */
  caixaIds: Id[];
  /** Soma do comprimento (m) das peças por onde passa. */
  comprimentoM: number;
  /** Comprimento (m) a comprar: trechos + sobra percentual + sobra por caixa. */
  comprimentoComSobraM: number;
}

export interface CondutorNoTrecho {
  id: string;
  circuitoId: Id;
  comandoId?: Id;
  papel: PapelCondutor;
  indice?: number;
  secaoMm2: number;
  cor: string;
  corNome: string;
  /** Diâmetro externo (mm) do condutor, para a ocupação. */
  diametroMm: number;
}

export interface OcupacaoDoTrecho {
  /** Área (milímetros quadrados) somada dos condutores. */
  areaCondutoresMm2: number;
  /** Área interna (milímetros quadrados) do eletroduto; `null` quando o trecho não tem diâmetro (eletrocalha). */
  areaInternaMm2: number | null;
  /** Taxa de ocupação (%); `null` sem área interna. */
  pct: number | null;
  limitePct: number;
  excede: boolean;
}

export interface FiacaoDoTrecho {
  trechoId: Id;
  condutores: CondutorNoTrecho[];
  ocupacao: OcupacaoDoTrecho;
}

export interface ConfigFiacaoResolvida {
  sobraPct: number;
  sobraPorCaixaM: number;
  ocupacaoMaxPct: number;
  cores: Record<PapelCondutor, string>;
}

export interface FiacaoDoProjeto {
  config: ConfigFiacaoResolvida;
  condutores: CondutorDoProjeto[];
  /** Por id do trecho; só entram trechos por onde passa algum condutor. */
  trechos: Record<Id, FiacaoDoTrecho>;
  /** Pontos que a rede de eletrodutos não liga ao quadro (nenhum condutor chega até eles). */
  semCaminho: { circuitoId: Id; componenteId: Id }[];
}

/** Ajustes da fiação com os padrões. */
export function configDaFiacao(p: Project): ConfigFiacaoResolvida {
  const c = p.dimensionamentoEletrico?.fiacao;
  const cores = {} as Record<PapelCondutor, string>;
  for (const papel of Object.keys(COR_PADRAO_CONDUTOR) as PapelCondutor[]) cores[papel] = c?.cores?.[papel] ?? COR_PADRAO_CONDUTOR[papel].cor;
  return {
    sobraPct: c?.sobraPct ?? PADRAO_SOBRA_PCT,
    sobraPorCaixaM: c?.sobraPorCaixaM ?? PADRAO_SOBRA_POR_CAIXA_M,
    ocupacaoMaxPct: c?.ocupacaoMaxPct ?? PADRAO_OCUPACAO_MAX_PCT,
    cores,
  };
}

const ORDEM_PAPEL: Record<PapelCondutor, number> = { fase: 0, neutro: 1, terra: 2, retorno: 3, viajante: 4 };

interface Acumulado {
  base: Omit<CondutorDoProjeto, 'trechoIds' | 'caixaIds' | 'comprimentoM' | 'comprimentoComSobraM'>;
  trechos: Set<Id>;
  caixas: Set<Id>;
}

const CACHE = new WeakMap<Project, FiacaoDoProjeto>();

function ehTrecho(p: Project, id: Id): boolean {
  const e = p.elements[id];
  if (!isComponent(e)) return false;
  const t = tipoDoNoEletrico(p, e);
  return t === 'eletroduto' || t === 'eletrocalha';
}

function ehCaixaOuQuadro(p: Project, id: Id): boolean {
  const e = p.elements[id];
  if (!isComponent(e)) return false;
  const t = tipoDoNoEletrico(p, e);
  return t === 'caixa' || t === 'quadro';
}

/** Diâmetro interno (mm) do eletroduto, pelo `De` e pela parede `e` da família; senão pelo DN. `null` para eletrocalha e peça sem bitola. */
function diametroInterno(p: Project, c: Component): number | null {
  if (tipoDoNoEletrico(p, c) === 'eletrocalha') return null;
  let env: Readonly<Record<string, unknown>> = {};
  try {
    env = resolverComponente(p, c).env;
  } catch {
    env = {};
  }
  const de = env.De;
  const e = env.e;
  if (typeof de === 'number' && typeof e === 'number' && de > 2 * e) return de - 2 * e;
  const dn = typeof env.DN === 'number' ? env.DN : typeof c.values?.DN === 'number' ? c.values.DN : null;
  if (dn === null) return null;
  return DIAMETRO_INTERNO_DN.find(([d]) => d === dn)?.[1] ?? null;
}

/**
 * Condutores do projeto e, por trecho, quais passam por ele com a taxa de ocupação. Guardado por projeto (o projeto é imutável
 * entre comandos), então várias consultas na mesma planta custam uma só derivação.
 */
export function fiacaoDoProjeto(p: Project): FiacaoDoProjeto {
  const guardada = CACHE.get(p);
  if (guardada) return guardada;
  const r = derivar(p);
  CACHE.set(p, r);
  return r;
}

function derivar(p: Project): FiacaoDoProjeto {
  const config = configDaFiacao(p);
  const vazio: FiacaoDoProjeto = { config, condutores: [], trechos: {}, semCaminho: [] };
  const circuitos = Object.values(p.circuitosEletricos ?? {}).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (circuitos.length === 0) return vazio;

  const dim = dimensionarProjeto(p);
  const acumulados = new Map<string, Acumulado>();
  const semCaminho: FiacaoDoProjeto['semCaminho'] = [];
  const caminhosPorOrigem = new Map<Id, ReturnType<typeof caminhosDoQuadro>>();
  const caminhosDe = (origem: Id): ReturnType<typeof caminhosDoQuadro> => {
    let c = caminhosPorOrigem.get(origem);
    if (!c) {
      c = caminhosDoQuadro(p, origem);
      caminhosPorOrigem.set(origem, c);
    }
    return c;
  };
  /** Nós do caminho mais curto de `origem` até `alvo` (os dois incluídos); `null` quando a rede não os liga. */
  const caminho = (origem: Id, alvo: Id): Id[] | null => {
    const { dist, anterior } = caminhosDe(origem);
    if (!dist.has(alvo)) return null;
    const nos: Id[] = [];
    for (let no: Id | undefined = alvo; no !== undefined; no = no === origem ? undefined : anterior.get(no)) nos.push(no);
    return nos;
  };

  const acumular = (
    circuito: CircuitoEletrico,
    secao: number,
    papel: PapelCondutor,
    nos: readonly Id[],
    extra: { comandoId?: Id; indice?: number } = {},
  ): void => {
    const dono = extra.comandoId ?? circuito.id;
    const id = `${dono}/${papel}${extra.indice !== undefined ? extra.indice : ''}`;
    let a = acumulados.get(id);
    if (!a) {
      a = {
        base: {
          id,
          circuitoId: circuito.id,
          ...(extra.comandoId !== undefined ? { comandoId: extra.comandoId } : {}),
          papel,
          ...(extra.indice !== undefined ? { indice: extra.indice } : {}),
          secaoMm2: secao,
          cor: config.cores[papel],
          corNome: config.cores[papel] === COR_PADRAO_CONDUTOR[papel].cor ? COR_PADRAO_CONDUTOR[papel].nome : config.cores[papel],
        },
        trechos: new Set(),
        caixas: new Set(),
      };
      acumulados.set(id, a);
    }
    for (const no of nos) {
      if (ehTrecho(p, no)) a.trechos.add(no);
      else if (ehCaixaOuQuadro(p, no)) a.caixas.add(no);
      else {
        // Ponto solto (sem caixa): o condutor chega nele e sobra ali também.
        const e = p.elements[no];
        if (isComponent(e) && (e.caixaId === undefined || !isComponent(p.elements[e.caixaId]))) {
          const k = classeDoPonto(p, e);
          if (k === 'tomada' || k === 'interruptor' || k === 'luminaria') a.caixas.add(no);
        }
      }
    }
  };

  const comandos = Object.values(p.comandosEletricos ?? {}).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  for (const circuito of circuitos) {
    const quadro = circuito.quadroId !== undefined ? p.elements[circuito.quadroId] : undefined;
    if (!isComponent(quadro)) continue;
    const secao = dim[circuito.id]?.final.secaoSugeridaMm2 ?? dim[circuito.id]?.final.secaoMinimaMm2 ?? 1.5;
    const pontos = circuito.pontos.map((pt) => p.elements[pt.componenteId]).filter(isComponent);
    const noDoQuadro = (alvo: Id): Id[] | null => {
      const c = caminho(quadro.id, alvo);
      if (c === null) {
        const ponto = pontos.find((x) => x.id === alvo);
        if (ponto) semCaminho.push({ circuitoId: circuito.id, componenteId: alvo });
      }
      return c;
    };
    const naoLigados = new Set<Id>();
    const naRede = (alvo: Id): Id[] | null => {
      const c = noDoQuadro(alvo);
      if (c === null) naoLigados.add(alvo);
      return c;
    };

    const lampadas = pontos.filter((x) => classeDoPonto(p, x) === 'luminaria');
    // Comandos que acendem luminárias deste circuito.
    const meusComandos = comandos.filter((c) => c.luminariaIds.some((l) => circuitoDoComponente(p.circuitosEletricos ?? {}, l)?.id === circuito.id));
    const comandada = new Set(meusComandos.flatMap((c) => c.luminariaIds));
    const polos = circuito.tensao >= 300 ? 3 : circuito.tensao >= 200 ? 2 : 1;
    const temNeutro = polos === 1 || circuito.neutro === true;
    const acumularFases = (nos: readonly Id[], extra: { comandoId?: Id } = {}): void => {
      if (polos === 1) {
        acumular(circuito, secao, 'fase', nos, extra);
        return;
      }
      for (let i = 1; i <= polos; i++) acumular(circuito, secao, 'fase', nos, { ...extra, indice: i });
    };

    for (const ponto of pontos) {
      const classe = classeDoPonto(p, ponto);
      if (classe === 'interruptor') continue;
      const ate = naRede(ponto.id);
      if (ate === null) continue;
      if (temNeutro) acumular(circuito, secao, 'neutro', ate);
      acumular(circuito, secao, 'terra', ate);
      // Fase direta: tudo que não é luminária comandada por interruptor.
      if (classe !== 'luminaria' || !comandada.has(ponto.id)) acumularFases(ate);
    }

    for (const cmd of meusComandos) {
      const chaves = interruptoresDoComando(cmd).filter((i) => isComponent(p.elements[i]));
      if (chaves.length === 0) continue;
      const minhas = cmd.luminariaIds.filter((l) => lampadas.some((x) => x.id === l));
      const primeira = chaves[0]!;
      const ateChave = naRede(primeira);
      if (ateChave !== null) acumularFases(ateChave);
      for (let i = 0; i + 1 < chaves.length; i++) {
        const trecho = caminho(quadro.id, chaves[i]!) === null ? null : caminho(chaves[i]!, chaves[i + 1]!);
        if (trecho === null) continue;
        acumular(circuito, secao, 'viajante', trecho, { comandoId: cmd.id, indice: 1 });
        acumular(circuito, secao, 'viajante', trecho, { comandoId: cmd.id, indice: 2 });
      }
      const ultima = chaves[chaves.length - 1]!;
      for (const l of minhas) {
        const trecho = caminho(quadro.id, ultima) === null || caminho(quadro.id, l) === null ? null : caminho(ultima, l);
        if (trecho === null) {
          if (!naoLigados.has(l)) semCaminho.push({ circuitoId: circuito.id, componenteId: l });
          continue;
        }
        acumular(circuito, secao, 'retorno', trecho, { comandoId: cmd.id });
      }
    }
  }

  // Comprimento de cada peça (uma vez) e montagem dos condutores.
  const comprimentos = new Map<Id, number>();
  const comprimentoDe = (id: Id): number => {
    let v = comprimentos.get(id);
    if (v === undefined) {
      const e = p.elements[id];
      v = isComponent(e) ? comprimentoDaPeca(p, e) : 0;
      comprimentos.set(id, v);
    }
    return v;
  };
  const condutores: CondutorDoProjeto[] = [...acumulados.values()]
    .map((a): CondutorDoProjeto => {
      const trechoIds = [...a.trechos].sort();
      const caixaIds = [...a.caixas].sort();
      const comprimentoM = trechoIds.reduce((s, id) => s + comprimentoDe(id), 0);
      const comSobra = comprimentoM * (1 + config.sobraPct / 100) + caixaIds.length * config.sobraPorCaixaM;
      return { ...a.base, trechoIds, caixaIds, comprimentoM: arred(comprimentoM), comprimentoComSobraM: arred(comSobra) };
    })
    .sort((x, y) => (x.circuitoId < y.circuitoId ? -1 : x.circuitoId > y.circuitoId ? 1 : 0) || ORDEM_PAPEL[x.papel] - ORDEM_PAPEL[y.papel] || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));

  const porTrecho = new Map<Id, CondutorNoTrecho[]>();
  for (const c of condutores) {
    const no: CondutorNoTrecho = {
      id: c.id,
      circuitoId: c.circuitoId,
      ...(c.comandoId !== undefined ? { comandoId: c.comandoId } : {}),
      papel: c.papel,
      ...(c.indice !== undefined ? { indice: c.indice } : {}),
      secaoMm2: c.secaoMm2,
      cor: c.cor,
      corNome: c.corNome,
      diametroMm: diametroDoCabo(c.secaoMm2),
    };
    for (const t of c.trechoIds) {
      const l = porTrecho.get(t) ?? [];
      l.push(no);
      porTrecho.set(t, l);
    }
  }
  const trechos: Record<Id, FiacaoDoTrecho> = {};
  for (const [trechoId, lista] of [...porTrecho].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const peca = p.elements[trechoId] as Component;
    const area = lista.reduce((s, c) => s + Math.PI * (c.diametroMm / 2) ** 2, 0);
    const di = diametroInterno(p, peca);
    const interna = di === null ? null : Math.PI * (di / 2) ** 2;
    const pct = interna === null ? null : (area / interna) * 100;
    trechos[trechoId] = {
      trechoId,
      condutores: lista,
      ocupacao: { areaCondutoresMm2: arred(area), areaInternaMm2: interna === null ? null : arred(interna), pct: pct === null ? null : arred(pct, 100), limitePct: config.ocupacaoMaxPct, excede: pct !== null && pct > config.ocupacaoMaxPct + 1e-9 },
    };
  }
  const unicos = [...new Map(semCaminho.map((s) => [`${s.circuitoId}|${s.componenteId}`, s])).values()];
  return { config, condutores, trechos, semCaminho: unicos };
}

const arred = (n: number, f = 1000): number => Math.round(n * f) / f;

/** Condutores que passam pelo trecho (vazio quando nenhum). */
export function condutoresDoTrecho(p: Project, trechoId: Id): CondutorNoTrecho[] {
  return fiacaoDoProjeto(p).trechos[trechoId]?.condutores ?? [];
}

export interface AvisoOcupacao {
  codigo: 'eletroduto_ocupacao_acima';
  elementId: Id;
  /** Taxa de ocupação (%). */
  valor: number;
  limite: number;
  condutores: number;
}

/** Eletrodutos cuja taxa de ocupação passa do limite configurável. Só avisa; nunca bloqueia o traçado. */
export function avisosDeOcupacao(p: Project): AvisoOcupacao[] {
  const f = fiacaoDoProjeto(p);
  const out: AvisoOcupacao[] = [];
  for (const t of Object.values(f.trechos)) {
    if (t.ocupacao.excede && t.ocupacao.pct !== null) {
      out.push({ codigo: 'eletroduto_ocupacao_acima', elementId: t.trechoId, valor: t.ocupacao.pct, limite: t.ocupacao.limitePct, condutores: t.condutores.length });
    }
  }
  return out;
}

export interface LinhaCabo {
  secaoMm2: number;
  cor: string;
  corNome: string;
  /** Condutores distintos (lances) nessa seção e cor. */
  condutores: number;
  comprimentoM: number;
  comprimentoComSobraM: number;
}

/** Metros de cabo por seção e cor (soma dos condutores), de um circuito ou do projeto inteiro, com a sobra configurada. */
export function cabosPorSecaoECor(p: Project, circuitoId?: Id): LinhaCabo[] {
  const m = new Map<string, LinhaCabo>();
  for (const c of fiacaoDoProjeto(p).condutores) {
    if (circuitoId !== undefined && c.circuitoId !== circuitoId) continue;
    const chave = `${c.secaoMm2}|${c.cor}`;
    const l = m.get(chave) ?? { secaoMm2: c.secaoMm2, cor: c.cor, corNome: c.corNome, condutores: 0, comprimentoM: 0, comprimentoComSobraM: 0 };
    l.condutores += 1;
    l.comprimentoM = arred(l.comprimentoM + c.comprimentoM);
    l.comprimentoComSobraM = arred(l.comprimentoComSobraM + c.comprimentoComSobraM);
    m.set(chave, l);
  }
  return [...m.values()].sort((a, b) => a.secaoMm2 - b.secaoMm2 || (a.cor < b.cor ? -1 : a.cor > b.cor ? 1 : 0));
}

/** Rótulo do papel, em português (a interface troca por chave de tradução). */
export const ROTULO_PAPEL_CONDUTOR: Readonly<Record<PapelCondutor, string>> = { fase: 'Fase', neutro: 'Neutro', terra: 'Terra', retorno: 'Retorno', viajante: 'Viajante' };

/** Pontas (m, no mundo) das duas primeiras ligações de eletroduto da peça: o eixo do trecho para o desenho. `null` sem duas pontas. */
export function eixoDoTrecho(p: Project, c: Component): [[number, number, number], [number, number, number]] | null {
  const pontas = (resolverComponente(p, c).ligacoes ?? []).filter((l) => l.dominio === 'eletroduto').map((l) => ligacaoNoMundo(l, c).posicaoMundo);
  const [a, b] = pontas;
  return a && b ? [[a[0], a[1], a[2]], [b[0], b[1], b[2]]] : null;
}
