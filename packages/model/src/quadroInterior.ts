import type { Component, Project } from './types.ts';
import type { Familia } from './familia/tipos.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import type {
  BarramentoQuadro,
  CoresLigacoesQuadro,
  LigacaoInternaQuadro,
  PenteQuadro,
  TrilhoQuadro,
} from './quadroTipos.ts';
import {
  dimensoesBasicasDoQuadro,
  trilhosDoQuadro,
  validarTrilhosQuadro,
  type ProblemaInteriorQuadro,
} from './quadroTrilhos.ts';
import { pentesDoQuadro, validarPentesQuadro } from './quadroTrilhosPosicoes.ts';
import {
  barramentosDoQuadro,
  infoDoBarramento,
  pontosDoBarramento,
  validarBarramentosQuadro,
  type InfoBarramentoQuadro,
  type PontoBarramentoQuadro,
} from './quadroBarramentos.ts';
import {
  classeDaCorDoCondutor,
  ligarAutomaticamenteQuadro,
  pontosDeConexaoDoQuadro,
  validarLigacoesQuadro,
  type PontoLigacaoQuadro,
  type ResultadoLigacaoAutomatica,
  type RotaLigacaoQuadro,
} from './quadroLigacoes.ts';
import { layoutDosModulosDoQuadro } from './quadroGeometria.ts';
import { resultadoFiacaoDoQuadro } from './quadroFiacaoVista.ts';
import { rotuloDoModulo } from './quadroMontagem.ts';
import type { ConfigFiacaoQuadro, FioQuadro } from './quadroFiacao.ts';
import { validarFiosDoQuadro } from './quadroFiacaoValidacao.ts';
import type { VistaFrontalModulo } from './quadroMontagemVista.ts';
export {
  normalizarInteriorDosQuadros,
  sincronizarInteriorComTamanhoDoQuadro,
  inicializarInteriorDoQuadroNovo,
} from './quadroInteriorEntrada.ts';

/*
 * Interior configurável do quadro (ficha elet-quadro-trilhos): agrega trilhos, barramentos, pente, ligações e rotas em
 * uma leitura por quadro, com cache invalidado quando o componente muda (comandos são imutáveis: o objeto do
 * componente troca a cada edição de trilho, módulo ou ligação). A vista frontal 2D e o motor 3D leem o mesmo layout.
 */

export interface DiagnosticoCacheInteriorQuadro {
  calculos: number;
  acertos: number;
  calculosDeValidacao: number;
  acertosDeValidacao: number;
  reset(): void;
}

export const diagnosticoInteriorQuadro: DiagnosticoCacheInteriorQuadro = {
  calculos: 0,
  acertos: 0,
  calculosDeValidacao: 0,
  acertosDeValidacao: 0,
  reset(): void {
    this.calculos = 0;
    this.acertos = 0;
    this.calculosDeValidacao = 0;
    this.acertosDeValidacao = 0;
  },
};

export interface InteriorQuadroCalculado {
  dimensoes: ReturnType<typeof dimensoesBasicasDoQuadro>;
  trilhos: TrilhoQuadro[];
  pentes: PenteQuadro[];
  barramentos: BarramentoQuadro[];
  ligacoes: LigacaoInternaQuadro[];
  layout: ReturnType<typeof layoutDosModulosDoQuadro>;
  pontos: PontoLigacaoQuadro[];
  rotas: Map<string, RotaLigacaoQuadro>;
  informacoesDeBarramento: Map<string, InfoBarramentoQuadro>;
  pontosDeBarramento: Map<string, PontoBarramentoQuadro[]>;
}

interface EntradaCacheInterior {
  familia: Familia | undefined;
  modulos: Component['modulos'];
  trilhos: Component['trilhosQuadro'];
  barramentos: Component['barramentosQuadro'];
  ligacoes: Component['ligacoesQuadro'];
  pentes: Component['pentesQuadro'];
  valores: Component['values'];
  tipoId: Component['typeId'];
  fios: FioQuadro[] | undefined;
  config: ConfigFiacaoQuadro | undefined;
  dados: InteriorQuadroCalculado;
}

interface EntradaCacheValidacao {
  familia: Familia | undefined;
  modulos: Component['modulos'];
  trilhos: Component['trilhosQuadro'];
  barramentos: Component['barramentosQuadro'];
  ligacoes: Component['ligacoesQuadro'];
  fios?: FioQuadro[];
  configFiacao?: ConfigFiacaoQuadro;
  pentes: Component['pentesQuadro'];
  circuitos: Project['circuitosEletricos'];
  dados: ProblemaInteriorQuadro[];
}

const CACHE_INTERIOR = new WeakMap<Component, EntradaCacheInterior>();
const CACHE_VALIDACAO = new WeakMap<Component, EntradaCacheValidacao>();

/** Caminho de cada ligação lógica: o do fio físico correspondente (mesmo traçado do 3D e da vista da fiação). */
function rotasDasLigacoes(p: Pick<Project, 'componentFamilies'>, c: Component): Map<string, RotaLigacaoQuadro> {
  const out = new Map<string, RotaLigacaoQuadro>();
  if (!Array.isArray(c.ligacoesQuadro) || c.ligacoesQuadro.length === 0) return out;
  const res = resultadoFiacaoDoQuadro(p, c);
  for (const l of c.ligacoesQuadro) {
    if (!l || typeof l !== 'object') continue;
    const fio = res.fios.find((f) => f.id === `f_${l.id}`) ?? res.fios.find((f) => f.de === l.origem && f.para === l.destino);
    const rota = fio ? res.rotas.get(fio.id) : undefined;
    if (rota && !rota.semRota) out.set(l.id, { pontos: rota.pontos, raios: rota.raios });
  }
  return out;
}

function calcularInterior(p: Pick<Project, 'componentFamilies'>, c: Component): InteriorQuadroCalculado {
  const familia = p.componentFamilies?.[c.familyId];
  const guardada = CACHE_INTERIOR.get(c);
  if (
    guardada &&
    guardada.familia === familia &&
    guardada.modulos === c.modulos &&
    guardada.trilhos === c.trilhosQuadro &&
    guardada.barramentos === c.barramentosQuadro &&
    guardada.ligacoes === c.ligacoesQuadro &&
    guardada.fios === (c.fiosQuadro ?? c.fios) &&
    guardada.config === c.configFiacaoQuadro &&
    guardada.pentes === c.pentesQuadro &&
    guardada.valores === c.values &&
    guardada.tipoId === c.typeId
  ) {
    diagnosticoInteriorQuadro.acertos += 1;
    return guardada.dados;
  }
  diagnosticoInteriorQuadro.calculos += 1;
  const dimensoes = dimensoesBasicasDoQuadro(p, c);
  const trilhos = trilhosDoQuadro(p, c);
  const pentes = pentesDoQuadro(c, trilhos);
  const barramentos = barramentosDoQuadro(c);
  const ligacoes = Array.isArray(c.ligacoesQuadro) ? c.ligacoesQuadro : [];
  const layout = layoutDosModulosDoQuadro(c.modulos ?? [], dimensoes, trilhos);
  const pontos = pontosDeConexaoDoQuadro(p, c, trilhos);
  const rotas = rotasDasLigacoes(p, c);
  const informacoesDeBarramento = new Map<string, InfoBarramentoQuadro>();
  const pontosDeBarramento = new Map<string, PontoBarramentoQuadro[]>();
  for (const b of barramentos) {
    if (!b || typeof b !== 'object') continue;
    const info = infoDoBarramento(p, c, b, trilhos);
    informacoesDeBarramento.set(b.id, info);
    pontosDeBarramento.set(b.id, pontosDoBarramento(info));
  }
  const dados: InteriorQuadroCalculado = {
    dimensoes,
    trilhos,
    pentes,
    barramentos,
    ligacoes,
    layout,
    pontos,
    rotas,
    informacoesDeBarramento,
    pontosDeBarramento,
  };
  CACHE_INTERIOR.set(c, {
    familia,
    modulos: c.modulos,
    trilhos: c.trilhosQuadro,
    barramentos: c.barramentosQuadro,
    ligacoes: c.ligacoesQuadro,
    fios: c.fiosQuadro ?? c.fios,
    config: c.configFiacaoQuadro,
    pentes: c.pentesQuadro,
    valores: c.values,
    tipoId: c.typeId,
    dados,
  });
  return dados;
}

/** Leitura agregada do interior do quadro, com cache por instância (invalida quando o objeto do componente muda). */
export function interiorDoQuadro(p: Pick<Project, 'componentFamilies'>, c: Component): InteriorQuadroCalculado {
  return calcularInterior(p, c);
}

/** Problemas de trilhos, barramentos, pentes e ligações internas, validados de uma vez (com cache). */
export function problemasDoInteriorQuadro(
  p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>,
  c: Component,
): ProblemaInteriorQuadro[] {
  const fios = Array.isArray(c.fiosQuadro) ? c.fiosQuadro : Array.isArray(c.fios) ? c.fios : undefined;
  const temDados = c.trilhosQuadro !== undefined || c.barramentosQuadro !== undefined || c.ligacoesQuadro !== undefined || fios !== undefined || c.configFiacaoQuadro !== undefined || c.pentesQuadro !== undefined;
  if (!temDados) return [];
  const familia = p.componentFamilies?.[c.familyId];
  const guardada = CACHE_VALIDACAO.get(c);
  if (
    guardada &&
    guardada.familia === familia &&
    guardada.modulos === c.modulos &&
    guardada.trilhos === c.trilhosQuadro &&
    guardada.barramentos === c.barramentosQuadro &&
    guardada.ligacoes === c.ligacoesQuadro &&
    guardada.fios === fios &&
    guardada.configFiacao === c.configFiacaoQuadro &&
    guardada.pentes === c.pentesQuadro &&
    guardada.circuitos === p.circuitosEletricos
  ) {
    diagnosticoInteriorQuadro.acertosDeValidacao += 1;
    return guardada.dados;
  }
  diagnosticoInteriorQuadro.calculosDeValidacao += 1;
  const trilhos = trilhosDoQuadro(p, c);
  const out: ProblemaInteriorQuadro[] = [];
  if (c.trilhosQuadro !== undefined) out.push(...validarTrilhosQuadro(p, c, trilhos));
  if (c.barramentosQuadro !== undefined && c.barramentosQuadro.length > 0) out.push(...validarBarramentosQuadro(p, c, trilhos));
  if (c.pentesQuadro !== undefined) {
    out.push(...validarPentesQuadro(pentesDoQuadro(c, trilhos), trilhos, c.modulos ?? []));
  }
  if (c.ligacoesQuadro !== undefined) out.push(...validarLigacoesQuadro(p, c, trilhos));
  if (fios !== undefined || c.configFiacaoQuadro !== undefined) out.push(...validarFiosDoQuadro(p, c));
  CACHE_VALIDACAO.set(c, {
    familia,
    modulos: c.modulos,
    trilhos: c.trilhosQuadro,
    barramentos: c.barramentosQuadro,
    ligacoes: c.ligacoesQuadro,
    ...(fios !== undefined ? { fios } : {}),
    ...(c.configFiacaoQuadro !== undefined ? { configFiacao: c.configFiacaoQuadro } : {}),
    pentes: c.pentesQuadro,
    circuitos: p.circuitosEletricos,
    dados: out,
  });
  return out;
}

export interface BarramentoNaVista {
  id: string;
  funcao: BarramentoQuadro['funcao'];
  montagem: BarramentoQuadro['montagem'];
  rect: { x: number; z: number; largura: number; altura: number };
  info: InfoBarramentoQuadro;
  pontos: PontoBarramentoQuadro[];
  rotulo: string;
}

export interface LigacaoNaVista {
  ligacao: LigacaoInternaQuadro;
  rota: RotaLigacaoQuadro | undefined;
  classeCor: string;
  origemNome: string;
  destinoNome: string;
}

export interface TrilhoNaVista {
  numero: number;
  id: string;
  rotulo: string;
  tipo: TrilhoQuadro['tipo'];
  rect: { x: number; z: number; largura: number; altura: number };
  trilho: TrilhoQuadro;
}

export interface PenteNaVista {
  trilho: number;
  rect: { x: number; z: number; largura: number; altura: number };
}

export interface VistaInteriorQuadro {
  L: number;
  A: number;
  P: number;
  trilhos: number;
  posicoesPorTrilho: number;
  trilhosNaVista: TrilhoNaVista[];
  pentesNaVista: PenteNaVista[];
  modulos: VistaFrontalModulo[];
  barramentos: BarramentoNaVista[];
  ligacoes: LigacaoNaVista[];
  pontos: PontoLigacaoQuadro[];
}

/** Layout da vista frontal do interior com trilhos configuráveis, pentes, barramentos, módulos e fiação. */
export function vistaDoInteriorQuadro(p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>, c: Component): VistaInteriorQuadro {
  const dados = calcularInterior(p, c);
  const { dimensoes: d, trilhos, pentes, layout, pontos, rotas, informacoesDeBarramento, pontosDeBarramento } = dados;
  const porId = new Map((c.modulos ?? []).map((m) => [m.id, m] as const));
  const pontosPorId = new Map(pontos.map((x) => [x.id, x] as const));
  const trilhosNaVista: TrilhoNaVista[] = trilhos.map((t, i) => {
    const altura = t.tipo === 'din35alto' ? 55 : t.tipo === 'barraLisa' ? 16 : 35;
    const largura = Math.max(0, Math.round(t.comprimentoModulos)) * 18;
    return {
      numero: i + 1,
      id: t.id,
      rotulo: t.rotulo,
      tipo: t.tipo,
      rect: { x: t.recuoEsquerdo, z: t.z - altura / 2, largura, altura },
      trilho: t,
    };
  });
  const pentesNaVista: PenteNaVista[] = pentes.map((pe) => {
    const tr = trilhos[pe.trilho - 1];
    const x = (tr?.recuoEsquerdo ?? 0) + pe.inicio * 18 + 4;
    const z = (tr?.z ?? 0) + 17;
    return { trilho: pe.trilho, rect: { x, z, largura: Math.max(0, pe.comprimento * 18 - 8), altura: 5 } };
  });
  const barramentos: BarramentoNaVista[] = dados.barramentos.map((b) => {
    const info = informacoesDeBarramento.get(b.id) ?? infoDoBarramento(p, c, b, trilhos);
    return {
      id: b.id,
      funcao: b.funcao,
      montagem: b.montagem,
      rect: info.retangulo,
      info,
      pontos: pontosDeBarramento.get(b.id) ?? [],
      rotulo: b.rotulo?.trim() || b.id,
    };
  });
  const ligacoes: LigacaoNaVista[] = dados.ligacoes.map((l) => ({
    ligacao: l,
    rota: rotas.get(l.id),
    classeCor: classeDaCorDoCondutor(c, l.tipo),
    origemNome: pontosPorId.get(l.origem)?.nome ?? l.origem,
    destinoNome: pontosPorId.get(l.destino)?.nome ?? l.destino,
  }));
  return {
    L: d.L,
    A: d.A,
    P: d.P,
    trilhos: trilhos.length,
    posicoesPorTrilho: d.posicoesPorTrilho,
    trilhosNaVista,
    pentesNaVista,
    modulos: layout.map((x) => {
      const m = porId.get(x.moduloId);
      const modulo: ModuloQuadro | undefined = m;
      const circuitoNome = modulo?.circuitoId ? (p.circuitosEletricos?.[modulo.circuitoId]?.nome ?? '') : '';
      return { ...x, etiqueta: modulo ? rotuloDoModulo(p, modulo) : x.moduloId, circuitoNome };
    }),
    barramentos,
    ligacoes,
    pontos,
  };
}

/** Atalho para a ligação automática (mantém a chamada do modelo em um só lugar para a interface e os testes). */
export function ligarQuadroAutomaticamente(
  p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>,
  c: Component,
): ResultadoLigacaoAutomatica {
  return ligarAutomaticamenteQuadro(p, c);
}

export type { CoresLigacoesQuadro, LigacaoInternaQuadro, PenteQuadro, TrilhoQuadro, BarramentoQuadro };
