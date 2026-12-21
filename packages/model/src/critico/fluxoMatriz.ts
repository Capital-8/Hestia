/* eslint-disable max-lines -- matriz única de fluxo: matriz de usos, análise do grafo, propostas de ligação e textos de erro formam o mesmo contrato de criação e crítica. */
/**
 * Matriz única de adjacência/acesso entre usos de ambientes.
 *
 * É usada tanto na criação (`casa.criar`, `sobrado.criar`) quanto na crítica (`circ.passagem_indevida`):
 * - `livre`: a ligação é permitida sem restrição de passagem;
 * - `terminal`: a ligação só é permitida como terminal ou ligação interna (closet↔quarto, banho de suíte↔quarto/closet,
 *   lavabo/serviço/despensa como terminal);
 * - `proibido`: a ligação não pode existir (quarto entrando por closet/banho, banho de suíte direto na circulação etc.).
 *
 * As funções deste módulo são puras e não dependem de geometria nem do motor.
 */

import type { Lang } from '../i18n.ts';
import type { UsoAmbiente } from './tipos.ts';
import { normalizarTexto } from './uso.ts';

export type UsoFluxo = UsoAmbiente | 'suite' | 'banho_suite' | 'quarto_suite';
export type NivelLigacao = 'livre' | 'terminal' | 'proibido';

export interface ContextoLigacao {
  suiteA?: boolean;
  suiteB?: boolean;
  /** A ligação envolve o banho privativo de uma suíte. */
  banhoDeSuite?: boolean;
}

export interface NoFluxo {
  id: string;
  uso: UsoFluxo | string;
  nome?: string;
  suite?: boolean;
  comum?: boolean;
  pavimentoId?: string;
}

export interface ArestaFluxo {
  a: string;
  b: string;
  via?: string;
  exterior?: boolean;
  pavimentoId?: string;
}

export interface GrafoFluxo {
  ambientes?: readonly NoFluxo[];
  nos?: readonly NoFluxo[] | Readonly<Record<string, NoFluxo>>;
  conexoes?: readonly ArestaFluxo[];
  arestas?: readonly (ArestaFluxo | readonly [string, string])[];
  ligacoes?: readonly ArestaFluxo[];
  origens?: readonly string[];
  externas?: readonly string[];
}

export interface PedidoFluxo {
  id?: string;
  chave?: string;
  nome?: string;
  uso: UsoFluxo | string;
  suite?: boolean;
  suiteDe?: string;
  pavimentoId?: string;
  pavimento?: string;
  nivel?: string;
}

export interface ProgramaFluxo {
  ambientes?: readonly PedidoFluxo[];
  comodos?: readonly PedidoFluxo[];
  nos?: readonly PedidoFluxo[];
  rooms?: readonly PedidoFluxo[];
  quartos?: number;
  suites?: number;
  banheiros?: number;
  cozinhaIntegrada?: boolean;
  lavanderia?: boolean;
  lavabo?: boolean;
  quartosTerreo?: number;
  quartosSuperior?: number;
  banheirosSuperior?: number;
}

export interface LigacaoProposta {
  a: string;
  b: string;
  nivel: NivelLigacao;
  pavimentoId?: string;
}

export type TipoViolacaoFluxo =
  | 'quartoSoPorPrivado'
  | 'banhoPassagem'
  | 'lavaboPassagem'
  | 'servicoPassagem'
  | 'servicoSoSocial'
  | 'banhoSuiteCirc'
  | 'ligacaoProibida'
  | 'ambienteSemAcesso';

export interface ViolacaoFluxo {
  tipo: TipoViolacaoFluxo;
  /** Ids dos ambientes envolvidos, com o ambiente principal primeiro. */
  ambienteIds: string[];
  nivel: 'grave' | 'importante';
  /** Intermediários que formam a passagem indevida, quando houver. */
  passagemIds?: string[];
}

const TODOS_USOS: readonly UsoAmbiente[] = [
  'sala',
  'jantar',
  'cozinha',
  'servico',
  'despensa',
  'varanda',
  'garagem',
  'circulacao',
  'escada',
  'quarto',
  'closet',
  'banho',
  'lavabo',
  'escritorio',
  'outro',
];

type RegraUso = {
  readonly livre?: readonly UsoAmbiente[];
  readonly terminal?: readonly UsoAmbiente[];
};

const REGRAS_MATRIZ: Record<UsoAmbiente, RegraUso> = {
  sala: {
    livre: ['sala', 'jantar', 'varanda', 'cozinha', 'circulacao', 'escada'],
    terminal: ['quarto', 'escritorio', 'lavabo', 'banho', 'servico', 'despensa', 'garagem'],
  },
  jantar: {
    livre: ['sala', 'jantar', 'varanda', 'cozinha', 'circulacao', 'escada'],
    terminal: ['quarto', 'escritorio', 'lavabo', 'banho', 'servico', 'despensa', 'garagem'],
  },
  cozinha: {
    livre: ['sala', 'jantar', 'varanda', 'cozinha', 'circulacao', 'escada'],
    terminal: ['servico', 'despensa', 'garagem'],
  },
  servico: {
    terminal: ['cozinha', 'despensa', 'circulacao', 'escada', 'garagem', 'varanda', 'sala', 'jantar'],
  },
  despensa: {
    terminal: ['cozinha', 'servico', 'circulacao', 'escada', 'jantar', 'sala'],
  },
  varanda: {
    livre: ['sala', 'jantar', 'varanda', 'cozinha', 'circulacao', 'escada'],
    terminal: ['quarto', 'escritorio', 'servico', 'garagem', 'lavabo', 'banho'],
  },
  garagem: {
    livre: ['circulacao', 'escada', 'garagem'],
    terminal: ['varanda', 'cozinha', 'servico', 'sala', 'jantar'],
  },
  circulacao: {
    livre: ['sala', 'jantar', 'cozinha', 'varanda', 'circulacao', 'escada', 'quarto', 'escritorio', 'garagem'],
    terminal: ['banho', 'lavabo', 'servico', 'despensa'],
  },
  escada: {
    livre: ['sala', 'jantar', 'cozinha', 'varanda', 'circulacao', 'escada', 'quarto', 'escritorio', 'garagem'],
    terminal: ['banho', 'lavabo', 'servico', 'despensa'],
  },
  quarto: {
    livre: ['circulacao', 'escada'],
    terminal: ['closet', 'banho', 'sala', 'varanda', 'escritorio'],
  },
  closet: {
    terminal: ['quarto', 'banho'],
  },
  banho: {
    terminal: ['circulacao', 'escada', 'quarto', 'closet', 'sala', 'jantar', 'varanda', 'escritorio'],
  },
  lavabo: {
    terminal: ['circulacao', 'escada', 'sala', 'jantar', 'varanda'],
  },
  escritorio: {
    livre: ['circulacao', 'escada'],
    terminal: ['sala', 'jantar', 'varanda', 'banho', 'quarto'],
  },
  outro: {
    livre: TODOS_USOS,
  },
};

const PESO_NIVEL: Record<NivelLigacao, number> = { livre: 0, terminal: 1, proibido: 2 };

function nivelDaRegra(uso: UsoAmbiente, outro: UsoAmbiente): NivelLigacao {
  if (uso === 'outro' || outro === 'outro') return 'livre';
  const regra = REGRAS_MATRIZ[uso];
  if (regra.livre?.includes(outro)) return 'livre';
  if (regra.terminal?.includes(outro)) return 'terminal';
  return 'proibido';
}

function montarMatriz(): Readonly<Record<UsoAmbiente, Readonly<Record<UsoAmbiente, NivelLigacao>>>> {
  const out = {} as Record<UsoAmbiente, Record<UsoAmbiente, NivelLigacao>>;
  for (const a of TODOS_USOS) {
    out[a] = {} as Record<UsoAmbiente, NivelLigacao>;
    for (const b of TODOS_USOS) {
      if (a === 'outro' || b === 'outro') {
        out[a]![b] = 'livre';
        continue;
      }
      const niveis = [nivelDaRegra(a, b), nivelDaRegra(b, a)];
      const pior = niveis.reduce<NivelLigacao>((acc, n) => (PESO_NIVEL[n] > PESO_NIVEL[acc] ? n : acc), 'livre');
      out[a]![b] = pior;
    }
  }
  return out;
}

/** Matriz completa (simétrica) de níveis por par de usos. */
export const MATRIZ_FLUXO: Readonly<Record<UsoAmbiente, Readonly<Record<UsoAmbiente, NivelLigacao>>>> = montarMatriz();

/** Usos que nunca podem servir de passagem entre dois ambientes. */
export const USOS_TERMINAIS: readonly UsoAmbiente[] = ['banho', 'lavabo', 'servico', 'despensa'];

/** Usos privados que não podem ser a única via de acesso a um quarto. */
export const USOS_PRIVADOS_DE_PASSAGEM: readonly UsoAmbiente[] = ['closet', 'banho'];

/** Usos que funcionam como origem pública do fluxo. */
export const USOS_ORIGEM_PUBLICA: readonly UsoAmbiente[] = ['circulacao', 'escada'];

/** Origens de reserva quando a planta não tem circulação/escada nem entrada externa identificada. */
export const USOS_ORIGEM_RESERVA: readonly UsoAmbiente[] = ['sala', 'jantar', 'cozinha', 'servico', 'despensa', 'varanda', 'garagem'];

/** Zona social que não deve ser a única via de acesso à área de serviço sem saída externa. */
export const USOS_SOCIAIS: readonly UsoAmbiente[] = ['sala', 'jantar', 'varanda'];

export function usoBase(uso: UsoFluxo | string): UsoAmbiente {
  const chave = normalizarTexto(String(uso)).trim().replace(/\s+/g, '_');
  switch (chave) {
    case 'suite':
    case 'quarto_suite':
      return 'quarto';
    case 'banho_suite':
      return 'banho';
    case 'area_de_servico':
    case 'area_servico':
    case 'lavanderia':
    case 'lavadero':
      return 'servico';
    case 'banheiro':
    case 'banheiros':
    case 'bathroom':
      return 'banho';
    case 'corredor':
    case 'hall':
    case 'circulacao_':
      return 'circulacao';
    case 'despensa':
    case 'pantry':
      return 'despensa';
    case 'escritorio':
    case 'estudio':
    case 'office':
      return 'escritorio';
    case 'quarto':
    case 'dormitorio':
    case 'bedroom':
      return 'quarto';
    default:
      return (TODOS_USOS as readonly string[]).includes(chave) ? (chave as UsoAmbiente) : 'outro';
  }
}

interface UsoNormalizado {
  readonly uso: UsoAmbiente;
  readonly suite: boolean;
}

function normalizarUso(uso: UsoFluxo | string, suitePeloContexto = false): UsoNormalizado {
  const chave = normalizarTexto(String(uso)).trim().replace(/\s+/g, '_');
  if (chave === 'suite' || chave === 'quarto_suite') return { uso: 'quarto', suite: true };
  if (chave === 'banho_suite') return { uso: 'banho', suite: true };
  const base = usoBase(chave);
  return { uso: base, suite: suitePeloContexto };
}

/** Nível da ligação entre dois usos, já considerando o contexto de suíte/banho privativo. */
export function nivelLigacao(usoA: UsoFluxo | string, usoB: UsoFluxo | string, ctx: ContextoLigacao = {}): NivelLigacao {
  const a = normalizarUso(usoA, ctx.suiteA);
  const b = normalizarUso(usoB, ctx.suiteB);
  const banhoDeSuite = ctx.banhoDeSuite === true || (a.uso === 'banho' && a.suite) || (b.uso === 'banho' && b.suite);
  if (banhoDeSuite) {
    const banho = a.uso === 'banho' ? a : b.uso === 'banho' ? b : null;
    if (banho) {
      const outro = banho === a ? b.uso : a.uso;
      if (outro !== 'quarto' && outro !== 'closet') return 'proibido';
    }
  }
  return MATRIZ_FLUXO[a.uso][b.uso];
}

/** `true` quando a ligação direta entre os dois usos é permitida (livre ou terminal). */
export function podeLigar(usoA: UsoFluxo | string, usoB: UsoFluxo | string, ctx: ContextoLigacao = {}): boolean {
  return nivelLigacao(usoA, usoB, ctx) !== 'proibido';
}

interface NoInterno {
  readonly id: string;
  readonly uso: UsoAmbiente;
  readonly nome: string;
  readonly suite: boolean;
  readonly comum: boolean;
  readonly pavimentoId?: string;
}

interface ArestaInterna {
  readonly a: string;
  readonly b: string;
}

interface GrafoInterno {
  readonly nos: NoInterno[];
  readonly porId: Map<string, NoInterno>;
  readonly vizinhos: Map<string, Set<string>>;
  readonly arestas: ArestaInterna[];
  readonly origens: Set<string>;
  readonly saidasExternas: Set<string>;
}

function comoListaNos(g: GrafoFluxo): readonly NoFluxo[] {
  if (g.ambientes) return g.ambientes;
  if (g.nos) {
    const nos = g.nos as readonly NoFluxo[] | Readonly<Record<string, NoFluxo>>;
    if (Array.isArray(nos)) return nos as readonly NoFluxo[];
    return Object.entries(nos as Readonly<Record<string, NoFluxo>>).map(([id, n]) => ({ ...n, id: n.id ?? id }));
  }
  return [];
}

function comoListaArestas(g: GrafoFluxo): ArestaFluxo[] {
  const out: ArestaFluxo[] = [];
  type ArestaFlex = Partial<ArestaFluxo> & {
    de?: string;
    para?: string;
    from?: string;
    to?: string;
    ambienteDe?: string | null;
    ambientePara?: string | null;
  };
  const normalizar = (item: ArestaFlex | readonly [string, string]): ArestaFluxo | null => {
    if (Array.isArray(item)) {
      const par = item as readonly [string, string];
      return { a: par[0], b: par[1] };
    }
    const r = item as ArestaFlex;
    const a = r.a ?? r.de ?? r.from ?? r.ambienteDe ?? undefined;
    const b = r.b ?? r.para ?? r.to ?? r.ambientePara ?? undefined;
    if (!a || !b) return null;
    return {
      a,
      b,
      ...(r.via !== undefined ? { via: r.via } : {}),
      ...(r.exterior !== undefined ? { exterior: r.exterior } : {}),
      ...(r.pavimentoId !== undefined ? { pavimentoId: r.pavimentoId } : {}),
    };
  };
  for (const c of g.conexoes ?? []) {
    const n = normalizar(c as ArestaFlex);
    if (n) out.push(n);
  }
  for (const c of g.arestas ?? []) {
    const n = normalizar(c as ArestaFlex | readonly [string, string]);
    if (n) out.push(n);
  }
  for (const c of g.ligacoes ?? []) {
    const n = normalizar(c as ArestaFlex);
    if (n) out.push(n);
  }
  return out;
}

function normalizarGrafoFluxo(g: GrafoFluxo): GrafoInterno {
  const nos: NoInterno[] = comoListaNos(g).map((n) => {
    const norm = normalizarUso(n.uso, n.suite === true);
    return {
      id: n.id,
      uso: norm.uso,
      nome: n.nome ?? n.id,
      suite: n.suite === true || norm.suite,
      comum: n.comum === true,
      ...(n.pavimentoId !== undefined ? { pavimentoId: n.pavimentoId } : {}),
    };
  });
  const porId = new Map<string, NoInterno>(nos.map((n) => [n.id, n] as const));
  const vizinhos = new Map<string, Set<string>>(nos.map((n) => [n.id, new Set<string>()] as const));
  const arestas: ArestaInterna[] = [];
  const saidasExternas = new Set<string>(g.externas ?? []);
  const vistos = new Set<string>();
  const ligar = (a: string, b: string): void => {
    if (a === b || !porId.has(a) || !porId.has(b)) return;
    const chave = a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
    if (vistos.has(chave)) return;
    vistos.add(chave);
    vizinhos.get(a)!.add(b);
    vizinhos.get(b)!.add(a);
    arestas.push({ a, b });
  };
  for (const e of comoListaArestas(g)) {
    const externo = e.exterior === true || e.a === 'exterior' || e.b === 'exterior';
    const ambiente = e.a === 'exterior' ? e.b : e.b === 'exterior' ? e.a : null;
    if (externo) {
      if (ambiente && ambiente !== 'exterior' && porId.has(ambiente)) saidasExternas.add(ambiente);
      continue;
    }
    if (e.a !== 'exterior' && e.b !== 'exterior') ligar(e.a, e.b);
  }
  const origens = new Set<string>();
  for (const id of g.origens ?? []) if (porId.has(id)) origens.add(id);
  const banhoComum = normalizarUso('banho').uso;
  for (const id of saidasExternas) {
    const a = porId.get(id);
    if (!a) continue;
    if (![normalizarUso('closet').uso, banhoComum, normalizarUso('lavabo').uso].includes(a.uso)) origens.add(a.id);
  }
  for (const a of nos) if (a.comum || USOS_ORIGEM_PUBLICA.includes(a.uso)) origens.add(a.id);
  if (origens.size === 0) {
    for (const a of nos) if (USOS_ORIGEM_RESERVA.includes(a.uso)) origens.add(a.id);
  }
  if (origens.size === 0) {
    for (const a of nos) if (!USOS_PRIVADOS_DE_PASSAGEM.includes(a.uso) && a.uso !== 'lavabo') origens.add(a.id);
  }
  return { nos, porId, vizinhos, arestas, origens, saidasExternas };
}

function alcancaveis(g: GrafoInterno, bloqueados: ReadonlySet<string> = new Set(), partida?: string): Set<string> {
  const vistos = new Set<string>();
  const fila: string[] = [];
  const iniciais = partida ? [partida] : [...g.origens];
  for (const id of iniciais) {
    if (bloqueados.has(id) || !g.porId.has(id)) continue;
    vistos.add(id);
    fila.push(id);
  }
  while (fila.length > 0) {
    const u = fila.shift()!;
    for (const v of g.vizinhos.get(u) ?? []) {
      if (vistos.has(v) || bloqueados.has(v)) continue;
      vistos.add(v);
      fila.push(v);
    }
  }
  return vistos;
}

function caminhoDeOrigem(g: GrafoInterno, alvo: string): string[] {
  const pai = new Map<string, string | null>();
  const fila: string[] = [];
  for (const id of g.origens) {
    if (!g.porId.has(id)) continue;
    pai.set(id, null);
    fila.push(id);
  }
  while (fila.length > 0) {
    const u = fila.shift()!;
    if (u === alvo) break;
    for (const v of g.vizinhos.get(u) ?? []) {
      if (pai.has(v)) continue;
      pai.set(v, u);
      fila.push(v);
    }
  }
  if (!pai.has(alvo)) return [];
  const cam: string[] = [];
  let u: string | null = alvo;
  while (u !== null) {
    cam.unshift(u);
    u = pai.get(u) ?? null;
  }
  return cam;
}

function banhoEhDeSuite(g: GrafoInterno, b: NoInterno): boolean {
  if (/suite|master|privativ/.test(normalizarTexto(b.nome))) return true;
  if (b.suite) return true;
  for (const n of g.vizinhos.get(b.id) ?? []) {
    const v = g.porId.get(n);
    if (!v) continue;
    if (v.uso === 'quarto') return true;
    if (v.uso === 'closet') {
      for (const m of g.vizinhos.get(v.id) ?? []) if (g.porId.get(m)?.uso === 'quarto') return true;
    }
  }
  return false;
}

/** Analisa o grafo de ambientes e retorna todas as violações da matriz de fluxo. */
export function analisarFluxo(grafo: GrafoFluxo, opcoes: { exigirAlcance?: boolean } = {}): ViolacaoFluxo[] {
  const g = normalizarGrafoFluxo(grafo);
  if (g.nos.length === 0) return [];
  const alcancaveisDeOrigens = alcancaveis(g);
  const bloqueioPrivados = new Set(g.nos.filter((a) => USOS_PRIVADOS_DE_PASSAGEM.includes(a.uso)).map((a) => a.id));
  const semPrivados = alcancaveis(g, bloqueioPrivados);
  const out: ViolacaoFluxo[] = [];

  // 1. Quarto alcançado só passando por closet ou banho (grave).
  for (const q of g.nos.filter((a) => a.uso === 'quarto')) {
    if (!alcancaveisDeOrigens.has(q.id) || semPrivados.has(q.id)) continue;
    const cam = caminhoDeOrigem(g, q.id);
    const intermediarios = cam
      .slice(0, -1)
      .map((id) => g.porId.get(id))
      .filter((a): a is NoInterno => !!a && a.uso !== 'quarto' && USOS_PRIVADOS_DE_PASSAGEM.includes(a.uso));
    const passagem =
      intermediarios.length > 0
        ? intermediarios
        : [...(g.vizinhos.get(q.id) ?? [])]
            .map((id) => g.porId.get(id))
            .filter((a): a is NoInterno => !!a && USOS_PRIVADOS_DE_PASSAGEM.includes(a.uso));
    if (passagem.length === 0) continue;
    out.push({ tipo: 'quartoSoPorPrivado', nivel: 'grave', ambienteIds: [q.id, ...passagem.map((a) => a.id)], passagemIds: passagem.map((a) => a.id) });
  }

  // 2. Banho como passagem para outro ambiente; o banho terminal da suíte não é passagem.
  for (const b of g.nos.filter((a) => a.uso === 'banho')) {
    if (!alcancaveisDeOrigens.has(b.id)) continue;
    const semB = alcancaveis(g, new Set([b.id]));
    const dependentes = g.nos.filter((a) => a.id !== b.id && alcancaveisDeOrigens.has(a.id) && !semB.has(a.id));
    if (dependentes.length === 0) continue;
    out.push({ tipo: 'banhoPassagem', nivel: 'importante', ambienteIds: [b.id, ...dependentes.map((a) => a.id)] });
  }

  // 3. Lavabo como passagem.
  for (const l of g.nos.filter((a) => a.uso === 'lavabo')) {
    if (!alcancaveisDeOrigens.has(l.id)) continue;
    const semL = alcancaveis(g, new Set([l.id]));
    const dependentes = g.nos.filter((a) => a.id !== l.id && alcancaveisDeOrigens.has(a.id) && !semL.has(a.id));
    if (dependentes.length === 0) continue;
    out.push({ tipo: 'lavaboPassagem', nivel: 'importante', ambienteIds: [l.id, ...dependentes.map((a) => a.id)] });
  }

  // 4. Área de serviço como passagem ou alcançada só atravessando a zona social sem saída externa.
  for (const s of g.nos.filter((a) => a.uso === 'servico')) {
    if (!alcancaveisDeOrigens.has(s.id)) continue;
    const semS = alcancaveis(g, new Set([s.id]));
    const dependentes = g.nos.filter((a) => a.id !== s.id && alcancaveisDeOrigens.has(a.id) && !semS.has(a.id));
    if (dependentes.length > 0) {
      out.push({ tipo: 'servicoPassagem', nivel: 'importante', ambienteIds: [s.id, ...dependentes.map((a) => a.id)] });
      continue;
    }
    if (g.saidasExternas.has(s.id)) continue;
    const semSociais = new Set(g.nos.filter((a) => USOS_SOCIAIS.includes(a.uso)).map((a) => a.id));
    const vistos = alcancaveis(g, semSociais, s.id);
    const chegouForaDoServico = [...vistos].some((id) => {
      const a = g.porId.get(id);
      return !!a && a.id !== s.id && a.uso !== 'servico' && a.uso !== 'despensa';
    });
    const sociaisVizinhos = [...(g.vizinhos.get(s.id) ?? [])]
      .map((id) => g.porId.get(id))
      .filter((a): a is NoInterno => !!a && USOS_SOCIAIS.includes(a.uso));
    if (chegouForaDoServico || sociaisVizinhos.length === 0) continue;
    out.push({ tipo: 'servicoSoSocial', nivel: 'importante', ambienteIds: [s.id, ...sociaisVizinhos.map((a) => a.id)] });
  }

  // 5. Banho de suíte acessível diretamente pela circulação/escada.
  for (const b of g.nos.filter((a) => a.uso === 'banho')) {
    if (!banhoEhDeSuite(g, b)) continue;
    const dir = [...(g.vizinhos.get(b.id) ?? [])]
      .map((id) => g.porId.get(id))
      .filter((a): a is NoInterno => !!a && USOS_ORIGEM_PUBLICA.includes(a.uso));
    if (dir.length === 0) continue;
    out.push({ tipo: 'banhoSuiteCirc', nivel: 'importante', ambienteIds: [b.id, ...dir.map((a) => a.id)] });
  }

  // 6. Pares proibidos que não estejam já cobertos por uma violação de passagem/acesso.
  const cobertos = new Set(out.flatMap((v) => v.ambienteIds));
  for (const e of g.arestas) {
    if (cobertos.has(e.a) || cobertos.has(e.b)) continue;
    const a = g.porId.get(e.a);
    const b = g.porId.get(e.b);
    if (!a || !b) continue;
    const banhoDeSuite = (a.uso === 'banho' && banhoEhDeSuite(g, a)) || (b.uso === 'banho' && banhoEhDeSuite(g, b));
    const nivel = nivelLigacao(a.uso, b.uso, { banhoDeSuite });
    if (nivel === 'proibido') out.push({ tipo: 'ligacaoProibida', nivel: 'importante', ambienteIds: [a.id, b.id] });
  }

  // 7. Opcional: ambientes sem qualquer caminho a partir das origens públicas.
  if (opcoes.exigirAlcance) {
    const cobertosAlcance = new Set(out.flatMap((v) => v.ambienteIds));
    for (const n of g.nos) {
      if (alcancaveisDeOrigens.has(n.id) || cobertosAlcance.has(n.id)) continue;
      out.push({ tipo: 'ambienteSemAcesso', nivel: 'grave', ambienteIds: [n.id] });
    }
  }

  return out;
}

/** `true` quando o grafo de usos e ligações respecta integralmente a matriz de fluxo e todos os ambientes têm acesso. */
export function caminhoValido(grafo: GrafoFluxo): boolean {
  return analisarFluxo(grafo, { exigirAlcance: true }).length === 0;
}

function listaPrograma(programa: ProgramaFluxo | readonly PedidoFluxo[]): readonly PedidoFluxo[] {
  if (Array.isArray(programa)) return programa as readonly PedidoFluxo[];
  const p = programa as ProgramaFluxo;
  for (const lista of [p.ambientes, p.comodos, p.nos, p.rooms]) if (lista) return lista;
  // Programa resumido por contagens (útil para chamadas externas e testes).
  const out: PedidoFluxo[] = [];
  const add = (id: string, uso: UsoFluxo | string, extra: Partial<PedidoFluxo> = {}): void => {
    out.push({ ...extra, id, uso });
  };
  const quartosT = p.quartosTerreo ?? 0;
  const ehSobrado = p.quartosSuperior !== undefined || p.quartosTerreo !== undefined;
  const quartosS = ehSobrado ? (p.quartosSuperior ?? 0) : (p.quartos ?? 0);
  const suites = p.suites ?? 0;
  const banheiros = p.banheirosSuperior ?? p.banheiros ?? Math.max(1, suites);
  const cozinhaIntegrada = p.cozinhaIntegrada === true;
  const lavanderia = p.lavanderia === true;
  if (ehSobrado) {
    add('sala', 'sala', { nome: 'Sala', pavimentoId: 'terreo' });
    if (!cozinhaIntegrada) add('cozinha', 'cozinha', { nome: 'Cozinha', pavimentoId: 'terreo' });
    if (p.lavabo !== false) add('lavabo', 'lavabo', { nome: 'Lavabo', pavimentoId: 'terreo' });
    if (lavanderia) add('servico', 'servico', { nome: 'Área de Serviço', pavimentoId: 'terreo' });
    if (quartosT > 0) add('ter_q1', 'quarto', { nome: 'Quarto Térreo', pavimentoId: 'terreo' });
    add('circulacao_sup', 'circulacao', { nome: 'Circulação', pavimentoId: 'superior' });
    for (let i = 1; i <= quartosS; i++) add(`sup_q${i}`, i <= suites ? 'suite' : 'quarto', { nome: i <= suites ? `Suíte ${i}` : `Quarto ${i}`, pavimentoId: 'superior' });
    for (let i = 1; i <= Math.min(suites, banheiros); i++) add(`sup_banho_${i}`, 'banho', { nome: `Banheiro Suíte ${i}`, suite: true, suiteDe: `sup_q${i}`, pavimentoId: 'superior' });
    for (let i = suites + 1; i <= banheiros; i++) add(`sup_banho_${i}`, 'banho', { nome: `Banheiro ${i}`, pavimentoId: 'superior' });
    return out;
  }
  add('sala', cozinhaIntegrada ? 'cozinha' : 'sala', { nome: cozinhaIntegrada ? 'Sala e Cozinha' : 'Sala', pavimentoId: 'terreo' });
  if (!cozinhaIntegrada) add('cozinha', 'cozinha', { nome: 'Cozinha', pavimentoId: 'terreo' });
  add('circulacao', 'circulacao', { nome: 'Circulação', pavimentoId: 'terreo' });
  if (banheiros > 0) add('lavabo', 'lavabo', { nome: 'Lavabo', pavimentoId: 'terreo' });
  if (lavanderia) add('servico', 'servico', { nome: 'Área de Serviço', pavimentoId: 'terreo' });
  for (let i = 1; i <= quartosS; i++) add(`quarto_${i}`, i <= suites ? 'suite' : 'quarto', { nome: i <= suites ? `Suíte ${i}` : `Quarto ${i}`, pavimentoId: 'terreo' });
  for (let i = 1; i <= Math.min(suites, banheiros); i++) add(`banho_suite_${i}`, 'banho', { nome: `Banheiro Suíte ${i}`, suite: true, suiteDe: `quarto_${i}`, pavimentoId: 'terreo' });
  for (let i = suites + 1; i <= banheiros; i++) add(`banho_${i}`, 'banho', { nome: `Banheiro ${i}`, pavimentoId: 'terreo' });
  return out;
}

interface NoProposta {
  readonly id: string;
  readonly uso: UsoAmbiente;
  readonly nome: string;
  readonly suite: boolean;
  readonly suiteDe?: string;
  readonly pavimentoId: string;
}

function nosDaProposta(programa: ProgramaFluxo | readonly PedidoFluxo[]): NoProposta[] {
  return listaPrograma(programa).map((item, i) => {
    const norm = normalizarUso(item.uso, item.suite === true);
    const id = item.id ?? item.chave ?? item.nome ?? `n${i + 1}`;
    const nome = item.nome ?? id;
    const textoNome = normalizarTexto(`${id} ${nome}`);
    const suitePeloNome = /suite|master|privativ/.test(textoNome);
    const pavimentoId = item.pavimentoId ?? item.pavimento ?? item.nivel ?? '';
    const suiteDe = item.suiteDe ?? ((item as PedidoFluxo & { suiteAlvo?: string }).suiteAlvo);
    return {
      id,
      uso: norm.uso,
      nome,
      suite: norm.suite || item.suite === true || ((norm.uso === 'quarto' || norm.uso === 'banho') && suitePeloNome),
      ...(suiteDe ? { suiteDe } : {}),
      pavimentoId,
    };
  });
}

/**
 * Propõe ligações (portas/passagens) para um programa de ambientes respeitando a matriz:
 * cada quarto liga diretamente à circulação/hall; closet e banho de suíte ficam na suíte;
 * lavabo, serviço e despensa ficam como terminais.
 */
export function proporLigacoes(programa: ProgramaFluxo | readonly PedidoFluxo[]): LigacaoProposta[] {
  const nos = nosDaProposta(programa);
  const out: LigacaoProposta[] = [];
  const chaves = new Set<string>();
  const add = (a: NoProposta, b: NoProposta, nivel?: NivelLigacao): boolean => {
    if (a.id === b.id) return false;
    const chave = a.id < b.id ? `${a.id}\u0000${b.id}` : `${b.id}\u0000${a.id}`;
    if (chaves.has(chave)) return true;
    const banhoDeSuite = (a.uso === 'banho' && a.suite) || (b.uso === 'banho' && b.suite);
    const n = nivel ?? nivelLigacao(a.uso, b.uso, { banhoDeSuite });
    if (n === 'proibido') return false;
    chaves.add(chave);
    out.push({ a: a.id, b: b.id, nivel: n, ...(a.pavimentoId ? { pavimentoId: a.pavimentoId } : {}) });
    return true;
  };
  const porPavimento = new Map<string, NoProposta[]>();
  for (const n of nos) {
    const lista = porPavimento.get(n.pavimentoId) ?? [];
    lista.push(n);
    porPavimento.set(n.pavimentoId, lista);
  }

  for (const grupo of porPavimento.values()) {
    const id = new Map(grupo.map((n) => [n.id, n] as const));
    const ligados = new Set<string>();
    const hubs = grupo.filter((n) => USOS_ORIGEM_PUBLICA.includes(n.uso));
    if (hubs.length === 0) {
      const reserva = grupo.find((n) => n.uso === 'sala' || n.uso === 'varanda' || n.uso === 'garagem');
      if (reserva) hubs.push(reserva);
      else {
        const primeiro = grupo.find((n) => !USOS_PRIVADOS_DE_PASSAGEM.includes(n.uso) && n.uso !== 'lavabo' && n.uso !== 'servico');
        if (primeiro) hubs.push(primeiro);
      }
    }
    for (let i = 0; i < hubs.length; i++) {
      ligados.add(hubs[i]!.id);
      if (i > 0) add(hubs[i - 1]!, hubs[i]!);
    }
    const conectado = (): NoProposta[] => grupo.filter((n) => ligados.has(n.id));
    const ligarAoHub = (n: NoProposta, preferencias: readonly UsoAmbiente[] = []): boolean => {
      const cands = conectado()
        .filter((c) => c.id !== n.id)
        .map((c) => {
          const banhoDeSuite = (n.uso === 'banho' && n.suite) || (c.uso === 'banho' && c.suite);
          const nivel = nivelLigacao(n.uso, c.uso, { banhoDeSuite });
          if (nivel === 'proibido') return null;
          const pref = preferencias.indexOf(c.uso);
          const score =
            pref >= 0
              ? pref * 2 + (nivel === 'livre' ? 0 : 0.5)
              : 100 + (nivel === 'livre' ? 0 : 10) + (USOS_ORIGEM_PUBLICA.includes(c.uso) ? -1 : 0);
          return { c, nivel, score };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((x, y) => x.score - y.score || x.c.id.localeCompare(y.c.id));
      const melhor = cands[0];
      if (!melhor) return false;
      if (!add(n, melhor.c, melhor.nivel)) return false;
      ligados.add(n.id);
      return true;
    };

    // 1. Áreas públicas/sociais primeiro, para formarem a espinha de acesso.
    const publicos = grupo.filter(
      (n) =>
        !ligados.has(n.id) &&
        !['quarto', 'closet', 'banho', 'lavabo', 'servico', 'despensa'].includes(n.uso),
    );
    for (const n of publicos) if (!ligarAoHub(n)) ligarAoHub(n);

    // 2. Quartos sempre com acesso direto à circulação/hall (ou, sem ela, à origem pública mais próxima).
    const quartos = grupo.filter((n) => n.uso === 'quarto');
    for (const q of quartos) {
      if (ligados.has(q.id)) continue;
      if (!ligarAoHub(q)) ligarAoHub(q, ['sala', 'varanda', 'escritorio']);
    }

    // 3. Closets e banhos de suíte só pela suíte; demais banhos são terminais na circulação.
    const numeroDe = (n: NoProposta): string | undefined => normalizarTexto(`${n.id} ${n.nome}`).match(/(\d+)/)?.[1];
    const suiteQuartos = quartos.filter((q) => q.suite);
    const quartoDaSuite = (n: NoProposta, usados: Set<string>): NoProposta | undefined => {
      if (n.suiteDe) {
        const direto = id.get(n.suiteDe);
        if (direto && direto.uso === 'quarto') return direto;
      }
      const num = numeroDe(n);
      if (num) {
        const porNumero = suiteQuartos.find((q) => numeroDe(q) === num) ?? quartos.find((q) => numeroDe(q) === num);
        if (porNumero) return porNumero;
      }
      return suiteQuartos.find((q) => !usados.has(q.id)) ?? suiteQuartos[0] ?? quartos[0];
    };
    const closetUsados = new Set<string>();
    const closets = grupo.filter((n) => n.uso === 'closet');
    for (const c of closets) {
      if (ligados.has(c.id)) continue;
      const alvo = quartoDaSuite(c, closetUsados);
      if (alvo && add(c, alvo)) {
        ligados.add(c.id);
        closetUsados.add(alvo.id);
      }
    }
    const banhoUsados = new Set<string>();
    const banhos = grupo.filter((n) => n.uso === 'banho');
    for (const b of banhos) {
      if (ligados.has(b.id)) continue;
      if (b.suite || b.suiteDe) {
        const alvo = quartoDaSuite(b, banhoUsados);
        if (alvo && add(b, alvo)) {
          ligados.add(b.id);
          banhoUsados.add(alvo.id);
        } else if (ligarAoHub(b, ['closet'])) continue;
      }
      if (!ligados.has(b.id)) ligarAoHub(b, ['circulacao', 'escada']);
    }

    // 4. Terminais: lavabo, serviço e despensa.
    for (const n of grupo.filter((a) => a.uso === 'lavabo')) if (!ligados.has(n.id)) ligarAoHub(n, ['circulacao', 'escada', 'sala', 'jantar', 'varanda']);
    for (const n of grupo.filter((a) => a.uso === 'servico')) {
      if (!ligados.has(n.id)) ligarAoHub(n, ['cozinha', 'circulacao', 'escada', 'despensa']);
    }
    for (const n of grupo.filter((a) => a.uso === 'despensa')) {
      if (!ligados.has(n.id)) ligarAoHub(n, ['cozinha', 'servico', 'circulacao', 'escada']);
    }

    // 5. Qualquer ambiente ainda solto tenta a ligação permitida mais próxima.
    for (const n of grupo) if (!ligados.has(n.id)) ligarAoHub(n);
  }
  return out;
}

const TEXTOS_ERRO_FLUXO: Record<Lang, { conflito: (conflito: string, alternativa: string) => string; porTipo: Record<TipoViolacaoFluxo, (a: string, b: string) => string>; semAlternativa: string }> = {
  pt: {
    conflito: (c, a) => `O programa pedido não pode ser atendido sem violar a matriz de acesso: ${c}. Alternativa mais próxima: ${a}.`,
    semAlternativa: 'revisar a distribuição dos ambientes e incluir uma circulação que sirva os quartos',
    porTipo: {
      quartoSoPorPrivado: (a, b) => `${a} só é acessível passando por ${b}`,
      banhoPassagem: (a, b) => `${a} é usado como passagem para ${b}`,
      lavaboPassagem: (a, b) => `${a} é usado como passagem para ${b}`,
      servicoPassagem: (a, b) => `${a} é usado como passagem para ${b}`,
      servicoSoSocial: (a, b) => `${a} só é alcançado atravessando a zona social (${b}) e não tem saída externa`,
      banhoSuiteCirc: (a, b) => `${a} (banho de suíte) abre diretamente para ${b}`,
      ligacaoProibida: (a, b) => `${a} e ${b} não podem ter ligação direta`,
      ambienteSemAcesso: (a) => `${a} não tem caminho de acesso a partir da circulação`,
    },
  },
  en: {
    conflito: (c, a) => `The requested program cannot be met without violating the access matrix: ${c}. Closest alternative: ${a}.`,
    semAlternativa: 'review the room layout and include a circulation that serves the bedrooms',
    porTipo: {
      quartoSoPorPrivado: (a, b) => `${a} can only be reached through ${b}`,
      banhoPassagem: (a, b) => `${a} is used as a passage to ${b}`,
      lavaboPassagem: (a, b) => `${a} is used as a passage to ${b}`,
      servicoPassagem: (a, b) => `${a} is used as a passage to ${b}`,
      servicoSoSocial: (a, b) => `${a} can only be reached through the social area (${b}) and has no outside exit`,
      banhoSuiteCirc: (a, b) => `${a} (suite bathroom) opens directly onto ${b}`,
      ligacaoProibida: (a, b) => `${a} and ${b} cannot be directly connected`,
      ambienteSemAcesso: (a) => `${a} has no access path from the circulation`,
    },
  },
  es: {
    conflito: (c, a) => `El programa solicitado no se puede cumplir sin violar la matriz de acceso: ${c}. Alternativa más cercana: ${a}.`,
    semAlternativa: 'revisar la distribución de los ambientes e incluir una circulación que sirva a los dormitorios',
    porTipo: {
      quartoSoPorPrivado: (a, b) => `${a} solo es accesible pasando por ${b}`,
      banhoPassagem: (a, b) => `${a} se usa como pasaje hacia ${b}`,
      lavaboPassagem: (a, b) => `${a} se usa como pasaje hacia ${b}`,
      servicoPassagem: (a, b) => `${a} se usa como pasaje hacia ${b}`,
      servicoSoSocial: (a, b) => `${a} solo se alcanza atravesando la zona social (${b}) y no tiene salida exterior`,
      banhoSuiteCirc: (a, b) => `${a} (baño de suite) abre directamente hacia ${b}`,
      ligacaoProibida: (a, b) => `${a} y ${b} no pueden tener conexión directa`,
      ambienteSemAcesso: (a) => `${a} no tiene camino de acceso desde la circulación`,
    },
  },
  de: {
    conflito: (c, a) => `Das angeforderte Programm kann nicht erfüllt werden, ohne die Erschließungsmatrix zu verletzen: ${c}. Nächstliegende Alternative: ${a}.`,
    semAlternativa: 'die Raumverteilung prüfen und eine Erschließung vorsehen, die die Schlafräume bedient',
    porTipo: {
      quartoSoPorPrivado: (a, b) => `${a} ist nur über ${b} erreichbar`,
      banhoPassagem: (a, b) => `${a} dient als Durchgang zu ${b}`,
      lavaboPassagem: (a, b) => `${a} dient als Durchgang zu ${b}`,
      servicoPassagem: (a, b) => `${a} dient als Durchgang zu ${b}`,
      servicoSoSocial: (a, b) => `${a} ist nur über den Wohnbereich (${b}) erreichbar und hat keinen Ausgang nach außen`,
      banhoSuiteCirc: (a, b) => `${a} (Suitebad) öffnet direkt zur ${b}`,
      ligacaoProibida: (a, b) => `${a} und ${b} dürfen nicht direkt verbunden sein`,
      ambienteSemAcesso: (a) => `${a} hat keinen Zugang von der Erschließung`,
    },
  },
  fr: {
    conflito: (c, a) => `Le programme demandé ne peut être réalisé sans enfreindre la matrice d’accès : ${c}. Alternative la plus proche : ${a}.`,
    semAlternativa: 'revoir la distribution des pièces et prévoir une circulation desservant les chambres',
    porTipo: {
      quartoSoPorPrivado: (a, b) => `${a} n’est accessible qu’en passant par ${b}`,
      banhoPassagem: (a, b) => `${a} sert de passage vers ${b}`,
      lavaboPassagem: (a, b) => `${a} sert de passage vers ${b}`,
      servicoPassagem: (a, b) => `${a} sert de passage vers ${b}`,
      servicoSoSocial: (a, b) => `${a} n’est accessible qu’en traversant la zone sociale (${b}) et n’a pas de sortie extérieure`,
      banhoSuiteCirc: (a, b) => `${a} (salle de bain de suite) ouvre directement sur ${b}`,
      ligacaoProibida: (a, b) => `${a} et ${b} ne peuvent pas être reliés directement`,
      ambienteSemAcesso: (a) => `${a} n’a pas de chemin d’accès depuis la circulation`,
    },
  },
  it: {
    conflito: (c, a) => `Il programma richiesto non può essere realizzato senza violare la matrice di accesso: ${c}. Alternativa più vicina: ${a}.`,
    semAlternativa: 'rivedere la distribuzione degli ambienti e prevedere una circolazione che serva le camere',
    porTipo: {
      quartoSoPorPrivado: (a, b) => `${a} è raggiungibile solo passando per ${b}`,
      banhoPassagem: (a, b) => `${a} è usato come passaggio verso ${b}`,
      lavaboPassagem: (a, b) => `${a} è usato come passaggio verso ${b}`,
      servicoPassagem: (a, b) => `${a} è usato come passaggio verso ${b}`,
      servicoSoSocial: (a, b) => `${a} è raggiungibile solo attraversando la zona sociale (${b}) e non ha uscita esterna`,
      banhoSuiteCirc: (a, b) => `${a} (bagno della suite) apre direttamente su ${b}`,
      ligacaoProibida: (a, b) => `${a} e ${b} non possono essere collegati direttamente`,
      ambienteSemAcesso: (a) => `${a} non ha un percorso di accesso dalla circolazione`,
    },
  },
  pl: {
    conflito: (c, a) => `Zadanego programu nie można zrealizować bez naruszenia macierzy dostępu: ${c}. Najbliższa alternatywa: ${a}.`,
    semAlternativa: 'przejrzeć układ pomieszczeń i uwzględnić komunikację obsługującą sypialnie',
    porTipo: {
      quartoSoPorPrivado: (a, b) => `${a} jest dostępny tylko przez ${b}`,
      banhoPassagem: (a, b) => `${a} służy jako przejście do ${b}`,
      lavaboPassagem: (a, b) => `${a} służy jako przejście do ${b}`,
      servicoPassagem: (a, b) => `${a} służy jako przejście do ${b}`,
      servicoSoSocial: (a, b) => `${a} jest dostępny tylko przez strefę dzienną (${b}) i nie ma wyjścia na zewnątrz`,
      banhoSuiteCirc: (a, b) => `${a} (łazienka w sypialni) otwiera się bezpośrednio na ${b}`,
      ligacaoProibida: (a, b) => `${a} i ${b} nie mogą być bezpośrednio połączone`,
      ambienteSemAcesso: (a) => `${a} nie ma drogi dostępu z komunikacji`,
    },
  },
};

/** Descrição localizada de uma violação, usando os nomes fornecidos (ou os ids como fallback). */
export function descreverViolacaoFluxo(
  lang: Lang | undefined,
  violacao: ViolacaoFluxo,
  nomes: ReadonlyMap<string, string> | ((id: string) => string) = new Map(),
): string {
  const idioma: Lang = lang ?? 'pt';
  const nome = (id: string): string => (typeof nomes === 'function' ? nomes(id) : nomes.get(id)) ?? id;
  const [primeiro, ...resto] = violacao.ambienteIds;
  const a = primeiro ? nome(primeiro) : '';
  const b = resto.map((id) => nome(id)).join(', ');
  return TEXTOS_ERRO_FLUXO[idioma].porTipo[violacao.tipo](a, b);
}

/** Mensagem de erro localizada para programa impossível de atender sem violar a matriz. */
export function mensagemProgramaImpossivel(lang: Lang | undefined, conflito: string, alternativa?: string): string {
  const idioma: Lang = lang ?? 'pt';
  const alt = alternativa && alternativa.trim().length > 0 ? alternativa : TEXTOS_ERRO_FLUXO[idioma].semAlternativa;
  return TEXTOS_ERRO_FLUXO[idioma].conflito(conflito, alt);
}
