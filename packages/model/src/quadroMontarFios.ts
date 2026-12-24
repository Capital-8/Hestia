import type { Component, Id, Project } from './types.ts';
import { pontosDeConexaoDoQuadro } from './quadroLigacoes.ts';
import { ehDiferencial, ehEloDePente, numeracaoDosCircuitos } from './quadroMontarPente.ts';

/*
 * Numeração dos fios como se anilha na obra: primeiro a chegada, depois a alimentação e as barras, depois os fios de
 * cada circuito na ordem dos circuitos. O dente de um pente não é um fio e não recebe número.
 */

export interface GrupoDeFios {
  tipo: 'chegada' | 'alimentacao' | 'circuito';
  circuitoId?: Id;
  ligacoes: string[];
}

export function gruposDeFios(p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>, c: Component): GrupoDeFios[] {
  const pontos = new Map(pontosDeConexaoDoQuadro(p, c).map((x) => [x.id, x]));
  const modulos = new Map((c.modulos ?? []).map((m) => [m.id, m]));
  const numero = numeracaoDosCircuitos(p, c);
  const chegada: GrupoDeFios = { tipo: 'chegada', ligacoes: [] };
  const alimentacao: GrupoDeFios = { tipo: 'alimentacao', ligacoes: [] };
  const circuitos = new Map<Id, GrupoDeFios>([...numero.keys()].map((id) => [id, { tipo: 'circuito', circuitoId: id, ligacoes: [] }]));
  for (const l of c.ligacoesQuadro ?? []) {
    if (ehEloDePente(l)) continue;
    const pontas = [l.origem, l.destino].map((id) => pontos.get(id));
    const circuitoId = pontas.map((pt) => {
      if (!pt) return undefined;
      if (pt.circuitoId !== undefined && pt.categoria === 'circuito') return pt.circuitoId;
      const m = modulos.get(pt.moduloId ?? '');
      return m && !ehDiferencial(m.tipo) ? m.circuitoId : undefined;
    }).find((id) => id !== undefined && circuitos.has(id));
    if (pontas.some((pt) => pt?.categoria === 'entrada_geral')) chegada.ligacoes.push(l.id);
    else if (circuitoId !== undefined) circuitos.get(circuitoId)!.ligacoes.push(l.id);
    else alimentacao.ligacoes.push(l.id);
  }
  return [chegada, alimentacao, ...circuitos.values()].filter((g) => g.ligacoes.length > 0);
}

export function numeracaoDosFios(p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>, c: Component): Map<string, number> {
  const numero = new Map<string, number>();
  for (const g of gruposDeFios(p, c)) for (const id of g.ligacoes) numero.set(id, numero.size + 1);
  return numero;
}
