import { pontosAlimentados } from './quadroMontarAlimentacao.ts';
import type { Component, Project } from './types.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import { barramentosDoQuadro } from './quadroBarramentos.ts';
import { ehModuloPassivoQuadro } from './quadroBornes.ts';
import { pontosDeConexaoDoQuadro, type PontoLigacaoQuadro } from './quadroLigacoes.ts';
import { polosOcupados } from './quadroMontagem.ts';
import { chegadaDoQuadro, PONTOS_FASE_CHEGADA } from './quadroChegada.ts';
import { capacidadeDoBorne, condutoresNoBorne, contextoDeCapacidade, ehSaidaDeCircuito, PECAS_SEM_SAIDA_DE_CIRCUITO, type ContextoCapacidade } from './quadroMontarCapacidade.ts';
import { drDoModuloQuadro } from './quadroMontarPente.ts';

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
  /** Há caminho até a chegada do medidor. */
  atendida: boolean;
  /** Já tem fio no borne, mesmo que ele não venha de lugar nenhum. */
  ligada: boolean;
}

const ehDr = (tipo: string): boolean => tipo === 'DR2P' || tipo === 'DR4P';

/** Peças que podem receber direto os condutores do medidor. */
const PECAS_DE_ENTRADA = new Set(['GERAL', 'CAIXA_MOLDADA', 'SECCIONADOR']);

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
  const alimentados = pontosAlimentados(pontos, fases, c.ligacoesQuadro ?? []);
  const out: NecessidadeDeFio[] = [];
  const pedir = (pt: PontoLigacaoQuadro): void => {
    if (pt.papel === 'fase' && faseSemChegada(pt.funcao, fases) && !ligados.has(pt.id)) return;
    out.push({
      pontoId: pt.id,
      papel: pt.papel,
      ...(pt.moduloId !== undefined ? { moduloId: pt.moduloId } : {}),
      ...(pt.circuitoId !== undefined ? { circuitoId: pt.circuitoId } : {}),
      ...(pt.barramentoId !== undefined ? { barramentoId: pt.barramentoId } : {}),
      atendida: ligados.has(pt.id) && alimentados.has(pt.id),
      ligada: ligados.has(pt.id),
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
    else if (m.circuitoId !== undefined && !PECAS_SEM_SAIDA_DE_CIRCUITO.has(m.tipo)) {
      // Neutro e terra do circuito; circuito fase-fase (mais de um polo) não leva neutro.
      if (pt.funcaoBorne === 'terra' || (pt.funcaoBorne === 'neutro' && polosOcupados(m) === 1)) pedir(pt);
    }
  }
  // Alimentação das barras e aterramento da caixa.
  for (const b of barramentosDoQuadro(c)) {
    if (b.funcao === 'ponte' || b.funcao === 'equipotencial' || b.funcao === 'outro' || faseSemChegada(b.funcao, fases)) continue;
    if (b.funcao === 'neutro' && b.origemDrId !== undefined) continue;
    // Barra de distribuição sem nenhum fio está sobrando: não é um fio que falta.
    if (b.funcao !== 'neutro' && b.funcao !== 'terra' && !(c.ligacoesQuadro ?? []).some((l) => l.origem.startsWith(`bus_${b.id}_`) || l.destino.startsWith(`bus_${b.id}_`))) continue;
    const pt = porId.get(`bus_${b.id}_entrada`);
    if (!pt) continue;
    // Barra alimentada por qualquer terminal também vale: o que conta é o caminho até a chegada.
    out.push({ pontoId: pt.id, papel: pt.papel, barramentoId: b.id, atendida: alimentados.has(pt.id), ligada: ligados.has(pt.id) });
  }
  const carcaca = porId.get('terra_carcaca');
  if (carcaca && barramentosDoQuadro(c).some((b) => b.funcao === 'terra')) pedir(carcaca);
  return out;
}

export type Compatibilidade =
  | { nivel: 'ok' }
  | { nivel: 'aviso' | 'nao'; motivo: 'mesmo_borne' | 'ja_ligado' | 'funcao' | 'duas_saidas' | 'duas_entradas_gerais' | 'saida' | 'antes_do_geral' | 'outro_circuito' | 'fases' | 'barra_do_dr' | 'sem_barra' | 'um_circuito' | 'um_fio' | 'ponta_usada' | 'borne_cheio' | 'ponte' };

/** Motivos em que não há como fazer a ligação (o borne não comporta ou ela já existe); os demais só avisam. */
export const MOTIVOS_QUE_IMPEDEM: ReadonlySet<string> = new Set(['mesmo_borne', 'ja_ligado', 'um_circuito', 'um_fio', 'ponta_usada', 'borne_cheio']);

/** Combina ligar `origem` a `destino`? "nao" ainda pode ser ligado à força; o quadro avisa, não impede. */
export function compatibilidadeDeBornes(p: ProjetoQuadro, c: Component, origem: string, destino: string, pontos: readonly PontoLigacaoQuadro[] = pontosDeConexaoDoQuadro(p, c)): Compatibilidade {
  if (origem === destino) return { nivel: 'nao', motivo: 'mesmo_borne' };
  const a = pontos.find((x) => x.id === origem);
  const b = pontos.find((x) => x.id === destino);
  if (!a || !b) return { nivel: 'nao', motivo: 'funcao' };
  return compatibilidadeDePontos(c, a, b, contextoDeCapacidade(p, c, pontos));
}

/** Por que o borne não recebe mais um condutor (até `destino`), se for o caso. */
export function borneCompleto(c: Component, ctx: ContextoCapacidade, pt: PontoLigacaoQuadro, destino = '?'): 'um_circuito' | 'um_fio' | 'ponta_usada' | 'borne_cheio' | null {
  const depois = condutoresNoBorne(ctx, pt, [...(c.ligacoesQuadro ?? []), { origem: pt.id, destino }]);
  const cabem = capacidadeDoBorne(ctx, pt);
  if (depois <= cabem) return null;
  if (cabem === 2) return 'borne_cheio';
  if (pt.categoria === 'entrada_geral' || pt.categoria === 'circuito') return 'ponta_usada';
  return ehSaidaDeCircuito(ctx, pt) ? 'um_circuito' : 'um_fio';
}

export function compatibilidadeDePontos(c: Component, a: PontoLigacaoQuadro, b: PontoLigacaoQuadro, ctx: ContextoCapacidade): Compatibilidade {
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
  // A alimentação entra pelos bornes de linha (em cima): o de saída de um ramal não recebe chegada nem barra.
  const barra = (x: PontoLigacaoQuadro): boolean => x.categoria === 'barramento' || x.categoria === 'barramento_entrada';
  const saidaDeRamal = (x: PontoLigacaoQuadro): boolean => {
    const m = saida(x) ? modulo(x) : undefined;
    return m?.circuitoId !== undefined && !PECAS_SEM_SAIDA_DE_CIRCUITO.has(m.tipo);
  };
  for (const [x, y] of [[a, b], [b, a]] as const) {
    if (x.papel === 'fase' && y.papel === 'fase' && ((chegada(x) && saida(y)) || (barra(x) && saidaDeRamal(y)))) return { nivel: 'nao', motivo: 'saida' };
  }
  if (chegada(a) && chegada(b)) return { nivel: 'nao', motivo: 'duas_entradas_gerais' };
  for (const [x, y] of [[a, b], [b, a]] as const) {
    const cheio = borneCompleto(c, ctx, x, y.id);
    if (cheio) return { nivel: 'nao', motivo: cheio };
  }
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
    if (fa && fb && fa !== fb) return { nivel: 'nao', motivo: 'fases' };
    // Ligar a chegada direto num ramal ou numa barra deixa esse trecho fora do geral.
    if (modulos.some((m) => PECAS_DE_ENTRADA.has(m.tipo))) {
      for (const [x, y] of [[a, b], [b, a]] as const) {
        const m = modulo(y);
        if (chegada(x) && (barra(y) || (m !== undefined && !PECAS_DE_ENTRADA.has(m.tipo) && m.tipo !== 'DPS' && m.tipo !== 'MEDIDOR'))) return { nivel: 'nao', motivo: 'antes_do_geral' };
        // O protetor antes do geral é permitido, mas com ressalva: o geral não o desliga.
        if (chegada(x) && m?.tipo === 'DPS') return { nivel: 'aviso', motivo: 'antes_do_geral' };
      }
    }
  }
  // Neutro de circuito protegido por DR vai à barra própria do DR.
  for (const [x, y] of [[a, b], [b, a]] as const) {
    const m = modulo(x);
    if (!m || !y.barramentoId || x.papel !== 'neutro') continue;
    const barra = barramentosDoQuadro(c).find((q) => q.id === y.barramentoId);
    const dr = drDoModuloQuadro(modulos, m);
    if (dr && barra?.origemDrId !== dr.id) return { nivel: 'nao', motivo: 'barra_do_dr' };
    if (!dr && !ehDr(m.tipo) && barra?.origemDrId !== undefined) return { nivel: 'nao', motivo: 'barra_do_dr' };
  }
  // Unir a barra do diferencial à barra geral de neutro também o faz desarmar.
  if (a.papel === 'neutro' && b.papel === 'neutro' && a.barramentoId && b.barramentoId) {
    const [ba, bb] = [a, b].map((x) => barramentosDoQuadro(c).find((q) => q.id === x.barramentoId));
    if (ba?.origemDrId !== bb?.origemDrId) return { nivel: 'nao', motivo: 'barra_do_dr' };
  }
  // Segundo fio no mesmo borne de alimentação: vale, mas o pente é melhor.
  for (const [x, y] of [[a, b], [b, a]] as const) {
    if (x.categoria !== 'modulo_entrada' && x.categoria !== 'modulo_saida') continue;
    const atuais = c.ligacoesQuadro ?? [];
    if (condutoresNoBorne(ctx, x, atuais) === 1 && condutoresNoBorne(ctx, x, [...atuais, { origem: x.id, destino: y.id }]) === 2) return { nivel: 'aviso', motivo: 'ponte' };
  }
  return { nivel: 'ok' };
}

/** Fases que chegam ao quadro, para dar nome e cor aos terminais da chegada. */
export function pontosDeFaseDaChegada(p: ProjetoQuadro, c: Component): readonly string[] {
  return PONTOS_FASE_CHEGADA.slice(0, chegadaDoQuadro(p, c).fases);
}
