import { validarAreas, type AreaFrente, type LinhaFrente } from './frentesGrade.ts';
import {
  ESPESSURA_PADRAO,
  folhasDaCaixaria,
  gradeDaCaixaria,
  SOBREPOSICOES,
  SOBREPOSICAO_PADRAO,
  FOLGA_FRENTES_MAX,
  FOLGA_FRENTES_PADRAO,
  LARGURA_MINIMA_FRENTE,
  SOBREPOSICAO_CORRER,
  FOLGA_CENTRAL_GIRO,
  gradeAfimDaCaixaria,
  definirLinhaExtra,
  removerLinhaExtra,
  folgaDoRegistro,
  folgaDaFrente,
  sobreposicaoDaFrente,
  validarFolga,
  definirSobreposicaoFrentes,
  definirFolgaFrentes,
  retanguloEfetivo,
  larguraDasFolhas,
  validarMedidaFrentes,
  type GradeAfim,
  type GradeMm,
  type MedidasFrentes,
  type RetanguloEfetivo,
} from './frentesRetangulo.ts';
import { motivoDistanciaPuxador, motivoIdFerragem, motivoSentidoPuxador } from './ferragensMoveis.ts';
import { FOLHAS_GIRO_MAX, type Caixaria } from './tiposCaixaria.ts';

export {
  ESPESSURA_PADRAO,
  SOBREPOSICAO_PADRAO,
  FOLGA_FRENTES_MAX,
  FOLGA_FRENTES_PADRAO,
  LARGURA_MINIMA_FRENTE,
  SOBREPOSICAO_CORRER,
  FOLGA_CENTRAL_GIRO,
  gradeAfimDaCaixaria,
  gradeDaCaixaria,
  folhasDaCaixaria,
  definirLinhaExtra,
  removerLinhaExtra,
  folgaDoRegistro,
  folgaDaFrente,
  sobreposicaoDaFrente,
  validarFolga,
  definirSobreposicaoFrentes,
  definirFolgaFrentes,
  retanguloEfetivo,
  larguraDasFolhas,
  validarMedidaFrentes,
  type GradeAfim,
  type GradeMm,
  type MedidasFrentes,
  type RetanguloEfetivo,
};

/** Lado de abertura de uma folha (dobradiça). `ambos` só vale para giro duplo, que ignora o campo. */
export type AberturaFolha = 'esquerda' | 'direita' | 'ambos';

/** Como a frente se apoia no corpo do móvel (marcenaria): `sobreposta`, `meia` ou `embutida`. */
export type SobreposicaoFrente = 'sobreposta' | 'meia' | 'embutida';

/** Caixa e corrediça atrás da frente de gaveta da fachada (E4). */
export interface CaixaGavetaFrente {
  alturaMax?: number;
}

export interface FrenteModulo {
  id: string;
  area: AreaFrente;
  tipo: 'porta' | 'gavetas' | 'nenhuma';
  folhas?: number;
  abre?: AberturaFolha;
  correr?: boolean;
  quantidade?: number;
  sobreposicao?: SobreposicaoFrente;
  folga?: number;
  caixaGaveta?: CaixaGavetaFrente;
  puxador?: string;
  dobradica?: string;
  corredica?: string;
  puxadorSentido?: 'horizontal' | 'vertical';
  puxadorDistancia?: number;
  /** E9: material específico desta frente/região (id de acabamento ou material do projeto); ausente = padrão. */
  material?: string;
}

export type TipoDobradica = 'reta' | 'curva' | 'supercurva';
export type MapaDobradicas = Readonly<Record<string, TipoDobradica>>;

export const MAPA_DOBRADICAS_PADRAO: MapaDobradicas = {
  'nao-nao': 'reta',
  'sim-nao': 'curva',
  'nao-sim': 'curva',
  'sim-sim': 'supercurva',
};

const chaveDobradica = (vizinhaMesmoLado: boolean, vizinhaOposta: boolean): string =>
  `${vizinhaMesmoLado ? 'sim' : 'nao'}-${vizinhaOposta ? 'sim' : 'nao'}`;

export function tipoDeDobradicaDoRegistro(
  mapa: MapaDobradicas,
): (vizinhaMesmoLado: boolean, vizinhaOposta: boolean) => TipoDobradica {
  return (vizinhaMesmoLado, vizinhaOposta) => {
    const chave = chaveDobradica(vizinhaMesmoLado, vizinhaOposta);
    const tipo = mapa[chave];
    if (tipo === undefined) throw new Error(`dobradiça sem tipo para ${chave}`);
    return tipo;
  };
}

export const tipoDeDobradica = tipoDeDobradicaDoRegistro(MAPA_DOBRADICAS_PADRAO);
export const LIMITE_DOBRADICAS_2 = 900;
export const LIMITE_DOBRADICAS_3 = 1600;

export function dobradicasPorFolha(alturaMm: number): number {
  if (alturaMm <= LIMITE_DOBRADICAS_2) return 2;
  if (alturaMm <= LIMITE_DOBRADICAS_3) return 3;
  return 4;
}

export interface RegistroFrentes {
  linhasExtras: LinhaFrente[];
  frentes: FrenteModulo[];
  folga?: number;
  sobreposicao?: SobreposicaoFrente;
  origem?: 'fachada';
}

const TIPOS_FRENTE: readonly FrenteModulo['tipo'][] = ['porta', 'gavetas', 'nenhuma'];
const ABERTURAS: readonly AberturaFolha[] = ['esquerda', 'direita', 'ambos'];

function garantirRegistro(cx: Caixaria): RegistroFrentes {
  cx.frentes ??= { linhasExtras: [], frentes: [] };
  return cx.frentes;
}

function erroDaCaixaDaGaveta(frente: FrenteModulo): string | null {
  const c = frente.caixaGaveta;
  if (c === undefined) return null;
  if (frente.tipo !== 'gavetas') return 'caixa de gaveta só vale para gavetas';
  if (c === null || typeof c !== 'object') return 'caixa de gaveta inválida';
  if (c.alturaMax !== undefined && !(Number.isFinite(c.alturaMax) && c.alturaMax >= 40)) return 'altura da caixa de gaveta inválida';
  return null;
}

function erroDosCamposDaFrente(frente: FrenteModulo): string | null {
  if (frente.sobreposicao !== undefined && !SOBREPOSICOES.includes(frente.sobreposicao)) return 'sobreposição inválida';
  if (frente.folga !== undefined && !(Number.isFinite(frente.folga) && frente.folga >= 0 && frente.folga <= FOLGA_FRENTES_MAX)) return 'folga inválida';
  if (frente.material !== undefined && (typeof frente.material !== 'string' || frente.material.trim().length === 0)) {
    return 'material da frente inválido';
  }
  const erroCaixa = erroDaCaixaDaGaveta(frente);
  if (erroCaixa !== null) return erroCaixa;
  const erroPux = motivoIdFerragem(frente.puxador, 'puxador');
  if (erroPux !== null) return erroPux;
  const erroDob = motivoIdFerragem(frente.dobradica, 'dobradiça');
  if (erroDob !== null) return erroDob;
  const erroCor = motivoIdFerragem(frente.corredica, 'corrediça');
  if (erroCor !== null) return erroCor;
  const erroSentido = motivoSentidoPuxador(frente.puxadorSentido);
  if (erroSentido !== null) return erroSentido;
  const erroDist = motivoDistanciaPuxador(frente.puxadorDistancia);
  if (erroDist !== null) return erroDist;
  if (frente.tipo !== 'porta') {
    if (frente.folhas !== undefined || frente.abre !== undefined || frente.correr !== undefined) {
      return 'folhas, abertura e correr só valem para porta';
    }
    if (frente.quantidade !== undefined && frente.tipo !== 'gavetas') return 'quantidade só vale para gavetas';
    const q = frente.quantidade;
    if (q !== undefined && !(Number.isInteger(q) && q >= 1 && q <= 12)) return 'quantidade de gavetas de 1 a 12';
    return null;
  }
  if (frente.quantidade !== undefined) return 'quantidade só vale para gavetas';
  if (frente.abre !== undefined && !ABERTURAS.includes(frente.abre)) return 'lado de abertura inválido';
  const folhas = frente.folhas ?? 1;
  if (frente.correr === true) {
    if (!(Number.isInteger(folhas) && folhas >= 2 && folhas <= 4)) return 'porta de correr tem de 2 a 4 folhas';
    if (frente.abre !== undefined) return 'porta de correr não tem lado de abertura';
    return null;
  }
  if (!(Number.isInteger(folhas) && folhas >= 1 && folhas <= FOLHAS_GIRO_MAX)) return `porta de giro tem de 1 a ${FOLHAS_GIRO_MAX} folhas`;
  if (folhas === 1 && frente.abre === 'ambos') return 'folha única não abre dos dois lados';
  return null;
}

function copiarFrente(frente: FrenteModulo): FrenteModulo {
  const nova: FrenteModulo = { id: frente.id, area: { ...frente.area }, tipo: frente.tipo };
  if (frente.folhas !== undefined) nova.folhas = frente.folhas;
  if (frente.abre !== undefined) nova.abre = frente.abre;
  if (frente.correr !== undefined) nova.correr = frente.correr;
  if (frente.quantidade !== undefined) nova.quantidade = frente.quantidade;
  if (frente.sobreposicao !== undefined) nova.sobreposicao = frente.sobreposicao;
  if (frente.folga !== undefined) nova.folga = frente.folga;
  if (frente.caixaGaveta !== undefined) nova.caixaGaveta = { ...frente.caixaGaveta };
  if (frente.puxador !== undefined) nova.puxador = frente.puxador;
  if (frente.dobradica !== undefined) nova.dobradica = frente.dobradica;
  if (frente.corredica !== undefined) nova.corredica = frente.corredica;
  if (frente.puxadorSentido !== undefined) nova.puxadorSentido = frente.puxadorSentido;
  if (frente.puxadorDistancia !== undefined) nova.puxadorDistancia = frente.puxadorDistancia;
  if (frente.material !== undefined) nova.material = frente.material;
  return nova;
}

export function definirFrente(cx: Caixaria, frente: FrenteModulo, numCol: number, numLin: number): string | null {
  if (!TIPOS_FRENTE.includes(frente.tipo)) return 'tipo de frente inválido';
  if (typeof frente.id !== 'string' || frente.id.length === 0) return 'id da frente inválido';
  const erroCampos = erroDosCamposDaFrente(frente);
  if (erroCampos !== null) return erroCampos;

  const atuais = cx.frentes?.frentes ?? [];
  const areas = [...atuais.filter((f) => f.id !== frente.id).map((f) => f.area), frente.area];
  const erro = validarAreas(areas, numCol, numLin);
  if (erro !== null) return erro;

  const registro = garantirRegistro(cx);
  const nova = copiarFrente(frente);
  const idx = registro.frentes.findIndex((f) => f.id === frente.id);
  if (idx >= 0) registro.frentes[idx] = nova;
  else registro.frentes.push(nova);
  return null;
}

export function removerFrente(cx: Caixaria, id: string): string | null {
  const registro = cx.frentes;
  const idx = registro?.frentes.findIndex((f) => f.id === id) ?? -1;
  if (!registro || idx < 0) return 'frente não existe';
  registro.frentes.splice(idx, 1);
  return null;
}

export const idAreaCelula = (c: number, r: number): string => `area-c${c}-r${r}`;

function intervaloDeCelulas(linhas: readonly number[], a0: number, a1: number): [number, number] | null {
  let ini = -1;
  let fim = -1;
  for (let c = 0; c + 1 < linhas.length; c++) {
    const centro = (linhas[c]! + linhas[c + 1]!) / 2;
    if (centro > a0 && centro < a1) {
      if (ini < 0) ini = c;
      fim = c;
    }
  }
  return ini < 0 ? null : [ini, fim];
}

export function ativarFrentesPorArea(cx: Caixaria, medidas: MedidasFrentes): string | null {
  if (cx.frentes !== undefined) return 'frentes já ativas';
  const esp = medidas.esp ?? ESPESSURA_PADRAO;
  const grade = gradeDaCaixaria(cx, medidas.L, medidas.A, 0, esp);
  const frentes: FrenteModulo[] = [];
  for (const folha of folhasDaCaixaria(cx, medidas.L, medidas.A, esp)) {
    const colunas = intervaloDeCelulas(grade.xs, folha.x0, folha.x1);
    const linhas = intervaloDeCelulas(grade.zs, folha.z0, folha.z1);
    if (colunas === null || linhas === null) continue;
    const id = `folha-${folha.id}`;
    frentes.push({ id, area: { id, c0: colunas[0], c1: colunas[1], r0: linhas[0], r1: linhas[1] }, tipo: 'nenhuma' });
  }
  cx.frentes = { linhasExtras: [], frentes };
  return null;
}
