import { pontosAlimentados } from './quadroMontarAlimentacao.ts';
import type { Component, Project } from './types.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import type { LigacaoInternaQuadro } from './quadroTipos.ts';
import type { BarramentoQuadro } from './quadroTipos.ts';
import { barramentosDoQuadro } from './quadroBarramentos.ts';
import { ehModuloPassivoQuadro } from './quadroBornes.ts';
import { ligarAutomaticamenteQuadro, pontosDeConexaoDoQuadro, type PontoLigacaoQuadro } from './quadroLigacoes.ts';
import { polosOcupados } from './quadroMontagem.ts';
import { chegadaDoQuadro, PONTOS_FASE_CHEGADA } from './quadroChegada.ts';
import { capacidadeDoBorne, condutoresNoBorne, contextoDeCapacidade, distribuirEmPontes, ehSaidaDeCircuito, PECAS_SEM_SAIDA_DE_CIRCUITO, type ContextoCapacidade } from './quadroMontarCapacidade.ts';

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

function circuitosDe(m: ModuloQuadro): string[] {
  const out = m.circuitoId ? [m.circuitoId] : [];
  for (const id of m.circuitosIds ?? []) if (!out.includes(id)) out.push(id);
  return out;
}

/** Peças que podem receber direto os condutores do medidor. */
const PECAS_DE_ENTRADA = new Set(['GERAL', 'CAIXA_MOLDADA', 'SECCIONADOR']);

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
    if (fa && fb && fa !== fb) return { nivel: 'aviso', motivo: 'fases' };
    // Ligar a chegada direto num ramal ou numa barra deixa esse trecho fora do geral.
    if (modulos.some((m) => PECAS_DE_ENTRADA.has(m.tipo))) {
      for (const [x, y] of [[a, b], [b, a]] as const) {
        const m = modulo(y);
        if (chegada(x) && (barra(y) || (m !== undefined && !PECAS_DE_ENTRADA.has(m.tipo) && m.tipo !== 'DPS' && m.tipo !== 'MEDIDOR'))) return { nivel: 'aviso', motivo: 'antes_do_geral' };
      }
    }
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
  // Segundo fio no mesmo borne de alimentação: vale, mas o pente é melhor.
  for (const [x, y] of [[a, b], [b, a]] as const) {
    if (x.categoria !== 'modulo_entrada' && x.categoria !== 'modulo_saida') continue;
    const atuais = c.ligacoesQuadro ?? [];
    if (condutoresNoBorne(ctx, x, atuais) === 1 && condutoresNoBorne(ctx, x, [...atuais, { origem: x.id, destino: y.id }]) === 2) return { nivel: 'aviso', motivo: 'ponte' };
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
  const faltam = new Set(necessidadesDoQuadro(p, c).filter((n) => !n.atendida && !n.ligada).map((n) => n.pontoId));
  const automaticas = ligarAutomaticamenteQuadro(p, c).ligacoes;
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
  /** Barras que fazem o mesmo papel (mesma função e mesmo DR): são um barramento só, unido por ponte. */
  const irmas = (barraId: string): BarramentoQuadro[] => {
    const b = barras.get(barraId);
    return b ? [b, ...[...barras.values()].filter((x) => x.id !== b.id && x.funcao === b.funcao && x.origemDrId === b.origemDrId)] : [];
  };
  /** Terminal livre mais próximo do sugerido, na mesma barra; sem vaga nela, numa barra do mesmo papel. */
  const terminalLivre = (id: string): string => {
    const m = TERMINAL_DE_BARRA.exec(id);
    if (!m || !usados.has(id)) return id;
    const quer = Number(m[2]);
    for (const barra of irmas(m[1]!)) {
      for (let d = 0; d < barra.terminais + quer; d += 1) {
        for (const t of [quer + d, quer - d]) {
          if (t >= 1 && t <= barra.terminais && !usados.has(`bus_${barra.id}_t${t}`)) return `bus_${barra.id}_t${t}`;
        }
      }
    }
    return id;
  };
  const pontos = pontosDeConexaoDoQuadro(p, c);
  const porId = new Map(pontos.map((x) => [x.id, x]));
  const ctx = contextoDeCapacidade(p, c, pontos);
  // Nenhum borne fica com três fios: o excedente vira ponte antes de escolher o que acrescentar.
  const sugeridas = distribuirEmPontes(ctx, porId, automaticas);
  const feitas = [...atuais];
  const cabe = (id: string, outro: string): boolean => {
    const pt = porId.get(id);
    return !pt || condutoresNoBorne(ctx, pt, [...feitas, { origem: id, destino: outro }]) <= capacidadeDoBorne(ctx, pt);
  };
  const vemDe = new Map(sugeridas.map((s) => [s.destino, s.origem]));
  /** Origem com vaga: a sugerida ou, numa ponte, o borne anterior da mesma alimentação. */
  const origemComVaga = (origem: string, destino: string): string | null => {
    const vistos = new Set<string>();
    for (let x: string | undefined = origem; x !== undefined && !vistos.has(x); x = vemDe.get(x)) {
      vistos.add(x);
      if (x !== destino && cabe(x, destino)) return x;
    }
    return null;
  };
  // Primeiro as saídas e alimentações, na ordem sugerida, que já distribui os terminais de forma organizada.
  const novas: LigacaoInternaQuadro[] = [];
  let n = 1;
  const acrescentar = (modelo: Omit<LigacaoInternaQuadro, 'id' | 'origem' | 'destino'>, origem: string, destino: string): void => {
    const par = [origem, destino].sort().join('|');
    if (pares.has(par)) return;
    while (ids.has(`l${n}`)) n += 1;
    const nova = { ...modelo, id: `l${n}`, origem, destino };
    ids.add(nova.id);
    pares.add(par);
    usados.add(origem);
    usados.add(destino);
    faltam.delete(origem);
    faltam.delete(destino);
    feitas.push(nova);
    novas.push(nova);
  };
  const ligar = (s: LigacaoInternaQuadro): void => {
    const atende = faltam.has(s.origem) ? s.origem : faltam.has(s.destino) ? s.destino : null;
    if (atende === null || semFase.has(s.origem) || semFase.has(s.destino)) return;
    const destino = s.destino === atende ? s.destino : terminalLivre(s.destino);
    const pedida = s.origem === atende ? s.origem : terminalLivre(s.origem);
    const origem = origemComVaga(pedida, destino);
    if (origem === null || !cabe(destino, origem)) return;
    acrescentar(s, origem, destino);
  };
  // As alimentações das barras primeiro: senão os circuitos ocupam o parafuso de onde a ponte sairia.
  const ehDeBarra = (l: LigacaoInternaQuadro): boolean => l.destino.startsWith('bus_') && l.destino.endsWith('_entrada');
  for (const s of sugeridas.filter(ehDeBarra)) ligar(s);
  // Barra repetida que ficou sem alimentação recebe a ponte de uma irmã já alimentada.
  for (const barra of barras.values()) {
    const entrada = `bus_${barra.id}_entrada`;
    if (!faltam.has(entrada) || (barra.funcao !== 'neutro' && barra.funcao !== 'terra')) continue;
    for (const irma of irmas(barra.id).slice(1)) {
      if (!usados.has(`bus_${irma.id}_entrada`)) continue;
      const parafuso = Array.from({ length: irma.terminais }, (_, i) => `bus_${irma.id}_t${irma.terminais - i}`).find((id) => !usados.has(id));
      if (parafuso === undefined) continue;
      const alimenta = feitas.find((l) => l.destino === `bus_${irma.id}_entrada`);
      acrescentar({ tipo: barra.funcao, secaoMm2: alimenta?.secaoMm2 ?? 10 }, parafuso, entrada);
      break;
    }
  }
  for (const s of sugeridas.filter((l) => !ehDeBarra(l))) ligar(s);
  // Bornes com fio que não vem de lugar nenhum (serviram de ponte, ou ficaram unidos só entre si) recebem a fonte.
  const pedidos = necessidadesDoQuadro(p, { ...c, ligacoesQuadro: feitas });
  const emOrdem = [...sugeridas.filter(ehDeBarra), ...sugeridas.filter((l) => !ehDeBarra(l))];
  let alimentados = pontosAlimentados(pontos, fases, feitas);
  const semCaminho = (): string[] => pedidos.filter((x) => !alimentados.has(x.pontoId) || (x.barramentoId === undefined && !usados.has(x.pontoId))).map((x) => x.pontoId);
  // Um fio por volta: o que ele alimenta deixa de precisar de fio próprio.
  for (let mudou = true; mudou;) {
    mudou = false;
    const soltos = new Set(semCaminho());
    for (const s of emOrdem) {
      if (!soltos.has(s.destino) || semFase.has(s.origem) || semFase.has(s.destino)) continue;
      const origem = origemComVaga(terminalLivre(s.origem), s.destino);
      if (origem === null || !alimentados.has(origem) || !cabe(s.destino, origem)) continue;
      const antes = novas.length;
      acrescentar(s, origem, s.destino);
      mudou = novas.length > antes;
      if (!mudou) continue;
      alimentados = pontosAlimentados(pontos, fases, feitas);
      break;
    }
  }
  return { ligacoes: [...atuais, ...novas], novas, semSolucao: semCaminho() };
}

/** Fases que chegam ao quadro, para dar nome e cor aos terminais da chegada. */
export function pontosDeFaseDaChegada(p: ProjetoQuadro, c: Component): readonly string[] {
  return PONTOS_FASE_CHEGADA.slice(0, chegadaDoQuadro(p, c).fases);
}
