import { numeracaoDosFios } from './quadroMontarFios.ts';
import type { Component, Id, Project } from './types.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import {
  CORES_CONDUTOR_QUADRO,
  type BarramentoQuadro,
  type CorCondutorQuadro,
  type LigacaoInternaQuadro,
  type TrilhoQuadro,
} from './quadroTipos.ts';
import { MATERIAL_CONDUTOR_POR_COR, SECOES_CONDUTOR_MM2, materialDoCondutor, pontosDeConexaoDoQuadro } from './quadroLigacoes.ts';
import { dimensoesBasicasDoQuadro, trilhosDoQuadro } from './quadroTrilhos.ts';
import type { PontoLigacaoQuadro } from './quadroLigacoes.ts';
import { definicaoMaterialUnico } from './catalogoMateriaisUnico.ts';

/*
 * Fiação física interna do quadro (ficha elet-quadro-fiacao): modelo persistente por instância (`Component.fiosQuadro`
 * e `Component.configFiacaoQuadro`), tabelas editáveis de cor do isolamento por função e de ponteira por faixa de seção,
 * diâmetro externo típico, seção sugerida, pontos de saída nos knockouts e normalização/leitura de projetos antigos.
 * Tudo puro, determinístico e em milímetros; valores típicos de mercado (conferir), sem marcas nem nomes de normas.
 */

export const FUNCOES_FIO_QUADRO = ['faseR', 'faseS', 'faseT', 'neutro', 'terra', 'comando', 'sinal'] as const;
export type FuncaoFioQuadro = (typeof FUNCOES_FIO_QUADRO)[number];

/** Cores de isolamento disponíveis: as mesmas chaves do catálogo único já usado pelos condutores do quadro. */
export const CORES_FIO_QUADRO = CORES_CONDUTOR_QUADRO;
export type CorFioQuadro = CorCondutorQuadro;

/** Cor padrão do isolamento por função. Fase R vermelho; S preto (ou branco na opção); T marrom (ou vermelho); N azul-claro; PE verde-amarelo. */
export const CORES_PADRAO_FIO_QUADRO: Readonly<Record<FuncaoFioQuadro, CorFioQuadro>> = {
  faseR: 'vermelho',
  faseS: 'preto',
  faseT: 'marrom',
  neutro: 'azul',
  terra: 'verdeAmarelo',
  comando: 'preto',
  sinal: 'cinza',
};

/** Opções de convenção para as fases S e T (a tabela efetiva é sempre editável por função). */
export type OpcaoCorFaseS = 'branco' | 'preto';
export type OpcaoCorFaseT = 'marrom' | 'vermelho';

/** Faixa da tabela editável de ponteiras: cor por faixa de seção, comprimento de 8 a 12 mm e tipo curto. */
export interface FaixaPonteiraQuadro {
  id: string;
  secaoMinMm2: number;
  secaoMaxMm2: number;
  cor: CorFioQuadro;
  /** Comprimento do tubo da ponteira, em mm (8 a 12). */
  comprimentoMm: number;
  /** Tipo curto da ponteira (ex.: tubular, dupla); texto livre editável. */
  tipo: string;
}

export const COMPRIMENTO_PONTEIRA_MIN_MM = 8;
export const COMPRIMENTO_PONTEIRA_MAX_MM = 12;
export const CORES_PADRAO_PONTEIRA = 'latao';

/** Tabela inicial editável de ponteiras por faixa de seção (valores típicos de mercado; conferir). */
export const TABELA_PONTEIRAS_PADRAO: readonly FaixaPonteiraQuadro[] = [
  { id: 'p1', secaoMinMm2: 0.5, secaoMaxMm2: 1, cor: 'branco', comprimentoMm: 8, tipo: 'tubular' },
  { id: 'p2', secaoMinMm2: 1.5, secaoMaxMm2: 2.5, cor: 'vermelho', comprimentoMm: 8, tipo: 'tubular' },
  { id: 'p3', secaoMinMm2: 4, secaoMaxMm2: 6, cor: 'azul', comprimentoMm: 10, tipo: 'tubular' },
  { id: 'p4', secaoMinMm2: 10, secaoMaxMm2: 16, cor: 'amarelo', comprimentoMm: 12, tipo: 'tubular' },
  { id: 'p5', secaoMinMm2: 25, secaoMaxMm2: 50, cor: 'verde', comprimentoMm: 12, tipo: 'tubular' },
];

/** Diâmetro externo típico do condutor por seção, em mm (inclui o isolamento; conferir). */
export const DIAMETRO_EXTERNO_POR_SECAO_MM: ReadonlyArray<{ secaoMm2: number; diametroMm: number }> = [
  { secaoMm2: 0.5, diametroMm: 1.8 },
  { secaoMm2: 1, diametroMm: 2.2 },
  { secaoMm2: 1.5, diametroMm: 2.6 },
  { secaoMm2: 2.5, diametroMm: 3.4 },
  { secaoMm2: 4, diametroMm: 4.2 },
  { secaoMm2: 6, diametroMm: 5.2 },
  { secaoMm2: 10, diametroMm: 6.8 },
  { secaoMm2: 16, diametroMm: 8.4 },
  { secaoMm2: 25, diametroMm: 10.2 },
  { secaoMm2: 35, diametroMm: 11.6 },
  { secaoMm2: 50, diametroMm: 13.5 },
];

/** Configuração persistente de fiação do quadro: cores por função, tabela de ponteiras e parâmetros do roteador. */
export interface ConfigFiacaoQuadro {
  /** Cores editáveis por função; ausente = `CORES_PADRAO_FIO_QUADRO`. */
  cores?: Partial<Record<FuncaoFioQuadro, CorFioQuadro>>;
  opcaoFaseS?: OpcaoCorFaseS;
  opcaoFaseT?: OpcaoCorFaseT;
  /** Tabela editável de ponteiras por faixa de seção; ausente = `TABELA_PONTEIRAS_PADRAO`. */
  ponteiras?: FaixaPonteiraQuadro[];
  /** Fator mínimo do raio de curva (raio >= fator × diâmetro externo); padrão 3. */
  fatorRaioCurva?: number;
  /** Folga mínima entre isolamentos paralelos no canal, em mm; padrão 0,5. */
  folgaMm?: number;
  /** Margem de obstáculo (módulo/barramento/trilho), em mm; padrão 2. */
  margemObstaculoMm?: number;
  /** Margem da borda do espelho, em mm; padrão 4. */
  margemBordaMm?: number;
}

/** Override persistido do fio: ordem fixa e canal fixo (string livre, ex.: `H1`/`V0`/rótulo do canal). */
export interface OverrideFioQuadro {
  ordem?: number;
  canal?: string;
}

/** Fio físico da instância do quadro. `de` e `para` são ids de pontos de ligação (bornes, terminais `bus_*`, entradas ou saídas). */
export interface FioQuadro {
  id: string;
  de: string;
  para: string;
  funcao: FuncaoFioQuadro;
  secaoMm2: number;
  /** Cor do isolamento; ausente = tabela da função. */
  cor?: CorFioQuadro;
  /** Tipo/cor/comprimento de ponteira; ausentes = tabela por faixa de seção. */
  ponteira?: {
    tipo?: string;
    cor?: CorFioQuadro;
    comprimentoMm?: number;
  };
  /** Número ou etiqueta legível do fio. */
  etiqueta?: string;
  numero?: number;
  circuitoId?: Id;
  /** Derivado de um elo de barramento pente (dente, não um fio). */
  pente?: string;
  /** Override persistido de ordem e canal do fio. */
  ordem?: number;
  canal?: string;
}

/** Configuração efetiva (já com padrões preenchidos) usada pelo roteador, 2D e 3D. */
export interface ConfigFiacaoQuadroEfetiva {
  cores: Record<FuncaoFioQuadro, CorFioQuadro>;
  ponteiras: FaixaPonteiraQuadro[];
  fatorRaioCurva: number;
  folgaMm: number;
  margemObstaculoMm: number;
  margemBordaMm: number;
}

export function configFiacaoPadrao(): ConfigFiacaoQuadroEfetiva {
  return {
    cores: { ...CORES_PADRAO_FIO_QUADRO },
    ponteiras: TABELA_PONTEIRAS_PADRAO.map((p) => ({ ...p })),
    fatorRaioCurva: 3,
    folgaMm: 0.5,
    margemObstaculoMm: 2,
    margemBordaMm: 4,
  };
}

function corValida(v: unknown): v is CorFioQuadro {
  return typeof v === 'string' && (CORES_CONDUTOR_QUADRO as readonly string[]).includes(v);
}

/** Configuração gravada na instância (aceita aliases `fios`/`configFiosQuadro` de leitura). */
export function configFiacaoGravadaDoQuadro(c: Pick<Component, 'configFiacaoQuadro'> & { configFiosQuadro?: ConfigFiacaoQuadro }): ConfigFiacaoQuadro {
  if (c.configFiacaoQuadro && typeof c.configFiacaoQuadro === 'object') return c.configFiacaoQuadro;
  if (c.configFiosQuadro && typeof c.configFiosQuadro === 'object') return c.configFiosQuadro;
  return {};
}

/** Configuração efetiva da instância: padrões + opções de fase S/T + tabela editável, sem valores inválidos. */
export function configuracaoFiacaoDoQuadro(
  c: Pick<Component, 'configFiacaoQuadro'> & { configFiosQuadro?: ConfigFiacaoQuadro },
): ConfigFiacaoQuadroEfetiva {
  const base = configFiacaoPadrao();
  const gravada = configFiacaoGravadaDoQuadro(c);
  const cores = { ...base.cores };
  if (gravada.opcaoFaseS === 'preto' || gravada.opcaoFaseS === 'branco') cores.faseS = gravada.opcaoFaseS;
  if (gravada.opcaoFaseT === 'vermelho' || gravada.opcaoFaseT === 'marrom') cores.faseT = gravada.opcaoFaseT;
  if (gravada.cores && typeof gravada.cores === 'object') {
    for (const f of FUNCOES_FIO_QUADRO) if (corValida(gravada.cores[f])) cores[f] = gravada.cores[f]!;
  }
  const ponteiras = Array.isArray(gravada.ponteiras) && gravada.ponteiras.length > 0
    ? gravada.ponteiras
      .filter((f) => f && typeof f === 'object' && Number.isFinite(Number(f.secaoMinMm2)) && Number.isFinite(Number(f.secaoMaxMm2)))
      .map((f, i) => ({
        id: typeof f.id === 'string' && f.id.trim() !== '' ? f.id : `p${i + 1}`,
        secaoMinMm2: Math.max(0, Number(f.secaoMinMm2)),
        secaoMaxMm2: Math.max(0, Number(f.secaoMaxMm2)),
        cor: corValida(f.cor) ? f.cor : 'vermelho',
        comprimentoMm: Math.max(COMPRIMENTO_PONTEIRA_MIN_MM, Math.min(COMPRIMENTO_PONTEIRA_MAX_MM, Number.isFinite(Number(f.comprimentoMm)) ? Number(f.comprimentoMm) : 8)),
        tipo: typeof f.tipo === 'string' && f.tipo.trim() !== '' ? f.tipo : 'tubular',
      }))
    : base.ponteiras;
  const num = (v: unknown, padrao: number, min: number, max: number): number => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : padrao;
  };
  return {
    cores,
    ponteiras,
    fatorRaioCurva: num(gravada.fatorRaioCurva, base.fatorRaioCurva, 1, 12),
    folgaMm: num(gravada.folgaMm, base.folgaMm, 0, 20),
    margemObstaculoMm: num(gravada.margemObstaculoMm, base.margemObstaculoMm, 0, 40),
    margemBordaMm: num(gravada.margemBordaMm, base.margemBordaMm, 0, 40),
  };
}

/** Validação dos dados da configuração (cores, faixas e comprimento de ponteira entre 8 e 12 mm). */
export function validarConfiguracaoFiacaoQuadro(config: ConfigFiacaoQuadro | undefined): string[] {
  const out: string[] = [];
  if (!config) return out;
  if (config.cores !== undefined) {
    if (!config.cores || typeof config.cores !== 'object') out.push('As cores da fiação precisam ser um mapa por função.');
    else for (const [k, v] of Object.entries(config.cores)) {
      if (!(FUNCOES_FIO_QUADRO as readonly string[]).includes(k)) out.push(`Função de fio desconhecida: ${k}.`);
      else if (!corValida(v)) out.push(`Cor inválida para ${k}.`);
    }
  }
  if (config.ponteiras !== undefined) {
    if (!Array.isArray(config.ponteiras)) out.push('A tabela de ponteiras precisa ser uma lista.');
    else {
      const ids = new Set<string>();
      config.ponteiras.forEach((f, i) => {
        if (!f || typeof f !== 'object') { out.push(`Ponteira ${i + 1} inválida.`); return; }
        if (ids.has(f.id)) out.push(`Id de ponteira repetido: ${f.id}.`);
        ids.add(f.id);
        if (!(Number.isFinite(f.secaoMinMm2) && f.secaoMinMm2 >= 0)) out.push(`Ponteira ${f.id}: seção mínima inválida.`);
        if (!(Number.isFinite(f.secaoMaxMm2) && f.secaoMaxMm2 >= f.secaoMinMm2)) out.push(`Ponteira ${f.id}: faixa de seção inválida.`);
        if (!corValida(f.cor)) out.push(`Ponteira ${f.id}: cor inválida.`);
        if (!(Number.isFinite(f.comprimentoMm) && f.comprimentoMm >= COMPRIMENTO_PONTEIRA_MIN_MM - 1e-6 && f.comprimentoMm <= COMPRIMENTO_PONTEIRA_MAX_MM + 1e-6)) {
          out.push(`Ponteira ${f.id}: o comprimento precisa ficar entre ${COMPRIMENTO_PONTEIRA_MIN_MM} e ${COMPRIMENTO_PONTEIRA_MAX_MM} mm.`);
        }
      });
    }
  }
  if (config.fatorRaioCurva !== undefined && (!Number.isFinite(config.fatorRaioCurva) || config.fatorRaioCurva < 1)) out.push('O fator do raio de curva precisa ser pelo menos 1.');
  if (config.folgaMm !== undefined && (!Number.isFinite(config.folgaMm) || config.folgaMm < 0)) out.push('A folga entre fios não pode ser negativa.');
  return out;
}

/** Cor efetiva do fio pela função e pela configuração da instância. */
export function corDoFioQuadro(funcao: FuncaoFioQuadro, config?: ConfigFiacaoQuadroEfetiva | ConfigFiacaoQuadro): CorFioQuadro {
  if (config && 'cores' in config && config.cores && typeof config.cores === 'object') {
    const c = config.cores[funcao];
    if (corValida(c)) return c;
  } else if (config) {
    const c = (config as ConfigFiacaoQuadro).cores?.[funcao];
    if (corValida(c)) return c;
    if (funcao === 'faseS' && (config as ConfigFiacaoQuadro).opcaoFaseS) return (config as ConfigFiacaoQuadro).opcaoFaseS!;
    if (funcao === 'faseT' && (config as ConfigFiacaoQuadro).opcaoFaseT) return (config as ConfigFiacaoQuadro).opcaoFaseT!;
  }
  return CORES_PADRAO_FIO_QUADRO[funcao] ?? 'vermelho';
}

/** Cor efetiva do isolamento de um fio (override do próprio fio > tabela da função). */
export function corEfetivaDoFio(fio: Pick<FioQuadro, 'funcao' | 'cor'>, config?: ConfigFiacaoQuadroEfetiva | ConfigFiacaoQuadro): CorFioQuadro {
  return corValida(fio.cor) ? fio.cor : corDoFioQuadro(fio.funcao, config);
}

/** Diâmetro externo típico do condutor (isolamento incluso), em mm, para a seção. */
export function diametroExternoDoFio(secaoMm2: number): number {
  const s = Number.isFinite(secaoMm2) && secaoMm2 > 0 ? secaoMm2 : 1.5;
  let melhor = DIAMETRO_EXTERNO_POR_SECAO_MM[0]!;
  let dist = Math.abs(melhor.secaoMm2 - s);
  for (const linha of DIAMETRO_EXTERNO_POR_SECAO_MM) {
    const d = Math.abs(linha.secaoMm2 - s);
    if (d < dist) { melhor = linha; dist = d; }
  }
  return melhor.diametroMm;
}

/** Material do catálogo único para o isolamento de uma cor. */
export function materialDoIsolamentoDoFio(cor: CorFioQuadro | string | undefined): string {
  if (corValida(cor)) return MATERIAL_CONDUTOR_POR_COR[cor];
  return MATERIAL_CONDUTOR_POR_COR.vermelho;
}

export function materialDoIsolamentoPorFuncao(funcao: FuncaoFioQuadro, config?: ConfigFiacaoQuadroEfetiva | ConfigFiacaoQuadro): string {
  return materialDoIsolamentoDoFio(corDoFioQuadro(funcao, config));
}

/** Material do catálogo único para a ponteira (metal ou cor da faixa). */
export const MATERIAL_METAL_PONTEIRA_QUADRO = 'comp_latao';
export function materialDaPonteiraDoFio(cor: CorFioQuadro | string | undefined): string {
  if (corValida(cor)) return MATERIAL_CONDUTOR_POR_COR[cor];
  return MATERIAL_METAL_PONTEIRA_QUADRO;
}

/** Faixa editável da ponteira para a seção (primeira faixa que contém; senão a mais próxima). */
export function faixaDePonteiraParaSecao(secaoMm2: number, config?: ConfigFiacaoQuadroEfetiva | ConfigFiacaoQuadro): FaixaPonteiraQuadro {
  const tabela = config && 'ponteiras' in config && Array.isArray(config.ponteiras) && config.ponteiras.length > 0
    ? config.ponteiras
    : TABELA_PONTEIRAS_PADRAO;
  const s = Number.isFinite(secaoMm2) && secaoMm2 > 0 ? secaoMm2 : 1.5;
  const dentro = tabela.find((f) => s >= f.secaoMinMm2 - 1e-9 && s <= f.secaoMaxMm2 + 1e-9);
  if (dentro) return dentro;
  const menor = [...tabela].sort((a, b) => a.secaoMinMm2 - b.secaoMinMm2);
  let melhor = menor[0]!;
  let dist = Math.min(Math.abs(s - melhor.secaoMinMm2), Math.abs(s - melhor.secaoMaxMm2));
  for (const f of menor) {
    const d = s < f.secaoMinMm2 ? f.secaoMinMm2 - s : s > f.secaoMaxMm2 ? s - f.secaoMaxMm2 : 0;
    if (d < dist) { melhor = f; dist = d; }
  }
  return melhor;
}

export interface PonteiraResolvida {
  tipo: string;
  cor: CorFioQuadro;
  comprimentoMm: number;
  material: string;
  faixaId: string;
  diametroMm: number;
}

/** Ponteira efetiva do fio: override do fio sobre a tabela por faixa de seção, com comprimento limitado a 8–12 mm. */
export function ponteiraEfetivaDoFio(
  fio: Pick<FioQuadro, 'secaoMm2' | 'ponteira'>,
  config?: ConfigFiacaoQuadroEfetiva | ConfigFiacaoQuadro,
): PonteiraResolvida {
  const faixa = faixaDePonteiraParaSecao(fio.secaoMm2, config);
  const cor = corValida(fio.ponteira?.cor) ? fio.ponteira!.cor : faixa.cor;
  const comprimentoBruto = Number(fio.ponteira?.comprimentoMm);
  const comprimentoMm = Number.isFinite(comprimentoBruto)
    ? Math.max(COMPRIMENTO_PONTEIRA_MIN_MM, Math.min(COMPRIMENTO_PONTEIRA_MAX_MM, comprimentoBruto))
    : faixa.comprimentoMm;
  const tipo = typeof fio.ponteira?.tipo === 'string' && fio.ponteira.tipo.trim() !== '' ? fio.ponteira.tipo : faixa.tipo;
  const diametroMm = Math.round((diametroExternoDoFio(fio.secaoMm2) * 0.86) * 100) / 100;
  return {
    tipo,
    cor,
    comprimentoMm,
    material: materialDaPonteiraDoFio(cor),
    faixaId: faixa.id,
    diametroMm,
  };
}

/** Lista persistente de fios da instância (aceita o alias legado `fios` na leitura). */
export function fiosDoQuadro(c: Pick<Component, 'fiosQuadro'> & { fios?: FioQuadro[] }): FioQuadro[] {
  if (Array.isArray(c.fiosQuadro)) return c.fiosQuadro;
  if (Array.isArray(c.fios)) return c.fios;
  return [];
}

/** Próximo id estável de fio (`f1`, `f2`…). */
export function proximoIdFioQuadro(fios: readonly Pick<FioQuadro, 'id'>[]): string {
  const usados = new Set(fios.map((f) => f.id));
  let n = 1;
  while (usados.has(`f${n}`)) n += 1;
  return `f${n}`;
}

function funcaoValida(v: unknown): v is FuncaoFioQuadro {
  return typeof v === 'string' && (FUNCOES_FIO_QUADRO as readonly string[]).includes(v);
}

/** Normaliza um fio lido de arquivo: preenche defaults sem apagar overrides. */
export function normalizarFioQuadro(bruto: Partial<FioQuadro>, indice: number): FioQuadro {
  const fonte = bruto as Partial<FioQuadro> & { origem?: string; destino?: string; tipo?: string };
  const id = typeof fonte.id === 'string' && fonte.id.trim() !== '' ? fonte.id : `f${indice + 1}`;
  const funcao: FuncaoFioQuadro = funcaoValida(fonte.funcao)
    ? fonte.funcao
    : fonte.tipo === 'neutro' ? 'neutro' : fonte.tipo === 'terra' ? 'terra' : fonte.tipo === 'fase' ? 'faseR' : 'faseR';
  const secao = Number(fonte.secaoMm2);
  const secaoMm2 = Number.isFinite(secao) && secao > 0 ? secao : 1.5;
  const out: FioQuadro = {
    id,
    de: typeof fonte.de === 'string' ? fonte.de : typeof fonte.origem === 'string' ? fonte.origem : '',
    para: typeof fonte.para === 'string' ? fonte.para : typeof fonte.destino === 'string' ? fonte.destino : '',
    funcao,
    secaoMm2,
  };
  if (corValida(bruto.cor)) out.cor = bruto.cor;
  if (bruto.ponteira && typeof bruto.ponteira === 'object') out.ponteira = { ...bruto.ponteira };
  if (typeof bruto.etiqueta === 'string') out.etiqueta = bruto.etiqueta;
  if (typeof bruto.numero === 'number' && Number.isFinite(bruto.numero)) out.numero = bruto.numero;
  if (typeof bruto.circuitoId === 'string' && bruto.circuitoId.trim() !== '') out.circuitoId = bruto.circuitoId;
  if (typeof bruto.ordem === 'number' && Number.isFinite(bruto.ordem)) out.ordem = bruto.ordem;
  if (typeof bruto.canal === 'string' && bruto.canal.trim() !== '') out.canal = bruto.canal;
  return out;
}

/** Deriva fios físicos das ligações lógicas antigas (`ligacoesQuadro`), preservando ids estáveis e circuito do módulo. */
export function fiosDasLigacoesDoQuadro(p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>, c: Component): FioQuadro[] {
  const ligacoes: readonly LigacaoInternaQuadro[] = Array.isArray(c.ligacoesQuadro) ? c.ligacoesQuadro : [];
  const modulos = new Map((c.modulos ?? []).map((m) => [m.id, m] as const));
  const pontos = new Map(pontosDeConexaoDoQuadro(p, c).map((pt) => [pt.id, pt] as const));
  const moduloDoPonto = (id: string): ModuloQuadro | undefined => {
    const prefixos = ['borne_entrada_', 'borne_saida_', 'borne_comando_', 'borne_neutro_saida_', 'borne_neutro_', 'borne_terra_'];
    for (const pref of prefixos) if (id.startsWith(pref)) {
      const m = modulos.get(id.slice(pref.length));
      if (m) return m;
    }
    return undefined;
  };
  const funcaoDoPonto = (id: string): FuncaoFioQuadro | undefined => pontos.get(id)?.funcao;
  // Quadro montado pela janela: o mesmo número da lista de fios.
  const numero = c.chegadaQuadro ? numeracaoDosFios(p, c) : undefined;
  return ligacoes.map((l, i) => {
    const ma = moduloDoPonto(l.origem);
    const mb = moduloDoPonto(l.destino);
    const fase = (ma ?? mb)?.fase;
    const funcaoPonta = funcaoDoPonto(l.origem) ?? funcaoDoPonto(l.destino);
    const funcao: FuncaoFioQuadro = l.tipo === 'neutro'
      ? 'neutro'
      : l.tipo === 'terra'
        ? 'terra'
        : funcaoPonta && funcaoPonta !== 'neutro' && funcaoPonta !== 'terra'
          ? funcaoPonta
          : fase === 'S' ? 'faseS' : fase === 'T' ? 'faseT' : 'faseR';
    // Do borne de um módulo para a entrada de outro, o condutor é do circuito de quem recebe (proteção geral → disjuntor).
    const doModulo = l.destino.startsWith('borne_entrada_') ? mb?.circuitoId ?? ma?.circuitoId : ma?.circuitoId ?? mb?.circuitoId;
    const circuitoId = doModulo ?? pontos.get(l.origem)?.circuitoId ?? pontos.get(l.destino)?.circuitoId;
    return {
      id: `f_${l.id}`,
      de: l.origem,
      para: l.destino,
      funcao,
      secaoMm2: l.secaoMm2,
      numero: numero?.get(l.id) ?? i + 1,
      etiqueta: String(numero?.get(l.id) ?? i + 1),
      ...(circuitoId !== undefined ? { circuitoId } : {}),
      ...(l.pente ? { pente: l.pente } : {}),
    };
  });
}

/** Fios efetivos para rotear/desenhar: os gravados quando existem; senão derivados das ligações lógicas. */
export function fiosEfetivosDoQuadro(p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>, c: Component): FioQuadro[] {
  const temLista = Array.isArray(c.fiosQuadro) || Array.isArray(c.fios);
  if (temLista) return fiosDoQuadro(c).map((f, i) => normalizarFioQuadro(f, i));
  return fiosDasLigacoesDoQuadro(p, c);
}

/** Rótulo legível do fio: etiqueta gravada, senão número, senão id. */
export function etiquetaDoFio(fio: Pick<FioQuadro, 'id' | 'etiqueta' | 'numero'>, indice = 0): string {
  const t = typeof fio.etiqueta === 'string' ? fio.etiqueta.trim() : '';
  if (t !== '') return t;
  if (typeof fio.numero === 'number' && Number.isFinite(fio.numero)) return String(fio.numero);
  return fio.id || String(indice + 1);
}

/** Seção sugerida para a corrente do módulo (reaproveita a tabela típica do quadro). */
export function secaoSugeridaDoFio(correnteA: number): number {
  const CAP: ReadonlyArray<{ secaoMm2: number; correnteA: number }> = [
    { secaoMm2: 0.5, correnteA: 5 }, { secaoMm2: 1, correnteA: 10 }, { secaoMm2: 1.5, correnteA: 14 },
    { secaoMm2: 2.5, correnteA: 19 }, { secaoMm2: 4, correnteA: 26 }, { secaoMm2: 6, correnteA: 34 },
    { secaoMm2: 10, correnteA: 46 }, { secaoMm2: 16, correnteA: 62 }, { secaoMm2: 25, correnteA: 80 },
    { secaoMm2: 35, correnteA: 99 }, { secaoMm2: 50, correnteA: 119 },
  ];
  const c = Number.isFinite(correnteA) && correnteA > 0 ? correnteA : 0;
  for (const linha of CAP) if (linha.correnteA >= c - 1e-9) return linha.secaoMm2;
  return CAP[CAP.length - 1]!.secaoMm2;
}

/** Seções comerciais disponíveis para o fio (mesma lista do condutor do quadro). */
export const SECOES_FIO_QUADRO = SECOES_CONDUTOR_MM2;

/** Pontos de saída do quadro nos knockouts (topo, fundo e laterais), com posição e direção para dentro do espelho. */
export function pontosDeSaidaDoFioQuadro(
  p: Pick<Project, 'componentFamilies'>,
  c: Component,
): Array<{ id: string; nome: string; posicao: [number, number, number]; direcao: [number, number, number]; fuga: { dx: number; dz: number } }> {
  const dim = dimensoesBasicasDoQuadro(p, c);
  const L = dim.L;
  const A = dim.A;
  const P = dim.P;
  const out: Array<{ id: string; nome: string; posicao: [number, number, number]; direcao: [number, number, number]; fuga: { dx: number; dz: number } }> = [];
  const xs = [L / 5, (2 * L) / 5, (3 * L) / 5, (4 * L) / 5];
  for (let i = 0; i < 4; i++) {
    out.push({ id: `saida_topo_${i + 1}`, nome: `Saída no topo ${i + 1}`, posicao: [xs[i]!, P / 2, A], direcao: [0, 0, 1], fuga: { dx: 0, dz: -12 } });
    out.push({ id: `saida_fundo_${i + 1}`, nome: `Saída no fundo ${i + 1}`, posicao: [xs[i]!, P / 2, 0], direcao: [0, 0, -1], fuga: { dx: 0, dz: 12 } });
  }
  out.push({ id: 'saida_esquerda_1', nome: 'Saída lateral esquerda 1', posicao: [0, P / 2, A * 0.7], direcao: [-1, 0, 0], fuga: { dx: 12, dz: 0 } });
  out.push({ id: 'saida_esquerda_2', nome: 'Saída lateral esquerda 2', posicao: [0, P / 2, A * 0.35], direcao: [-1, 0, 0], fuga: { dx: 12, dz: 0 } });
  out.push({ id: 'saida_direita_1', nome: 'Saída lateral direita 1', posicao: [L, P / 2, A * 0.7], direcao: [1, 0, 0], fuga: { dx: -12, dz: 0 } });
  out.push({ id: 'saida_direita_2', nome: 'Saída lateral direita 2', posicao: [L, P / 2, A * 0.35], direcao: [1, 0, 0], fuga: { dx: -12, dz: 0 } });
  return out;
}

/** É um ponto de saída para fora do quadro (eletroduto ou knockout)? */
export function ehPontoDeSaidaDoFio(id: string, pontos?: ReadonlyMap<string, PontoLigacaoQuadro>): boolean {
  if (id.startsWith('saida_') || id.startsWith('eletroduto_')) return true;
  return pontos?.get(id)?.categoria === 'eletroduto';
}

/** O material existe no catálogo único? (guardas para testes e validação) */
export function materialDoFioExisteNoCatalogo(id: string): boolean {
  return definicaoMaterialUnico(id) !== undefined;
}

/** Material do isolamento do fio usando o catálogo único, por função/cor gravada. */
export function materialDoFioQuadro(fio: Pick<FioQuadro, 'funcao' | 'cor'>, config?: ConfigFiacaoQuadroEfetiva | ConfigFiacaoQuadro): string {
  const cor = corEfetivaDoFio(fio, config);
  return corValida(cor) ? materialDoCondutor({ coresLigacoesQuadro: { fase: cor, neutro: cor, terra: cor } }, 'fase') : MATERIAL_CONDUTOR_POR_COR.vermelho;
}

/** Índice/número amigável de fios por circuito/função (para filtros e listas). */
export function circuitosDosFios(fios: readonly FioQuadro[]): string[] {
  const out = new Set<string>();
  for (const f of fios) if (f.circuitoId) out.add(f.circuitoId);
  return [...out].sort();
}

/** Trilhos e barramentos gravados (auxiliares para interface e testes). */
export function barramentosDaInstancia(c: Pick<Component, 'barramentosQuadro'>): readonly BarramentoQuadro[] {
  return Array.isArray(c.barramentosQuadro) ? c.barramentosQuadro : [];
}

export function trilhosDaInstancia(p: Pick<Project, 'componentFamilies'>, c: Component): TrilhoQuadro[] {
  return trilhosDoQuadro(p, c);
}
