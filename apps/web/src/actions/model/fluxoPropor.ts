/**
 * Ação `fluxo.propor`: leitura pura do programa de necessidades (mesmos campos de `casa.criar` e `sobrado.criar`)
 * que devolve o grafo de ambientes e ligações, os setores (social, íntimo e serviço), a origem da entrada e a
 * conferência contra a matriz de fluxo (`fluxoMatriz.ts`). Quando há conflito, devolve também uma proposta
 * alternativa de ligações. Não emite comandos nem altera o projeto.
 */

import { ActionError, type ActionDef, type ActionResult, type JsonValue, type ParamSchema } from '@hestia/action-api';
import {
  USOS_TERMINAIS,
  analisarFluxo,
  descreverViolacaoFluxo,
  nivelLigacao,
  proporLigacoes,
  usoBase,
  type Lang,
  type NivelLigacao,
  type PedidoFluxo,
  type TipoViolacaoFluxo,
  type UsoAmbiente,
} from '@hestia/model';
import {
  PONTO_SCHEMA,
  booleano,
  lerProjeto,
  numeroOpcional,
  objeto,
  texto,
  textoOpcional,
  type JsonObject,
} from './common.ts';

export type SetorFluxo = 'social' | 'intimo' | 'servico';
export type TipoFluxograma = 'casa' | 'sobrado';

export interface AmbienteFluxograma {
  readonly id: string; readonly nome: string; readonly uso: string; readonly setor: SetorFluxo;
  readonly suite: boolean; readonly terminal: boolean; readonly pavimentoId?: string;
}

export interface LigacaoFluxograma {
  readonly a: string; readonly b: string; readonly nivel: NivelLigacao;
  readonly via?: string; readonly pavimentoId?: string;
}

export interface ConflitoFluxograma {
  readonly tipo: TipoViolacaoFluxo; readonly nivel: 'grave' | 'importante';
  readonly ambienteIds: readonly string[]; readonly passagemIds?: readonly string[];
  readonly descricao: string;
}

export interface AlternativaFluxograma {
  readonly ligacoes: readonly LigacaoFluxograma[]; readonly conflitos: readonly ConflitoFluxograma[];
}

export interface EntradaFluxograma {
  readonly id: string; readonly nome: string; readonly pavimentoId?: string;
}

export interface PropostaFluxograma {
  readonly tipo: TipoFluxograma;
  readonly grafo: {
    readonly ambientes: readonly AmbienteFluxograma[];
    readonly ligacoes: readonly LigacaoFluxograma[];
  };
  readonly setores: Readonly<Record<SetorFluxo, readonly string[]>>;
  readonly entrada: EntradaFluxograma;
  readonly conflitos: readonly ConflitoFluxograma[];
  readonly alternativa: AlternativaFluxograma | null;
}

interface AmbienteInterno {
  readonly id: string;
  readonly nome: string;
  readonly uso: UsoAmbiente;
  readonly suite: boolean;
  readonly suiteDe?: string;
  readonly comum: boolean;
  readonly pavimentoId: string;
}

const ORIGEM_SOBRADO = ['quartosSuperior', 'quartosTerreo', 'banheirosSuperior', 'terreoLevelId', 'superiorLevelId', 'escadaFormato', 'lavabo'] as const;

const CAMPOS_COMUNS: Readonly<Record<string, ParamSchema>> = {
  levelId: { type: 'string', minLength: 1 }, terreoLevelId: { type: 'string', minLength: 1 },
  superiorLevelId: { type: 'string', minLength: 1 }, origem: PONTO_SCHEMA,
  quartos: { type: 'number', minimum: 0, maximum: 4 }, suites: { type: 'number', minimum: 0, maximum: 4 },
  banheiros: { type: 'number', minimum: 0, maximum: 4 }, cozinhaIntegrada: { type: 'boolean' },
  lavanderia: { type: 'boolean' }, lavabo: { type: 'boolean' },
  quartosTerreo: { type: 'number', minimum: 0, maximum: 2 }, quartosSuperior: { type: 'number', minimum: 1, maximum: 4 },
  banheirosSuperior: { type: 'number', minimum: 1, maximum: 4 }, largura: { type: 'number', minimum: 3, maximum: 200 },
  profundidade: { type: 'number', minimum: 5, maximum: 200 }, altura: { type: 'number', minimum: 1.5, maximum: 20 },
  paredeExternaTipoId: { type: 'string', minLength: 1 }, paredeInternaTipoId: { type: 'string', minLength: 1 },
  lajeTipoId: { type: 'string', minLength: 1 }, pisoTipoId: { type: 'string', minLength: 1 },
  comForro: { type: 'boolean' }, forroTipoId: { type: 'string', minLength: 1 },
  telhado: { type: 'boolean' }, telhadoForma: { type: 'string', enum: ['gable', 'hip', 'shed'] },
  telhadoTipoId: { type: 'string', minLength: 1 }, escadaFormato: { type: 'string', enum: ['auto', 'reta', 'L', 'U'] },
  escadaTipoId: { type: 'string', minLength: 1 }, guardaCorpoTipoId: { type: 'string', minLength: 1 },
};

const PARAMS: ParamSchema = {
  type: 'object',
  properties: {
    programa: {
      type: 'object',
      description: {
        pt: 'Programa de necessidades (mesmos campos de casa.criar/sobrado.criar). Opcionalmente "ambientes" e "ligacoes" para conferir um grafo explícito contra a matriz de fluxo.',
        en: 'Room program (same fields as casa.criar/sobrado.criar). Optionally "ambientes" and "ligacoes" to check an explicit graph against the flow matrix.',
      },
      properties: {
        ...CAMPOS_COMUNS,
        ambientes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', minLength: 1 },
              chave: { type: 'string', minLength: 1 },
              nome: { type: 'string', minLength: 1 },
              uso: { type: 'string', minLength: 1 },
              suite: { type: 'boolean' },
              suiteDe: { type: 'string', minLength: 1 },
              pavimentoId: { type: 'string' },
              comum: { type: 'boolean' },
            },
            required: ['uso'],
            additionalProperties: false,
          },
        },
        ligacoes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              a: { type: 'string', minLength: 1 },
              b: { type: 'string', minLength: 1 },
              via: { type: 'string' },
              pavimentoId: { type: 'string' },
            },
            required: ['a', 'b'],
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
  },
  required: ['programa'],
  additionalProperties: false,
};

function inteiroNoIntervalo(valor: number, campo: string, min: number, max: number): void {
  if (!Number.isInteger(valor) || valor < min || valor > max) {
    throw new ActionError('invalid_params', `"${campo}" deve ser um inteiro entre ${min} e ${max}`);
  }
}

function ambiente(
  id: string,
  nome: string,
  uso: UsoAmbiente,
  pavimentoId: string,
  extra: { readonly suite?: boolean; readonly suiteDe?: string; readonly comum?: boolean } = {},
): AmbienteInterno {
  return {
    id,
    nome,
    uso,
    suite: extra.suite === true,
    ...(extra.suiteDe ? { suiteDe: extra.suiteDe } : {}),
    comum: extra.comum === true,
    pavimentoId,
  };
}

function ambientesCasa(programa: JsonObject): AmbienteInterno[] {
  const quartos = numeroOpcional(programa.quartos, 'quartos') ?? 2;
  const suites = numeroOpcional(programa.suites, 'suites') ?? 0;
  const banheiros = numeroOpcional(programa.banheiros, 'banheiros') ?? (quartos === 0 ? 1 : Math.max(1, suites));
  const cozinhaIntegrada = booleano(programa.cozinhaIntegrada, 'cozinhaIntegrada', false);
  const lavanderia = booleano(programa.lavanderia, 'lavanderia', false);

  inteiroNoIntervalo(quartos, 'quartos', 0, 4);
  if (quartos === 0) {
    if (suites !== 0) throw new ActionError('invalid_params', 'com "quartos: 0", "suites" deve ser 0');
    inteiroNoIntervalo(banheiros, 'banheiros', 0, 2);
  } else {
    if (!Number.isInteger(suites) || suites < 0 || suites > quartos) {
      throw new ActionError('invalid_params', '"suites" deve ser um inteiro entre 0 e "quartos"');
    }
    const minimo = Math.max(1, suites);
    if (!Number.isInteger(banheiros) || banheiros < minimo || banheiros > 4) {
      throw new ActionError('invalid_params', `"banheiros" deve ser um inteiro entre ${minimo} e 4`);
    }
  }

  const out: AmbienteInterno[] = [];
  out.push(ambiente('sala', cozinhaIntegrada ? 'Sala e Cozinha' : 'Sala', cozinhaIntegrada ? 'cozinha' : 'sala', 'terreo'));
  if (!cozinhaIntegrada) out.push(ambiente('cozinha', 'Cozinha', 'cozinha', 'terreo'));
  out.push(ambiente('circulacao', 'Circulação', 'circulacao', 'terreo'));
  if (banheiros > 0) out.push(ambiente('lavabo', 'Lavabo', 'lavabo', 'terreo'));
  if (lavanderia) out.push(ambiente('servico', 'Área de Serviço', 'servico', 'terreo'));
  for (let i = 1; i <= quartos; i++) {
    const ehSuite = i <= suites;
    out.push(ambiente(`quarto_${i}`, ehSuite ? `Suíte ${i}` : `Quarto ${i}`, 'quarto', 'terreo', { suite: ehSuite }));
  }
  for (let i = 1; i <= Math.min(suites, banheiros); i++) {
    out.push(ambiente(`banho_suite_${i}`, `Banheiro Suíte ${i}`, 'banho', 'terreo', { suite: true, suiteDe: `quarto_${i}` }));
  }
  for (let i = suites + 1; i <= banheiros; i++) {
    out.push(ambiente(`banho_${i}`, `Banheiro ${i}`, 'banho', 'terreo'));
  }
  return out;
}

function ambientesSobrado(programa: JsonObject): AmbienteInterno[] {
  const quartosTerreo = numeroOpcional(programa.quartosTerreo, 'quartosTerreo') ?? 0;
  const quartosSuperior = numeroOpcional(programa.quartosSuperior, 'quartosSuperior') ?? 3;
  const suites = numeroOpcional(programa.suites, 'suites') ?? Math.min(1, quartosSuperior);
  const banheirosSuperior = numeroOpcional(programa.banheirosSuperior, 'banheirosSuperior') ?? Math.max(1, suites);
  const cozinhaIntegrada = booleano(programa.cozinhaIntegrada, 'cozinhaIntegrada', false);
  const lavabo = booleano(programa.lavabo, 'lavabo', true);
  const lavanderia = booleano(programa.lavanderia, 'lavanderia', false);

  inteiroNoIntervalo(quartosTerreo, 'quartosTerreo', 0, 2);
  inteiroNoIntervalo(quartosSuperior, 'quartosSuperior', 1, 4);
  if (!Number.isInteger(suites) || suites < 0 || suites > quartosSuperior) {
    throw new ActionError('invalid_params', '"suites" deve ser um inteiro entre 0 e "quartosSuperior"');
  }
  const banMin = Math.max(1, suites);
  if (!Number.isInteger(banheirosSuperior) || banheirosSuperior < banMin || banheirosSuperior > 4) {
    throw new ActionError('invalid_params', `"banheirosSuperior" deve ser um inteiro entre ${banMin} e 4`);
  }

  const out: AmbienteInterno[] = [];
  out.push(ambiente('sala', 'Sala', 'sala', 'terreo'));
  if (!cozinhaIntegrada) out.push(ambiente('cozinha', 'Cozinha', 'cozinha', 'terreo'));
  if (lavabo) out.push(ambiente('lavabo', 'Lavabo', 'lavabo', 'terreo'));
  if (lavanderia) out.push(ambiente('servico', 'Área de Serviço', 'servico', 'terreo'));
  for (let i = 1; i <= quartosTerreo; i++) out.push(ambiente(`ter_q${i}`, i === 1 ? 'Quarto Térreo' : `Quarto Térreo ${i}`, 'quarto', 'terreo'));
  out.push(ambiente('circulacao_ter', 'Circulação Térreo', 'circulacao', 'terreo'));
  out.push(ambiente('circulacao_sup', 'Circulação', 'circulacao', 'superior'));
  for (let i = 1; i <= quartosSuperior; i++) {
    const ehSuite = i <= suites;
    out.push(ambiente(`sup_q${i}`, ehSuite ? `Suíte ${i}` : `Quarto ${i}`, 'quarto', 'superior', { suite: ehSuite }));
  }
  for (let i = 1; i <= Math.min(suites, banheirosSuperior); i++) {
    out.push(ambiente(`sup_banho_${i}`, `Banheiro Suíte ${i}`, 'banho', 'superior', { suite: true, suiteDe: `sup_q${i}` }));
  }
  for (let i = suites + 1; i <= banheirosSuperior; i++) {
    out.push(ambiente(`sup_banho_${i}`, `Banheiro ${i}`, 'banho', 'superior'));
  }
  return out;
}

function ambientesExplicitos(lista: readonly JsonValue[]): AmbienteInterno[] {
  if (lista.length === 0) throw new ActionError('invalid_params', '"programa.ambientes" não pode ser vazio');
  return lista.map((item, i) => {
    const o = objeto(item, `programa.ambientes[${i}]`);
    const usoOriginal = texto(o.uso, `programa.ambientes[${i}].uso`);
    const uso = usoBase(usoOriginal);
    const id = textoOpcional(o.id, `programa.ambientes[${i}].id`) ?? textoOpcional(o.chave, `programa.ambientes[${i}].chave`) ?? textoOpcional(o.nome, `programa.ambientes[${i}].nome`) ?? `n${i + 1}`;
    const nome = textoOpcional(o.nome, `programa.ambientes[${i}].nome`) ?? id;
    const suite = o.suite === true || usoOriginal === 'suite' || usoOriginal === 'quarto_suite' || usoOriginal === 'banho_suite';
    const suiteDe = textoOpcional(o.suiteDe, `programa.ambientes[${i}].suiteDe`);
    const pavimentoId = textoOpcional(o.pavimentoId, `programa.ambientes[${i}].pavimentoId`) ?? '';
    return ambiente(id, nome, uso, pavimentoId, {
      suite,
      ...(suiteDe ? { suiteDe } : {}),
      comum: o.comum === true,
    });
  });
}

function lerPrograma(programa: JsonObject): { readonly tipo: TipoFluxograma; readonly ambientes: AmbienteInterno[] } {
  if (Array.isArray(programa.ambientes)) return { tipo: 'casa', ambientes: ambientesExplicitos(programa.ambientes) };
  const sobrado = ORIGEM_SOBRADO.some((campo) => programa[campo] !== undefined);
  return sobrado ? { tipo: 'sobrado', ambientes: ambientesSobrado(programa) } : { tipo: 'casa', ambientes: ambientesCasa(programa) };
}

function setorDoUso(uso: UsoAmbiente): SetorFluxo {
  if (uso === 'servico' || uso === 'despensa' || uso === 'garagem') return 'servico';
  if (uso === 'quarto' || uso === 'closet' || uso === 'banho' || uso === 'escritorio') return 'intimo';
  return 'social';
}

function ehTerminal(uso: UsoAmbiente): boolean {
  return uso === 'closet' || USOS_TERMINAIS.includes(uso);
}

function nivelEntre(a: AmbienteInterno, b: AmbienteInterno): NivelLigacao {
  if (a.uso === 'outro' || b.uso === 'outro') return 'livre';
  const banhoDeSuite = (a.uso === 'banho' && a.suite) || (b.uso === 'banho' && b.suite);
  return nivelLigacao(a.uso, b.uso, { banhoDeSuite });
}

function ligacoesPropostas(ambientes: readonly AmbienteInterno[], tipo: TipoFluxograma): LigacaoFluxograma[] {
  const pedidos: PedidoFluxo[] = ambientes.map((a) => ({
    id: a.id,
    uso: a.uso,
    nome: a.nome,
    suite: a.suite,
    ...(a.suiteDe ? { suiteDe: a.suiteDe } : {}),
    pavimentoId: a.pavimentoId,
  }));
  const out: LigacaoFluxograma[] = proporLigacoes(pedidos).map((l) => ({
    a: l.a,
    b: l.b,
    nivel: l.nivel,
    ...(l.pavimentoId ? { pavimentoId: l.pavimentoId } : {}),
  }));
  if (tipo === 'sobrado') {
    const ids = new Set(ambientes.map((a) => a.id));
    const jaLigada = out.some((l) => (l.a === 'circulacao_ter' && l.b === 'circulacao_sup') || (l.a === 'circulacao_sup' && l.b === 'circulacao_ter'));
    if (ids.has('circulacao_ter') && ids.has('circulacao_sup') && !jaLigada) {
      out.push({ a: 'circulacao_ter', b: 'circulacao_sup', nivel: 'livre', via: 'escada', pavimentoId: 'terreo' });
    }
  }
  return out;
}

function lerLigacoesExplicitas(programa: JsonObject, ambientes: readonly AmbienteInterno[]): LigacaoFluxograma[] | null {
  if (programa.ligacoes === undefined) return null;
  if (!Array.isArray(programa.ligacoes)) throw new ActionError('invalid_params', '"programa.ligacoes" deve ser uma lista');
  const porId = new Map(ambientes.map((a) => [a.id, a] as const));
  return programa.ligacoes.map((item, i) => {
    const o = objeto(item, `programa.ligacoes[${i}]`);
    const a = texto(o.a, `programa.ligacoes[${i}].a`);
    const b = texto(o.b, `programa.ligacoes[${i}].b`);
    if (a === b) throw new ActionError('invalid_params', `programa.ligacoes[${i}]: ligação de um ambiente com ele mesmo`);
    if (a !== 'exterior' && !porId.has(a)) {
      throw new ActionError('invalid_params', `programa.ligacoes[${i}]: ambiente inexistente "${a}"`, { ambienteId: a });
    }
    if (b !== 'exterior' && !porId.has(b)) {
      throw new ActionError('invalid_params', `programa.ligacoes[${i}]: ambiente inexistente "${b}"`, { ambienteId: b });
    }
    const via = textoOpcional(o.via, `programa.ligacoes[${i}].via`);
    const pavimentoId = textoOpcional(o.pavimentoId, `programa.ligacoes[${i}].pavimentoId`);
    const nivel: NivelLigacao = a === 'exterior' || b === 'exterior' ? 'livre' : nivelEntre(porId.get(a)!, porId.get(b)!);
    return {
      a,
      b,
      nivel,
      ...(via ? { via } : {}),
      ...(pavimentoId ? { pavimentoId } : {}),
    };
  });
}

function descreverConflitos(ambientes: readonly AmbienteInterno[], ligacoes: readonly LigacaoFluxograma[], lang: Lang): ConflitoFluxograma[] {
  const nos = ambientes.map((a) => ({
    id: a.id,
    uso: a.uso,
    nome: a.nome,
    suite: a.suite,
    ...(a.comum ? { comum: true } : {}),
    ...(a.pavimentoId ? { pavimentoId: a.pavimentoId } : {}),
  }));
  const conexoes = ligacoes.map((l) => ({
    a: l.a,
    b: l.b,
    ...(l.via ? { via: l.via } : {}),
    ...(l.pavimentoId ? { pavimentoId: l.pavimentoId } : {}),
  }));
  const violacoes = analisarFluxo({ ambientes: nos, conexoes }, { exigirAlcance: true });
  const nomes = new Map(ambientes.map((a) => [a.id, a.nome] as const));
  return violacoes.map((v) => ({
    tipo: v.tipo,
    nivel: v.nivel,
    ambienteIds: [...v.ambienteIds],
    ...(v.passagemIds ? { passagemIds: [...v.passagemIds] } : {}),
    descricao: descreverViolacaoFluxo(lang, v, nomes),
  }));
}

function escolherEntrada(ambientes: readonly AmbienteInterno[]): EntradaFluxograma {
  const alvo =
    ambientes.find((a) => a.uso === 'sala' && a.pavimentoId === 'terreo') ??
    ambientes.find((a) => a.uso === 'sala') ??
    ambientes.find((a) => a.uso === 'circulacao' && a.pavimentoId === 'terreo') ??
    ambientes.find((a) => a.uso === 'circulacao') ??
    ambientes[0]!;
  return { id: alvo.id, nome: alvo.nome, ...(alvo.pavimentoId ? { pavimentoId: alvo.pavimentoId } : {}) };
}

/** Monta a proposta completa de fluxograma a partir de um programa (função pura, sem projeto). */
export function proporFluxo(programa: JsonObject, lang: Lang = 'pt'): PropostaFluxograma {
  const { tipo, ambientes } = lerPrograma(programa);
  const ambientesFluxo: AmbienteFluxograma[] = ambientes.map((a) => ({
    id: a.id,
    nome: a.nome,
    uso: a.uso,
    setor: setorDoUso(a.uso),
    suite: a.suite,
    terminal: ehTerminal(a.uso),
    ...(a.pavimentoId ? { pavimentoId: a.pavimentoId } : {}),
  }));
  const ligacoes = lerLigacoesExplicitas(programa, ambientes) ?? ligacoesPropostas(ambientes, tipo);
  const conflitos = descreverConflitos(ambientes, ligacoes, lang);
  const setores: Record<SetorFluxo, string[]> = { social: [], intimo: [], servico: [] };
  for (const a of ambientesFluxo) setores[a.setor].push(a.id);
  const entrada = escolherEntrada(ambientes);
  let alternativa: AlternativaFluxograma | null = null;
  if (conflitos.length > 0) {
    const alternativas = ligacoesPropostas(ambientes, tipo);
    alternativa = {
      ligacoes: alternativas,
      conflitos: descreverConflitos(ambientes, alternativas, lang),
    };
  }
  return {
    tipo,
    grafo: { ambientes: ambientesFluxo, ligacoes },
    setores,
    entrada,
    conflitos,
    alternativa,
  };
}

function ehRegistro(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Confere a forma mínima de uma proposta vinda do chat antes de desenhar. */
export function ehPropostaFluxograma(v: unknown): v is PropostaFluxograma {
  if (!ehRegistro(v) || !ehRegistro(v.grafo)) return false;
  const grafo = v.grafo;
  if (!Array.isArray(grafo.ambientes) || !Array.isArray(grafo.ligacoes)) return false;
  if (v.tipo !== 'casa' && v.tipo !== 'sobrado') return false;
  if (!ehRegistro(v.setores)) return false;
  if (!ehRegistro(v.entrada) || typeof v.entrada.id !== 'string') return false;
  if (!Array.isArray(v.conflitos)) return false;
  if (v.alternativa !== null && v.alternativa !== undefined && !ehRegistro(v.alternativa)) return false;
  return grafo.ambientes.every((a) => ehRegistro(a) && typeof a.id === 'string' && typeof a.nome === 'string' && typeof a.uso === 'string');
}

export const fluxoActions: readonly ActionDef[] = [
  {
    id: 'fluxo.propor',
    group: 'query',
    title: { pt: 'Propor fluxograma do programa', en: 'Propose program flow diagram' },
    description: {
      pt: 'Leitura pura: a partir do programa de necessidades (mesmos campos de casa.criar/sobrado.criar) devolve o grafo de ambientes e ligações, os setores social/íntimo/serviço, a origem da entrada e a conferência contra a matriz de fluxo, com conflitos e proposta alternativa quando houver. Não altera o projeto.',
      en: 'Pure read: from the room program (same fields as casa.criar/sobrado.criar) returns the room/connection graph, social/private/service sectors, entry origin and the flow matrix check with conflicts and an alternative proposal when needed. Does not change the project.',
    },
    params: PARAMS,
    headless: true,
    mutates: false,
    run(ctx, params): ActionResult {
      const programa = objeto(params.programa, 'programa');
      const lang = lerProjeto(ctx).lang as Lang | undefined;
      const proposta = proporFluxo(programa, lang ?? 'pt');
      return { result: proposta as unknown as JsonValue };
    },
  },
];
