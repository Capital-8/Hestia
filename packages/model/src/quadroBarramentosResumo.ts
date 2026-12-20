import type { Component, Project } from './types.ts';
import type { BarramentoQuadro, FuncaoBarramentoQuadro, MontagemBarramentoQuadro, TrilhoQuadro } from './quadroTipos.ts';
import { trilhosDoQuadro } from './quadroTrilhos.ts';
import {
  barramentosDoQuadro,
  circuitosDoModuloDoBarramento,
  infoDoBarramento,
  moduloDoPontoDoBarramento,
  pontosDoBarramento,
} from './quadroBarramentos.ts';

/*
 * Resumo dos barramentos do quadro (ficha elet-quadro-trilhos): lista de materiais por função e número de terminais,
 * isoladores de apoio e estado de ocupação de cada terminal nomeado.
 */

export interface MaterialBarramentoQuadro {
  funcao: FuncaoBarramentoQuadro;
  terminais: number;
  quantidade: number;
}

export interface MateriaisInteriorQuadro {
  barramentos: MaterialBarramentoQuadro[];
  isoladores: number;
}

/** Lista de materiais dos barramentos: agrupados por função e número de terminais, mais isoladores de apoio. */
export function materiaisDosBarramentosQuadro(c: Pick<Component, 'barramentosQuadro'>): MateriaisInteriorQuadro {
  const mapa = new Map<string, MaterialBarramentoQuadro>();
  let isoladores = 0;
  for (const b of barramentosDoQuadro(c)) {
    if (!b || typeof b !== 'object') continue;
    const chave = `${b.funcao}|${b.terminais}`;
    const linha = mapa.get(chave);
    if (linha) linha.quantidade += 1;
    else mapa.set(chave, { funcao: b.funcao, terminais: b.terminais, quantidade: 1 });
    if (b.montagem !== 'trilho') isoladores += 2;
  }
  const ordem: Record<string, number> = { neutro: 0, terra: 1, faseR: 2, faseS: 3, faseT: 4, ponte: 5, outro: 6, fase: 2 };
  return {
    barramentos: [...mapa.values()].sort((a, b) => (ordem[a.funcao] ?? 9) - (ordem[b.funcao] ?? 9) || a.terminais - b.terminais),
    isoladores,
  };
}

export const MONTAGEM_BARRAMENTO_LABEL: Readonly<Record<MontagemBarramentoQuadro, string>> = {
  trilho: 'Clipado no trilho',
  fundo: 'Fixo no fundo sobre isoladores',
  lateral: 'Fixo na lateral',
};

export interface ResumoTerminalBarramento {
  id: string;
  nome: string;
  terminal: number;
  estado: 'livre' | 'ocupado';
  condutores: number;
  circuitos: string[];
}

/** Estado de cada terminal de um barramento: livre/ocupado, número de condutores e circuitos que o ocupam. */
export function resumoDosTerminaisDoBarramento(
  p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>,
  c: Component,
  bar: BarramentoQuadro,
  trilhos: readonly TrilhoQuadro[] = trilhosDoQuadro(p, c),
): ResumoTerminalBarramento[] {
  const info = infoDoBarramento(p, c, bar, trilhos);
  const pontos = pontosDoBarramento(info).filter((x) => !x.entrada);
  const ligacoes = c.ligacoesQuadro ?? [];
  const modulos = c.modulos ?? [];
  return pontos.map((pt) => {
    const legado = pt.id.replace(/^bus_/, 'bar_');
    const ligadas = ligacoes.filter((l) => l.origem === pt.id || l.destino === pt.id || l.origem === legado || l.destino === legado);
    const circuitos = new Set<string>();
    for (const l of ligadas) {
      const outro = l.origem === pt.id || l.origem === legado ? l.destino : l.origem;
      const m = moduloDoPontoDoBarramento(outro, modulos);
      if (!m) continue;
      for (const cir of circuitosDoModuloDoBarramento(m)) {
        const nome = p.circuitosEletricos?.[cir]?.nome?.trim();
        circuitos.add(nome || cir);
      }
    }
    return {
      id: pt.id,
      nome: pt.nome,
      terminal: pt.terminal ?? 0,
      estado: ligadas.length > 0 ? 'ocupado' : 'livre',
      condutores: ligadas.length,
      circuitos: [...circuitos].sort(),
    };
  });
}
