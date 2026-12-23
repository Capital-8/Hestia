import type { Component, Project } from './types.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import type { LigacaoInternaQuadro } from './quadroTipos.ts';
import { barramentosDoQuadro } from './quadroBarramentos.ts';
import { ehModuloPassivoQuadro } from './quadroBornes.ts';
import { ligarAutomaticamenteQuadro, pontosDeConexaoDoQuadro, type PontoLigacaoQuadro } from './quadroLigacoes.ts';
import { polosOcupados } from './quadroMontagem.ts';
import { chegadaDoQuadro, PONTOS_FASE_CHEGADA } from './quadroChegada.ts';

/*
 * Montagem manual do quadro: o que ainda precisa de fio, quais bornes combinam entre si e o "ligar o que falta", que
 * só acrescenta fios aos bornes vazios e nunca apaga nem troca o que a pessoa ligou.
 */

type ProjetoQuadro = Pick<Project, 'componentFamilies' | 'circuitosEletricos'>;

export interface NecessidadeDeFio {
  /** Borne que precisa receber um fio. */
  pontoId: string;
  papel: 'fase' | 'neutro' | 'terra';
  moduloId?: string;
  circuitoId?: string;
  barramentoId?: string;
  atendida: boolean;
}

const ehDr = (tipo: string): boolean => tipo === 'DR2P' || tipo === 'DR4P';
/** Proteções que não têm condutor de circuito saindo para o eletroduto. */
const SEM_SAIDA_DE_CIRCUITO = new Set(['DR2P', 'DR4P', 'GERAL', 'SECCIONADOR', 'DPS', 'CAIXA_MOLDADA']);

function circuitosDe(m: ModuloQuadro): string[] {
  const out = m.circuitoId ? [m.circuitoId] : [];
  for (const id of m.circuitosIds ?? []) if (!out.includes(id)) out.push(id);
  return out;
}

/** DR que protege o módulo (algum circuito em comum), se houver. */
export function drDoModuloQuadro(modulos: readonly ModuloQuadro[], m: ModuloQuadro): ModuloQuadro | undefined {
  if (ehDr(m.tipo)) return undefined;
  const cirs = circuitosDe(m);
  if (cirs.length === 0) return undefined;
  return modulos.find((dr) => ehDr(dr.tipo) && circuitosDe(dr).some((x) => cirs.includes(x)));
}

/** Fase que não chega a este quadro (a terceira numa alimentação de duas fases, por exemplo). */
function faseSemChegada(funcao: string | undefined, fases: number): boolean {
  return (funcao === 'faseS' && fases < 2) || (funcao === 'faseT' && fases < 3);
}

/** Todos os bornes que precisam de fio para o quadro funcionar, com a marca dos já atendidos. */
export function necessidadesDoQuadro(p: ProjetoQuadro, c: Component): NecessidadeDeFio[] {
  const pontos = pontosDeConexaoDoQuadro(p, c);
  const porId = new Map(pontos.map((x) => [x.id, x]));
  const modulos = new Map((c.modulos ?? []).map((m) => [m.id, m]));
  const ligados = new Set<string>();
  for (const l of c.ligacoesQuadro ?? []) { ligados.add(l.origem); ligados.add(l.destino); }
  const { fases } = chegadaDoQuadro(p, c);
  const out: NecessidadeDeFio[] = [];
  const pedir = (pt: PontoLigacaoQuadro): void => {
    if (pt.papel === 'fase' && faseSemChegada(pt.funcao, fases) && !ligados.has(pt.id)) return;
    out.push({
      pontoId: pt.id,
      papel: pt.papel,
      ...(pt.moduloId !== undefined ? { moduloId: pt.moduloId } : {}),
      ...(pt.circuitoId !== undefined ? { circuitoId: pt.circuitoId } : {}),
      ...(pt.barramentoId !== undefined ? { barramentoId: pt.barramentoId } : {}),
      atendida: ligados.has(pt.id),
    });
  };
  for (const pt of pontos) {
    if (pt.categoria === 'circuito') {
      pedir(pt);
      continue;
    }
    const m = pt.moduloId === undefined ? undefined : modulos.get(pt.moduloId);
    if (!m || ehModuloPassivoQuadro(m.tipo) || m.tipo === 'TOMADA_DIN') continue;
    if (pt.funcaoBorne === 'entrada') pedir(pt);
    else if (ehDr(m.tipo) && pt.funcaoBorne === 'saida' && pt.papel === 'neutro') pedir(pt);
    else if (pt.funcaoBorne === 'terra' && m.tipo === 'DPS') pedir(pt);
    else if (m.circuitoId !== undefined && !SEM_SAIDA_DE_CIRCUITO.has(m.tipo)) {
      // Neutro e terra do circuito; circuito fase-fase (mais de um polo) não leva neutro.
      if (pt.funcaoBorne === 'terra' || (pt.funcaoBorne === 'neutro' && polosOcupados(m) === 1)) pedir(pt);
    }
  }
  // Alimentação das barras e aterramento da caixa.
  for (const b of barramentosDoQuadro(c)) {
    if (b.funcao === 'ponte' || b.funcao === 'equipotencial' || b.funcao === 'outro' || faseSemChegada(b.funcao, fases)) continue;
    if (b.funcao === 'neutro' && b.origemDrId !== undefined) continue;
    const pt = porId.get(`bus_${b.id}_entrada`);
    if (!pt) continue;
    // Barra de neutro ou terra alimentada por qualquer terminal também vale.
    const atendida = ligados.has(pt.id) || [...ligados].some((id) => id.startsWith(`bus_${b.id}_t`) && alimentaBarra(c.ligacoesQuadro ?? [], id));
    out.push({ pontoId: pt.id, papel: pt.papel, barramentoId: b.id, atendida });
  }
  const carcaca = porId.get('terra_carcaca');
  if (carcaca && barramentosDoQuadro(c).some((b) => b.funcao === 'terra')) pedir(carcaca);
  return out;
}

/** O fio que sai do terminal de barra vem de uma fonte (chegada, carcaça ou saída de proteção)? */
function alimentaBarra(ligacoes: readonly LigacaoInternaQuadro[], terminal: string): boolean {
  return ligacoes.some((l) => {
    const outro = l.origem === terminal ? l.destino : l.destino === terminal ? l.origem : null;
    return outro !== null && (outro.startsWith('entrada_geral') || outro === 'terra_carcaca' || outro.startsWith('borne_saida_') || outro.startsWith('borne_neutro_saida_'));
  });
}

export type Compatibilidade =
  | { nivel: 'ok' }
  | { nivel: 'aviso' | 'nao'; motivo: 'mesmo_borne' | 'ja_ligado' | 'funcao' | 'duas_saidas' | 'duas_entradas_gerais' | 'outro_circuito' | 'fases' | 'barra_do_dr' | 'sem_barra' };

/** Combina ligar `origem` a `destino`? "nao" ainda pode ser ligado à força; o quadro avisa, não impede. */
export function compatibilidadeDeBornes(p: ProjetoQuadro, c: Component, origem: string, destino: string, pontos: readonly PontoLigacaoQuadro[] = pontosDeConexaoDoQuadro(p, c)): Compatibilidade {
  if (origem === destino) return { nivel: 'nao', motivo: 'mesmo_borne' };
  const a = pontos.find((x) => x.id === origem);
  const b = pontos.find((x) => x.id === destino);
  if (!a || !b) return { nivel: 'nao', motivo: 'funcao' };
  return compatibilidadeDePontos(c, a, b);
}

export function compatibilidadeDePontos(c: Component, a: PontoLigacaoQuadro, b: PontoLigacaoQuadro): Compatibilidade {
  if (a.id === b.id) return { nivel: 'nao', motivo: 'mesmo_borne' };
  if ((c.ligacoesQuadro ?? []).some((l) => (l.origem === a.id && l.destino === b.id) || (l.origem === b.id && l.destino === a.id))) return { nivel: 'nao', motivo: 'ja_ligado' };
  const generico = (x: PontoLigacaoQuadro): boolean => x.funcaoBarramento === 'ponte' || x.funcaoBarramento === 'outro';
  if (!generico(a) && !generico(b) && a.papel !== b.papel) return { nivel: 'nao', motivo: 'funcao' };
  const modulos = c.modulos ?? [];
  const modulo = (x: PontoLigacaoQuadro): ModuloQuadro | undefined => modulos.find((m) => m.id === x.moduloId);
  const auxiliar = (x: PontoLigacaoQuadro): boolean => x.moduloId !== undefined && (x.funcaoBorne === 'neutro' || (x.funcaoBorne === 'terra' && modulo(x)?.tipo !== 'DPS'));
  const saida = (x: PontoLigacaoQuadro): boolean => x.categoria === 'modulo_saida';
  const chegada = (x: PontoLigacaoQuadro): boolean => x.categoria === 'entrada_geral';
  for (const [x, y] of [[a, b], [b, a]] as const) {
    // Ponta de fase do circuito: só na saída do próprio disjuntor.
    if (x.categoria === 'circuito' && !(saida(y) && x.id.startsWith(`circuito_${y.circuitoId}_${y.moduloId}_`))) return { nivel: 'nao', motivo: 'outro_circuito' };
    if (auxiliar(x) && y.categoria !== 'barramento' && y.categoria !== 'barramento_entrada') return { nivel: 'nao', motivo: 'sem_barra' };
  }
  if (saida(a) && saida(b)) return { nivel: 'nao', motivo: 'duas_saidas' };
  if (chegada(a) && chegada(b)) return { nivel: 'nao', motivo: 'duas_entradas_gerais' };
  if (a.papel === 'fase' && b.papel === 'fase') {
    const fixa = (x: PontoLigacaoQuadro): string | null => {
      if (x.categoria === 'circuito') return null;
      const m = modulo(x);
      // Disjuntor de um polo ainda sem alimentação assume a fase de quem ligar nele.
      if (m && m.polos === 1 && x.funcaoBorne === 'entrada' && !(c.ligacoesQuadro ?? []).some((l) => l.origem === x.id || l.destino === x.id)) return null;
      return x.funcao === 'faseR' || x.funcao === 'faseS' || x.funcao === 'faseT' ? x.funcao : null;
    };
    const fa = fixa(a);
    const fb = fixa(b);
    if (fa && fb && fa !== fb) return { nivel: 'aviso', motivo: 'fases' };
  }
  // Neutro de circuito protegido por DR vai à barra própria do DR.
  for (const [x, y] of [[a, b], [b, a]] as const) {
    const m = modulo(x);
    if (!m || !y.barramentoId || x.papel !== 'neutro') continue;
    const barra = barramentosDoQuadro(c).find((q) => q.id === y.barramentoId);
    const dr = drDoModuloQuadro(modulos, m);
    if (dr && x.funcaoBorne !== 'entrada' && barra?.origemDrId !== dr.id) return { nivel: 'aviso', motivo: 'barra_do_dr' };
    if (!dr && !ehDr(m.tipo) && barra?.origemDrId !== undefined) return { nivel: 'aviso', motivo: 'barra_do_dr' };
  }
  return { nivel: 'ok' };
}

export interface ResultadoLigarFaltantes {
  /** Todas as ligações: as que já existiam, intactas, mais as novas. */
  ligacoes: LigacaoInternaQuadro[];
  novas: LigacaoInternaQuadro[];
  /** Bornes que continuam sem fio. */
  semSolucao: string[];
}

const TERMINAL_DE_BARRA = /^bus_(.+)_t(\d+)$/;

/** Acrescenta fios só nos bornes que estão vazios; as barras precisam existir antes (inclusive as próprias de cada DR). */
export function ligarOQueFaltaQuadro(p: ProjetoQuadro, c: Component): ResultadoLigarFaltantes {
  const atuais = [...(c.ligacoesQuadro ?? [])];
  const faltam = new Set(necessidadesDoQuadro(p, c).filter((n) => !n.atendida).map((n) => n.pontoId));
  const sugeridas = ligarAutomaticamenteQuadro(p, c).ligacoes;
  const { fases } = chegadaDoQuadro(p, c);
  const semFase = new Set(pontosDeConexaoDoQuadro(p, c).filter((x) => x.papel === 'fase' && faseSemChegada(x.funcao, fases)).map((x) => x.id));
  const barras = new Map(barramentosDoQuadro(c).map((b) => [b.id, b]));
  const usados = new Set<string>();
  const ids = new Set(atuais.map((l) => l.id));
  const pares = new Set<string>();
  for (const l of atuais) {
    usados.add(l.origem);
    usados.add(l.destino);
    pares.add([l.origem, l.destino].sort().join('|'));
  }
  /** Terminal livre mais próximo do sugerido, na mesma barra. */
  const terminalLivre = (id: string): string => {
    const m = TERMINAL_DE_BARRA.exec(id);
    if (!m || !usados.has(id)) return id;
    const total = barras.get(m[1]!)?.terminais ?? 0;
    const quer = Number(m[2]);
    for (let d = 1; d < total; d += 1) {
      for (const t of [quer + d, quer - d]) {
        if (t >= 1 && t <= total && !usados.has(`bus_${m[1]}_t${t}`)) return `bus_${m[1]}_t${t}`;
      }
    }
    return id;
  };
  // Primeiro as saídas e alimentações, na ordem sugerida, que já distribui os terminais de forma organizada.
  const novas: LigacaoInternaQuadro[] = [];
  let n = 1;
  for (const s of sugeridas) {
    const atende = faltam.has(s.origem) ? s.origem : faltam.has(s.destino) ? s.destino : null;
    if (atende === null || semFase.has(s.origem) || semFase.has(s.destino)) continue;
    const origem = s.origem === atende ? s.origem : terminalLivre(s.origem);
    const destino = s.destino === atende ? s.destino : terminalLivre(s.destino);
    const par = [origem, destino].sort().join('|');
    if (pares.has(par)) continue;
    while (ids.has(`l${n}`)) n += 1;
    const nova = { ...s, id: `l${n}`, origem, destino };
    ids.add(nova.id);
    pares.add(par);
    usados.add(origem);
    usados.add(destino);
    faltam.delete(origem);
    faltam.delete(destino);
    novas.push(nova);
  }
  return { ligacoes: [...atuais, ...novas], novas, semSolucao: [...faltam] };
}

/** Fases que chegam ao quadro, para dar nome e cor aos terminais da chegada. */
export function pontosDeFaseDaChegada(p: ProjetoQuadro, c: Component): readonly string[] {
  return PONTOS_FASE_CHEGADA.slice(0, chegadaDoQuadro(p, c).fases);
}
