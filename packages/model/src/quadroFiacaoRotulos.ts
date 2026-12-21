/*
 * Número de circuito usado nas anilhas e tocos da fiação do quadro, o circuito de cada fio e a entrada de eletroduto por
 * onde cada circuito sai (ficha quadro-ligacoes-visiveis). Só leitura do modelo, sem cálculo elétrico.
 */
import type { Component, Id, Project } from './types.ts';
import type { FioQuadro } from './quadroFiacao.ts';
import type { PontoLigacaoQuadro } from './quadroLigacoes.ts';
import { entradasDeEletrodutoDoQuadro, resolverFluxoDoQuadro } from './quadroFluxo.ts';

/**
 * Número de cada circuito do quadro: os algarismos do nome do circuito (`C12` → `12`); sem nome com algarismo, a ordem
 * em que o circuito aparece nos módulos.
 */
export function rotulosDosCircuitosDoQuadro(c: Pick<Component, 'modulos'>, nomes: Readonly<Record<Id, string>> = {}): Record<Id, string> {
  const out: Record<Id, string> = {};
  let ordem = 0;
  for (const m of c.modulos ?? []) {
    const id = m.circuitoId;
    if (id === undefined || out[id] !== undefined) continue;
    ordem += 1;
    const algarismos = (nomes[id] ?? '').replace(/[^0-9]/g, '').slice(0, 3);
    out[id] = algarismos !== '' ? algarismos : String(ordem);
  }
  return out;
}

/** Circuito de um fio: o gravado nele ou o das suas pontas (saída de circuito, derivação de neutro/terra, módulo). */
export function circuitoDoFio(
  fio: Pick<FioQuadro, 'de' | 'para' | 'circuitoId'>,
  c: Pick<Component, 'modulos'>,
  pontos: ReadonlyMap<string, PontoLigacaoQuadro>,
): Id | undefined {
  if (fio.circuitoId !== undefined) return fio.circuitoId;
  for (const id of [fio.para, fio.de]) {
    const doPonto = pontos.get(id)?.circuitoId;
    if (doPonto !== undefined) return doPonto;
  }
  // Borne de módulo com circuito: só quando a outra ponta é um barramento (o condutor é do circuito, não do alimentador).
  for (const [id, outro] of [[fio.para, fio.de], [fio.de, fio.para]] as const) {
    if (!/^borne_(neutro|terra)_/.test(id) || !outro.startsWith('bus_')) continue;
    const m = c.modulos?.find((q) => id === `borne_neutro_${q.id}` || id === `borne_terra_${q.id}`);
    if (m?.circuitoId !== undefined) return m.circuitoId;
  }
  return undefined;
}

/** Entrada (id do ponto `eletroduto_…`) de cada circuito cujo eletroduto está ligado no modelo. */
export function portasDosCircuitosDoQuadro(p: Project, c: Component): Record<Id, string> {
  const out: Record<Id, string> = {};
  if (!(c.modulos ?? []).some((m) => m.circuitoId !== undefined)) return out;
  const ligadas = new Set(entradasDeEletrodutoDoQuadro(p, c).filter((e) => e.conectada).map((e) => e.id));
  if (ligadas.size === 0) return out;
  for (const circuito of resolverFluxoDoQuadro(p, c.id).circuitos) {
    if (circuito.entradaId !== undefined && ligadas.has(circuito.entradaId)) out[circuito.circuitoId] = `eletroduto_${circuito.entradaId}`;
  }
  return out;
}
