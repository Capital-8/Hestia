import type { Component, Id } from './types.ts';
import type { PontoLigacaoQuadro } from './quadroLigacoes.ts';
import { barramentosDoQuadro } from './quadroBarramentos.ts';
import { pontosAlimentados } from './quadroMontarAlimentacao.ts';
import { drDoModuloQuadro, ehDiferencial } from './quadroMontarPente.ts';

/*
 * O que faz um diferencial desarmar sozinho, ou deixar de proteger: a fase que o contorna e o neutro que volta pelo
 * lado errado. Vale para os dois sentidos: quem está atrás do diferencial e quem não está.
 */

export interface ProblemaDeProtecao {
  codigo: 'fora_do_dr' | 'dentro_do_dr' | 'neutro_na_barra_errada' | 'neutro_misturado';
  moduloId?: Id;
  pontoId: string;
}

const GERAL = '';

/** Fase de um circuito com diferencial que chega sem passar por ele, e circuito sem diferencial alimentado por um. */
function problemasDeFase(c: Component, pontos: readonly PontoLigacaoQuadro[], fases: number): ProblemaDeProtecao[] {
  const modulos = c.modulos ?? [];
  const ligacoes = c.ligacoesQuadro ?? [];
  const diferenciais = modulos.filter((m) => ehDiferencial(m.tipo));
  if (diferenciais.length === 0) return [];
  const normal = pontosAlimentados(pontos, fases, ligacoes);
  const semNenhum = pontosAlimentados(pontos, fases, ligacoes, new Set(diferenciais.map((m) => m.id)));
  const semUm = new Map(diferenciais.map((dr) => [dr.id, pontosAlimentados(pontos, fases, ligacoes, new Set([dr.id]))]));
  const out: ProblemaDeProtecao[] = [];
  for (const m of modulos) {
    if (ehDiferencial(m.tipo)) continue;
    const dr = drDoModuloQuadro(modulos, m);
    const entradas = pontos.filter((x) => x.moduloId === m.id && x.categoria === 'modulo_entrada' && x.papel === 'fase');
    const errada = entradas.find((x) => (dr ? semUm.get(dr.id)!.has(x.id) : normal.has(x.id) && !semNenhum.has(x.id)));
    if (errada) out.push({ codigo: dr ? 'fora_do_dr' : 'dentro_do_dr', moduloId: m.id, pontoId: errada.id });
  }
  return out;
}

/** Cada neutro ligado tem de chegar à sua origem: a saída do diferencial que o protege, ou a chegada. */
function problemasDeNeutro(c: Component, pontos: readonly PontoLigacaoQuadro[]): ProblemaDeProtecao[] {
  const modulos = c.modulos ?? [];
  const porId = new Map(pontos.map((x) => [x.id, x]));
  const neutros = pontos.filter((x) => x.papel === 'neutro' || x.id === 'entrada_geral_neutro');
  const pai = new Map<string, string>();
  const raiz = (id: string): string => {
    let x = id;
    while (pai.has(x)) x = pai.get(x)!;
    if (x !== id) pai.set(id, x);
    return x;
  };
  const unir = (a: string, b: string): void => {
    const [ra, rb] = [raiz(a), raiz(b)];
    if (ra !== rb) pai.set(ra, rb);
  };
  const barras = new Map(barramentosDoQuadro(c).map((b) => [b.id, b]));
  const primeiroDaBarra = new Map<string, string>();
  for (const x of neutros) {
    if (x.barramentoId !== undefined) {
      const primeiro = primeiroDaBarra.get(x.barramentoId);
      if (primeiro === undefined) primeiroDaBarra.set(x.barramentoId, x.id);
      else unir(primeiro, x.id);
    }
    // Por dentro de um disjuntor com polo de neutro o condutor é o mesmo; o diferencial separa os dois lados.
    if (x.id.startsWith('borne_neutro_saida_') && !ehDiferencial(modulos.find((m) => m.id === x.moduloId)?.tipo ?? '')) {
      const entrada = `borne_neutro_${x.moduloId}`;
      if (porId.has(entrada)) unir(entrada, x.id);
    }
  }
  const ligados = new Set<string>();
  for (const l of c.ligacoesQuadro ?? []) {
    const [a, b] = [l.origem, l.destino].map((id) => (id.startsWith('bar_') ? `bus_${id.slice(4)}` : id));
    if (porId.get(a!)?.papel !== 'neutro' && porId.get(b!)?.papel !== 'neutro') continue;
    unir(a!, b!);
    ligados.add(a!);
    ligados.add(b!);
  }
  const fontes = new Map<string, Set<string>>();
  const marcar = (id: string, fonte: string): void => {
    const r = raiz(id);
    fontes.set(r, (fontes.get(r) ?? new Set()).add(fonte));
  };
  for (const x of neutros) {
    if (x.id === 'entrada_geral_neutro' && ligados.has(x.id)) marcar(x.id, GERAL);
    else if (x.id.startsWith('borne_neutro_saida_') && ligados.has(x.id) && ehDiferencial(modulos.find((m) => m.id === x.moduloId)?.tipo ?? '')) marcar(x.id, x.moduloId!);
  }
  // Trecho ainda sem origem: vale o papel da barra em que está.
  const comOrigem = new Set(fontes.keys());
  for (const [barraId, id] of primeiroDaBarra) if (!comOrigem.has(raiz(id))) marcar(id, barras.get(barraId)?.origemDrId ?? GERAL);
  const out: ProblemaDeProtecao[] = [];
  const vistos = new Set<string>();
  for (const x of neutros) {
    const m = x.moduloId === undefined ? undefined : modulos.find((q) => q.id === x.moduloId);
    if (!m || !ligados.has(x.id) || x.id.startsWith('borne_neutro_saida_')) continue;
    const origens = fontes.get(raiz(x.id));
    if (!origens) continue;
    const esperada = drDoModuloQuadro(modulos, m)?.id ?? GERAL;
    if (origens.size === 1 && origens.has(esperada)) continue;
    vistos.add(raiz(x.id));
    out.push({ codigo: 'neutro_na_barra_errada', moduloId: m.id, pontoId: x.id });
  }
  for (const [r, origens] of fontes) if (origens.size > 1 && !vistos.has(r)) out.push({ codigo: 'neutro_misturado', pontoId: r });
  return out;
}

export function problemasDeProtecao(c: Component, pontos: readonly PontoLigacaoQuadro[], fases: number): ProblemaDeProtecao[] {
  return [...problemasDeFase(c, pontos, fases), ...problemasDeNeutro(c, pontos)];
}
