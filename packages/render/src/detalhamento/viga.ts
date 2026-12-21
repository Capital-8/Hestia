import { desenhosDasTabelas } from './tabelaFerrosDesenho.ts';
import { findBeamType, gerarArmaduraEstrutural, isBeam, type Project } from '@hestia/model';
import type { DesenhoDetalhe, DetalheViga, OpcoesDetalhe } from './tipos.ts';
import { desenharFormaLongitudinal, temForma } from './formaBarra.ts';
import { desenharGanchos } from './ganchos.ts';
import { desenharSimbologia } from './simbologia.ts';
import { desenharCorte } from './vigaCortes.ts';
import { montarContextoViga } from './vigaContexto.ts';
import { colunasDeApoio } from './vigaDados.ts';
import { desenharElevacao } from './vigaElevacao.ts';

interface Entrada {
  deps: readonly unknown[];
  elementos: object;
  colunas: readonly unknown[];
  resultado: DetalheViga;
}

const CACHE = new WeakMap<object, Map<string, Entrada>>();

const chaveOpcoes = (o: OpcoesDetalhe, p: Project): string => `${o.lang ?? p.lang ?? 'pt'}|${o.perfil ?? 'mono'}|${o.escalaElevacao ?? 50}|${o.escalaCorte ?? 25}|${o.perdaPct ?? 0}`;

const iguais = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

/**
 * Folha de detalhamento de uma viga: função pura do elemento e da armadura gerada pelo app. Devolve os desenhos
 * (elevação, cortes, formas desdobradas, ganchos e simbologia) como listas de desenho do tipo da planta. Cache por
 * assinatura: só refaz quando a viga, o tipo, a armadura ou os pilares de apoio mudam.
 */
export function detalharViga(project: Project, beamId: string, opcoes: OpcoesDetalhe = {}): DetalheViga {
  const beam = project.elements[beamId];
  if (!beam || !isBeam(beam)) return { elementoId: beamId, marca: beamId, desenhos: [], avisos: ['nao-e-viga'] };
  const tipo = findBeamType(project, beam.typeId);
  const armadura = gerarArmaduraEstrutural(project, beam, tipo);
  const deps = [beam, tipo, armadura, project.levels, project.columnTypes];
  let porOpcao = CACHE.get(beam);
  if (!porOpcao) {
    porOpcao = new Map();
    CACHE.set(beam, porOpcao);
  }
  const chave = chaveOpcoes(opcoes, project);
  const e = porOpcao.get(chave);
  if (e && iguais(e.deps, deps)) {
    if (e.elementos === project.elements) return e.resultado;
    const cols = colunasDeApoio(project, beam);
    if (iguais(e.colunas, cols)) {
      e.elementos = project.elements;
      return e.resultado;
    }
  }
  const resultado = montar(project, beamId, opcoes);
  porOpcao.set(chave, { deps, elementos: project.elements, colunas: colunasDeApoio(project, beam), resultado });
  return resultado;
}

function montar(project: Project, beamId: string, opcoes: OpcoesDetalhe): DetalheViga {
  const c = montarContextoViga(project, beamId, opcoes);
  if (!c) return { elementoId: beamId, marca: beamId, desenhos: [], avisos: ['nao-e-viga'] };
  const desenhos: DesenhoDetalhe[] = [];
  if (c.avisos.includes('sem-armadura')) return { elementoId: beamId, marca: c.marca, desenhos, avisos: c.avisos };
  desenhos.push(desenharElevacao(c));
  for (const corte of c.cortes) desenhos.push(desenharCorte(c, corte));
  for (const l of c.linhas.filter(temForma)) desenhos.push(desenharFormaLongitudinal(c, l));
  desenhos.push(desenharGanchos(c), desenharSimbologia(c));
  desenhos.push(...desenhosDasTabelas(project, beamId, c.marca, c.lang, c.perfil, opcoes.perdaPct, undefined, false));
  return { elementoId: beamId, marca: c.marca, desenhos, avisos: c.avisos };
}
