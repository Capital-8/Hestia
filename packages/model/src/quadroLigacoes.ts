/* eslint-disable max-lines -- fiação interna do quadro: pontos, validação, ligação automática e rota ortogonal. */
import type { Component, Id, Project } from './types.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import type { CircuitoEletrico } from './circuitosEletricos.ts';
import { ALTURA_BARRAMENTO_PADRAO_MM,
  LIMITE_CONDUTORES_TERMINAL,
  PASSO_TERMINAL_BARRAMENTO_MM,
  DISTANCIA_BORDA_BARRAMENTO_QUADRO_MM,
  TIPOS_CONDUTOR_QUADRO,
  CORES_CONDUTOR_QUADRO,
  type BarramentoQuadro,
  type CorCondutorQuadro,
  type FuncaoBarramentoQuadro,
  type LigacaoInternaQuadro,
  type TipoCondutorQuadro,
  type TrilhoQuadro,
  type CoresLigacoesQuadro,
} from './quadroTipos.ts';
import { dimensoesBasicasDoQuadro, trilhosDoQuadro, type ProblemaInteriorQuadro } from './quadroTrilhos.ts';
import {
  barramentoPadraoNoLado,
  podePosicionarBarramento,
  barramentosDoQuadro,
  barramentosPadraoNovosDoQuadro,
  ehBarramentoDeFase,
  idDoPontoEntradaBarramento,
  idDoPontoTerminal,
  infoDoBarramento,
  modulosDoBarramentoNoTrilho,
  nomeDaEntradaDoBarramento,
  nomeDoTerminal,
  papelDoTipoBarramento,
  pontosDoBarramento,
  proximoIdBarramentoQuadro,
  terminaisValidosDoBarramento,
} from './quadroBarramentos.ts';
import { ladoDoBarramento } from './quadroBarramentosPosicao.ts';
import {
  bornesDoModuloQuadro, ehModuloPassivoQuadro, type FuncaoBorneQuadro,
} from './quadroBornes.ts';
import type { FuncaoFioQuadro } from './quadroFiacao.ts';
import {
  layoutDosModulosDoQuadro,
  pontosDasEntradasDeEletroduto,
} from './quadroGeometria.ts';
import { ordemDasSaidas } from './quadroFiacaoPontas.ts';

/*
 * Ligações internas (fiação) do quadro de distribuição (ficha elet-quadro-trilhos): catálogo de pontos nomeados
 * (bornes dos módulos, terminais e entradas dos barramentos, entrada geral, entradas de eletroduto e aterramento da
 * carcaça), validações elétricas básicas, ligação automática e rota ortogonal que segue canaletas sem atravessar
 * módulos. Valores típicos de mercado (conferir); sem marcas nem nomes de normas.
 */

export const TIPOS_LIGACAO_QUADRO = TIPOS_CONDUTOR_QUADRO;

export interface PontoLigacaoQuadro {
  id: string;
  nome: string;
  categoria:
    | 'modulo_entrada'
    | 'modulo_saida'
    | 'modulo_neutro'
    | 'modulo_terra'
    | 'modulo_comando'
    | 'barramento'
    | 'barramento_entrada'
    | 'entrada_geral'
    | 'eletroduto'
    | 'terra_carcaca'
    | 'circuito';
  papel: TipoCondutorQuadro;
  moduloId?: Id;
  barramentoId?: string;
  funcaoBarramento?: FuncaoBarramentoQuadro;
  terminal?: number;
  circuitoId?: Id;
  posicao: [number, number, number];
  direcao: [number, number, number];
  /** Direção curta (mm) para sair do ponto e entrar na canaleta da rota (plano frontal). */
  fuga: { dx: number; dz: number };
  /** Rótulo curto do borne no módulo/barramento (L1, L2, L3, N, T1, PE, A1, A2...) para vista e lista de fiação. */
  rotulo?: string;
  /** Polo (1-based) do borne no módulo; ausente nos terminais de barramento/entrada. */
  polo?: number;
  /** Lado do borne no módulo (topo = entrada, base = saída). */
  lado?: 'superior' | 'inferior';
  /** Função elétrica detalhada do ponto (faseR/faseS/faseT/neutro/terra/comando/sinal). */
  funcao?: FuncaoFioQuadro;
  /** Papel do borne no módulo (entrada/saida/neutro/terra/comando/circuito). */
  funcaoBorne?: FuncaoBorneQuadro;
}

export interface PontoLigacaoComModulo extends PontoLigacaoQuadro {
  modulo?: ModuloQuadro;
}

const PONTOS_PADRAO_MODULO = new Set(['CEGO', 'ESPACADOR', 'TAMPA']);

function funcaoDoBarramento(f: FuncaoBarramentoQuadro): FuncaoFioQuadro {
  if (f === 'neutro') return 'neutro';
  if (f === 'terra' || f === 'ponte' || f === 'equipotencial') return 'terra';
  if (f === 'faseS') return 'faseS';
  if (f === 'faseT') return 'faseT';
  return 'faseR';
}

interface PosicaoSaidaCircuito {
  posicao: [number, number];
  lado: 'superior' | 'inferior';
  direcao: [number, number, number];
}

/** Distribui as saídas de circuito no perímetro mais próximo (base e laterais), sem laço pelo topo do espelho. */
function posicoesDeSaidaDeCircuitoMaisProximas(
  dim: { L: number; A: number },
  alvos: ReadonlyArray<readonly [number, number]>,
): PosicaoSaidaCircuito[] {
  const q = alvos.length;
  if (q === 0) return [];
  const inset = Math.min(24, Math.max(6, Math.min(dim.L, dim.A) * 0.12));
  const n = Math.max(4, q * 2);
  // Saídas nas duas laterais, na altura da fileira do disjuntor: o ramal desce curto até a pista horizontal da
  // fileira e segue para a lateral sem cruzar barramentos da base nem dar a volta pelo topo.
  const candidatos: PosicaoSaidaCircuito[] = [];
  for (let i = 0; i < n; i += 1) {
    const f = n === 1 ? 0.5 : i / (n - 1);
    const z = inset + (dim.A - 2 * inset) * f;
    candidatos.push({ posicao: [inset, z], lado: 'inferior', direcao: [-1, 0, 0] });
    candidatos.push({ posicao: [dim.L - inset, z], lado: 'inferior', direcao: [1, 0, 0] });
  }
  const pares: Array<{ alvo: number; cand: number; custo: number }> = [];
  for (let a = 0; a < q; a += 1) {
    const [tx, tz] = alvos[a]!;
    for (let c = 0; c < candidatos.length; c += 1) {
      const [cx, cz] = candidatos[c]!.posicao;
      pares.push({ alvo: a, cand: c, custo: Math.abs(tx - cx) + Math.abs(tz - cz) });
    }
  }
  pares.sort((u, v) => u.custo - v.custo || u.alvo - v.alvo || u.cand - v.cand);
  const escolhidos: Array<PosicaoSaidaCircuito | undefined> = Array.from({ length: q }, () => undefined);
  const usado = new Set<number>();
  let faltam = q;
  for (const par of pares) {
    if (faltam === 0) break;
    if (escolhidos[par.alvo] !== undefined || usado.has(par.cand)) continue;
    escolhidos[par.alvo] = candidatos[par.cand]!;
    usado.add(par.cand);
    faltam -= 1;
  }
  return escolhidos.map((x, i) => x ?? candidatos[i % candidatos.length]!);
}

/** Do lado direito da caixa até o parafuso de aterramento da carcaça: ali as barras curtas não o escondem. */
export const RECUO_DO_TERRA_DA_CAIXA_MM = 36;

/** Todos os pontos nomeados de ligação do interior do quadro, com posição no sistema local (mm). */
export function pontosDeConexaoDoQuadro(
  p: Pick<Project, 'componentFamilies'>,
  c: Component,
  trilhos: readonly TrilhoQuadro[] = trilhosDoQuadro(p, c),
): PontoLigacaoQuadro[] {
  const dim = dimensoesBasicasDoQuadro(p, c);
  const out: PontoLigacaoQuadro[] = [];
  const layout = layoutDosModulosDoQuadro(c.modulos ?? [], dim, trilhos);
  const modulos = new Map((c.modulos ?? []).map((m) => [m.id, m] as const));

  // Bornes reais por módulo (topo = alimentação, base = carga, polos da esquerda para a direita).
  const saidasDeCircuito: Array<{
    modulo: ModuloQuadro;
    borne: ReturnType<typeof bornesDoModuloQuadro>[number];
  }> = [];
  const modulosSemSaidaCircuito = new Set(['DR2P', 'DR4P', 'GERAL', 'SECCIONADOR', 'SECCIONADORA', 'DPS', 'CAIXA_MOLDADA']);
  for (const d of layout) {
    const m = modulos.get(d.moduloId);
    if (!m) continue;
    const bornes = bornesDoModuloQuadro(m, d);
    for (const b of bornes) {
      const categoria: PontoLigacaoQuadro['categoria'] =
        b.funcaoBorne === 'entrada' ? 'modulo_entrada'
          : b.funcaoBorne === 'saida' ? 'modulo_saida'
            : b.funcaoBorne === 'neutro' ? 'modulo_neutro'
              : b.funcaoBorne === 'terra' ? 'modulo_terra'
                : b.funcaoBorne === 'comando' ? 'modulo_comando'
                  : 'modulo_saida';
      out.push({
        id: b.id,
        nome: b.nome,
        categoria,
        papel: b.papel,
        moduloId: m.id,
        ...(m.circuitoId !== undefined ? { circuitoId: m.circuitoId } : {}),
        posicao: b.posicao,
        direcao: b.direcao,
        fuga: b.fuga,
        rotulo: b.rotulo,
        polo: b.polo,
        lado: b.lado,
        funcao: b.funcao,
        funcaoBorne: b.funcaoBorne,
      });
    }
    if (m.circuitoId !== undefined && !modulosSemSaidaCircuito.has(String(m.tipo).toUpperCase()) && c.modulos !== undefined) {
      for (const b of bornes) {
        if (b.funcaoBorne !== 'saida') continue;
        saidasDeCircuito.push({ modulo: m, borne: b });
      }
    }
  }
  // Pontos de saída do circuito no perímetro do espelho: cada polo do disjuntor tem o seu borne de carga no
  // trecho de perímetro mais próximo (base ou laterais), para o ramal descer curto e seguir pela pista horizontal.
  const posicoesSaida = posicoesDeSaidaDeCircuitoMaisProximas(
    { L: dim.L, A: dim.A },
    saidasDeCircuito.map((s) => [s.borne.posicao[0], s.borne.posicao[2]]),
  );
  for (let i = 0; i < saidasDeCircuito.length; i += 1) {
    const { modulo: m, borne: b } = saidasDeCircuito[i]!;
    const pos = posicoesSaida[i]!;
    out.push({
      id: `circuito_${m.circuitoId!}_${m.id}_${b.rotulo}`,
      nome: `Saída do circuito ${m.circuitoId!} · borne ${b.rotulo} (${m.id})`,
      categoria: 'circuito',
      papel: b.papel,
      circuitoId: m.circuitoId!,
      posicao: [pos.posicao[0], dim.P / 2, pos.posicao[1]],
      direcao: pos.direcao,
      fuga: { dx: pos.direcao[0] * 12, dz: pos.direcao[2] * 12 },
      rotulo: `${m.circuitoId!}-${b.rotulo}`,
      funcao: b.funcao,
      funcaoBorne: 'circuito',
    });
  }

  // Barramentos configurados: terminais e ponto de entrada de cada barramento (ids estáveis bus_<id>_t<n>).
  for (const bar of barramentosDoQuadro(c)) {
    if (!bar || typeof bar !== 'object') continue;
    const info = infoDoBarramento(p, c, bar, trilhos);
    for (const pt of pontosDoBarramento(info)) {
      const dx = info.eixo === 'x' ? 0 : (info.xCentroMm < dim.L / 2 ? 10 : -10);
      const dz = info.eixo === 'x' ? (info.zCentroMm < dim.A / 2 ? 10 : -10) : 0;
      const rotulo = pt.entrada ? nomeDaEntradaDoBarramento(bar.funcao) : nomeDoTerminal(bar.funcao, pt.terminal ?? 1);
      out.push({
        id: pt.id,
        nome: pt.entrada ? nomeDaEntradaDoBarramento(bar.funcao) : nomeDoTerminal(bar.funcao, pt.terminal ?? 1),
        categoria: pt.entrada ? 'barramento_entrada' : 'barramento',
        papel: papelDoTipoBarramento(bar.funcao),
        barramentoId: bar.id,
        funcaoBarramento: bar.funcao,
        ...(pt.terminal !== undefined ? { terminal: pt.terminal } : {}),
        posicao: pt.posicao,
        direcao: pt.direcao,
        fuga: { dx, dz },
        rotulo,
        ...(pt.terminal !== undefined ? { polo: pt.terminal } : {}),
        funcao: funcaoDoBarramento(bar.funcao),
      });
    }
  }
  // Entradas de eletroduto da família.
  for (const e of pontosDasEntradasDeEletroduto(p, c, dim)) {
    const dz = e.direcao[2] > 0.2 ? -12 : e.direcao[2] < -0.2 ? 12 : 0;
    const dx = e.direcao[0] > 0.2 ? -12 : e.direcao[0] < -0.2 ? 12 : 0;
    out.push({
      id: e.id,
      nome: e.nome,
      categoria: 'eletroduto',
      papel: 'fase',
      posicao: e.posicao,
      direcao: e.direcao,
      fuga: { dx, dz },
      funcao: 'faseR',
      funcaoBorne: 'entrada',
    });
  }
  // Entrada geral do quadro (fases R/S/T, neutro e terra do alimentador).
  const feedBase: Array<{ id: string; nome: string; rotulo: string; papel: TipoCondutorQuadro; funcao: FuncaoFioQuadro; x: number }> = [
    { id: 'entrada_geral', nome: 'Entrada geral do quadro', rotulo: 'L1', papel: 'fase', funcao: 'faseR', x: dim.L / 2 },
    { id: 'entrada_geral_L2', nome: 'Entrada geral do quadro (fase S)', rotulo: 'L2', papel: 'fase', funcao: 'faseS', x: dim.L / 2 - 28 },
    { id: 'entrada_geral_L3', nome: 'Entrada geral do quadro (fase T)', rotulo: 'L3', papel: 'fase', funcao: 'faseT', x: dim.L / 2 + 28 },
    { id: 'entrada_geral_neutro', nome: 'Entrada geral (neutro)', rotulo: 'N', papel: 'neutro', funcao: 'neutro', x: dim.L / 2 + 14 },
    { id: 'entrada_geral_terra', nome: 'Entrada geral (terra)', rotulo: 'PE', papel: 'terra', funcao: 'terra', x: dim.L / 2 - 14 },
  ];
  for (const f of feedBase) {
    out.push({
      id: f.id,
      nome: f.nome,
      categoria: 'entrada_geral',
      papel: f.papel,
      posicao: [f.x, dim.P / 2, dim.A],
      direcao: [0, 0, 1],
      fuga: { dx: 0, dz: -12 },
      rotulo: f.rotulo,
      funcao: f.funcao,
      funcaoBorne: 'entrada',
    });
  }
  const terraEmCima = barramentosDoQuadro(c).find((b) => b?.funcao === 'terra' && ladoDoBarramento(b) === 'topo');
  // Ponto de aterramento da carcaça/fundo metálico da caixa (símbolo e terminal próprio).
  out.push({
    id: 'terra_carcaca', nome: 'Aterramento da carcaça', categoria: 'terra_carcaca', papel: 'terra',
    // Junto da ponta por onde o alimentador entra na barra de terra: em cima quando há barra de terra ali.
    // Parafuso num prisioneiro saliente, à frente da face das barras deitadas: o condutor chega sem mergulhar atrás delas.
    posicao: [dim.L - RECUO_DO_TERRA_DA_CAIXA_MM, Math.max(4, dim.P - 26), terraEmCima ? dim.A - (terraEmCima.distanciaMm ?? 38) - ALTURA_BARRAMENTO_PADRAO_MM - 6 : 14], direcao: [0, 0, 1], fuga: { dx: 0, dz: 10 },
    rotulo: 'PE', funcao: 'terra', funcaoBorne: 'terra',
  });
  return out;
}

export function pontoPorId(pontos: readonly PontoLigacaoQuadro[], id: string): PontoLigacaoQuadro | undefined {
  return pontos.find((x) => x.id === id);
}

export function moduloDoPonto(pontos: readonly PontoLigacaoQuadro[], id: string): Id | undefined {
  return pontoPorId(pontos, id)?.moduloId;
}

// ---------------------------------------------------------------------------------------------------------------------
// Cores e seções dos condutores
// ---------------------------------------------------------------------------------------------------------------------

export const CORES_PADRAO_CONDUTOR_QUADRO: Readonly<Record<TipoCondutorQuadro, CorCondutorQuadro>> = {
  fase: 'vermelho',
  neutro: 'azul',
  terra: 'verdeAmarelo',
};

export function corDoCondutorConfigurada(c: Pick<Component, 'coresLigacoesQuadro'>, tipo: TipoCondutorQuadro): CorCondutorQuadro {
  const escolhida = c.coresLigacoesQuadro?.[tipo];
  return escolhida && (CORES_CONDUTOR_QUADRO as readonly string[]).includes(escolhida) ? escolhida : CORES_PADRAO_CONDUTOR_QUADRO[tipo];
}

/** Valida o mapa de cores por função (chaves e cores conhecidas); vazio é válido. */
export function coresLigacoesQuadroValidas(cores: CoresLigacoesQuadro | undefined): boolean {
  if (!cores) return true;
  for (const tipo of TIPOS_CONDUTOR_QUADRO) {
    const cor = cores[tipo];
    if (cor !== undefined && !(CORES_CONDUTOR_QUADRO as readonly string[]).includes(cor)) return false;
  }
  return true;
}

/** Atualiza uma ligação interna pelo id (lista nova; histórico cuida do desfazer). */
export function atualizarLigacaoInternaQuadro(
  ligacoes: readonly LigacaoInternaQuadro[],
  id: string,
  patch: Partial<Pick<LigacaoInternaQuadro, 'tipo' | 'secaoMm2'>>,
): LigacaoInternaQuadro[] {
  return ligacoes.map((l) => (l.id === id ? { ...l, ...patch, id: l.id } : l));
}

export const MATERIAL_CONDUTOR_POR_COR: Readonly<Record<CorCondutorQuadro, string>> = {
  vermelho: 'comp_terminal_fase_vermelho',
  azul: 'comp_fio_neutro_azul_claro',
  verde: 'comp_barramento_terra_verde',
  amarelo: 'comp_barramento_terra_faixa_amarela',
  verdeAmarelo: 'comp_fio_terra_verde_amarelo',
  preto: 'comp_terminal_fase_preto',
  branco: 'comp_terminal_fase_branco',
  marrom: 'comp_terminal_fase_marrom',
  cinza: 'comp_aco_zincado_trilho',
};

export function materialDoCondutor(c: Pick<Component, 'coresLigacoesQuadro'>, tipo: TipoCondutorQuadro): string {
  return MATERIAL_CONDUTOR_POR_COR[corDoCondutorConfigurada(c, tipo)] ?? MATERIAL_CONDUTOR_POR_COR.vermelho;
}

/** Cores exibidas no 2D (classes CSS) por função/cor; o modelo só expõe a chave estável. */
export function classeDaCorDoCondutor(c: Pick<Component, 'coresLigacoesQuadro'>, tipo: TipoCondutorQuadro): string {
  return `qm-fio-cor-${corDoCondutorConfigurada(c, tipo)}`;
}

/** Seções comerciais típicas, em mm² (CONFERIR: valores típicos de mercado, editáveis). */ // units-ok: comentário do código, não é texto de interface
export const SECOES_CONDUTOR_MM2 = [0.5, 1, 1.5, 2.5, 4, 6, 10, 16, 25, 35, 50] as const;

/** Capacidade de condução típica por seção, em ampères (CONFERIR: valor típico de mercado). */
export const CAPACIDADE_TIPICA_POR_SECAO_MM2: ReadonlyArray<{ secaoMm2: number; correnteA: number }> = [
  { secaoMm2: 0.5, correnteA: 5 },
  { secaoMm2: 1, correnteA: 10 },
  { secaoMm2: 1.5, correnteA: 14 },
  { secaoMm2: 2.5, correnteA: 19 },
  { secaoMm2: 4, correnteA: 26 },
  { secaoMm2: 6, correnteA: 34 },
  { secaoMm2: 10, correnteA: 46 },
  { secaoMm2: 16, correnteA: 62 },
  { secaoMm2: 25, correnteA: 80 },
  { secaoMm2: 35, correnteA: 99 },
  { secaoMm2: 50, correnteA: 119 },
];

/** Seção sugerida automaticamente pela corrente do módulo (primeira seção comercial com capacidade suficiente). */
export function secaoSugeridaPorCorrenteA(correnteA: number): number {
  const c = Number.isFinite(correnteA) && correnteA > 0 ? correnteA : 0;
  for (const linha of CAPACIDADE_TIPICA_POR_SECAO_MM2) if (linha.correnteA >= c - 1e-9) return linha.secaoMm2;
  return CAPACIDADE_TIPICA_POR_SECAO_MM2[CAPACIDADE_TIPICA_POR_SECAO_MM2.length - 1]!.secaoMm2;
}

/** Capacidade da seção escolhida (seção inexistente usa a comercial imediatamente inferior). */
export function capacidadeDaSecaoA(secaoMm2: number): number {
  if (!Number.isFinite(secaoMm2) || secaoMm2 <= 0) return 0;
  let cap = 0;
  for (const linha of CAPACIDADE_TIPICA_POR_SECAO_MM2) {
    if (linha.secaoMm2 <= secaoMm2 + 1e-9) cap = linha.correnteA;
  }
  return cap;
}

export function secaoSuportaCorrenteA(secaoMm2: number, correnteA: number): boolean {
  return capacidadeDaSecaoA(secaoMm2) + 1e-9 >= correnteA;
}

// ---------------------------------------------------------------------------------------------------------------------
// Validação das ligações internas
// ---------------------------------------------------------------------------------------------------------------------

function circuitosDoModulo(m: ModuloQuadro): string[] {
  const out: string[] = [];
  if (m.circuitoId) out.push(m.circuitoId);
  for (const c of m.circuitosIds ?? []) if (!out.includes(c)) out.push(c);
  return out;
}

/**
 * Corrente que dimensiona a ligação: na ligação entre a saída de um módulo e a entrada de outro (ou de um
 * barramento para a entrada de um módulo), vale a corrente do lado da CARGA (módulo de entrada/destino), não a do
 * alimentador a montante; o alimentador do geral, a saída para barramento/circuito e os terminais sem módulo usam
 * a corrente do módulo presente ou a corrente geral informada.
 */
export function correnteDaConexaoQuadro(
  o: Pick<PontoLigacaoQuadro, 'moduloId' | 'funcaoBorne'> | undefined,
  d: Pick<PontoLigacaoQuadro, 'moduloId' | 'funcaoBorne'> | undefined,
  modulos: ReadonlyMap<Id, ModuloQuadro>,
  fallback: number,
): number {
  const mo = o?.moduloId !== undefined ? modulos.get(o.moduloId) : undefined;
  const md = d?.moduloId !== undefined ? modulos.get(d.moduloId) : undefined;
  const co = mo && Number.isFinite(mo.corrente) ? mo.corrente : 0;
  const cd = md && Number.isFinite(md.corrente) ? md.corrente : 0;
  const entrada = (pt: Pick<PontoLigacaoQuadro, 'funcaoBorne'> | undefined): boolean => pt?.funcaoBorne === 'entrada';
  const saida = (pt: Pick<PontoLigacaoQuadro, 'funcaoBorne'> | undefined): boolean => pt?.funcaoBorne === 'saida';
  if (mo && md) {
    if (entrada(d) && saida(o)) return cd;
    if (entrada(o) && saida(d)) return co;
    return Math.max(co, cd);
  }
  if (md) return entrada(d) ? cd : Math.max(cd, fallback);
  if (mo) return saida(o) ? co : Math.max(co, fallback);
  return fallback;
}

/**
 * Maior seção que o borne recebe, em mm² (valores típicos, conferir na peça usada). A ponta solta de um cabo não tem // units-ok: comentário do código, não é texto de interface
 * limite.
 */
export function secaoMaximaDoBorne(pt: Pick<PontoLigacaoQuadro, 'categoria' | 'funcaoBorne' | 'id' | 'papel'>, m: Pick<ModuloQuadro, 'tipo' | 'corrente'> | undefined): number {
  if (pt.categoria === 'circuito' || pt.categoria === 'entrada_geral') return Infinity;
  if (pt.categoria === 'terra_carcaca' || pt.categoria === 'barramento_entrada') return 50;
  // Barra de distribuição de fase é feita para cabo grosso; nas de neutro e terra, só os dois primeiros parafusos.
  if (pt.categoria === 'barramento') return pt.papel === 'fase' || /_t[12]$/.test(pt.id) ? 50 : 25;
  if (!m || ((pt.funcaoBorne === 'neutro' || pt.funcaoBorne === 'terra') && m.tipo !== 'DPS')) return Infinity;
  if (m.tipo === 'CAIXA_MOLDADA') return 95;
  if (m.tipo === 'DPS') return 35;
  if (m.corrente >= 80) return 50;
  // Geral e diferencial de 40 A para cima têm borne maior que o do disjuntor de circuito (típico, conferir na peça).
  return m.corrente >= 40 && (m.tipo === 'GERAL' || m.tipo === 'SECCIONADOR' || m.tipo === 'DR2P' || m.tipo === 'DR4P') ? 35 : 25;
}

/** Regras de validação da fiação interna, com mensagens claras. */
export function validarLigacoesQuadro(
  p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>,
  c: Component,
  trilhos: readonly TrilhoQuadro[] = trilhosDoQuadro(p, c),
): ProblemaInteriorQuadro[] {
  const out: ProblemaInteriorQuadro[] = [];
  const ligacoes = Array.isArray(c.ligacoesQuadro) ? c.ligacoesQuadro : [];
  if (!Array.isArray(c.ligacoesQuadro)) return out;
  const pontos = pontosDeConexaoDoQuadro(p, c, trilhos);
  const porIdBase = new Map(pontos.map((x) => [x.id, x] as const));
  const porId = { get: (id: string) => porIdBase.get(id) ?? (id.startsWith('bar_') ? porIdBase.get(`bus_${id.slice(4)}`) : undefined) };
  const modulos = new Map((c.modulos ?? []).map((m) => [m.id, m] as const));
  const vistosIds = new Set<string>();
  const pares = new Map<string, string>();
  for (const l of ligacoes) {
    if (!l || typeof l !== 'object') {
      out.push({ codigo: 'quadro-ligacao-invalida', severidade: 'erro', mensagem: 'Ligação interna inválida.' });
      continue;
    }
    const rotulo = l.id || 'ligação';
    if (typeof l.id !== 'string' || l.id.trim() === '') {
      out.push({ codigo: 'quadro-ligacao-id', severidade: 'erro', mensagem: 'A ligação interna precisa de um id.', ligacaoId: l.id });
    } else if (vistosIds.has(l.id)) {
      out.push({ codigo: 'quadro-ligacao-id-duplicado', severidade: 'erro', mensagem: `Id de ligação repetido: ${l.id}.`, ligacaoId: l.id });
    } else vistosIds.add(l.id);
    const o = porId.get(l.origem);
    const d = porId.get(l.destino);
    if (!o || !d) {
      out.push({ codigo: 'quadro-ligacao-ponta', severidade: 'erro', mensagem: `A ligação "${rotulo}" aponta para um ponto que não existe.`, ligacaoId: l.id });
      continue;
    }
    if (l.origem === l.destino) {
      out.push({ codigo: 'quadro-ligacao-ponta', severidade: 'erro', mensagem: `A ligação "${rotulo}" liga um ponto nele mesmo.`, ligacaoId: l.id });
      continue;
    }
    if (!TIPOS_CONDUTOR_QUADRO.includes(l.tipo)) {
      out.push({ codigo: 'quadro-ligacao-tipo', severidade: 'erro', mensagem: `A ligação "${rotulo}" tem tipo de condutor inválido.`, ligacaoId: l.id });
    }
    if (typeof l.secaoMm2 !== 'number' || !Number.isFinite(l.secaoMm2) || l.secaoMm2 <= 0) {
      out.push({ codigo: 'quadro-ligacao-secao', severidade: 'erro', mensagem: `A ligação "${rotulo}" precisa de uma seção de condutor maior que zero (mm²).`, ligacaoId: l.id }); // units-ok: seção de condutor em mm², unidade fixa de bitola (valores comerciais)
    }
    const chavePar = [l.origem, l.destino].sort().join('|');
    if (pares.has(chavePar)) {
      out.push({ codigo: 'quadro-ligacao-duplicada', severidade: 'erro', mensagem: `Ligação duplicada entre "${o.nome}" e "${d.nome}" (já existe "${pares.get(chavePar)}").`, ligacaoId: l.id });
    } else pares.set(chavePar, l.id);
    // Saída ligada a outra saída: curto.
    if (o.categoria === 'modulo_saida' && d.categoria === 'modulo_saida') {
      out.push({ codigo: 'quadro-ligacao-curto', severidade: 'erro', mensagem: `Curto: a ligação "${rotulo}" une duas saídas (${o.nome} e ${d.nome}).`, ligacaoId: l.id });
    }
    const ligacaoGenerica = o.funcaoBarramento === 'ponte' || d.funcaoBarramento === 'ponte' || o.funcaoBarramento === 'outro' || d.funcaoBarramento === 'outro';
    // Fase ligada a neutro.
    if (!ligacaoGenerica && ((o.papel === 'fase' && d.papel === 'neutro') || (o.papel === 'neutro' && d.papel === 'fase'))) {
      out.push({ codigo: 'quadro-ligacao-fase-neutro', severidade: 'erro', mensagem: `Ligação "${rotulo}" une fase a neutro (${o.nome} × ${d.nome}).`, ligacaoId: l.id });
    }
    // Neutro e terra nunca ligados entre si dentro do quadro.
    if (!ligacaoGenerica && ((o.papel === 'neutro' && d.papel === 'terra') || (o.papel === 'terra' && d.papel === 'neutro'))) {
      out.push({ codigo: 'quadro-ponte-neutro-terra', severidade: 'aviso', mensagem: `Ponte indevida: neutro e terra não podem ser ligados entre si dentro do quadro (${o.nome} × ${d.nome}).`, ligacaoId: l.id });
    }
    // Seção abaixo da corrente exigida pela ligação (lado da carga quando há entrada de módulo a jusante).
    const corrente = correnteDaConexaoQuadro(o, d, modulos, 0);
    const moduloDo = (pt: PontoLigacaoQuadro): ModuloQuadro | undefined => (pt.moduloId === undefined ? undefined : modulos.get(pt.moduloId));
    // A derivação do DPS não leva a carga; um fio já na maior seção que o borne recebe é aviso da conferência, não erro.
    // O dente de um pente não é um fio: a barra dele é dimensionada pela fonte.
    const noLimite = Boolean(l.pente) || [o, d].some((pt) => moduloDo(pt)?.tipo === 'DPS') || l.secaoMm2 >= Math.min(secaoMaximaDoBorne(o, moduloDo(o)), secaoMaximaDoBorne(d, moduloDo(d)));
    if (!noLimite && corrente > 0 && typeof l.secaoMm2 === 'number' && Number.isFinite(l.secaoMm2) && l.secaoMm2 > 0 && !secaoSuportaCorrenteA(l.secaoMm2, corrente)) {
      out.push({
        codigo: 'quadro-ligacao-secao-baixa',
        severidade: 'erro',
        mensagem: `A ligação "${rotulo}" usa seção ${l.secaoMm2} mm² abaixo da corrente do módulo (${corrente} A); use ao menos ${secaoSugeridaPorCorrenteA(corrente)} mm².`, // units-ok: seção de condutor em mm², unidade fixa de bitola (valores comerciais)
        ligacaoId: l.id,
      });
    }
  }
  // Ponto de aterramento da carcaça: neutro e terra nunca se tocam (também por barramento).
  for (const l of ligacoes) {
    if (!l || typeof l !== 'object') continue;
    const o = porId.get(l.origem);
    const d = porId.get(l.destino);
    if (!o || !d) continue;
    if (o.id === 'terra_carcaca' && d.papel === 'neutro') {
      out.push({ codigo: 'quadro-ponte-neutro-terra', severidade: 'aviso', mensagem: `Ponte indevida: ${d.nome} (neutro) ligado à carcaça.`, ligacaoId: l.id });
    }
    if (d.id === 'terra_carcaca' && o.papel === 'neutro') {
      out.push({ codigo: 'quadro-ponte-neutro-terra', severidade: 'aviso', mensagem: `Ponte indevida: ${o.nome} (neutro) ligado à carcaça.`, ligacaoId: l.id });
    }
  }
  // Módulo sem alimentação (entrada de fase sem nenhuma ligação) e DPS sem terra.
  const ligados = new Set<string>();
  for (const l of ligacoes) {
    if (!l || typeof l !== 'object') continue;
    ligados.add(l.origem);
    ligados.add(l.destino);
  }
  for (const m of c.modulos ?? []) {
    if (PONTOS_PADRAO_MODULO.has(m.tipo)) continue;
    if (!ligados.has(`borne_entrada_${m.id}`)) {
      out.push({ codigo: 'quadro-modulo-sem-alimentacao', severidade: 'aviso', mensagem: `O módulo "${m.rotulo?.trim() || m.id}" está sem alimentação no borne de entrada.`, moduloId: m.id });
    }
    if (m.tipo === 'DPS') {
      const terraLigado = ligacoes.some((l) => {
        if (!l || typeof l !== 'object') return false;
        if (l.origem !== `borne_terra_${m.id}` && l.destino !== `borne_terra_${m.id}`) return false;
        const outro = porId.get(l.origem === `borne_terra_${m.id}` ? l.destino : l.origem);
        return outro?.papel === 'terra';
      });
      if (!terraLigado) {
        out.push({ codigo: 'quadro-dps-sem-terra', severidade: 'aviso', mensagem: `O DPS "${m.rotulo?.trim() || m.id}" está sem ligação de terra.`, moduloId: m.id });
      }
    }
  }
  // DR com neutro de circuito ligado depois dele ao barramento errado.
  for (const dr of c.modulos ?? []) {
    if (dr.tipo !== 'DR2P' && dr.tipo !== 'DR4P') continue;
    const protegidos = circuitosDoModulo(dr);
    if (protegidos.length === 0) continue;
    const saidaDrId = `borne_neutro_saida_${dr.id}`;
    const paraBarra = ligacoes.find((l) => {
      if (!l || typeof l !== 'object') return false;
      if (l.origem !== saidaDrId && l.destino !== saidaDrId) return false;
      const outro = porId.get(l.origem === saidaDrId ? l.destino : l.origem);
      return outro?.categoria === 'barramento' || outro?.categoria === 'barramento_entrada';
    });
    const barraAjusanteId = paraBarra
      ? porId.get(paraBarra.origem === saidaDrId ? paraBarra.destino : paraBarra.origem)?.barramentoId
      : undefined;
    if (!barraAjusanteId) {
      out.push({
        codigo: 'quadro-dr-neutro-sem-barramento',
        severidade: 'aviso',
        mensagem: `O DR "${dr.rotulo?.trim() || dr.id}" não tem o neutro de saída ligado ao barramento de neutro a jusante.`,
        moduloId: dr.id,
      });
      continue;
    }
    for (const m of c.modulos ?? []) {
      // O próprio DR guarda a lista dos circuitos: o neutro de ENTRADA dele vai mesmo na barra geral.
      if (m.tipo === 'DR2P' || m.tipo === 'DR4P') continue;
      const cirs = circuitosDoModulo(m);
      const protegido = cirs.some((x) => protegidos.includes(x));
      if (!protegido) continue;
      const pontoNeutro = `borne_neutro_${m.id}`;
      for (const l of ligacoes) {
        if (!l || typeof l !== 'object') continue;
        if (l.origem !== pontoNeutro && l.destino !== pontoNeutro) continue;
        const outro = porId.get(l.origem === pontoNeutro ? l.destino : l.origem);
        if (!outro || (outro.categoria !== 'barramento' && outro.categoria !== 'barramento_entrada')) continue;
        if (outro.barramentoId && outro.barramentoId !== barraAjusanteId) {
          out.push({
            codigo: 'quadro-dr-neutro-barramento-errado',
            severidade: 'erro',
            mensagem: `O neutro do circuito do módulo "${m.rotulo?.trim() || m.id}" protegido pelo DR "${dr.rotulo?.trim() || dr.id}" está num barramento diferente do barramento a jusante do DR.`,
            ligacaoId: l.id,
            moduloId: m.id,
          });
        }
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Ligação automática (distribui circuitos em ordem, agrupa por DR)
// ---------------------------------------------------------------------------------------------------------------------

export interface ResumoLigacaoAutomatica {
  ligacoes: number;
  circuitos: number;
  barramentos: number;
  terminaisUsados: number;
  drs: number;
  barramentosCriados: number;
}

export interface ResultadoLigacaoAutomatica {
  barramentos: BarramentoQuadro[];
  ligacoes: LigacaoInternaQuadro[];
  resumo: ResumoLigacaoAutomatica;
  avisos: string[];
}

function novaLigacaoId(usados: Set<string>): string {
  let n = 1;
  while (usados.has(`l${n}`)) n += 1;
  usados.add(`l${n}`);
  return `l${n}`;
}

/**
 * Escolhe o terminal do barramento para o próximo condutor: o primeiro com espaço livre; quando todos os terminais
 * já chegaram ao limite, distribui pelo terminal de menor contagem (em vez de concentrar todos no terminal 1).
 */
export function escolherTerminalDoBarramento(
  ocupacao: ReadonlyMap<number, number>,
  total: number,
  limite: number,
): { terminal: number; excedeu: boolean; quantidade: number } {
  const n = Math.max(1, Math.floor(Number.isFinite(total) ? total : 1));
  for (let t = 1; t <= n; t++) {
    const atual = ocupacao.get(t) ?? 0;
    if (atual < limite) return { terminal: t, excedeu: false, quantidade: atual + 1 };
  }
  let terminal = 1;
  let menor = ocupacao.get(1) ?? 0;
  for (let t = 2; t <= n; t++) {
    const atual = ocupacao.get(t) ?? 0;
    if (atual < menor) {
      menor = atual;
      terminal = t;
    }
  }
  return { terminal, excedeu: true, quantidade: menor + 1 };
}

/** Ligação automática sugerida: usa a LISTA de barramentos (neutro/terra mais próximo com terminal livre, ponte entre dois barramentos). */
export function ligarAutomaticamenteQuadro(p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>, c: Component): ResultadoLigacaoAutomatica {
  const dim = dimensoesBasicasDoQuadro(p, c);
  const trilhos = trilhosDoQuadro(p, c);
  const modulos = [...(c.modulos ?? [])];
  const circuitos: CircuitoEletrico[] = Object.values(p.circuitosEletricos ?? {}).filter((x) => x.quadroId === c.id);
  const avisos: string[] = [];
  let barramentos = [...barramentosDoQuadro(c)].map((b) => ({ ...b }));
  let barramentosCriados = 0;
  if (barramentos.length === 0) {
    barramentos = barramentosPadraoNovosDoQuadro(dim).map((b) => ({ ...b }));
    barramentosCriados += barramentos.length;
  }
  const usadosIdsBar = new Set(barramentos.map((b) => b.id));
  const infosCache = new Map<string, ReturnType<typeof infoDoBarramento>>();
  const infoDe = (b: BarramentoQuadro): ReturnType<typeof infoDoBarramento> => {
    const guardada = infosCache.get(b.id);
    if (guardada) return guardada;
    const info = infoDoBarramento(p, c, b, trilhos);
    infosCache.set(b.id, info);
    return info;
  };
  const criarBar = (funcao: FuncaoBarramentoQuadro, terminais: number, origemDrId?: string): BarramentoQuadro => {
    let id = proximoIdBarramentoQuadro([...usadosIdsBar]);
    while (usadosIdsBar.has(id)) id = proximoIdBarramentoQuadro([...usadosIdsBar, id]);
    usadosIdsBar.add(id);
    // O barramento novo cabe em meia largura (neutro de um lado, terra do outro), nunca mais largo que a caixa.
    const porMeiaLargura = Math.floor((dim.L / 2 - DISTANCIA_BORDA_BARRAMENTO_QUADRO_MM - 4) / PASSO_TERMINAL_BARRAMENTO_MM);
    const n = Math.max(4, Math.min(36, porMeiaLargura, Math.round(terminais)));
    const base = barramentoPadraoNoLado({ L: dim.L, A: dim.A }, funcao, id, 'base', n);
    let novo: BarramentoQuadro = {
      ...base,
      terminais: n,
      ...(origemDrId !== undefined ? { origemDrId } : {}),
    };
    // A barra do diferencial é uma a mais: procura lugar que não fique por cima das outras.
    if (origemDrId !== undefined) {
      const quadro = { ...c, barramentosQuadro: barramentos };
      // Primeiro um pouco afastada da lateral: por ali desce o fio que aterra a caixa.
      const xs = [(base.xMm ?? dim.L / 2) + 24, base.xMm ?? dim.L / 2, dim.L / 2, dim.L - (base.xMm ?? dim.L / 2)];
      // Até dois trilhos, a barra fica acima das gerais (os neutros sobem aos circuitos sem cruzar os terras); com
      // vários, junto à borda de baixo, onde os condutores das outras fileiras não passam por cima dela.
      // Sem lugar acima, fica sob o terra deixando o vão das saídas (10 mm acima da borda padrão).
      const alturas = trilhos.length > 2 ? [10, 0, 16, 32, 48, 64] : [48, 64, 32, 16, 10, 0];
      const lugares = alturas.flatMap((k) => xs.map((xMm): BarramentoQuadro => ({ ...novo, xMm, zMm: (base.zMm ?? 0) + k, distanciaMm: (base.distanciaMm ?? 0) + k })));
      novo = lugares.find((q) => podePosicionarBarramento(p, quadro, q, trilhos).ok) ?? novo;
    }
    barramentos.push(novo);
    barramentosCriados += 1;
    return novo;
  };

  const usadosLig = new Set<string>();
  const ligacoes: LigacaoInternaQuadro[] = [];
  const pares = new Set<string>();
  const modulosPorId = new Map(modulos.map((m) => [m.id, m] as const));
  const moduloDePontoId = (id: string): ModuloQuadro | undefined => {
    const prefixos = ['borne_entrada_', 'borne_saida_', 'borne_comando_', 'borne_neutro_saida_', 'borne_neutro_entrada_', 'borne_neutro_', 'borne_terra_'];
    for (const pref of prefixos) {
      if (!id.startsWith(pref)) continue;
      const m = modulosPorId.get(id.slice(pref.length));
      if (m) return m;
    }
    return undefined;
  };
  const correntesDosPontos = (origem: string, destino: string): number => {
    let maior = 0;
    for (const id of [origem, destino]) {
      const m = moduloDePontoId(id);
      if (m && Number.isFinite(m.corrente)) maior = Math.max(maior, m.corrente);
    }
    return maior;
  };
  const correnteGeral = Math.max(16, ...modulos.filter((m) => ['GERAL', 'SECCIONADOR'].includes(m.tipo)).map((m) => m.corrente), ...modulos.map((m) => m.corrente));
  const adicionar = (origem: string, destino: string, tipo: TipoCondutorQuadro, corrente = 0): LigacaoInternaQuadro | null => {
    if (!origem || !destino || origem === destino) return null;
    const chave = [origem, destino].sort().join('|');
    if (pares.has(chave)) return null;
    pares.add(chave);
    const cMax = correnteDaConexaoQuadro(porPontoId.get(origem), porPontoId.get(destino), modulosPorId, Math.max(corrente, correntesDosPontos(origem, destino)));
    const lig: LigacaoInternaQuadro = {
      id: novaLigacaoId(usadosLig),
      origem,
      destino,
      tipo,
      secaoMm2: secaoSugeridaPorCorrenteA(cMax > 0 ? cMax : correnteGeral),
    };
    ligacoes.push(lig);
    return lig;
  };

  // Posição dos pontos dos módulos e da entrada para escolher o barramento mais próximo.
  const pontosBase = pontosDeConexaoDoQuadro(p, c, trilhos);
  const porPontoId = new Map(pontosBase.map((pt) => [pt.id, pt] as const));
  const posPorPonto = new Map(pontosBase.map((pt) => [pt.id, pt.posicao] as const));
  const posDe = (pontoId: string): [number, number, number] => posPorPonto.get(pontoId) ?? [dim.L / 2, dim.P / 2, dim.A / 2];
  const dist2 = (a: [number, number, number], b: { x: number; z: number }): number => {
    const dx = a[0] - b.x;
    const dz = a[2] - b.z;
    return dx * dx + dz * dz;
  };
  const pontosPorModulo = new Map<Id, PontoLigacaoQuadro[]>();
  for (const pt of pontosBase) {
    if (pt.moduloId === undefined) continue;
    const lista = pontosPorModulo.get(pt.moduloId) ?? [];
    lista.push(pt);
    pontosPorModulo.set(pt.moduloId, lista);
  }
  const bornesDe = (m: ModuloQuadro): PontoLigacaoQuadro[] => pontosPorModulo.get(m.id) ?? [];
  const acharBorne = (m: ModuloQuadro, tipo: FuncaoBorneQuadro, funcao?: FuncaoFioQuadro): PontoLigacaoQuadro | undefined =>
    bornesDe(m).find((pt) => pt.funcaoBorne === tipo && (funcao === undefined || pt.funcao === funcao));
  const entradasDe = (m: ModuloQuadro): PontoLigacaoQuadro[] => bornesDe(m).filter((pt) => pt.funcaoBorne === 'entrada');
  const saidasDe = (m: ModuloQuadro): PontoLigacaoQuadro[] => bornesDe(m).filter((pt) => pt.funcaoBorne === 'saida');
  const terrasDe = (m: ModuloQuadro): PontoLigacaoQuadro[] => bornesDe(m).filter((pt) => pt.funcaoBorne === 'terra');
  const ocupados = new Map<string, Map<number, number>>();
  const livreNaBarra = (bar: BarramentoQuadro): boolean => {
    const total = terminaisValidosDoBarramento(bar.terminais) ? bar.terminais : 4;
    let mapa = ocupados.get(bar.id);
    if (!mapa) { mapa = new Map(); ocupados.set(bar.id, mapa); }
    for (let t = 1; t <= total; t++) if ((mapa.get(t) ?? 0) < LIMITE_CONDUTORES_TERMINAL) return true;
    return false;
  };
  /** Terminal com vaga mais perto do ponto que vai ligar (menor fio); sem vaga nenhuma, o menos carregado. */
  const terminalPerto = (bar: BarramentoQuadro, mapa: ReadonlyMap<number, number>, alvo: [number, number, number]) => {
    const info = infoDe(bar);
    const eixo = info.eixo === 'x' ? 0 : 2;
    let melhor: { terminal: number; excedeu: boolean; quantidade: number } | null = null;
    let menor = Infinity;
    for (const pt of pontosDoBarramento(info)) {
      if (pt.terminal === undefined || (mapa.get(pt.terminal) ?? 0) >= LIMITE_CONDUTORES_TERMINAL) continue;
      const d = Math.abs(pt.posicao[eixo] - alvo[eixo]);
      if (d < menor - 1e-6) { menor = d; melhor = { terminal: pt.terminal, excedeu: false, quantidade: (mapa.get(pt.terminal) ?? 0) + 1 }; }
    }
    return melhor;
  };
  const alocarEm = (bar: BarramentoQuadro, alvo?: [number, number, number]): number => {
    const total = terminaisValidosDoBarramento(bar.terminais) ? bar.terminais : 4;
    let mapa = ocupados.get(bar.id);
    if (!mapa) { mapa = new Map(); ocupados.set(bar.id, mapa); }
    const escolha = (alvo ? terminalPerto(bar, mapa, alvo) : null) ?? escolherTerminalDoBarramento(mapa, total, LIMITE_CONDUTORES_TERMINAL);
    mapa.set(escolha.terminal, escolha.quantidade);
    if (escolha.excedeu) {
      avisos.push(`O barramento "${bar.rotulo?.trim() || bar.id}" passou de ${LIMITE_CONDUTORES_TERMINAL} condutores no terminal ${nomeDoTerminal(bar.funcao, escolha.terminal)}.`);
    }
    return escolha.terminal;
  };
  const escolherBarra = (
    predicado: (b: BarramentoQuadro) => boolean,
    pos: [number, number, number],
    criarSeVazio: () => BarramentoQuadro,
  ): BarramentoQuadro => {
    let candidatas = barramentos.filter((b) => b && typeof b === 'object' && predicado(b) && livreNaBarra(b));
    // Com barras em cima e embaixo, o circuito usa a do lado por onde sai (a mesma regra das bocas).
    const doLado = candidatas.filter((b) => infoDe(b).lado === (pos[2] > dim.A / 2 + 1 ? 'topo' : 'base'));
    if (doLado.length > 0 && candidatas.some((b) => infoDe(b).lado === 'topo') && candidatas.some((b) => infoDe(b).lado === 'base')) candidatas = doLado;
    if (candidatas.length === 0) return criarSeVazio();
    candidatas.sort((a, b) => {
      const ia = infoDe(a);
      const ib = infoDe(b);
      return dist2(pos, { x: ia.xCentroMm, z: ia.zCentroMm }) - dist2(pos, { x: ib.xCentroMm, z: ib.zCentroMm }) || a.id.localeCompare(b.id);
    });
    return candidatas[0]!;
  };
  /** Onde o módulo do ponto está: x do próprio borne e altura do meio do módulo. */
  const lugarDe = (pontoId: string): [number, number, number] => {
    const pt = porPontoId.get(pontoId);
    const pos = posDe(pontoId);
    const doModulo = pt?.moduloId === undefined ? [] : pontosPorModulo.get(pt.moduloId) ?? [];
    if (doModulo.length === 0) return pos;
    const zs = doModulo.map((q) => q.posicao[2]);
    return [pos[0], pos[1], (Math.min(...zs) + Math.max(...zs)) / 2];
  };
  // Neutro e terra de circuito terminam na boca do eletroduto: o terminal bom é o que está em cima dela.
  const comCircuito = modulos.filter((m) => m.circuitoId !== undefined && !['DR2P', 'DR4P', 'GERAL', 'SECCIONADOR', 'DPS'].includes(m.tipo) && bornesDe(m).length > 0);
  const saidas = ordemDasSaidas(
    comCircuito.map((m) => { const [x, , z] = lugarDe(bornesDe(m)[0]!.id); return { id: m.id, x, z }; }),
    modulos.filter((m) => bornesDe(m).length > 0).map((m) => lugarDe(bornesDe(m)[0]!.id)[2]),
    dim.L, dim.A,
  );
  const xDaSaida = new Map<Id, number>();
  for (const lista of [saidas.cima, saidas.baixo]) lista.forEach((id, k) => xDaSaida.set(id, 17 + ((k + 0.5) / lista.length) * (dim.L - 34)));
  const alvoNaBarra = (barra: BarramentoQuadro, pontoModulo: string): [number, number, number] => {
    const [x, y, z] = lugarDe(pontoModulo);
    const modulo = porPontoId.get(pontoModulo)?.moduloId;
    const info = infoDe(barra);
    if (info.eixo !== 'x' || modulo === undefined) return [x, y, z];
    // Proteção sem saída de circuito desce pelo corredor lateral: usa a ponta da barra desse lado, sem cruzar as bocas.
    const semSaida = barra.funcao === 'terra' || info.lado === 'base' ? (x < dim.L / 2 ? 0 : dim.L) : x;
    return [xDaSaida.get(modulo) ?? semSaida, y, z];
  };
  const ligarNoTerminal = (barra: BarramentoQuadro, pontoModulo: string, tipo: TipoCondutorQuadro, corrente: number): void => {
    const t = alocarEm(barra, alvoNaBarra(barra, pontoModulo));
    adicionar(idDoPontoTerminal(barra.id, t), pontoModulo, tipo, corrente);
  };

  // Garante ao menos um neutro e um terra na lista (o quadro novo já nasce com os dois).
  if (!barramentos.some((b) => b.funcao === 'neutro')) criarBar('neutro', Math.max(8, circuitos.length + 1));
  if (!barramentos.some((b) => b.funcao === 'terra')) criarBar('terra', Math.max(8, circuitos.length + modulos.length + 2));

  const drs = modulos.filter((m) => m.tipo === 'DR2P' || m.tipo === 'DR4P');
  const barraDrPorDr = new Map<Id, BarramentoQuadro>();
  for (const dr of drs) {
    const protegidos = circuitosDoModulo(dr);
    if (protegidos.length === 0) continue;
    const barra = barramentos.find((b) => b.funcao === 'neutro' && b.origemDrId === dr.id)
      ?? criarBar('neutro', Math.max(4, protegidos.length + 1), dr.id);
    barraDrPorDr.set(dr.id, barra);
  }
  const geral = modulos.find((m) => m.tipo === 'GERAL') ?? modulos.find((m) => m.tipo === 'SECCIONADOR') ?? modulos.find((m) => m.tipo === 'CAIXA_MOLDADA');
  const potenciais = modulos.filter((m) => !PONTOS_PADRAO_MODULO.has(m.tipo) && !ehModuloPassivoQuadro(m.tipo) && bornesDe(m).length > 0 && m.tipo !== 'TOMADA_DIN' && m.tipo !== 'RELE_IMPULSO');
  const fonteFase = geral ?? potenciais[0];
  const drDoModulo = (m: ModuloQuadro): ModuloQuadro | undefined => {
    const cirs = circuitosDoModulo(m);
    if (cirs.length === 0) return undefined;
    return drs.find((dr) => cirs.some((cir) => circuitosDoModulo(dr).includes(cir)));
  };
  const funcaoAlvoBarra = (f: FuncaoBarramentoQuadro): FuncaoFioQuadro | undefined => {
    if (!ehBarramentoDeFase(f)) return undefined;
    return f === 'faseS' ? 'faseS' : f === 'faseT' ? 'faseT' : 'faseR';
  };
  const barrasDeFase = barramentos.filter((b) => b && typeof b === 'object' && ehBarramentoDeFase(b.funcao));
  const temBarraDaFase = (funcao: FuncaoFioQuadro): boolean => barrasDeFase.some((b) => funcaoAlvoBarra(b.funcao) === funcao || (funcao === 'faseR' && b.funcao === 'fase'));
  const escolherBarraDaFase = (m: ModuloQuadro, funcao: FuncaoFioQuadro, pontoId: string): BarramentoQuadro | undefined => {
    if (!temBarraDaFase(funcao)) return undefined;
    const alvo: FuncaoBarramentoQuadro = funcao === 'faseS' ? 'faseS' : funcao === 'faseT' ? 'faseT' : 'faseR';
    return escolherBarra(
      (b) => b.funcao === alvo || (funcao === 'faseR' && b.funcao === 'fase'),
      posDe(pontoId),
      () => criarBar(alvo, Math.max(8, m.polos + 2)),
    );
  };

  // Entradas do alimentador nos barramentos mais próximos.
  const barraNeutroEntrada = escolherBarra(
    (b) => b.funcao === 'neutro' && b.origemDrId === undefined,
    posDe('entrada_geral_neutro'),
    () => criarBar('neutro', Math.max(8, circuitos.length + 1)),
  );
  const entradaNeutroGeral = geral ? acharBorne(geral, 'entrada', 'neutro') : undefined;
  const saidaNeutroGeral = geral ? acharBorne(geral, 'saida', 'neutro') : undefined;
  if (geral && entradaNeutroGeral && saidaNeutroGeral) {
    adicionar('entrada_geral_neutro', entradaNeutroGeral.id, 'neutro', correnteGeral);
    adicionar(saidaNeutroGeral.id, idDoPontoEntradaBarramento(barraNeutroEntrada.id), 'neutro', correnteGeral);
  } else {
    adicionar('entrada_geral_neutro', idDoPontoEntradaBarramento(barraNeutroEntrada.id), 'neutro', correnteGeral);
  }
  const barraTerraEntrada = escolherBarra(
    (b) => b.funcao === 'terra',
    posDe('terra_carcaca'),
    () => criarBar('terra', Math.max(8, circuitos.length + modulos.length + 2)),
  );
  // O terra da chegada vai direto à barra; a caixa deriva dela por um parafuso (ligados depois das fases).
  const parafusoDaCaixa = idDoPontoTerminal(barraTerraEntrada.id, alocarEm(barraTerraEntrada, posDe('terra_carcaca')));

  // Alimentação do geral/seccionador/fonte de fase: cada polo de entrada recebe a fase correspondente do alimentador.
  if (fonteFase) {
    for (const pt of entradasDe(fonteFase)) {
      if (pt.funcao === 'neutro') {
        if (fonteFase.id === geral?.id) adicionar('entrada_geral_neutro', pt.id, 'neutro', fonteFase.corrente);
        continue;
      }
      const feedId = pt.funcao === 'faseS' ? 'entrada_geral_L2' : pt.funcao === 'faseT' ? 'entrada_geral_L3' : 'entrada_geral';
      if (porPontoId.has(feedId)) adicionar(feedId, pt.id, 'fase', fonteFase.corrente);
    }
  }
  // Geral/fonte → barramentos de fase (cada polo do geral alimenta a barra da sua fase).
  for (const b of barrasDeFase) {
    const funcaoBarra = funcaoAlvoBarra(b.funcao);
    if (funcaoBarra === undefined || !fonteFase) continue;
    const saida = acharBorne(fonteFase, 'saida', funcaoBarra) ?? (b.funcao === 'fase' ? acharBorne(fonteFase, 'saida', 'faseR') : undefined);
    if (saida) adicionar(saida.id, idDoPontoEntradaBarramento(b.id), 'fase', fonteFase.corrente);
  }
  // Alimentação das entradas de cada módulo, polo a polo, pela fase elétrica do borne.
  for (const m of potenciais) {
    if (m.id === fonteFase?.id) continue;
    const ehDr = m.tipo === 'DR2P' || m.tipo === 'DR4P';
    const drPai = ehDr ? undefined : drDoModulo(m);
    for (const pt of entradasDe(m)) {
      if (pt.funcao !== 'faseR' && pt.funcao !== 'faseS' && pt.funcao !== 'faseT') continue;
      const funcaoFase = pt.funcao;
      if (ehDr) {
        const barra = escolherBarraDaFase(m, funcaoFase, pt.id);
        if (barra) {
          ligarNoTerminal(barra, pt.id, 'fase', m.corrente);
          continue;
        }
        const saidaFonte = fonteFase ? acharBorne(fonteFase, 'saida', funcaoFase) : undefined;
        if (saidaFonte && fonteFase) {
          adicionar(saidaFonte.id, pt.id, 'fase', Math.max(m.corrente, fonteFase.corrente));
          continue;
        }
        const feedId = funcaoFase === 'faseS' ? 'entrada_geral_L2' : funcaoFase === 'faseT' ? 'entrada_geral_L3' : 'entrada_geral';
        if (porPontoId.has(feedId)) adicionar(feedId, pt.id, 'fase', m.corrente);
        continue;
      }
      if (drPai) {
        const saidaDr = acharBorne(drPai, 'saida', funcaoFase);
        if (saidaDr) {
          adicionar(saidaDr.id, pt.id, 'fase', Math.max(m.corrente, drPai.corrente));
          continue;
        }
      }
      const barra = escolherBarraDaFase(m, funcaoFase, pt.id);
      if (barra) {
        ligarNoTerminal(barra, pt.id, 'fase', m.corrente);
        continue;
      }
      const pai = drPai ?? fonteFase;
      const saidaPai = pai ? acharBorne(pai, 'saida', funcaoFase) : undefined;
      if (saidaPai && pai) {
        adicionar(saidaPai.id, pt.id, 'fase', Math.max(m.corrente, pai.corrente));
        continue;
      }
      const feedId = funcaoFase === 'faseS' ? 'entrada_geral_L2' : funcaoFase === 'faseT' ? 'entrada_geral_L3' : 'entrada_geral';
      if (porPontoId.has(feedId)) adicionar(feedId, pt.id, 'fase', m.corrente);
    }
  }

  // Neutro dos DRs: entrada do polo neutro no barramento geral; saída no barramento dedicado ou no geral.
  for (const dr of drs) {
    const pontoEntradaDr = acharBorne(dr, 'entrada', 'neutro');
    if (pontoEntradaDr) {
      const barraEntrada = escolherBarra(
        (b) => b.funcao === 'neutro' && b.origemDrId === undefined,
        lugarDe(pontoEntradaDr.id),
        () => criarBar('neutro', Math.max(8, circuitos.length + 1)),
      );
      ligarNoTerminal(barraEntrada, pontoEntradaDr.id, 'neutro', dr.corrente);
    }
    const pontoSaidaDr = acharBorne(dr, 'saida', 'neutro');
    if (!pontoSaidaDr) continue;
    const dedicada = barraDrPorDr.get(dr.id);
    if (dedicada) adicionar(pontoSaidaDr.id, idDoPontoEntradaBarramento(dedicada.id), 'neutro', dr.corrente);
  }
  // Neutro dos demais módulos: polo neutro real (1P+N/4P/DPS) ou derivação do circuito. Quem está depois de um DR usa
  // só a barra dele; quem não está, só a barra geral.
  for (const m of modulos) {
    if (ehModuloPassivoQuadro(m.tipo)) continue;
    if (m.id === geral?.id) continue;
    if (m.tipo === 'DR2P' || m.tipo === 'DR4P') continue;
    if (m.tipo === 'GERAL' || m.tipo === 'SECCIONADOR') continue;
    const circuitosDoMod = circuitosDoModulo(m);
    const dr = drs.find((x) => circuitosDoMod.some((cir) => circuitosDoModulo(x).includes(cir)));
    const entradaNeutro = acharBorne(m, 'entrada', 'neutro');
    const pontoNeutro = entradaNeutro ?? (circuitosDoMod.length > 0 ? acharBorne(m, 'neutro') : undefined);
    if (!pontoNeutro) continue;
    const barra = escolherBarra(
      (b) => b.funcao === 'neutro' && b.origemDrId === dr?.id,
      lugarDe(pontoNeutro.id),
      () => criarBar('neutro', Math.max(8, circuitos.length + 1), dr?.id),
    );
    ligarNoTerminal(barra, pontoNeutro.id, 'neutro', m.corrente);
  }
  // Terra: cada circuito/DPS (todos os bornes de terra do DPS) vai ao barramento de terra mais próximo.
  for (const m of modulos) {
    if (ehModuloPassivoQuadro(m.tipo)) continue;
    const temCircuito = circuitosDoModulo(m).length > 0;
    if (!temCircuito && m.tipo !== 'DPS') continue;
    if (m.tipo === 'DR2P' || m.tipo === 'DR4P' || m.tipo === 'GERAL' || m.tipo === 'SECCIONADOR') continue;
    for (const pontoTerra of terrasDe(m)) {
      const barra = escolherBarra(
        (b) => b.funcao === 'terra',
        lugarDe(pontoTerra.id),
        () => criarBar('terra', Math.max(8, circuitos.length + modulos.length + 2)),
      );
      ligarNoTerminal(barra, pontoTerra.id, 'terra', m.corrente);
    }
  }
  // Saída de cada disjuntor/módulo com circuito: cada polo (mono/bi/tri/polo neutro) no seu borne de carga.
  const modulosSemSaidaCircuito = new Set(['DR2P', 'DR4P', 'GERAL', 'SECCIONADOR', 'SECCIONADORA', 'DPS', 'CAIXA_MOLDADA']);
  for (const m of modulos) {
    if (ehModuloPassivoQuadro(m.tipo)) continue;
    if (m.circuitoId === undefined || modulosSemSaidaCircuito.has(String(m.tipo).toUpperCase())) continue;
    for (const pt of saidasDe(m)) {
      if (pt.funcao !== 'faseR' && pt.funcao !== 'faseS' && pt.funcao !== 'faseT' && pt.funcao !== 'neutro') continue;
      const idCarga = `circuito_${m.circuitoId}_${m.id}_${pt.rotulo ?? ''}`;
      if (!porPontoId.has(idCarga)) continue;
      adicionar(pt.id, idCarga, pt.funcao === 'neutro' ? 'neutro' : 'fase', m.corrente);
    }
  }
  // Barras repetidas (em cima e embaixo) são um barramento só: um jumper leva o neutro e o terra a cada uma em uso.
  for (const [principal, funcao, tipo] of [[barraNeutroEntrada, 'neutro', 'neutro'], [barraTerraEntrada, 'terra', 'terra']] as const) {
    for (const outra of barramentos) {
      if (!outra || outra.id === principal.id || outra.funcao !== funcao || outra.origemDrId !== undefined) continue;
      if (!ocupados.get(outra.id)?.size) continue;
      adicionar(idDoPontoTerminal(principal.id, alocarEm(principal)), idDoPontoEntradaBarramento(outra.id), tipo, correnteGeral);
    }
  }
  // Ponte/equipotencial liga dois barramentos (preferência pelo mesmo papel de condutor para não unir neutro e terra).
  for (const ponte of barramentos.filter((b) => b && typeof b === 'object' && (b.funcao === 'ponte' || b.funcao === 'equipotencial'))) {
    const infoPonte = infoDe(ponte);
    const outros = barramentos.filter((b) => b && typeof b === 'object' && b.id !== ponte.id && b.funcao !== 'ponte' && b.funcao !== 'equipotencial');
    if (outros.length < 2) {
      avisos.push(`O barramento de ponte "${ponte.rotulo?.trim() || ponte.id}" precisa de dois outros barramentos para ligar.`);
      continue;
    }
    const porPapel = new Map<string, BarramentoQuadro[]>();
    for (const b of outros) {
      const papel = papelDoTipoBarramento(b.funcao);
      const lista = porPapel.get(papel) ?? [];
      lista.push(b);
      porPapel.set(papel, lista);
    }
    let escolhidos: BarramentoQuadro[] = [];
    for (const papel of ['terra', 'neutro', 'fase']) {
      const lista = porPapel.get(papel) ?? [];
      if (lista.length >= 2) {
        escolhidos = [...lista];
        break;
      }
    }
    if (escolhidos.length < 2) escolhidos = [...outros];
    escolhidos.sort((a, b) => {
      const ia = infoDe(a);
      const ib = infoDe(b);
      return dist2([infoPonte.xCentroMm, infoPonte.yCentroMm, infoPonte.zCentroMm], { x: ia.xCentroMm, z: ia.zCentroMm }) -
        dist2([infoPonte.xCentroMm, infoPonte.yCentroMm, infoPonte.zCentroMm], { x: ib.xCentroMm, z: ib.zCentroMm }) || a.id.localeCompare(b.id);
    });
    for (const alvo of escolhidos.slice(0, 2)) {
      const tipo = papelDoTipoBarramento(alvo.funcao);
      const t = alocarEm(ponte);
      adicionar(idDoPontoTerminal(ponte.id, t), idDoPontoEntradaBarramento(alvo.id), tipo, correnteGeral);
    }
  }
  const terminaisUsados = new Set<string>();
  for (const l of ligacoes) {
    for (const id of [l.origem, l.destino]) if ((id.startsWith('bus_') || id.startsWith('bar_')) && id.includes('_t')) terminaisUsados.add(id);
  }
  const drsComNeutro = drs.filter((dr) => circuitosDoModulo(dr).length > 0).length;
  const resumo: ResumoLigacaoAutomatica = {
    ligacoes: ligacoes.length,
    circuitos: circuitos.length,
    barramentos: barramentos.length,
    terminaisUsados: terminaisUsados.size,
    drs: drsComNeutro,
    barramentosCriados,
  };
  adicionar('entrada_geral_terra', idDoPontoEntradaBarramento(barraTerraEntrada.id), 'terra', correnteGeral);
  adicionar(parafusoDaCaixa, 'terra_carcaca', 'terra', correnteGeral);
  return { barramentos, ligacoes, resumo, avisos };
}

// ---------------------------------------------------------------------------------------------------------------------
// Rota de uma ligação (vem do roteador físico da fiação)
// ---------------------------------------------------------------------------------------------------------------------

export interface RotaLigacaoQuadro {
  /** Pontos em mm no sistema local da família, ortogonais, com curvas suavizáveis. */
  pontos: Array<[number, number, number]>;
  /** Raio da curva em cada vértice interior (mm); 0 = canto vivo. */
  raios: number[];
}

/** Rota da ligação convertida em pontos 2D (x,z) sem duplicatas consecutivas, para a vista de montagem. */
export function pontos2dDaRota(rota: RotaLigacaoQuadro): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const p of rota.pontos) {
    const u = out[out.length - 1];
    if (u && Math.hypot(p[0] - u[0], p[2] - u[1]) < 1e-3) continue;
    out.push([p[0], p[2]]);
  }
  return out;
}

/** Opções de seção e tipo para a UI (lista de seções comerciais típicas). */
export const OPCOES_SECAO_CONDUTOR_MM2 = SECOES_CONDUTOR_MM2;

/** Cores disponíveis por função, com material correspondente para o 3D. */
export function coresDisponiveisDoCondutor(): ReadonlyArray<{ valor: CorCondutorQuadro; material: string }> {
  return CORES_CONDUTOR_QUADRO.map((cor) => ({ valor: cor, material: MATERIAL_CONDUTOR_POR_COR[cor] }));
}

export type { CoresLigacoesQuadro, LigacaoInternaQuadro };

/** Utilidades exportadas para testes e interface. */
export const QUADRO_LIGACOES_PASSO_TERMINAL_MM = PASSO_TERMINAL_BARRAMENTO_MM;
export const QUADRO_LIGACOES_MODULOS_BARRA = modulosDoBarramentoNoTrilho;
