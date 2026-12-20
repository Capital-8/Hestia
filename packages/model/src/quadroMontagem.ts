/* eslint-disable max-lines -- catálogo, posição de potência, validações e vista frontal do quadro em coesão (ficha elet-disjuntores-potencia). */
import { totalDoCircuito } from './circuitosEletricos.ts';
import type { Component, Id, Project } from './types.ts';
import { CATALOGO_MODULOS_QUADRO_POTENCIA } from './moduloDinPotenciaCatalogo.ts';
import {
  capacidadeInterrupcaoPadraoKa,
  correntesPadraoDoTipo,
} from './moduloDinPotenciaDados.ts';
import { ehModuloDePotencia, posicaoLivreParaPotencia, problemasDePotenciaNoQuadro } from './moduloDinPotenciaMontagem.ts';
import { tabelasDoProjeto } from './tabelasDimensionamentoPadrao.ts';
import {
  CENTRO_PRIMEIRO_TRILHO_MM,
  ESPACAMENTO_TRILHOS_MM,
  LARGURA_MODULO_DIN_MM,
  MODULOS_DIN,
  TIPOS_MODULO_QUADRO_TODOS,
  dimensoesModuloQuadro,
  dimensoesTipicasQuadro,
  disporModulosQuadro,
  modulosCabemNoQuadro,
  parametrosDeMontagemDoQuadro,
  polosValidosDoTipo,
  posicoesPorTrilhoDe,
  problemasDosModulosQuadro,
  trilhosPorModulosDin,
  valoresComTipicosDoQuadro,
  type CurvaDisjuntor,
  type DisposicaoModuloQuadro,
  type FaseModulo,
  type ModuloQuadro,
  type TipoModuloQuadro,
} from './quadroModulos.ts';

/*
 * Montagem profissional do quadro de distribuição (ficha elet-quadro-montagem): catálogo de módulos DIN, posicionamento
 * com encaixe por polo (18 mm), colisão e estouro de trilho, auto-montagem a partir dos circuitos do projeto,
 * validações de montagem, lista de materiais e layout da vista frontal 2D. Tudo puro e determinístico; as medidas em mm
 * são valores típicos de mercado (conferir), editáveis pelos parâmetros da família.
 */

/** Entrada do catálogo de módulos da montagem. `id` é estável para arrastar/inserir na interface. */
export interface ItemCatalogoModuloQuadro {
  id: string;
  tipo: TipoModuloQuadro;
  polos: number;
  correntePadrao: number;
  curvaPadrao: CurvaDisjuntor;
  /** Quantidade de polos opcionais (quando o tipo admite mais de um tamanho). */
  polosOpcoes?: readonly number[];
  /** Correntes comerciais padrão do item (lista fechada). */
  correntes?: readonly number[];
  /** Capacidade de interrupção típica do item, em kA. */
  capacidadeInterrupcaoPadraoKa?: number;
  /** Formato de cartucho típico do fusível seccionador. */
  fusivelPadrao?: '10x38' | '14x51';
  /** Cores/funções selecionáveis (sinaleiro ou borne de passagem). */
  cores?: readonly string[];
  corPadrao?: string;
  /** Nome do ícone da interface do catálogo. */
  icone?: string;
}

/** Catálogo de módulos da montagem: disjuntores, DR, DPS de 1 a 4 polos, geral, seccionador, contator, relé, tomada DIN e reserva. */
export const CATALOGO_MODULOS_QUADRO: readonly ItemCatalogoModuloQuadro[] = [
  { id: 'disjuntor-1p', tipo: '1P', polos: 1, correntePadrao: 16, curvaPadrao: 'C' },
  { id: 'disjuntor-2p', tipo: '2P', polos: 2, correntePadrao: 25, curvaPadrao: 'C' },
  { id: 'disjuntor-3p', tipo: '3P', polos: 3, correntePadrao: 32, curvaPadrao: 'C' },
  { id: 'dr-2p', tipo: 'DR2P', polos: 2, correntePadrao: 40, curvaPadrao: 'C' },
  { id: 'dr-4p', tipo: 'DR4P', polos: 4, correntePadrao: 40, curvaPadrao: 'C' },
  { id: 'dps-1p', tipo: 'DPS', polos: 1, correntePadrao: 20, curvaPadrao: 'C', polosOpcoes: [1, 2, 3, 4] },
  { id: 'dps-2p', tipo: 'DPS', polos: 2, correntePadrao: 20, curvaPadrao: 'C', polosOpcoes: [1, 2, 3, 4] },
  { id: 'dps-3p', tipo: 'DPS', polos: 3, correntePadrao: 20, curvaPadrao: 'C', polosOpcoes: [1, 2, 3, 4] },
  { id: 'dps-4p', tipo: 'DPS', polos: 4, correntePadrao: 20, curvaPadrao: 'C', polosOpcoes: [1, 2, 3, 4] },
  { id: 'geral', tipo: 'GERAL', polos: 3, correntePadrao: 63, curvaPadrao: 'C', polosOpcoes: [1, 2, 3, 4] },
  { id: 'seccionador', tipo: 'SECCIONADOR', polos: 2, correntePadrao: 63, curvaPadrao: 'C', polosOpcoes: [1, 2, 3, 4] },
  { id: 'contator', tipo: 'CONTATOR', polos: 3, correntePadrao: 32, curvaPadrao: 'C', polosOpcoes: [1, 2, 3, 4] },
  { id: 'rele-impulso', tipo: 'RELE_IMPULSO', polos: 1, correntePadrao: 16, curvaPadrao: 'C', polosOpcoes: [1, 2] },
  { id: 'tomada-din', tipo: 'TOMADA_DIN', polos: 1, correntePadrao: 16, curvaPadrao: 'C', polosOpcoes: [1, 2, 3, 4] },
  { id: 'cego', tipo: 'CEGO', polos: 1, correntePadrao: 16, curvaPadrao: 'C', polosOpcoes: [1, 2, 3, 4] },
  { id: 'espacador', tipo: 'ESPACADOR', polos: 1, correntePadrao: 16, curvaPadrao: 'C', polosOpcoes: [1, 2, 3, 4] },
  { id: 'tampa', tipo: 'TAMPA', polos: 1, correntePadrao: 16, curvaPadrao: 'C', polosOpcoes: [1, 2, 3, 4] },
  ...CATALOGO_MODULOS_QUADRO_POTENCIA,
];

export function itemCatalogoModulo(id: string): ItemCatalogoModuloQuadro | undefined {
  return CATALOGO_MODULOS_QUADRO.find((x) => x.id === id);
}

/** Quantidade de polos válida do item de catálogo (cai no padrão quando fora das opções). */
export function polosDoCatalogo(item: ItemCatalogoModuloQuadro, polos?: number): number {
  if (polos !== undefined && polosValidosDoTipo(item.tipo, polos) && (!item.polosOpcoes || item.polosOpcoes.includes(polos))) return polos;
  return item.polos;
}

/** Próximo id de módulo livre (`m1`, `m2`…). */
export function proximoIdModuloQuadro(modulos: readonly ModuloQuadro[]): string {
  const usados = new Set(modulos.map((m) => m.id));
  let n = 1;
  while (usados.has(`m${n}`)) n += 1;
  return `m${n}`;
}

/** Cria um módulo do catálogo com id e opções; não altera o projeto. */
export function novoModuloDoCatalogo(catalogoId: string, id: string, opcoes: Partial<Omit<ModuloQuadro, 'id' | 'tipo' | 'polos'>> & { polos?: number } = {}): ModuloQuadro {
  const item = itemCatalogoModulo(catalogoId);
  if (!item) throw new Error(`Item de catálogo desconhecido: ${catalogoId}`);
  const polos = polosDoCatalogo(item, opcoes.polos);
  const base: ModuloQuadro = {
    id,
    tipo: item.tipo,
    polos,
    corrente: opcoes.corrente ?? item.correntePadrao,
    curva: opcoes.curva ?? item.curvaPadrao,
    ligado: opcoes.ligado ?? true,
  };
  if (opcoes.circuitoId !== undefined) base.circuitoId = opcoes.circuitoId;
  if (opcoes.circuitosIds !== undefined) base.circuitosIds = [...opcoes.circuitosIds];
  if (opcoes.fase !== undefined) base.fase = opcoes.fase;
  if (opcoes.rotulo !== undefined) base.rotulo = opcoes.rotulo;
  if (opcoes.trilho !== undefined) base.trilho = opcoes.trilho;
  if (opcoes.slot !== undefined) base.slot = opcoes.slot;
  if (opcoes.capacidadeInterrupcaoKa !== undefined) base.capacidadeInterrupcaoKa = opcoes.capacidadeInterrupcaoKa;
  else if (item.capacidadeInterrupcaoPadraoKa !== undefined) {
    base.capacidadeInterrupcaoKa = item.tipo === 'CAIXA_MOLDADA'
      ? capacidadeInterrupcaoPadraoKa(item.tipo, base.corrente)
      : item.capacidadeInterrupcaoPadraoKa;
  }
  if (opcoes.cor !== undefined) base.cor = opcoes.cor;
  else if (item.corPadrao !== undefined) base.cor = item.corPadrao;
  if (opcoes.tamanhoCarcaca !== undefined) base.tamanhoCarcaca = opcoes.tamanhoCarcaca;
  if (opcoes.dimensoesPotenciaMm !== undefined) base.dimensoesPotenciaMm = { ...opcoes.dimensoesPotenciaMm };
  if (opcoes.posicaoPotenciaMm !== undefined) base.posicaoPotenciaMm = { ...opcoes.posicaoPotenciaMm };
  if (opcoes.fusivel !== undefined) base.fusivel = opcoes.fusivel;
  else if (item.fusivelPadrao !== undefined) base.fusivel = item.fusivelPadrao;
  return base;
}

/** Correntes comerciais padrão selecionáveis do item/tipo (lista fechada, com a corrente atual se não constar). */
export function correntesDoTipoModulo(tipo: string, correnteAtual?: number): number[] {
  const base = [...correntesPadraoDoTipo(tipo)];
  if (typeof correnteAtual === 'number' && Number.isFinite(correnteAtual) && correnteAtual > 0 && !base.some((x) => Math.abs(x - correnteAtual) < 1e-9)) {
    base.push(correnteAtual);
    base.sort((a, b) => a - b);
  }
  if (base.length === 0) base.push(16);
  return base;
}

/** Quantidade de polos ocupados no trilho (largura em módulos DIN de 18 mm). A caixa moldada ocupa posição de potência, não o trilho. */
export function polosOcupados(modulo: Pick<ModuloQuadro, 'tipo' | 'polos'> & Partial<Pick<ModuloQuadro, 'corrente' | 'fusivel' | 'tamanhoCarcaca' | 'dimensoesPotenciaMm'>>): number {
  if (ehModuloDePotencia(modulo.tipo)) return 0;
  return Math.max(1, Math.ceil(dimensoesModuloQuadro(modulo.tipo, modulo.polos, modulo).larguraMm / LARGURA_MODULO_DIN_MM));
}

export interface DimensoesMontagemQuadro {
  L: number;
  A: number;
  P: number;
  modulosDIN: number;
  montagem: 'embutir' | 'sobrepor';
  trilhos: number;
  posicoesPorTrilho: number;
  posicoes: number;
  /** Trilhos configuráveis gravados na instância (ficha elet-quadro-trilhos); ausente = padrão por módulos DIN. */
  trilhosConfig?: import('./quadroTipos.ts').TrilhoQuadro[];
}

/** Capacidade do trilho (posições DIN) considerando a configuração da instância quando existe. */
export function posicoesDoTrilhoEm(d: Pick<DimensoesMontagemQuadro, 'trilhosConfig' | 'posicoesPorTrilho'>, trilho: number): number {
  const track = d.trilhosConfig?.[trilho - 1];
  if (track) return Math.max(0, Math.round(track.comprimentoModulos));
  return d.posicoesPorTrilho;
}

function valorDeParametro(p: Project, c: Component, id: string): unknown {
  const familia = p.componentFamilies?.[c.familyId];
  const tipo = familia?.tipos.find((t) => t.id === (c.typeId ?? familia.tipoPadrao));
  return c.values?.[id] ?? tipo?.valores[id] ?? familia?.parametros.find((x) => x.id === id)?.padrao;
}

/** Dimensões e posições do quadro lidas da instância (com os típicos de `modulosDIN`). */
export function dimensoesMontagemDoQuadro(p: Project, c: Component): DimensoesMontagemQuadro {
  const { modulosDIN, montagem } = parametrosDeMontagemDoQuadro(p, c);
  const familia = p.componentFamilies?.[c.familyId];
  const tipicos = familia ? valoresComTipicosDoQuadro(familia, { typeId: c.typeId, values: c.values }) : c.values;
  const tip = dimensoesTipicasQuadro(modulosDIN, montagem);
  const n = (id: 'L' | 'A' | 'P', padrao: number): number => {
    const bruto = tipicos?.[id] ?? valorDeParametro(p, c, id);
    const v = typeof bruto === 'number' ? bruto : Number(bruto);
    return Number.isFinite(v) ? v : padrao;
  };
  const config = Array.isArray(c.trilhosQuadro) ? c.trilhosQuadro : undefined;
  const trilhos = config ? Math.max(1, config.length) : trilhosPorModulosDin(modulosDIN);
  const posicoesPorTrilho = config
    ? Math.max(1, ...config.map((t) => Math.max(0, Math.round(t.comprimentoModulos))))
    : posicoesPorTrilhoDe(modulosDIN);
  return {
    L: n('L', tip.L),
    A: n('A', tip.A),
    P: n('P', tip.P),
    modulosDIN,
    montagem,
    trilhos,
    posicoesPorTrilho,
    posicoes: (MODULOS_DIN as readonly number[]).includes(modulosDIN) ? modulosDIN : tip.posicoes,
    ...(config ? { trilhosConfig: config } : {}),
  };
}

/** Nome legível do circuito atribuído ao módulo, ou a etiqueta gravada no próprio módulo. */
export function rotuloDoModulo(p: Pick<Project, 'circuitosEletricos'>, m: Pick<ModuloQuadro, 'rotulo' | 'circuitoId'>): string {
  const propria = typeof m.rotulo === 'string' ? m.rotulo.trim() : '';
  if (propria !== '') return propria;
  const c = m.circuitoId === undefined ? undefined : p.circuitosEletricos?.[m.circuitoId];
  return c?.nome?.trim() || (m.circuitoId ?? '');
}

/** Polos sugeridos pela tensão do circuito (127 V = 1P; 220 V = 2P; 380 V ou mais = 3P). */
export function polosPelaTensao(tensaoV: number): 1 | 2 | 3 {
  if (!Number.isFinite(tensaoV) || tensaoV <= 0) return 1;
  if (tensaoV < 200) return 1;
  if (tensaoV < 300) return 2;
  return 3;
}

export type ResultadoPosicaoModulo = { ok: true } | { ok: false; codigo: string; mensagem: string };

/** Ocupação efetiva (trilho e slot) de cada módulo, respeitando posições explícitas e o preenchimento sequencial. */
export function ocupacaoDosModulos(modulos: readonly ModuloQuadro[], d: Pick<DimensoesMontagemQuadro, 'L' | 'A' | 'P' | 'trilhos' | 'posicoesPorTrilho' | 'trilhosConfig'>): Map<Id, { trilho: number; slot: number; polos: number }> {
  const disp = disporModulosQuadro(modulos, d);
  const out = new Map<Id, { trilho: number; slot: number; polos: number }>();
  for (const x of disp) out.set(x.moduloId, { trilho: x.trilho, slot: x.slot, polos: polosOcupados(x) });
  return out;
}

/** Pode colocar um módulo no trilho/slot? Bloqueia colisão, estouro do trilho e trilho inexistente. */
export function podeColocarModulo(
  modulos: readonly ModuloQuadro[],
  alvo: { tipo: TipoModuloQuadro; polos: number; trilho: number; slot: number; corrente?: number; fusivel?: string; tamanhoCarcaca?: string; dimensoesPotenciaMm?: { larguraMm?: number; alturaMm?: number; profundidadeMm?: number }; posicaoPotenciaMm?: { x: number; z: number } },
  d: Pick<DimensoesMontagemQuadro, 'L' | 'A' | 'P' | 'trilhos' | 'posicoesPorTrilho' | 'trilhosConfig'>,
  ignorarId?: Id,
): ResultadoPosicaoModulo {
  if (ehModuloDePotencia(alvo.tipo)) {
    const dim = dimensoesModuloQuadro(alvo.tipo, alvo.polos, alvo);
    const existentes = modulos.filter((m) => m.id !== ignorarId);
    const dispEx = disporModulosQuadro(existentes, d);
    const ocupados = dispEx.map((x) => ({ x: x.xInicioMm, z: x.zCentroMm - x.alturaMm / 2, largura: x.larguraMm, altura: x.alturaMm }));
    const pos = alvo.posicaoPotenciaMm && Number.isFinite(alvo.posicaoPotenciaMm.x) && Number.isFinite(alvo.posicaoPotenciaMm.z)
      ? alvo.posicaoPotenciaMm
      : posicaoLivreParaPotencia(d, dim.larguraMm, dim.alturaMm, ocupados);
    const pseudoDisp = {
      moduloId: '__alvo__', tipo: alvo.tipo, larguraMm: dim.larguraMm, alturaMm: dim.alturaMm,
      xInicioMm: pos.x, zCentroMm: pos.z + dim.alturaMm / 2,
    };
    const probs = problemasDePotenciaNoQuadro(
      [{ id: '__alvo__', tipo: alvo.tipo, polos: alvo.polos, ...(alvo.corrente !== undefined ? { corrente: alvo.corrente } : {}), ...(alvo.tamanhoCarcaca !== undefined ? { tamanhoCarcaca: alvo.tamanhoCarcaca } : {}), ...(alvo.dimensoesPotenciaMm !== undefined ? { dimensoesPotenciaMm: alvo.dimensoesPotenciaMm } : {}) }],
      d,
      [...dispEx, pseudoDisp],
    ).filter((p) => p.moduloId === '__alvo__');
    if (probs.length > 0) return { ok: false, codigo: probs[0]!.codigo, mensagem: probs[0]!.mensagem };
    return { ok: true };
  }
  if (!Number.isInteger(alvo.trilho) || alvo.trilho < 1 || alvo.trilho > d.trilhos) {
    return { ok: false, codigo: 'quadro-trilho-inexistente', mensagem: `O trilho ${alvo.trilho} não existe neste quadro (1 a ${d.trilhos}).` };
  }
  if (!Number.isInteger(alvo.slot) || alvo.slot < 0) return { ok: false, codigo: 'quadro-slot-invalido', mensagem: 'Posição inválida no trilho: o slot precisa ser um inteiro maior ou igual a zero.' };
  const polos = polosOcupados({ tipo: alvo.tipo, polos: alvo.polos });
  const cap = posicoesDoTrilhoEm(d, alvo.trilho);
  if (alvo.slot + polos > cap) {
    return { ok: false, codigo: 'quadro-trilho-excede', mensagem: `O módulo ocupa ${polos} posição(ões) e estoura o trilho ${alvo.trilho} (${cap} posições).` };
  }
  const ocupacao = ocupacaoDosModulos(modulos.filter((m) => m.id !== ignorarId), d);
  for (const [id, o] of ocupacao) {
    if (o.trilho !== alvo.trilho) continue;
    if (alvo.slot < o.slot + o.polos && o.slot < alvo.slot + polos) {
      return { ok: false, codigo: 'quadro-colisao-modulo', mensagem: `Colisão com o módulo "${id}" no trilho ${alvo.trilho}, posição ${o.slot + 1}.` };
    }
  }
  return { ok: true };
}

/** Primeiro lugar livre (trilho/slot) para um módulo da largura dada; `null` quando o quadro está cheio. */
export function primeiroSlotLivre(modulos: readonly ModuloQuadro[], tipo: TipoModuloQuadro, polos: number, d: Pick<DimensoesMontagemQuadro, 'L' | 'A' | 'P' | 'trilhos' | 'posicoesPorTrilho' | 'trilhosConfig'>): { trilho: number; slot: number } | null {
  const largura = polosOcupados({ tipo, polos });
  for (let trilho = 1; trilho <= d.trilhos; trilho++) {
    const cap = posicoesDoTrilhoEm(d, trilho);
    for (let slot = 0; slot + largura <= cap; slot++) {
      if (podeColocarModulo(modulos, { tipo, polos, trilho, slot }, d).ok) return { trilho, slot };
    }
  }
  return null;
}

/** Converte todos os módulos para posições explícitas a partir da disposição atual (preserva a aparência). */
export function normalizarPosicoesDosModulos(modulos: readonly ModuloQuadro[], d: Pick<DimensoesMontagemQuadro, 'L' | 'A' | 'P' | 'trilhos' | 'posicoesPorTrilho' | 'trilhosConfig'>): ModuloQuadro[] {
  const disp = disporModulosQuadro(modulos, d);
  const porId = new Map(disp.map((x) => [x.moduloId, x] as const));
  return modulos.map((m) => {
    const x = porId.get(m.id);
    return x ? { ...m, trilho: x.trilho, slot: x.slot } : { ...m };
  });
}

export interface ConfigMontagem {
  /** Limite de desequilíbrio entre fases (%), configurável na família; padrão 30%. */
  limiteDesbalanceamentoPct: number;
  /** Quantidade de módulos que o barramento pente cobre por trilho; 0 = capacidade inteira do trilho. */
  penteModulos: number;
  /** Usa disjuntor de caixa moldada como geral quando a corrente total calculada passa de 125 A (padrão ligado, desativável). */
  usarCaixaMoldadaAcima125A: boolean;
}

export function configuracaoDeMontagem(p: Project, c: Component): ConfigMontagem {
  const limite = Number(valorDeParametro(p, c, 'limiteDesbalanceamentoPct'));
  const pente = Number(valorDeParametro(p, c, 'penteModulos'));
  const usarMoldada = valorDeParametro(p, c, 'usarCaixaMoldadaGeral');
  return {
    limiteDesbalanceamentoPct: Number.isFinite(limite) && limite >= 0 ? limite : 30,
    penteModulos: Number.isFinite(pente) && pente >= 0 ? Math.floor(pente) : 0,
    usarCaixaMoldadaAcima125A: usarMoldada !== false,
  };
}

export interface ProblemaMontagemQuadro {
  codigo: string;
  severidade: 'erro' | 'aviso';
  mensagem: string;
  moduloId?: Id;
  circuitoId?: Id;
  trilho?: number;
}

export interface EquilibrioFases {
  porFase: Record<FaseModulo, number>;
  total: number;
  desequilibrioPct: number;
}

/**
 * Carga por fase (VA): cada circuito entra UMA vez, no módulo que o protege (o DR não soma de novo o circuito já
 * contado no disjuntor dele). Circuito trifásico (3P) reparte a carga igualmente entre R, S e T; circuito monofásico
 * ou bifásico vai para a fase marcada no módulo. Módulo com fase e sem circuito conta 1.
 */
export function calcularEquilibrioFases(p: Pick<Project, 'circuitosEletricos'>, modulos: readonly ModuloQuadro[]): EquilibrioFases {
  const porFase: Record<FaseModulo, number> = { R: 0, S: 0, T: 0 };
  const circuitosContados = new Set<Id>();
  for (const m of modulos) {
    if (m.fase !== 'R' && m.fase !== 'S' && m.fase !== 'T') continue;
    // DR é proteção agrupada e o geral é a entrada do quadro: não representam carga distribuída numa fase.
    if (m.tipo === 'DR2P' || m.tipo === 'DR4P' || m.tipo === 'GERAL') continue;
    const circ = m.circuitoId === undefined ? undefined : p.circuitosEletricos?.[m.circuitoId];
    const va = circ ? totalDoCircuito(circ) : 0;
    if (va <= 0) { porFase[m.fase] += 1; continue; }
    if (m.circuitoId !== undefined) {
      if (circuitosContados.has(m.circuitoId)) continue;
      circuitosContados.add(m.circuitoId);
    }
    if (m.tipo === '3P') { porFase.R += va / 3; porFase.S += va / 3; porFase.T += va / 3; } else porFase[m.fase] += va;
  }
  const valores = [porFase.R, porFase.S, porFase.T];
  const max = Math.max(...valores);
  const min = Math.min(...valores);
  const total = porFase.R + porFase.S + porFase.T;
  const desequilibrioPct = max > 0 ? ((max - min) / max) * 100 : 0;
  return { porFase, total, desequilibrioPct };
}

const TIPOS_COM_CIRCUITO = new Set<TipoModuloQuadro>(['1P', '2P', '3P', '4P', '1P_N', 'DIN_ALTO', 'DR2P', 'DR4P', 'CAIXA_MOLDADA', 'GUARDA_MOTOR', 'FUSIVEL']);

/** Validações de montagem com mensagem clara: trilho, pente, circuitos e equilíbrio de fases. */
export function validarMontagemQuadro(p: Project, c: Component, opcoes: Partial<ConfigMontagem> = {}): ProblemaMontagemQuadro[] {
  const out: ProblemaMontagemQuadro[] = [];
  const modulos = c.modulos ?? [];
  const d = dimensoesMontagemDoQuadro(p, c);
  const cfg = { ...configuracaoDeMontagem(p, c), ...opcoes };
  const basicos = problemasDosModulosQuadro(modulos);
  for (const b of basicos) out.push({ codigo: b.codigo, severidade: 'erro', mensagem: b.mensagem });

  if (modulos.length > 0) {
    const disp = disporModulosQuadro(modulos, d);
    const porId = new Map(modulos.map((m) => [m.id, m] as const));
    const ocupacao = new Map<string, { id: Id; fim: number }>();
    const somaPorTrilho = new Map<number, number>();
    for (const x of disp) {
      const m = porId.get(x.moduloId);
      if (!m) continue;
      if (ehModuloDePotencia(m.tipo)) continue;
      const largura = polosOcupados(m);
      if (m.trilho !== undefined || m.slot !== undefined) {
        const capDoModulo = posicoesDoTrilhoEm(d, Number.isInteger(m.trilho) ? m.trilho! : 1);
        if (m.trilho === undefined || m.slot === undefined || !Number.isInteger(m.trilho) || !Number.isInteger(m.slot) || m.trilho < 1 || m.trilho > d.trilhos || m.slot < 0 || m.slot + largura > capDoModulo) {
          out.push({ codigo: 'quadro-trilho-excede', severidade: 'erro', mensagem: `O módulo "${m.id}" estoura o trilho ${String(m.trilho ?? '?')} (${capDoModulo} posições por trilho).`, moduloId: m.id, trilho: x.trilho });
          continue;
        }
        for (let k = 0; k < largura; k++) {
          const chave = `${m.trilho}:${m.slot + k}`;
          const antes = ocupacao.get(chave);
          if (antes) {
            out.push({ codigo: 'quadro-colisao-modulo', severidade: 'erro', mensagem: `Os módulos "${antes.id}" e "${m.id}" se sobrepõem no trilho ${m.trilho}, posição ${m.slot + k + 1}.`, moduloId: m.id, trilho: m.trilho });
          } else ocupacao.set(chave, { id: m.id, fim: m.slot + k });
        }
      }
      somaPorTrilho.set(x.trilho, (somaPorTrilho.get(x.trilho) ?? 0) + largura);
    }
    if (d.trilhosConfig) {
      const capacidadeTotal = d.trilhosConfig.reduce((s, t) => s + Math.max(0, Math.round(t.comprimentoModulos)), 0);
      const somaTotal = modulos.reduce((s, m) => s + polosOcupados(m), 0);
      if (somaTotal > capacidadeTotal) {
        out.push({ codigo: 'quadro-trilho-excede', severidade: 'erro', mensagem: `A soma dos polos dos módulos passa da capacidade dos trilhos (${capacidadeTotal} posições DIN).` });
      }
    } else if (!modulosCabemNoQuadro(modulos, d.modulosDIN)) {
      out.push({ codigo: 'quadro-trilho-excede', severidade: 'erro', mensagem: `A soma dos polos dos módulos passa da capacidade do quadro (${d.posicoes} posições DIN em ${d.trilhos} trilho(s)).` });
    }
    for (const [trilho, soma] of somaPorTrilho) {
      const cap = posicoesDoTrilhoEm(d, trilho);
      if (soma > cap) {
        out.push({ codigo: 'quadro-trilho-excede', severidade: 'erro', mensagem: `O trilho ${trilho} soma ${soma} polos e passa da capacidade de ${cap} posições.`, trilho });
      }
    }
    if (cfg.penteModulos > 0 && !Array.isArray(c.pentesQuadro)) {
      for (const [trilho, soma] of somaPorTrilho) {
        // O comprimento ocupado é o maior slot final do trilho (pode haver vãos entre módulos).
        let maiorFim = 0;
        for (const x of disp) if (x.trilho === trilho) maiorFim = Math.max(maiorFim, x.slot + polosOcupados(x));
        if (maiorFim > cfg.penteModulos) {
          out.push({ codigo: 'quadro-pente-curto', severidade: 'aviso', mensagem: `O barramento pente do trilho ${trilho} cobre ${cfg.penteModulos} módulos, mas a montagem ocupa ${maiorFim} posições.`, trilho });
        }
        void soma;
      }
    }
    for (const m of modulos) {
      if (TIPOS_COM_CIRCUITO.has(m.tipo) && (m.circuitoId === undefined || !String(m.circuitoId).trim())) {
        out.push({ codigo: 'quadro-modulo-sem-circuito', severidade: 'aviso', mensagem: `O módulo "${m.id}" (${m.tipo}) está sem circuito atribuído.`, moduloId: m.id });
      }
    }
    const circuitosDoQuadro = Object.values(p.circuitosEletricos ?? {}).filter((x) => x.quadroId === c.id);
    const cobertos = new Set<Id>();
    for (const m of modulos) {
      if (m.circuitoId) cobertos.add(m.circuitoId);
      for (const id of m.circuitosIds ?? []) cobertos.add(id);
    }
    for (const cir of circuitosDoQuadro) {
      if (!cobertos.has(cir.id)) out.push({ codigo: 'quadro-circuito-sem-modulo', severidade: 'aviso', mensagem: `O circuito "${cir.nome}" deste quadro não tem módulo de proteção.`, circuitoId: cir.id });
    }
    const eq = calcularEquilibrioFases(p, modulos);
    if (eq.total > 0 && eq.desequilibrioPct > cfg.limiteDesbalanceamentoPct + 1e-9) {
      const pct = (v: number): string => String(Math.round(v * 10) / 10).replace('.', ',');
      out.push({
        codigo: 'quadro-fase-desbalanceada',
        severidade: 'aviso',
        mensagem: `Fases desbalanceadas: R ${pct(eq.porFase.R)}, S ${pct(eq.porFase.S)}, T ${pct(eq.porFase.T)} — desequilíbrio de ${pct(eq.desequilibrioPct)}% acima do limite de ${pct(cfg.limiteDesbalanceamentoPct)}%.`,
      });
    }
    for (const prob of problemasDePotenciaNoQuadro(modulos, d, disp)) {
      out.push({ codigo: prob.codigo, severidade: 'erro', mensagem: prob.mensagem, ...(prob.moduloId !== undefined ? { moduloId: prob.moduloId } : {}) });
    }
    const geral = modulos.find((m) => m.tipo === 'CAIXA_MOLDADA') ?? modulos.find((m) => m.tipo === 'GERAL');
    if (geral) {
      const tiposRamais = new Set<string>(['1P', '2P', '3P', '4P', '1P_N', 'DIN_ALTO', 'GUARDA_MOTOR']);
      const somaRamais = modulos
        .filter((m) => m.id !== geral.id && tiposRamais.has(m.tipo))
        .reduce((s, m) => s + (Number.isFinite(m.corrente) ? m.corrente : 0), 0);
      if (somaRamais > geral.corrente + 1e-9) {
        out.push({
          codigo: 'quadro-soma-correntes-geral',
          severidade: 'aviso',
          mensagem: `A soma das correntes dos disjuntores (${somaRamais} A) passa da corrente do geral "${geral.id}" (${geral.corrente} A).`,
          moduloId: geral.id,
        });
      }
    }
    const escolhas = p.dimensionamentoEletrico?.escolhas ?? {};
    const tabelaSecao = tabelasDoProjeto(p).correntePorSecao;
    for (const m of modulos) {
      if (m.circuitoId === undefined) continue;
      const secao = escolhas[m.circuitoId]?.secaoMm2;
      if (typeof secao !== 'number' || !Number.isFinite(secao) || secao <= 0) continue;
      const linha = tabelaSecao.find((l) => Math.abs(l.secaoMm2 - secao) < 1e-9);
      if (!linha) continue;
      if (m.corrente > linha.correnteA + 1e-9) {
        out.push({
          codigo: 'quadro-disjuntor-acima-secao',
          severidade: 'aviso',
          mensagem: `O módulo "${m.id}" tem disjuntor de ${m.corrente} A acima da capacidade de ${linha.correnteA} A da seção ${secao} mm² informada para o circuito "${m.circuitoId}".`,
          moduloId: m.id,
          circuitoId: m.circuitoId,
        });
      }
    }
  }
  return out;
}

export interface MaterialModuloQuadro {
  tipo: TipoModuloQuadro;
  corrente: number;
  quantidade: number;
}

const ORDEM_TIPO: Readonly<Record<string, number>> = {
  GERAL: 0, CAIXA_MOLDADA: 1, DR2P: 2, DR4P: 3, DPS: 4, SECCIONADOR: 5, FUSIVEL: 6, CONTATOR: 7,
  RELE_IMPULSO: 8, TEMPORIZADOR: 9, RELE_FALTA_FASE: 10, GUARDA_MOTOR: 11,
  '4P': 12, DIN_ALTO: 13, '3P': 14, '2P': 15, '1P_N': 16, '1P': 17,
  MEDIDOR: 18, VOLTIMETRO: 19, AMPERIMETRO: 20, SINALIZADOR: 21, TOMADA_DIN: 22, BORNE_PASSAGEM: 23, CEGO: 24, ESPACADOR: 25, TAMPA: 26,
};

/** Lista de materiais do quadro: módulos agrupados por tipo e corrente, em ordem estável. */
export function materiaisDoQuadro(modulos: readonly ModuloQuadro[]): MaterialModuloQuadro[] {
  const mapa = new Map<string, MaterialModuloQuadro>();
  for (const m of modulos) {
    const chave = `${m.tipo}|${m.corrente}`;
    const linha = mapa.get(chave);
    if (linha) linha.quantidade += 1;
    else mapa.set(chave, { tipo: m.tipo, corrente: m.corrente, quantidade: 1 });
  }
  return [...mapa.values()].sort((a, b) => (ORDEM_TIPO[a.tipo] ?? 99) - (ORDEM_TIPO[b.tipo] ?? 99) || a.corrente - b.corrente);
}

export interface MateriaisQuadroProjeto {
  quadroId: Id;
  quadroNome: string;
  itens: MaterialModuloQuadro[];
  totalModulos: number;
}

/** Lista de materiais de todos os quadros do projeto (para as tabelas/quantitativos). */
export function materiaisDosQuadrosDoProjeto(p: Project): MateriaisQuadroProjeto[] {
  const out: MateriaisQuadroProjeto[] = [];
  let indice = 0;
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component') continue;
    const familia = p.componentFamilies?.[e.familyId];
    if (!familia?.parametros.some((x) => x.id === 'modulosDIN')) continue;
    if (!e.modulos || e.modulos.length === 0) continue;
    indice += 1;
    const nome = p.quadrosEletricos?.[e.id]?.nome?.trim() || `QD ${indice}`;
    out.push({ quadroId: e.id, quadroNome: nome, itens: materiaisDoQuadro(e.modulos), totalModulos: e.modulos.length });
  }
  return out.sort((a, b) => a.quadroNome.localeCompare(b.quadroNome) || a.quadroId.localeCompare(b.quadroId));
}

export interface VistaFrontalModulo extends DisposicaoModuloQuadro {
  /** Nome legível do circuito (etiqueta da janela de identificação). */
  etiqueta: string;
  circuitoNome: string;
}

export interface VistaFrontalQuadro {
  L: number;
  A: number;
  P: number;
  trilhos: number;
  posicoesPorTrilho: number;
  modulos: VistaFrontalModulo[];
  trilhosGeo: Array<{ trilho: number; x: number; z: number; largura: number; altura: number }>;
  pentes: Array<{ trilho: number; x: number; z: number; largura: number; altura: number }>;
  barramentoNeutro: { x: number; z: number; largura: number; altura: number };
  barramentoTerra: { x: number; z: number; largura: number; altura: number };
}

/**
 * Layout da vista frontal do interior (mm): trilhos, barramento pente em cobre, barramentos N e PE e módulos com a
 * etiqueta do circuito. É a mesma geometria que o 3D resolve; a interface 2D apenas desenha este resultado.
 */
export function vistaFrontalDoQuadro(p: Project, c: Component): VistaFrontalQuadro {
  const d = dimensoesMontagemDoQuadro(p, c);
  const modulos = c.modulos ?? [];
  const disp = disporModulosQuadro(modulos, d);
  const porId = new Map(modulos.map((m) => [m.id, m] as const));
  const xBase = (d.L - d.posicoesPorTrilho * LARGURA_MODULO_DIN_MM) / 2;
  const trilhosGeo = Array.from({ length: d.trilhos }, (_, i) => {
    const centro = d.A - CENTRO_PRIMEIRO_TRILHO_MM - i * ESPACAMENTO_TRILHOS_MM;
    return {
      trilho: i + 1,
      x: xBase,
      z: centro - 17.5,
      largura: d.posicoesPorTrilho * LARGURA_MODULO_DIN_MM,
      altura: 35,
    };
  });
  const pentes = trilhosGeo.map((t) => ({ trilho: t.trilho, x: t.x + 9, z: t.z + 35 + 22, largura: Math.max(0, t.largura - 18), altura: 6 }));
  const barraLargura = Math.max(32, (d.L - 64) / 2 - 4);
  const zBarra = Math.max(28, (d.trilhos > 1 ? d.A - 190 : d.A - 70) - 95);
  return {
    L: d.L,
    A: d.A,
    P: d.P,
    trilhos: d.trilhos,
    posicoesPorTrilho: d.posicoesPorTrilho,
    modulos: disp.map((x) => {
      const m = porId.get(x.moduloId);
      const circuitoNome = m?.circuitoId ? (p.circuitosEletricos?.[m.circuitoId]?.nome ?? '') : '';
      return { ...x, etiqueta: m ? rotuloDoModulo(p, m) : x.moduloId, circuitoNome };
    }),
    trilhosGeo,
    pentes,
    barramentoNeutro: { x: 32, z: zBarra, largura: barraLargura, altura: 10 },
    barramentoTerra: { x: d.L - 32 - barraLargura, z: zBarra, largura: barraLargura, altura: 10 },
  };
}

/** Todos os tipos aceitos na montagem (para seletores e testes). */
export const TIPOS_MONTAGEM_QUADRO = TIPOS_MODULO_QUADRO_TODOS;
