import { desenhosDasTabelas } from './tabelaFerrosDesenho.ts';
import { gruposDePecasIguais } from './iguais.ts';
import { apoiosIntermediariosDaViga, beamLength, findBeamType, gerarArmaduraEstrutural, isBeam, type ApoioIntermediarioViga, type Beam, type Project } from '@hestia/model';
import { blocoDe, comporBlocosEmLinhas, comporBlocosQuebrando, type Bloco } from './compor.ts';
import type { DesenhoDetalhe, DetalheViga, OpcoesDetalhe } from './tipos.ts';
import { desenhosDeDobramento } from './formaDetalhe.ts';
import { desenharGanchos } from './ganchos.ts';
import { desenharSimbologia } from './simbologia.ts';
import { desenharCorte } from './vigaCortes.ts';
import { montarContextoViga } from './vigaContexto.ts';
import { apoiosDaViga, vizinhoAlinhadoNaPonta, type ApoioViga, type VizinhoViga } from './vigaDados.ts';
import { chavesNegativas, desenharElevacao } from './vigaElevacao.ts';
import { opcoesComEscalasDaPeca } from './escalasDetalhamento.ts';

interface Entrada {
  deps: readonly unknown[];
  elementos: object;
  colunas: readonly ApoioViga[];
  intermediarios: readonly ApoioIntermediarioViga[];
  vizinhos: readonly VizinhoViga[];
  resultado: DetalheViga;
}

const CACHE = new WeakMap<object, Map<string, Entrada>>();

const chaveOpcoes = (o: OpcoesDetalhe, p: Project): string => `${o.lang ?? p.lang ?? 'pt'}|${o.perfil ?? 'mono'}|${o.escalaElevacao ?? 50}|${o.escalaCorte ?? 25}|${o.escalaForma ?? 0}|${o.escalaGanchos ?? 0}|${o.escalaPlanta ?? 0}|${o.perdaPct ?? 0}|${o.coresTraco?.barra ?? ''}|${o.coresTraco?.['barra-negativa'] ?? ''}`;

const mesmoNumero = (a: number | undefined, b: number | undefined): boolean =>
  a === undefined ? b === undefined : b !== undefined && Math.abs(a - b) < 1e-6;
const mesmosApoios = (a: readonly ApoioIntermediarioViga[], b: readonly ApoioIntermediarioViga[]): boolean =>
  a.length === b.length && a.every((x, i) => x.id === b[i]!.id && Math.abs(x.s - b[i]!.s) < 1e-6 && Math.abs(x.larguraM - b[i]!.larguraM) < 1e-6 && x.nome === b[i]!.nome);
const mesmosApoiosViga = (a: readonly ApoioViga[], b: readonly ApoioViga[]): boolean =>
  a.length === b.length && a.every((x, i) => Math.abs(x.s - b[i]!.s) < 1e-6 && Math.abs(x.larguraM - b[i]!.larguraM) < 1e-6 && x.nome === b[i]!.nome && (x.tipo ?? 'pilar') === (b[i]!.tipo ?? 'pilar') && mesmoNumero(x.alturaM, b[i]!.alturaM) && mesmoNumero(x.fundoM, b[i]!.fundoM));
const mesmosVizinhos = (a: readonly VizinhoViga[], b: readonly VizinhoViga[]): boolean =>
  a.length === b.length && a.every((x, i) => x.lado === b[i]!.lado && x.nome === b[i]!.nome && Math.abs(x.deM - b[i]!.deM) < 1e-6 && Math.abs(x.ateM - b[i]!.ateM) < 1e-6 && Math.abs(x.alturaM - b[i]!.alturaM) < 1e-6 && Math.abs(x.fundoM - b[i]!.fundoM) < 1e-6);
const iguais = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

function podeExtenderAlemDasPontas(beam: Beam, tipo: { armadura?: readonly { papel?: string; inicioAlemApoioM?: number; fimAlemApoioM?: number }[] }): boolean {
  const regras = beam.armadura ?? tipo.armadura ?? [];
  return regras.some((r) => r.papel === 'longitudinal' && ((r.inicioAlemApoioM ?? 0) > 0 || (r.fimAlemApoioM ?? 0) > 0));
}

function vizinhosDaViga(project: Project, beam: Beam, tipo: ReturnType<typeof findBeamType>, armadura: ReturnType<typeof gerarArmaduraEstrutural>, L: number): VizinhoViga[] {
  if (!podeExtenderAlemDasPontas(beam, tipo)) return [];
  const dx = beam.b.x - beam.a.x;
  const dy = beam.b.y - beam.a.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-9)) return [];
  const ux = dx / len;
  const uy = dy / len;
  let min = Infinity;
  let max = -Infinity;
  for (const b of armadura.barras) {
    if (b.papel === 'estribo' || b.papel === 'estriboVertical') continue;
    for (const p of b.pontos) {
      const s = (p[0] - beam.a.x) * ux + (p[1] - beam.a.y) * uy;
      if (s < min) min = s;
      if (s > max) max = s;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  const out: VizinhoViga[] = [];
  if (min < -1e-6) {
    const viz = vizinhoAlinhadoNaPonta(project, beam, L, 'inicio', { min, max });
    if (viz) out.push(viz);
  }
  if (max > L + 1e-6) {
    const viz = vizinhoAlinhadoNaPonta(project, beam, L, 'fim', { min, max });
    if (viz) out.push(viz);
  }
  return out;
}

/**
 * Folha de detalhamento de uma viga: função pura do elemento e da armadura gerada pelo app. Devolve os desenhos
 * (elevação, cortes, formas desdobradas, ganchos e simbologia) como listas de desenho do tipo da planta. Cache por
 * assinatura: só refaz quando a viga, o tipo, a armadura ou os pilares de apoio mudam.
 */
export function detalharViga(project: Project, beamId: string, opcoes: OpcoesDetalhe = {}): DetalheViga {
  const beam = project.elements[beamId];
  if (!beam || !isBeam(beam)) return { elementoId: beamId, marca: beamId, desenhos: [], avisos: ['nao-e-viga'] };
  opcoes = opcoesComEscalasDaPeca(project, beamId, opcoes);
  const tipo = findBeamType(project, beam.typeId);
  const armadura = gerarArmaduraEstrutural(project, beam, tipo);
  const deps = [beam, tipo, armadura, project.levels, project.columnTypes, project.beamTypes];
  let porOpcao = CACHE.get(beam);
  if (!porOpcao) {
    porOpcao = new Map();
    CACHE.set(beam, porOpcao);
  }
  const chave = chaveOpcoes(opcoes, project);
  const e = porOpcao.get(chave);
  const L = beamLength(beam);
  if (e && iguais(e.deps, deps)) {
    if (e.elementos === project.elements) return e.resultado;
    const cols = apoiosDaViga(project, beam, L);
    const inter = apoiosIntermediariosDaViga(project, beam);
    const viz = vizinhosDaViga(project, beam, tipo, armadura, L);
    if (mesmosApoiosViga(e.colunas, cols) && mesmosApoios(e.intermediarios, inter) && mesmosVizinhos(e.vizinhos, viz)) {
      e.elementos = project.elements;
      return e.resultado;
    }
  }
  const resultado = montar(project, beamId, opcoes);
  porOpcao.set(chave, {
    deps,
    elementos: project.elements,
    colunas: apoiosDaViga(project, beam, L),
    intermediarios: apoiosIntermediariosDaViga(project, beam),
    vizinhos: vizinhosDaViga(project, beam, tipo, armadura, L),
    resultado,
  });
  return resultado;
}

/** Largura alvo (mm de papel) das linhas de baixo da composição. */
const LARGURA_ALVO_MM = 420;

function montar(project: Project, beamId: string, opcoes: OpcoesDetalhe): DetalheViga {
  const c = montarContextoViga(project, beamId, opcoes);
  if (!c) return { elementoId: beamId, marca: beamId, desenhos: [], avisos: ['nao-e-viga'] };
  if (c.avisos.includes('sem-armadura')) return { elementoId: beamId, marca: c.marca, desenhos: [], avisos: c.avisos };
  const avisos = [...c.avisos];
  for (const n of c.negativas) if (n.situacao !== 'ok') avisos.push(n.situacao === 'apoio-removido' ? 'negativa-sem-apoio' : 'negativa-apoio-movido');
  // Elevação com as seções AO LADO (uma coluna de seções a partir do topo, alinhadas pelo topo), como numa folha de detalhamento.
  const elevacao = desenharElevacao(c);
  const cortes = c.cortes.map((corte) => desenharCorte(c, corte));
  // A primeira seção fica AO LADO da elevação; as demais (uma por vão distinto) seguem na linha de baixo com as formas desdobradas.
  const grupo = gruposDePecasIguais(project).porId.get(beamId);
  const idsDoGrupo = grupo && grupo.ids.length > 1 ? grupo.ids : undefined;
  const resto: DesenhoDetalhe[] = [
    ...cortes.slice(1),
    ...desenhosDeDobramento(project, beamId, c.lang, c.perfil, chavesNegativas(c), opcoes.escalaForma),
    desenharGanchos(c),
    desenharSimbologia(c),
    ...desenhosDasTabelas(project, beamId, c.marca, c.lang, c.perfil, opcoes.perdaPct, undefined, false, chavesNegativas(c), undefined, opcoes.escalaGanchos, idsDoGrupo),
  ];
  const linhas: Bloco[][] = [[blocoDe(elevacao), ...(cortes[0] ? [blocoDe(cortes[0])] : [])], ...comporBlocosQuebrando(resto.map(blocoDe), LARGURA_ALVO_MM)];
  const { desenhos, composicao } = comporBlocosEmLinhas(linhas);
  return { elementoId: beamId, marca: c.marca, desenhos, composicao, avisos };
}
