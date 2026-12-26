/* eslint-disable max-lines -- catálogo, posição de potência, validações e vista frontal do quadro em coesão (ficha elet-disjuntores-potencia). */
import { nomeLegivelDoBarramento } from './quadroBarramentosNomes.ts';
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
  MODULOS_DIN,
  TIPOS_MODULO_QUADRO_TODOS,
  capacidadesEfetivasDosTrilhos,
  dimensoesModuloQuadro,
  dimensoesTipicasDaInstancia,
  disporModulosQuadro,
  geometriaLegadaDoQuadro,
  modulosCabemNoQuadro,
  parametrosDeMontagemDoQuadro,
  polosValidosDoTipo,
  posicoesPorTrilhoDe,
  problemasDosModulosQuadro,
  trilhosPorModulosDin,
  valoresComTipicosDoQuadro,
  type CurvaDisjuntor,
  type FaseModulo,
  type ModuloQuadro,
  type TipoModuloQuadro,
} from './quadroModulos.ts';
import {
  LARGURA_MODULO_DIN_MM,
  conferirCapacidadeGeometricaQuadro,
  fileirasQueCabemNaAltura,
  posicoesQueCabemNoTrilho,
} from './quadroCapacidade.ts';
import { infoDoBarramento } from './quadroBarramentos.ts';
import type { BarramentoQuadro } from './quadroTipos.ts';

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
  // Tampa cega: peça única para vão vazio e reserva (projetos antigos com ESPACADOR ou TAMPA são a mesma peça).
  { id: 'cego', tipo: 'CEGO', polos: 1, correntePadrao: 16, curvaPadrao: 'C', polosOpcoes: [1, 2, 3, 4] },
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
  if (opcoes.poloNeutro !== undefined) base.poloNeutro = opcoes.poloNeutro;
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

/** Capacidade física efetiva (posições DIN) da geometria do quadro: mesma fonte do painel, da auto-montagem e da validação. */
export function capacidadeFisicaDoQuadro(d: Pick<DimensoesMontagemQuadro, 'modulosDIN' | 'L' | 'A' | 'trilhos' | 'posicoesPorTrilho' | 'trilhosConfig'>): number {
  return capacidadesEfetivasDosTrilhos(d.modulosDIN, {
    L: d.L, A: d.A, trilhos: d.trilhos, posicoesPorTrilho: d.posicoesPorTrilho,
    ...(d.trilhosConfig ? { trilhosConfig: d.trilhosConfig } : {}),
  }).reduce((soma, cap) => soma + cap, 0);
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
  const tip = dimensoesTipicasDaInstancia(modulosDIN, montagem, c.values);
  const n = (id: 'L' | 'A' | 'P', padrao: number): number => {
    const bruto = tipicos?.[id] ?? valorDeParametro(p, c, id);
    const v = typeof bruto === 'number' ? bruto : Number(bruto);
    return Number.isFinite(v) ? v : padrao;
  };
  const inteiroPositivo = (bruto: unknown): number | undefined => {
    const v = typeof bruto === 'number' ? bruto : Number(bruto);
    return Number.isFinite(v) && v >= 1 ? Math.round(v) : undefined;
  };
  const config = Array.isArray(c.trilhosQuadro) ? c.trilhosQuadro : undefined;
  const trilhos = config ? Math.max(1, config.length) : (inteiroPositivo(c.values?.trilhos) ?? tip.trilhos ?? trilhosPorModulosDin(modulosDIN));
  const posicoesPorTrilho = config
    ? Math.max(1, ...config.map((t) => Math.max(0, Math.round(t.comprimentoModulos))))
    : (inteiroPositivo(c.values?.posicoesPorTrilho) ?? tip.posicoesPorTrilho ?? posicoesPorTrilhoDe(modulosDIN));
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
  const cap = Math.min(posicoesDoTrilhoEm(d, alvo.trilho), posicoesQueCabemNoTrilho(d.L));
  if (alvo.slot + polos > cap) {
    const livres = Math.max(0, cap - alvo.slot);
    return {
      ok: false,
      codigo: 'quadro-trilho-excede',
      mensagem: `O trilho ${alvo.trilho} tem ${livres} posição(ões) livre(s) a partir da posição ${alvo.slot + 1}; o módulo de ${polos} polos não cabe (${cap} posições no trilho) e estoura o trilho.`,
    };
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

/**
 * Reacomoda automaticamente os módulos sem posição explícita anterior (busca o primeiro lugar livre nos trilhos da
 * geometria atual). Módulos que não cabem continuam na lista (não são apagados) e são devolvidos em `naoCabem`.
 */
export function reacomodarModulosNoQuadro(
  modulos: readonly ModuloQuadro[],
  d: Pick<DimensoesMontagemQuadro, 'L' | 'A' | 'P' | 'trilhos' | 'posicoesPorTrilho' | 'trilhosConfig'>,
): { modulos: ModuloQuadro[]; naoCabem: ModuloQuadro[] } {
  const larguraCap = posicoesQueCabemNoTrilho(d.L);
  const maxFileiras = fileirasQueCabemNaAltura(d.A);
  if (larguraCap < 1 || maxFileiras < 1) {
    const naoCabem = modulos.filter((m) => !ehModuloDePotencia(m.tipo)).map((m) => ({ ...m }));
    return { modulos: modulos.map((m) => ({ ...m })), naoCabem };
  }
  let dEfetivo: typeof d;
  if (d.trilhosConfig) {
    const n = Math.min(d.trilhosConfig.length, maxFileiras);
    const cfgs = d.trilhosConfig.slice(0, n).map((t) => ({
      ...t,
      comprimentoModulos: Math.min(Math.max(0, Math.round(t.comprimentoModulos)), larguraCap),
    }));
    dEfetivo = { ...d, trilhos: Math.max(1, cfgs.length), posicoesPorTrilho: Math.max(1, ...cfgs.map((t) => t.comprimentoModulos)), trilhosConfig: cfgs };
  } else {
    dEfetivo = {
      ...d,
      trilhos: Math.min(Math.max(1, Math.round(d.trilhos)), maxFileiras),
      posicoesPorTrilho: Math.min(Math.max(1, Math.round(d.posicoesPorTrilho)), larguraCap),
    };
  }
  const semPosicao = modulos.map((m) => {
    if (ehModuloDePotencia(m.tipo)) return { ...m };
    const copia = { ...m };
    delete copia.trilho;
    delete copia.slot;
    return copia;
  });
  const disp = disporModulosQuadro(semPosicao, dEfetivo);
  const porId = new Map(disp.map((x) => [x.moduloId, x] as const));
  const naoCabem: ModuloQuadro[] = [];
  const resultado = modulos.map((m) => {
    if (ehModuloDePotencia(m.tipo)) return { ...m };
    const x = porId.get(m.id);
    if (!x) {
      naoCabem.push({ ...m });
      return { ...m };
    }
    return { ...m, trilho: x.trilho, slot: x.slot };
  });
  return { modulos: resultado, naoCabem };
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

/**
 * Carga por fase como os bornes são alimentados: o bifásico divide a carga entre a fase marcada e a seguinte das que
 * chegam (as dos seus dois polos).
 */
export function cargaPorFaseNosPolos(p: Pick<Project, 'circuitosEletricos'>, modulos: readonly ModuloQuadro[], fases: 1 | 2 | 3 = 3): Record<FaseModulo, number> {
  const bifasicos = fases === 1 ? [] : modulos.filter((m) => m.tipo === '2P' && m.circuitoId !== undefined && m.fase !== undefined);
  const porFase = { ...calcularEquilibrioFases(p, modulos.filter((m) => !bifasicos.includes(m))).porFase };
  const ordem = ['R', 'S', 'T'] as const;
  for (const m of bifasicos) {
    const circuito = p.circuitosEletricos?.[m.circuitoId!];
    const metade = (circuito ? totalDoCircuito(circuito) : 0) / 2;
    porFase[m.fase!] += metade;
    porFase[ordem[(ordem.indexOf(m.fase!) + 1) % fases]!] += metade;
  }
  return porFase;
}

export interface CargaDasFasesDoQuadro {
  porFase: Record<FaseModulo, number>;
  /** Fases que entram na conta: as que chegam (e alguma outra que já tenha carga). */
  presentes: FaseModulo[];
  desequilibrioPct: number;
}

/** A mesma conta de equilíbrio para a janela de montagem e para os avisos do modelo. */
export function cargaDasFasesDoQuadro(p: Pick<Project, 'circuitosEletricos'>, modulos: readonly ModuloQuadro[], fases: 1 | 2 | 3): CargaDasFasesDoQuadro {
  const porFase = cargaPorFaseNosPolos(p, modulos, fases);
  const presentes = (['R', 'S', 'T'] as const).filter((f, i) => i < fases || porFase[f] > 0);
  const cargas = presentes.map((f) => porFase[f]);
  const maior = Math.max(...cargas);
  return { porFase, presentes, desequilibrioPct: maior > 0 ? ((maior - Math.min(...cargas)) / maior) * 100 : 0 };
}

const TIPOS_COM_CIRCUITO = new Set<TipoModuloQuadro>(['1P', '2P', '3P', '4P', '1P_N', 'DIN_ALTO', 'DR2P', 'DR4P', 'CAIXA_MOLDADA', 'GUARDA_MOTOR', 'FUSIVEL']);

/**
 * Um módulo na posição (trilho, slot) invade algum barramento/faixa reservada do quadro? Devolve a mensagem, ou
 * `null` quando livre. Usa a mesma geometria de barramentos da vista e do 3D.
 */
export function moduloInvadeBarramento(
  p: Project,
  c: Component,
  modulo: Pick<ModuloQuadro, 'id' | 'tipo' | 'polos'>,
  trilho: number,
  slot: number,
  ignorarId?: Id,
): string | null {
  const barras = Array.isArray(c.barramentosQuadro) ? c.barramentosQuadro : [];
  if (barras.length === 0 || ehModuloDePotencia(modulo.tipo)) return null;
  const d = dimensoesMontagemDoQuadro(p, c);
  const atuais = (c.modulos ?? []).filter((m) => m.id !== ignorarId && m.id !== modulo.id);
  const cand: ModuloQuadro = { id: modulo.id, tipo: modulo.tipo, polos: modulo.polos, corrente: 16, trilho, slot };
  const disp = disporModulosQuadro([...atuais, cand], d);
  const alvo = disp.find((x) => x.moduloId === cand.id);
  if (!alvo) return null;
  const rMod = { x: alvo.xInicioMm, z: alvo.zCentroMm - alvo.alturaMm / 2, largura: alvo.larguraMm, altura: alvo.alturaMm };
  for (const b of barras) {
    if (!b || typeof b !== 'object') continue;
    const rBar = infoDoBarramento(p, c, b).retangulo;
    if (rMod.x < rBar.x + rBar.largura - 1e-6 && rBar.x < rMod.x + rMod.largura - 1e-6 && rMod.z < rBar.z + rBar.altura - 1e-6 && rBar.z < rMod.z + rMod.altura - 1e-6) {
      return `O módulo "${modulo.id}" (${modulo.polos} polos) invade a faixa reservada de "${nomeLegivelDoBarramento(barras, b)}".`;
    }
  }
  return null;
}

/**
 * A barra fica livre das peças montadas? Com `reservarTrilhos`, também das vagas ainda vazias, onde uma peça entraria
 * depois.
 */
export function barraLivreDasPecas(p: Project, c: Component, barra: BarramentoQuadro, reservarTrilhos = false): boolean {
  const d = dimensoesMontagemDoQuadro(p, c);
  const rBar = infoDoBarramento(p, c, barra).retangulo;
  const pecas = disporModulosQuadro((c.modulos ?? []).filter((m) => !ehModuloDePotencia(m.tipo)), d)
    .map((x) => ({ x: x.xInicioMm, z: x.zCentroMm - x.alturaMm / 2, largura: x.larguraMm, altura: x.alturaMm }));
  if (reservarTrilhos) {
    for (let trilho = 1; trilho <= d.trilhos; trilho += 1) {
      const vaga = (slot: number) => disporModulosQuadro([{ id: 'vaga', tipo: '1P', polos: 1, corrente: 16, trilho, slot }], d)[0];
      const primeira = vaga(0);
      const ultima = vaga(Math.max(0, posicoesDoTrilhoEm(d, trilho) - 1));
      if (primeira && ultima) pecas.push({ x: primeira.xInicioMm, z: primeira.zCentroMm - primeira.alturaMm / 2, largura: ultima.xInicioMm + ultima.larguraMm - primeira.xInicioMm, altura: primeira.alturaMm });
    }
  }
  return pecas.every((r) => !(r.x < rBar.x + rBar.largura - 1e-6 && rBar.x < r.x + r.largura - 1e-6 && r.z < rBar.z + rBar.altura - 1e-6 && rBar.z < r.z + r.altura - 1e-6));
}

/** Faixas ocupadas pelas barras no espelho (mm): a peça de placa (fora do trilho) não pode ficar por cima delas. */
export function faixasDosBarramentosDoQuadro(p: Project, c: Component): Array<{ x: number; z: number; largura: number; altura: number }> {
  const barras = Array.isArray(c.barramentosQuadro) ? c.barramentosQuadro : [];
  return barras.filter((b) => b && typeof b === 'object').map((b) => infoDoBarramento(p, c, b).retangulo);
}

/** Validações de montagem com mensagem clara: trilho, capacidade física, barramentos, pente, circuitos e equilíbrio de fases. */
export function validarMontagemQuadro(p: Project, c: Component, opcoes: Partial<ConfigMontagem> = {}): ProblemaMontagemQuadro[] {
  const out: ProblemaMontagemQuadro[] = [];
  const modulos = c.modulos ?? [];
  const d = dimensoesMontagemDoQuadro(p, c);
  const cfg = { ...configuracaoDeMontagem(p, c), ...opcoes };
  const basicos = problemasDosModulosQuadro(modulos);
  for (const b of basicos) out.push({ codigo: b.codigo, severidade: 'erro', mensagem: b.mensagem });

  // Capacidade física da geometria: fileiras × posições na largura útil e na altura (mesma fonte do painel e do 3D).
  const legado = geometriaLegadaDoQuadro(d.modulosDIN, d.L, d.A, d.trilhos, d.posicoesPorTrilho);
  const geometria = conferirCapacidadeGeometricaQuadro({ L: d.L, A: d.A, trilhos: d.trilhos, posicoesPorTrilho: d.posicoesPorTrilho });
  if (!legado && !geometria.ok && geometria.mensagem) {
    out.push({ codigo: 'quadro-capacidade-geometria', severidade: 'aviso', mensagem: geometria.mensagem });
  }

  if (modulos.length > 0) {
    const disp = disporModulosQuadro(modulos, d);
    const porId = new Map(modulos.map((m) => [m.id, m] as const));
    const ocupacao = new Map<string, { id: Id; fim: number }>();
    const somaPorTrilho = new Map<number, number>();
    for (const m of modulos) {
      if (ehModuloDePotencia(m.tipo)) continue;
      const x = disp.find((q) => q.moduloId === m.id);
      const trilhoEfetivo = x?.trilho ?? (Number.isInteger(m.trilho) ? Math.min(d.trilhos, Math.max(1, m.trilho!)) : 1);
      const largura = polosOcupados(m);
      if (m.trilho !== undefined || m.slot !== undefined) {
        const capDoModulo = Math.min(posicoesDoTrilhoEm(d, Number.isInteger(m.trilho) ? m.trilho! : 1), posicoesQueCabemNoTrilho(d.L));
        if (m.trilho === undefined || m.slot === undefined || !Number.isInteger(m.trilho) || !Number.isInteger(m.slot) || m.trilho < 1 || m.trilho > d.trilhos || m.slot < 0 || m.slot + largura > capDoModulo) {
          const livres = Math.max(0, capDoModulo - (Number.isInteger(m.slot) ? Math.max(0, m.slot!) : 0));
          out.push({
            codigo: 'quadro-trilho-excede',
            severidade: 'erro',
            mensagem: `O trilho ${String(m.trilho ?? '?')} tem ${livres} posição(ões) livre(s); o módulo "${m.id}" de ${largura} polos não cabe (${capDoModulo} posições por trilho) e estoura o trilho.`,
            moduloId: m.id,
            trilho: trilhoEfetivo,
          });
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
      somaPorTrilho.set(trilhoEfetivo, (somaPorTrilho.get(trilhoEfetivo) ?? 0) + largura);
    }
    // Módulos nunca sobre barramento/faixa reservada (nem sobre o pente clipado no trilho).
    for (const x of disp) {
      const m = porId.get(x.moduloId);
      if (!m || ehModuloDePotencia(m.tipo)) continue;
      const invasao = moduloInvadeBarramento(p, c, m, x.trilho, x.slot, m.id);
      if (invasao) {
        out.push({ codigo: 'quadro-modulo-invade-barramento', severidade: 'erro', mensagem: invasao, moduloId: m.id, trilho: x.trilho });
      }
    }
    const capacidades = legado
      ? Array.from({ length: d.trilhos }, () => d.posicoesPorTrilho)
      : capacidadesEfetivasDosTrilhos(d.modulosDIN, {
        L: d.L, A: d.A, trilhos: d.trilhos, posicoesPorTrilho: d.posicoesPorTrilho,
        ...(d.trilhosConfig ? { trilhosConfig: d.trilhosConfig } : {}),
      });
    const capacidadeTotalEfetiva = capacidades.reduce((s, c) => s + c, 0);
    const somaTotal = modulos.reduce((s, m) => s + polosOcupados(m), 0);
    if (legado) {
      if (somaTotal > capacidadeTotalEfetiva) {
        out.push({ codigo: 'quadro-trilho-excede', severidade: 'erro', mensagem: `A soma dos polos dos módulos passa da capacidade do quadro (${capacidadeTotalEfetiva} posições DIN em ${d.trilhos} trilho(s)).` });
      }
    } else if (d.trilhosConfig) {
      if (somaTotal > capacidadeTotalEfetiva) {
        out.push({ codigo: 'quadro-trilho-excede', severidade: 'erro', mensagem: `A soma dos polos dos módulos passa da capacidade dos trilhos (${capacidadeTotalEfetiva} posições DIN).` });
      }
    } else if (!modulosCabemNoQuadro(modulos, d.modulosDIN, { L: d.L, A: d.A, trilhos: d.trilhos, posicoesPorTrilho: d.posicoesPorTrilho })) {
      out.push({ codigo: 'quadro-trilho-excede', severidade: 'erro', mensagem: `A soma dos polos dos módulos passa da capacidade do quadro (${capacidadeTotalEfetiva} posições DIN em ${d.trilhos} trilho(s)).` });
    }
    for (const [trilho, soma] of somaPorTrilho) {
      const cap = capacidades[trilho - 1] ?? 0;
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
      if (TIPOS_COM_CIRCUITO.has(m.tipo) && !m.circuitosIds?.length && (m.circuitoId === undefined || !String(m.circuitoId).trim())) {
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
    // Quadro com a chegada informada usa as fases que de fato chegam; sem ela, as três.
    const eq = c.chegadaQuadro
      ? cargaDasFasesDoQuadro(p, modulos, c.chegadaQuadro.fases)
      : { ...calcularEquilibrioFases(p, modulos), presentes: ['R', 'S', 'T'] as const };
    if (eq.desequilibrioPct > cfg.limiteDesbalanceamentoPct + 1e-9) {
      const pct = (v: number): string => String(Math.round(v * 10) / 10).replace('.', ','); // units-ok: carga (VA) e percentual num aviso só em português; não são medidas do projeto
      const nomes = c.chegadaQuadro ? { R: 'L1', S: 'L2', T: 'L3' } : { R: 'R', S: 'S', T: 'T' };
      out.push({
        codigo: 'quadro-fase-desbalanceada',
        severidade: 'aviso',
        mensagem: `Fases desbalanceadas: ${eq.presentes.map((f) => `${nomes[f]} ${pct(eq.porFase[f])} VA`).join(', ')} — desequilíbrio de ${pct(eq.desequilibrioPct)}% acima do limite de ${pct(cfg.limiteDesbalanceamentoPct)}%.`,
      });
    }
    for (const prob of problemasDePotenciaNoQuadro(modulos, d, disp)) {
      out.push({ codigo: prob.codigo, severidade: 'erro', mensagem: prob.mensagem, ...(prob.moduloId !== undefined ? { moduloId: prob.moduloId } : {}) });
    }
    const geral = modulos.find((m) => m.tipo === 'CAIXA_MOLDADA') ?? modulos.find((m) => m.tipo === 'GERAL');
    // No quadro montado (chegada informada) não se avisa: os ramais não carregam todos juntos.
    if (geral && !c.chegadaQuadro) {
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
          mensagem: `O módulo "${m.id}" tem disjuntor de ${m.corrente} A acima da capacidade de ${linha.correnteA} A da seção ${secao} mm² informada para o circuito "${m.circuitoId}".`, // units-ok: seção de condutor em mm², unidade fixa de bitola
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
  /** Capacidade de interrupção típica (kA), quando o módulo a declara (DPS e disjuntores de caixa moldada). */
  capacidadeInterrupcaoKa?: number;
}

const ORDEM_TIPO: Readonly<Record<string, number>> = {
  GERAL: 0, CAIXA_MOLDADA: 1, DR2P: 2, DR4P: 3, DPS: 4, SECCIONADOR: 5, FUSIVEL: 6, CONTATOR: 7,
  RELE_IMPULSO: 8, TEMPORIZADOR: 9, RELE_FALTA_FASE: 10, GUARDA_MOTOR: 11,
  '4P': 12, DIN_ALTO: 13, '3P': 14, '2P': 15, '1P_N': 16, '1P': 17,
  MEDIDOR: 18, VOLTIMETRO: 19, AMPERIMETRO: 20, SINALIZADOR: 21, TOMADA_DIN: 22, BORNE_PASSAGEM: 23, CEGO: 24, ESPACADOR: 25, TAMPA: 26,
};

/** A peça é a tampa cega? Inclui os tipos antigos de espaçador e tampa de fechamento. */
export function ehTampaCega(tipo: string): boolean {
  return tipo === 'CEGO' || tipo === 'ESPACADOR' || tipo === 'TAMPA';
}

/** Tipos oferecidos nos seletores: os tipos antigos de tampa continuam abrindo, mas não são mais oferecidos. */
export const TIPOS_MODULO_QUADRO_OFERECIDOS: readonly TipoModuloQuadro[] = TIPOS_MODULO_QUADRO_TODOS.filter((t) => t !== 'ESPACADOR' && t !== 'TAMPA');

/** Lista de materiais do quadro: módulos agrupados por tipo e corrente, em ordem estável. */
export function materiaisDoQuadro(modulos: readonly ModuloQuadro[]): MaterialModuloQuadro[] {
  const mapa = new Map<string, MaterialModuloQuadro>();
  for (const m of modulos) {
    const tipo = ehTampaCega(m.tipo) ? 'CEGO' : m.tipo;
    const chave = `${tipo}|${m.corrente}`;
    const linha = mapa.get(chave);
    if (linha) linha.quantidade += 1;
    else mapa.set(chave, { tipo, corrente: m.corrente, quantidade: 1 });
  }
  return [...mapa.values()].sort((a, b) => (ORDEM_TIPO[a.tipo] ?? 99) - (ORDEM_TIPO[b.tipo] ?? 99) || a.corrente - b.corrente);
}

export interface MateriaisQuadroProjeto {
  quadroId: Id;
  quadroNome: string;
  itens: MaterialModuloQuadro[];
  totalModulos: number;
  /** Capacidade física efetiva (posições DIN) da geometria do quadro, pela mesma fonte do painel. */
  capacidade: number;
  /** Posições ocupadas pelos módulos DIN (sem as posições de potência). */
  posicoesUsadas: number;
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
    const d = dimensoesMontagemDoQuadro(p, e);
    const capacidade = capacidadeFisicaDoQuadro(d);
    out.push({
      quadroId: e.id,
      quadroNome: nome,
      itens: materiaisDoQuadro(e.modulos),
      totalModulos: e.modulos.length,
      capacidade,
      posicoesUsadas: e.modulos.reduce((s, m) => s + polosOcupados(m), 0),
    });
  }
  return out.sort((a, b) => a.quadroNome.localeCompare(b.quadroNome) || a.quadroId.localeCompare(b.quadroId));
}

/** Todos os tipos aceitos na montagem (para seletores e testes). */
export const TIPOS_MONTAGEM_QUADRO = TIPOS_MODULO_QUADRO_TODOS;
