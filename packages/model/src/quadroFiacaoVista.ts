import type { Component, Id, Project } from './types.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import type { BarramentoQuadro, CorCondutorQuadro, LigacaoInternaQuadro, TrilhoQuadro } from './quadroTipos.ts';
import { ALTURA_TRILHO_POR_TIPO_MM, ROTULO_DISTRIBUICAO, type TipoTrilhoQuadro } from './quadroTipos.ts';
import { dimensoesBasicasDoQuadro, trilhosDoQuadro } from './quadroTrilhos.ts';
import {
  layoutDosModulosDoQuadro,
  retanguloDoModuloDisposto,
  type RetanguloQuadro,
} from './quadroGeometria.ts';
import { barramentosDoQuadro, infoDoBarramento } from './quadroBarramentos.ts';
import { pontosDeConexaoDoQuadro, type PontoLigacaoQuadro } from './quadroLigacoes.ts';
import { rotuloDoModulo } from './quadroMontagem.ts';
import type { VistaFrontalModulo } from './quadroMontagemVista.ts';
import {
  configuracaoFiacaoDoQuadro,
  corDoFioQuadro,
  corEfetivaDoFio,
  diametroExternoDoFio,
  etiquetaDoFio,
  fiosEfetivosDoQuadro,
  materialDoIsolamentoDoFio,
  normalizarFioQuadro,
  ponteiraEfetivaDoFio,
  pontosDeSaidaDoFioQuadro,
  type ConfigFiacaoQuadroEfetiva,
  type FioQuadro,
  type FuncaoFioQuadro,
  type PonteiraResolvida,
} from './quadroFiacao.ts';
import { planejarPentes, MEIA_ALTURA_DO_PENTE_MM, type PenteFisico } from './quadroFiacaoPente.ts';
import { pentesDoQuadro } from './quadroTrilhosPosicoes.ts';
import { configuracaoDeMontagem } from './quadroMontagem.ts';
import {
  rotearFiosNoPlano,
  type AvisoRoteamentoFiacao,
  type CanalRoteamentoFiacao,
  type CruzamentoFiacao,
  type FioRoteavelFiacao,
  type PontoRoteavelFiacao,
  type ResultadoRoteamentoFiacao,
  type RetanguloObstaculoFiacao,
  type RotaFioFisico,
} from './quadroFiacaoRoteador.ts';
import { pontosDasEntradasDeEletroduto } from './quadroGeometria.ts';
import { pontasFisicasDaFiacao, type TocoDoQuadro } from './quadroFiacaoPontas.ts';
import { anilhasDaFiacao, circuitoDoFio, rotulosDosCircuitosDoQuadro, type AnilhaDoFio } from './quadroFiacaoRotulos.ts';
import { numeracaoDosCircuitos } from './quadroMontarPente.ts';

/*
 * Leitura agregada da fiação física do quadro (ficha elet-quadro-fiacao): monta obstáculos/terminais, chama o roteador
 * puro com cache pelo hash do layout, valida os fios, monta a vista frontal 2D com a MESMA rota do 3D, a lista de
 * ligações, o CSV e a lista de materiais (metros por cor/seção e ponteiras por tipo). Tudo puro e determinístico.
 */

export interface DiagnosticoFiacaoQuadro {
  calculos: number;
  acertos: number;
  roteamentos: number;
  reset(): void;
}

export const diagnosticoFiacaoQuadro: DiagnosticoFiacaoQuadro = {
  calculos: 0,
  acertos: 0,
  roteamentos: 0,
  reset(): void {
    this.calculos = 0;
    this.acertos = 0;
    this.roteamentos = 0;
  },
};

export interface ResultadoFiacaoQuadro {
  chaveLayout: string;
  /** Pontas físicas de cada fio (boca de eletroduto ou borne), no plano do quadro. */
  pontas: Map<string, { de: PontoRoteavelFiacao; para: PontoRoteavelFiacao }>;
  tocos: TocoDoQuadro[];
  L: number;
  A: number;
  P: number;
  trilhos: TrilhoQuadro[];
  layout: ReturnType<typeof layoutDosModulosDoQuadro>;
  pontos: Map<string, PontoLigacaoQuadro>;
  pontosSaida: Array<{ id: string; nome: string; posicao: [number, number, number]; direcao: [number, number, number]; fuga: { dx: number; dz: number } }>;
  obstaculos: RetanguloObstaculoFiacao[];
  fios: FioQuadro[];
  /** Barramentos pente montados (os condutores que eles substituem não estão em `fios`). */
  pentes: PenteFisico[];
  config: ConfigFiacaoQuadroEfetiva;
  roteamento: ResultadoRoteamentoFiacao;
  rotas: Map<string, RotaFioFisico>;
  avisos: AvisoRoteamentoFiacao[];
  cruzamentos: CruzamentoFiacao[];
  canais: CanalRoteamentoFiacao[];
}

const CACHE_ROTAS = new Map<string, ResultadoFiacaoQuadro>();
const TETO_CACHE_ROTAS = 64;

/** Hash estável do layout que afeta a rota: dimensões, trilhos, módulos, barramentos, pontos e fios. */
export function chaveDeLayoutDaFiacao(p: Pick<Project, 'componentFamilies'>, c: Component, portas: Readonly<Record<string, string>> = {}): string {
  const dim = dimensoesBasicasDoQuadro(p, c);
  const trilhos = trilhosDoQuadro(p, c);
  const barras = barramentosDoQuadro(c);
  const fios = fiosEfetivosDoQuadro(p, c);
  const cfg = configuracaoFiacaoDoQuadro(c);
  const pontos = pontosDeConexaoDoQuadro(p, c, trilhos);
  const entradas = pontosDasEntradasDeEletroduto(p, c, dim);
  const dados = {
    L: dim.L, A: dim.A, P: dim.P,
    trilhos: trilhos.map((t) => [t.id, t.z, t.recuoEsquerdo, t.recuoDireito, t.comprimentoModulos, t.tipo]),
    modulos: (c.modulos ?? []).map((m) => [m.id, m.tipo, m.polos, m.corrente, m.trilho, m.slot, m.posicaoPotenciaMm, m.dimensoesPotenciaMm, m.tamanhoCarcaca, m.fusivel]),
    barras: barras.map((b) => [b.id, b.funcao, b.terminais, b.montagem, b.lado, b.posicaoLado, b.xMm, b.zMm, b.rotacao, b.orientacao, b.distanciaMm, b.margemMm, b.distanciaEspelhoMm, b.alturaMm, b.profundidadeMm, b.trilho, b.slot]),
    fios: fios.map((f) => [f.id, f.de, f.para, f.funcao, f.secaoMm2, f.cor, f.ponteira, f.ordem, f.canal, f.pente]),
    deduzirPentes: c.chegadaQuadro === undefined,
    circuitos: (c.modulos ?? []).map((m) => m.circuitoId ?? ''),
    pentes: pentesDaFiacao(p, c, trilhos).map((q) => [q.trilho, q.inicio, q.comprimento]),
    portas: Object.entries(portas).sort(([a], [b]) => a.localeCompare(b)),
    cfg: [cfg.fatorRaioCurva, cfg.folgaMm, cfg.margemObstaculoMm, cfg.margemBordaMm],
    pontos: pontos.map((x) => [x.id, x.posicao[0], x.posicao[2], x.fuga.dx, x.fuga.dz]),
    entradas: entradas.map((x) => [x.id, x.posicao[0], x.posicao[2], x.direcao[0], x.direcao[2]]),
  };
  return JSON.stringify(dados);
}

type ContextoDaFiacao = Omit<ResultadoFiacaoQuadro, 'roteamento' | 'rotas' | 'avisos' | 'cruzamentos' | 'canais' | 'chaveLayout' | 'pontas' | 'tocos'>;

/** Pentes em vigor: os da instância, ou um por trilho limitado à cobertura da família. */
function pentesDaFiacao(p: Pick<Project, 'componentFamilies'>, c: Component, trilhos: ReturnType<typeof trilhosDoQuadro>): ReturnType<typeof pentesDoQuadro> {
  const pentes = pentesDoQuadro(c, trilhos);
  if (Array.isArray(c.pentesQuadro)) return pentes;
  const cobre = configuracaoDeMontagem(p as Project, c).penteModulos;
  return cobre > 0 ? pentes.map((q) => ({ ...q, comprimento: Math.min(q.comprimento, cobre) })) : pentes;
}

function montarContexto(p: Pick<Project, 'componentFamilies'>, c: Component): ContextoDaFiacao {
  const dim = dimensoesBasicasDoQuadro(p, c);
  const trilhos = trilhosDoQuadro(p, c);
  const layout = layoutDosModulosDoQuadro(c.modulos ?? [], dim, trilhos);
  const pontos = new Map(pontosDeConexaoDoQuadro(p, c, trilhos).map((pt) => [pt.id, pt] as const));
  const pontosSaida = pontosDeSaidaDoFioQuadro(p, c);
  const obstaculos: RetanguloObstaculoFiacao[] = [];
  for (const d of layout) {
    const r = retanguloDoModuloDisposto(d);
    obstaculos.push({ ...r, tipo: 'modulo' });
    const tr = trilhos[d.trilho - 1];
    if (tr && d.trilho >= 1) {
      const h = ALTURA_TRILHO_POR_TIPO_MM[tr.tipo as TipoTrilhoQuadro] ?? 35;
      obstaculos.push({ x: r.x, z: tr.z - h / 2, largura: r.largura, altura: h, tipo: 'trilho' });
    }
  }
  for (const b of barramentosDoQuadro(c)) {
    if (!b || typeof b !== 'object') continue;
    const info = infoDoBarramento(p, c, b, trilhos);
    obstaculos.push({ ...info.retangulo, tipo: 'barramento', id: b.id, yFrente: info.yCentroMm - info.profundidadeMm / 2, noVao: b.rotulo === ROTULO_DISTRIBUICAO });
  }
  // Lista gravada pela pessoa é o que ela montou; só a derivada das ligações troca fios por pentes.
  const todos = fiosEfetivosDoQuadro(p, c);
  const manual = Array.isArray(c.fiosQuadro) || Array.isArray(c.fios);
  const { fios, pentes } = manual
    ? { fios: todos, pentes: [] as PenteFisico[] }
    : planejarPentes({ fios: todos, pontos, layout, trilhos, pentes: pentesDaFiacao(p, c, trilhos), modulos: c.modulos ?? [], deduzir: c.chegadaQuadro === undefined });
  // Os condutores passam por fora do pente: a fileira dele sobe até a barra mais alta.
  for (const b of pentes) {
    const z = Math.min(...b.dentes.map((q) => q.z)) - 20;
    obstaculos.push({ x: b.x0, z, largura: b.x1 - b.x0, altura: b.z + MEIA_ALTURA_DO_PENTE_MM - z, tipo: 'modulo' });
  }
  return {
    L: dim.L, A: dim.A, P: dim.P, trilhos, layout, pontos, pontosSaida, obstaculos,
    fios, pentes, config: configuracaoFiacaoDoQuadro(c),
  };
}

/**
 * Resultado completo do roteamento com cache pelo hash do layout (só recalcula quando módulos/barramentos/fios mudam).
 * `portas` é a entrada de cada circuito com eletroduto ligado (ver `portasDosCircuitosDoQuadro`).
 */
export function resultadoFiacaoDoQuadro(p: Pick<Project, 'componentFamilies'>, c: Component, portas: Readonly<Record<string, string>> = {}): ResultadoFiacaoQuadro {
  const chave = chaveDeLayoutDaFiacao(p, c, portas);
  const emCache = CACHE_ROTAS.get(chave);
  if (emCache) {
    diagnosticoFiacaoQuadro.acertos += 1;
    return emCache;
  }
  diagnosticoFiacaoQuadro.calculos += 1;
  const base = montarContexto(p, c);
  const fisicas = pontasFisicasDaFiacao(base, c, portas, diametroExternoDoFio);
  const fileiras = new Map<number, { indice: number; zMin: number; zMax: number }>();
  for (const d of base.layout) {
    if (!(d.trilho >= 1)) continue;
    const r = retanguloDoModuloDisposto(d);
    const atual = fileiras.get(d.trilho);
    if (!atual) fileiras.set(d.trilho, { indice: d.trilho, zMin: r.z, zMax: r.z + r.altura });
    else { atual.zMin = Math.min(atual.zMin, r.z); atual.zMax = Math.max(atual.zMax, r.z + r.altura); }
  }
  const fiosRot: FioRoteavelFiacao[] = fisicas.fios.map(({ fio: f, de, para, tronco }) => ({
    id: f.id, de, para, ...(tronco !== undefined ? { tronco } : {}), diametroMm: diametroExternoDoFio(f.secaoMm2),
    grupo: `${f.circuitoId ?? ''}|${f.funcao}`,
    funcao: f.funcao,
    ...(f.ordem !== undefined ? { ordem: f.ordem } : {}),
    ...(f.canal !== undefined ? { canal: f.canal } : {}),
  }));
  diagnosticoFiacaoQuadro.roteamentos += 1;
  const roteamento = rotearFiosNoPlano({
    L: base.L, A: base.A, P: base.P,
    obstaculos: base.obstaculos,
    pontos: fisicas.pontos,
    fios: fiosRot,
    margemObstaculoMm: base.config.margemObstaculoMm,
    margemBordaMm: base.config.margemBordaMm,
    folgaMm: base.config.folgaMm,
    fatorRaioCurva: base.config.fatorRaioCurva,
    fileiras: [...fileiras.values()].sort((a, b) => a.indice - b.indice),
  });
  // As rotas voltam a falar dos ids lógicos; as pontas físicas vão à parte.
  const pontas: ResultadoFiacaoQuadro['pontas'] = new Map();
  const logicos = new Map(base.fios.map((f) => [f.id, f] as const));
  for (const rota of roteamento.lista) {
    const de = fisicas.pontos.get(rota.de);
    const para = fisicas.pontos.get(rota.para);
    if (de && para) pontas.set(rota.fioId, { de, para });
    rota.de = logicos.get(rota.fioId)!.de;
    rota.para = logicos.get(rota.fioId)!.para;
  }
  const resultado: ResultadoFiacaoQuadro = {
    chaveLayout: chave,
    ...base,
    pontas,
    tocos: fisicas.tocos,
    roteamento,
    rotas: roteamento.rotas,
    avisos: roteamento.avisos,
    cruzamentos: roteamento.cruzamentos,
    canais: roteamento.canais,
  };
  CACHE_ROTAS.set(chave, resultado);
  if (CACHE_ROTAS.size > TETO_CACHE_ROTAS) {
    const primeiro = CACHE_ROTAS.keys().next().value;
    if (primeiro !== undefined) CACHE_ROTAS.delete(primeiro);
  }
  return resultado;
}

/** Roteia os fios da instância (alias direto para o resultado cacheado). */
export function rotearFiosDoQuadro(p: Pick<Project, 'componentFamilies'>, c: Component): ResultadoFiacaoQuadro {
  return resultadoFiacaoDoQuadro(p, c);
}

/** Mapa fioId → rota (mesma rota usada no 2D e no 3D). */
export function rotasDosFiosDoQuadro(p: Pick<Project, 'componentFamilies'>, c: Component): Map<string, RotaFioFisico> {
  return resultadoFiacaoDoQuadro(p, c).rotas;
}

/** Limpa o cache de rotas (usado nos testes de cache). */
export function limparCacheFiacaoQuadro(): void {
  CACHE_ROTAS.clear();
}

export interface SelecaoFiacao {
  fioId?: string | null;
  moduloId?: Id | null;
  circuitoId?: Id | null;
}

/** Fios destacados ao selecionar um fio, um módulo (pelas pontas) ou um circuito. */
export function fiosEmDestaqueDoQuadro(p: Pick<Project, 'componentFamilies'>, c: Component, selecao: SelecaoFiacao, portas: Readonly<Record<string, string>> = {}): Set<string> {
  const { fios, pontos, pentes } = resultadoFiacaoDoQuadro(p, c, portas);
  const out = new Set<string>();
  // Escolher um condutor destaca o caminho inteiro: todos os do mesmo circuito, ou os ramos do mesmo pente.
  const doPente = pentes.find((b) => b.id === selecao.fioId || b.alimentador === selecao.fioId);
  const escolhido = selecao.fioId ? fios.find((f) => f.id === selecao.fioId) : undefined;
  if (doPente) { out.add(doPente.id); out.add(doPente.alimentador); }
  const circuito = selecao.circuitoId ?? (escolhido && !doPente ? circuitoDoFio(escolhido, c, pontos) : undefined);
  const pente = escolhido && !doPente && !circuito && escolhido.para.startsWith('borne_entrada_') ? escolhido.de : undefined;
  for (const f of fios) {
    if (selecao.fioId && f.id === selecao.fioId) { out.add(f.id); continue; }
    if (circuito && circuitoDoFio(f, c, pontos) === circuito) { out.add(f.id); continue; }
    if (pente !== undefined && f.de === pente && f.para.startsWith('borne_entrada_')) { out.add(f.id); continue; }
    // Módulo sem circuito próprio (geral, proteção): os condutores que chegam ou saem dele.
    if (selecao.moduloId && !circuito) {
      if (pontos.get(f.de)?.moduloId === selecao.moduloId || pontos.get(f.para)?.moduloId === selecao.moduloId) out.add(f.id);
    }
  }
  // O circuito acende o caminho inteiro: o condutor que alimenta o pente, o pente, o disjuntor e a saída.
  for (const b of pentes) {
    const alimenta = b.dentes.some((q) => (circuito !== undefined && (q.circuitoId === circuito || circuitoDoModuloNoQuadro(c, q.moduloId, circuito)))
      || (!circuito && selecao.moduloId === q.moduloId));
    if (alimenta) { out.add(b.id); out.add(b.alimentador); }
  }
  return out;
}

const circuitoDoModuloNoQuadro = (c: Pick<Component, 'modulos'>, moduloId: Id, circuito: Id): boolean =>
  c.modulos?.some((m) => m.id === moduloId && (m.circuitoId === circuito || (m.circuitosIds ?? []).includes(circuito))) === true;

/** Circuito a que um condutor do quadro pertence, se pertence a algum. */
export function circuitoDoFioDoQuadro(p: Pick<Project, 'componentFamilies'>, c: Component, fioId: string, portas: Readonly<Record<string, string>> = {}): Id | undefined {
  const { fios, pontos } = resultadoFiacaoDoQuadro(p, c, portas);
  const fio = fios.find((f) => f.id === fioId);
  return fio ? circuitoDoFio(fio, c, pontos) : undefined;
}

function nomeDoPontoNaLista(pt: PontoLigacaoQuadro | undefined, id: string): string {
  if (!pt) return id;
  const rotulo = typeof pt.rotulo === 'string' && pt.rotulo.trim() !== '' ? pt.rotulo.trim() : '';
  if (pt.moduloId) return `${pt.moduloId} · ${rotulo ? `${rotulo} · ` : ''}${pt.nome} (${pt.id})`;
  if (pt.barramentoId) return `${pt.nome} (${pt.id})`;
  if (pt.circuitoId) return `${pt.nome} (${pt.id})`;
  return `${rotulo ? `${rotulo} · ` : ''}${pt.nome} (${pt.id})`;
}

export interface FioNaVistaFiacao {
  fio: FioQuadro;
  rota: RotaFioFisico;
  etiqueta: string;
  numero: number;
  funcao: FuncaoFioQuadro;
  secaoMm2: number;
  cor: CorCondutorQuadro;
  materialIsolamento: string;
  classeCor: string;
  ponteira: PonteiraResolvida;
  comprimentoMm: number;
  comprimentoAproximadoM: number;
  de: string;
  para: string;
  deNome: string;
  paraNome: string;
  deBorne?: string;
  paraBorne?: string;
  deRotulo: string;
  paraRotulo: string;
  circuitoId?: Id;
  circuitoNome?: string;
  rotuloDe: { x: number; z: number; texto: string };
  rotuloPara: { x: number; z: number; texto: string };
  camada: number;
  deslocamentoCamadaMm: number;
  cruzamentos: number;
  excedeCanal: boolean;
  semRota: boolean;
}

export interface LinhaListaFiacao {
  fioId: string;
  numero: number;
  etiqueta: string;
  de: string;
  deNome: string;
  para: string;
  paraNome: string;
  funcao: FuncaoFioQuadro;
  secaoMm2: number;
  cor: CorCondutorQuadro;
  comprimentoMm: number;
  comprimentoAproximadoM: number;
  circuitoId?: Id;
  circuitoNome?: string;
}

export interface MaterialFioLinha {
  cor: CorCondutorQuadro;
  secaoMm2: number;
  metros: number;
  quantidade: number;
}

export interface MaterialPonteiraLinha {
  tipo: string;
  cor: CorCondutorQuadro;
  comprimentoMm: number;
  quantidade: number;
}

export interface MateriaisFiosResumo {
  porCorESecao: MaterialFioLinha[];
  ponteirasPorTipo: MaterialPonteiraLinha[];
  totalFios: number;
  comprimentoTotalM: number;
}

/** Materiais da fiação: metros de fio por cor/seção e número de ponteiras por tipo/cor/comprimento. */
export function materiaisDosFiosDoQuadro(p: Pick<Project, 'componentFamilies'>, c: Component, portas: Readonly<Record<string, string>> = {}): MateriaisFiosResumo {
  const res = resultadoFiacaoDoQuadro(p, c, portas);
  const mapaFios = new Map<string, MaterialFioLinha>();
  const mapaPonteiras = new Map<string, MaterialPonteiraLinha>();
  let totalM = 0;
  for (let i = 0; i < res.fios.length; i++) {
    const f = normalizarFioQuadro(res.fios[i]!, i);
    const rota = res.rotas.get(f.id);
    const comprimentoMm = rota?.comprimentoMm ?? 0;
    const metros = comprimentoMm / 1000;
    totalM += metros;
    const cor = corEfetivaDoFio(f, res.config);
    const chave = `${cor}|${f.secaoMm2}`;
    const linha = mapaFios.get(chave);
    if (linha) { linha.metros += metros; linha.quantidade += 1; }
    else mapaFios.set(chave, { cor, secaoMm2: f.secaoMm2, metros, quantidade: 1 });
    const ponteira = ponteiraEfetivaDoFio(f, res.config);
    const cp = `${ponteira.tipo}|${ponteira.cor}|${ponteira.comprimentoMm}`;
    const lp = mapaPonteiras.get(cp);
    if (lp) lp.quantidade += 2;
    else mapaPonteiras.set(cp, { tipo: ponteira.tipo, cor: ponteira.cor, comprimentoMm: ponteira.comprimentoMm, quantidade: 2 });
  }
  return {
    porCorESecao: [...mapaFios.values()].map((l) => ({ ...l, metros: Math.round(l.metros * 1000) / 1000 }))
      .sort((a, b) => a.cor.localeCompare(b.cor) || a.secaoMm2 - b.secaoMm2),
    ponteirasPorTipo: [...mapaPonteiras.values()].sort((a, b) => a.tipo.localeCompare(b.tipo) || a.cor.localeCompare(b.cor) || a.comprimentoMm - b.comprimentoMm),
    totalFios: res.fios.length,
    comprimentoTotalM: Math.round(totalM * 1000) / 1000,
  };
}

export interface VistaFrontalFiacao {
  L: number;
  A: number;
  P: number;
  modulos: VistaFrontalModulo[];
  barramentos: Array<{
    id: string;
    funcao: BarramentoQuadro['funcao'];
    montagem: BarramentoQuadro['montagem'];
    rect: RetanguloQuadro;
    rotulo: string;
  }>;
  trilhos: Array<{ numero: number; id: string; rect: RetanguloQuadro; tipo: TrilhoQuadro['tipo']; rotulo: string }>;
  fios: FioNaVistaFiacao[];
  lista: LinhaListaFiacao[];
  materiais: MateriaisFiosResumo;
  avisos: AvisoRoteamentoFiacao[];
  cruzamentos: CruzamentoFiacao[];
  canais: CanalRoteamentoFiacao[];
  /** Tocos de eletroduto com o número dos circuitos que passam por eles. */
  tocos: Array<TocoDoQuadro & { texto: string }>;
  /** Número do circuito junto às duas pontas de cada condutor. */
  anilhas: AnilhaDoFio[];
  /** Barramentos pente, com a cor da fase. */
  pentes: Array<PenteFisico & { cor: CorCondutorQuadro }>;
}

/** Vista frontal 2D da fiação (mesma rota do roteador/3D), com módulos, barramentos, rótulos nas duas pontas e lista. */
export function vistaFrontalDaFiacao(p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>, c: Component, portas: Readonly<Record<string, string>> = {}): VistaFrontalFiacao {
  const res = resultadoFiacaoDoQuadro(p, c, portas);
  const porIdSeq = new Map((c.modulos ?? []).map((m) => [m.id, m] as const));
  const pontos = res.pontos;
  const porIdPonto = new Map<string, PontoLigacaoQuadro>(pontos);
  for (const s of res.pontosSaida) {
    if (!porIdPonto.has(s.id)) {
      porIdPonto.set(s.id, {
        id: s.id, nome: s.nome, categoria: 'eletroduto', papel: 'fase', posicao: s.posicao, direcao: s.direcao, fuga: s.fuga,
      });
    }
  }
  const barramentos = res.obstaculos.filter((o) => o.tipo === 'barramento');
  void barramentos;
  const barrasDaInstancia = barramentosDoQuadro(c);
  const barramentosVista = barrasDaInstancia.map((b) => {
    const info = infoDoBarramento(p, c, b, res.trilhos);
    return {
      id: b.id, funcao: b.funcao, montagem: b.montagem,
      rect: info.retangulo,
      rotulo: b.rotulo?.trim() || b.id,
    };
  });
  const trilhosVista = res.trilhos.map((t, i) => {
    const h = ALTURA_TRILHO_POR_TIPO_MM[t.tipo as TipoTrilhoQuadro] ?? 35;
    return {
      numero: i + 1, id: t.id, tipo: t.tipo, rotulo: t.rotulo,
      rect: { x: t.recuoEsquerdo, z: t.z - h / 2, largura: Math.max(0, Math.round(t.comprimentoModulos)) * 18, altura: h },
    };
  });
  const modulos: VistaFrontalModulo[] = res.layout.map((x) => {
    const m = porIdSeq.get(x.moduloId);
    const circuitoNome = m?.circuitoId ? (p.circuitosEletricos?.[m.circuitoId]?.nome ?? '') : '';
    return { ...x, etiqueta: m ? rotuloDoModulo(p, m) : x.moduloId, circuitoNome };
  });
  const fiosVista: FioNaVistaFiacao[] = [];
  const lista: LinhaListaFiacao[] = [];
  for (let i = 0; i < res.fios.length; i++) {
    const fio = normalizarFioQuadro(res.fios[i]!, i);
    const rota = res.rotas.get(fio.id);
    if (!rota) continue;
    const etiqueta = etiquetaDoFio(fio, i);
    const numero = typeof fio.numero === 'number' && Number.isFinite(fio.numero) ? fio.numero : i + 1;
    const cor = corEfetivaDoFio(fio, res.config);
    const ponteira = ponteiraEfetivaDoFio(fio, res.config);
    const dePt = porIdPonto.get(fio.de);
    const paraPt = porIdPonto.get(fio.para);
    const deNome = nomeDoPontoNaLista(dePt, fio.de);
    const paraNome = nomeDoPontoNaLista(paraPt, fio.para);
    const deBorne = dePt?.rotulo;
    const paraBorne = paraPt?.rotulo;
    const circuitoNome = fio.circuitoId ? (p.circuitosEletricos?.[fio.circuitoId]?.nome ?? undefined) : undefined;
    const inicio = rota.pontos2d[0] ?? [dePt?.posicao[0] ?? 0, dePt?.posicao[2] ?? 0];
    const fim = rota.pontos2d[rota.pontos2d.length - 1] ?? [paraPt?.posicao[0] ?? 0, paraPt?.posicao[2] ?? 0];
    const comprimentoAproximadoM = Math.round((rota.comprimentoMm / 1000) * 1000) / 1000;
    const linha: LinhaListaFiacao = {
      fioId: fio.id, numero, etiqueta, de: fio.de, deNome, para: fio.para, paraNome,
      ...(deBorne !== undefined ? { deBorne } : {}),
      ...(paraBorne !== undefined ? { paraBorne } : {}),
      funcao: fio.funcao, secaoMm2: fio.secaoMm2, cor, comprimentoMm: rota.comprimentoMm,
      comprimentoAproximadoM,
      ...(fio.circuitoId !== undefined ? { circuitoId: fio.circuitoId } : {}),
      ...(circuitoNome !== undefined ? { circuitoNome } : {}),
    };
    lista.push(linha);
    fiosVista.push({
      fio: { ...fio, cor }, rota, etiqueta, numero, funcao: fio.funcao, secaoMm2: fio.secaoMm2, cor,
      materialIsolamento: materialDoIsolamentoDoFio(cor), classeCor: `qm-fio-cor-${cor}`, ponteira,
      comprimentoMm: rota.comprimentoMm, comprimentoAproximadoM, de: fio.de, para: fio.para, deNome, paraNome,
      ...(deBorne !== undefined ? { deBorne } : {}),
      ...(paraBorne !== undefined ? { paraBorne } : {}),
      deRotulo: `${etiqueta} · ${deNome}`, paraRotulo: `${etiqueta} · ${paraNome}`,
      ...(fio.circuitoId !== undefined ? { circuitoId: fio.circuitoId } : {}),
      ...(circuitoNome !== undefined ? { circuitoNome } : {}),
      rotuloDe: { x: inicio[0], z: inicio[1], texto: etiqueta },
      rotuloPara: { x: fim[0], z: fim[1], texto: etiqueta },
      camada: rota.camada, deslocamentoCamadaMm: rota.deslocamentoCamadaMm, cruzamentos: rota.cruzamentos,
      excedeCanal: rota.excedeCanal, semRota: rota.semRota,
    });
  }
  const nomes: Record<Id, string> = {};
  for (const m of c.modulos ?? []) {
    const nome = m.circuitoId === undefined ? undefined : p.circuitosEletricos?.[m.circuitoId]?.nome;
    if (nome !== undefined) nomes[m.circuitoId!] = nome;
  }
  const numeros = rotulosDosCircuitosDoQuadro(c, Object.fromEntries([...numeracaoDosCircuitos(p, c)].map(([id, n]) => [id, String(n)])));
  return {
    tocos: res.tocos.map((t) => ({ ...t, texto: t.circuitos.map((id) => numeros[id] ?? '').filter(Boolean).join(' ') })),
    anilhas: anilhasDaFiacao(res, c, numeros),
    pentes: res.pentes.map((b) => ({ ...b, cor: corDoFioQuadro(b.funcao, res.config) })),
    L: res.L, A: res.A, P: res.P, modulos, barramentos: barramentosVista, trilhos: trilhosVista,
    fios: fiosVista, lista, materiais: materiaisDosFiosDoQuadro(p, c, portas), avisos: res.avisos,
    cruzamentos: res.cruzamentos, canais: res.canais,
  };
}

export type { LigacaoInternaQuadro, ModuloQuadro };
