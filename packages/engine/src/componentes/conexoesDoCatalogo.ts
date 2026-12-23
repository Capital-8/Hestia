import type { Component, Id, Project } from '@hestia/model';
import type { MotivoPecaFaltante } from './catalogoConexoes.ts';
import { resolverComponente } from './instancia.ts';
import { ligacoesDoComponenteNoMundo, type LigacaoNoMundo } from './ligacoesEncaixe.ts';
import { resolverNo } from './resolvedorNo.ts';
import { dominioDoComponenteDeTubo } from './sistemaDeTubo.ts';
import { dnDaInstancia } from './trocaBitolaGeometria.ts';
import { tipoDaFamiliaDeTubo } from './tiposTubulacao.ts';
import { contextoDoProjeto, type ContextoDoProjeto } from './contextoCache.ts';

/*
 * Encontros de tubo que ficaram SEM PEÇA (ficha catálogo): duas pontas de tubo abertas, de trechos diferentes, que se tocam no
 * mesmo ponto e não têm conexão gravada. O resolvedor decide o encontro com o catálogo da série; quando a série não vende a peça e
 * não há combinação, o nó sai com o MOTIVO estruturado e o nome da peça que faltou. Função pura, em metros. É a fonte do aviso do
 * "Verificar rede" e da etiqueta vermelha opcional na planta.
 */

/** Afastamento máximo (m) entre duas pontas abertas para serem o mesmo encontro: 5 mm, o mesmo do diagnóstico de conexão. */
export const TOLERANCIA_ENCONTRO_M = 0.005;

/** Encontro de tubos sem peça: onde é, o que faltou e as instâncias/ligações envolvidas. */
export interface NoSemPeca {
  /** Posição do encontro (m) no mundo. */
  posicao: readonly [number, number, number];
  /** Peça que faltou, no nome do motor ('joelho ou curva de 90° DN 250'). */
  nomePeca: string;
  motivo: MotivoPecaFaltante;
  /** Instâncias do encontro (ids), na ordem das pontas. */
  elementos: readonly Id[];
  /** Ligações abertas do encontro, na ordem das pontas. */
  ligacoes: readonly string[];
}

interface PontaAberta {
  componente: Component;
  ligacao: LigacaoNoMundo;
  dn: number;
  familyId: string;
  dominio: string | null;
}

/** Pontas abertas de um componente, guardadas enquanto o projeto (fora `elements`) e o próprio componente não mudam. */
const PONTAS_POR_COMPONENTE = new WeakMap<Component, { contexto: ContextoDoProjeto; pontas: PontaAberta[] }>();

function pontasAbertasDoComponente(p: Project, e: Component, contexto: ContextoDoProjeto): PontaAberta[] {
  if (!ehTubo(e, p)) return [];
  const guardada = PONTAS_POR_COMPONENTE.get(e);
  if (guardada && guardada.contexto === contexto) return guardada.pontas;
  const pontas: PontaAberta[] = [];
  const dn = dnDaInstancia(p, e);
  if (dn !== null) {
    const res = resolverComponente(p, e);
    const dominio = dominioDoComponenteDeTubo(p, e);
    for (const ligacao of ligacoesDoComponenteNoMundo(res, e)) {
      if (e.ligacoes?.[ligacao.id]) continue; // ponta conectada: não é encontro aberto
      pontas.push({ componente: e, ligacao, dn, familyId: e.familyId, dominio });
    }
  }
  PONTAS_POR_COMPONENTE.set(e, { contexto, pontas });
  return pontas;
}

const ehTubo = (c: Component, p: Project): boolean => {
  const categoria = p.componentFamilies?.[c.familyId]?.categoria;
  return categoria === 'tubulacao' || categoria === 'eletroduto';
};

/** Prefixo do sistema na chave do índice: filtra por sistema antes de comparar a geometria. */
const prefixoSistema = (ponta: Pick<PontaAberta, 'familyId' | 'dominio'>): string => `${ponta.dominio ?? `familia:${ponta.familyId}`}|`;

/** Chave do cubo espacial (10 mm) para achar vizinhos sem comparar todos os pares. */
const celeiro = (pos: readonly number[], prefixo: string): string =>
  `${prefixo}${Math.floor(((pos[0] ?? 0) * 1000) / 10)},${Math.floor(((pos[1] ?? 0) * 1000) / 10)},${Math.floor(((pos[2] ?? 0) * 1000) / 10)}`;

/** Chaves dos 27 cubos em volta (inclui o próprio): as duas pontas podem cair em cubos vizinhos. */
function celulasVizinhas(pos: readonly number[], prefixo: string): string[] {
  const x = Math.floor(((pos[0] ?? 0) * 1000) / 10);
  const y = Math.floor(((pos[1] ?? 0) * 1000) / 10);
  const z = Math.floor(((pos[2] ?? 0) * 1000) / 10);
  const out: string[] = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) out.push(`${prefixo}${x + i},${y + j},${z + k}`);
  return out;
}

const distancia = (a: readonly number[], b: readonly number[]): number =>
  Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));

/**
 * Encontros de tubo com as duas pontas abertas no mesmo ponto em que o catálogo da série não tem peça (e não há combinação).
 * Determinístico: a saída segue a ordem dos ids das instâncias. Nunca lança.
 */
export function nosSemPeca(p: Project): NoSemPeca[] {
  const contexto = contextoDoProjeto(p);
  const pontas: PontaAberta[] = [];
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component') continue;
    pontas.push(...pontasAbertasDoComponente(p, e, contexto));
  }
  const porCelula = new Map<string, PontaAberta[]>();
  const usadas = new Set<PontaAberta>();
  const pares: Array<[PontaAberta, PontaAberta]> = [];
  for (const ponta of pontas) {
    const prefixo = prefixoSistema(ponta);
    const vizinhas = celulasVizinhas(ponta.ligacao.posicaoMundo, prefixo).flatMap((k) => porCelula.get(k) ?? []);
    const par = vizinhas.find(
      (outra) =>
        !usadas.has(outra) &&
        outra.componente.id !== ponta.componente.id &&
        outra.familyId === ponta.familyId &&
        outra.dominio === ponta.dominio &&
        distancia(outra.ligacao.posicaoMundo, ponta.ligacao.posicaoMundo) <= TOLERANCIA_ENCONTRO_M,
    );
    if (par) {
      usadas.add(par);
      usadas.add(ponta);
      pares.push([par, ponta]);
      continue;
    }
    const chave = celeiro(ponta.ligacao.posicaoMundo, prefixo);
    const lista = porCelula.get(chave);
    if (lista) lista.push(ponta);
    else porCelula.set(chave, [ponta]);
  }
  const saida: NoSemPeca[] = [];
  for (const [a, b] of pares) {
    const tipo = tipoDaFamiliaDeTubo(a.familyId);
    if (!tipo) continue;
    const negar = (d: readonly number[]): [number, number, number] => [-(d[0] ?? 0), -(d[1] ?? 0), -(d[2] ?? 0)];
    const sol = resolverNo({
      tipo,
      ...(p.componentFamilies === undefined ? {} : { familias: p.componentFamilies }),
      no: {
        tipo: 'encontro',
        trechos: [
          { direcao: negar(a.ligacao.direcaoMundo), dn: a.dn, ...(a.dominio === null ? {} : { dominio: a.dominio }) },
          { direcao: negar(b.ligacao.direcaoMundo), dn: b.dn, ...(b.dominio === null ? {} : { dominio: b.dominio }) },
        ],
      },
    });
    if (sol.status !== 'sem_solucao' || sol.motivoPeca === undefined) continue;
    saida.push({
      posicao: [a.ligacao.posicaoMundo[0], a.ligacao.posicaoMundo[1], a.ligacao.posicaoMundo[2]],
      nomePeca: sol.motivoPeca.nome,
      motivo: sol.motivoPeca,
      elementos: [a.componente.id, b.componente.id],
      ligacoes: [a.ligacao.id, b.ligacao.id],
    });
  }
  return saida.sort((x, y) => `${x.elementos.join()}\n${x.ligacoes.join()}`.localeCompare(`${y.elementos.join()}\n${y.ligacoes.join()}`));
}
