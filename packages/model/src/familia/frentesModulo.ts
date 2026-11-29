import {
  addAfim,
  afim,
  avaliarAfim,
  calcularCaixaRaizAfim,
  dimensoesDeFrente,
  dividirIntervaloAfim,
  scaleAfim,
  subAfim,
  type Afim,
  type CaixaAfim,
} from './caixariaCompilar.ts';
import {
  ordenarEixo,
  retanguloDaArea,
  validarAreas,
  type AreaFrente,
  type LinhaFrente,
  type PosicaoGrade,
} from './frentesGrade.ts';
import { motivoDistanciaPuxador, motivoIdFerragem, motivoSentidoPuxador } from './ferragensMoveis.ts';
import type { Familia } from './tipos.ts';
import { FOLHAS_GIRO_MAX, type Caixaria, type Vao } from './tiposCaixaria.ts';

/** Grade de frentes em fórmulas: posições de `xs` (x) e `zs` (z), em ordem crescente. */
export interface GradeAfim {
  xs: Afim[];
  zs: Afim[];
}

/*
 * Registro de FRENTES do módulo (B1b): liga a grade pura de `frentesGrade.ts` às divisórias reais da caixa.
 * Sem UI e sem compilação: só estado e geometria em mm. Família sem o campo `frentes` não muda nada.
 *
 * Grade = divisórias do interior (árvore `Vao`, nas duas faces de cada divisória) MAIS as `linhasExtras`,
 * entre os extremos da caixa da frente: x de 0 a L; z de `zRodape` (0 sem rodapé) a A.
 */

/** Lado de abertura de uma folha (dobradiça). `ambos` só vale para giro duplo, que ignora o campo. */
export type AberturaFolha = 'esquerda' | 'direita' | 'ambos';

/**
 * Como a frente se apoia no corpo do móvel (marcenaria): `sobreposta` cobre a espessura da lateral (padrão),
 * `meia` cobre metade da espessura da lateral e `embutida` fica dentro do vão, rente à frente do corpo.
 * Nas divisórias compartilhadas por duas frentes, sobreposta e meia dividem a espessura ao meio.
 */
export type SobreposicaoFrente = 'sobreposta' | 'meia' | 'embutida';

/** Sobreposição padrão do móvel quando nem a frente nem o registro dizem outra. */
export const SOBREPOSICAO_PADRAO: SobreposicaoFrente = 'sobreposta';

const SOBREPOSICOES: readonly SobreposicaoFrente[] = ['sobreposta', 'meia', 'embutida'];

/**
 * Caixa e corrediça atrás da frente de gaveta da fachada (E4). Ausente = só a frente (projetos antigos: nada muda sem o
 * usuário pedir). Presente (mesmo vazio) = cada gaveta da frente ganha caixa, corrediça e puxador (`gavetaPlano.ts`).
 */
export interface CaixaGavetaFrente {
  /** Altura máxima (mm) da caixa, para ficar abaixo de uma prateleira que a atravessaria. Ausente = altura normal. */
  alturaMax?: number;
}

export interface FrenteModulo {
  id: string;
  area: AreaFrente;
  tipo: 'porta' | 'gavetas' | 'nenhuma';
  /** Porta de giro: 1 (padrão) a 12 folhas lado a lado (2 = giro duplo). Porta de correr: 2 a 4 folhas. */
  folhas?: number;
  /** Porta de folha única: lado de abertura (padrão 'esquerda'). Dobradiça fica nesse lado. */
  abre?: AberturaFolha;
  /** Porta de correr: as folhas ficam em planos alternados à frente da caixa (padrão false). */
  correr?: boolean;
  /** Gavetas: quantas gavetas, de 1 a 12 (padrão 3). */
  quantidade?: number;
  /** Sobreposição desta frente; ausente = a do registro (padrão do móvel). */
  sobreposicao?: SobreposicaoFrente;
  /** Folga (mm, 0 a 10) desta frente; ausente = a do registro (padrão do móvel). */
  folga?: number;
  /** Só gavetas: caixa e corrediça atrás de cada frente (ver `CaixaGavetaFrente`). */
  caixaGaveta?: CaixaGavetaFrente;
  /** E10: puxador desta frente (id `pux_…`); ausente = o padrão do móvel. */
  puxador?: string;
  /** E10: dobradiça base desta porta (id `dob_…`); ausente = o padrão do móvel. */
  dobradica?: string;
  /** E10: corrediça destas gavetas (id `cor_…`); ausente = o padrão do móvel. */
  corredica?: string;
  /** E10: sentido do puxador; ausente = o padrão do móvel. */
  puxadorSentido?: 'horizontal' | 'vertical';
  /** E10: distância (mm, 0 a 400) do puxador à borda de referência; ausente = o padrão do móvel. */
  puxadorDistancia?: number;
}

/** Tipo de dobradiça, pela vizinhança da porta na divisória. Abre para novos tipos via `tipoDeDobradicaDoRegistro`. */
export type TipoDobradica = 'reta' | 'curva' | 'supercurva';

/** Mapa do tipo de dobradiça por vizinhança: chave `'<mesmoLado>-<oposta>'` com `sim` ou `nao`. */
export type MapaDobradicas = Readonly<Record<string, TipoDobradica>>;

/** Mapa padrão: sem vizinha = reta; vizinha de um lado = curva; vizinhas dos dois lados = supercurva. */
export const MAPA_DOBRADICAS_PADRAO: MapaDobradicas = {
  'nao-nao': 'reta',
  'sim-nao': 'curva',
  'nao-sim': 'curva',
  'sim-sim': 'supercurva',
};

const chaveDobradica = (vizinhaMesmoLado: boolean, vizinhaOposta: boolean): string =>
  `${vizinhaMesmoLado ? 'sim' : 'nao'}-${vizinhaOposta ? 'sim' : 'nao'}`;

/**
 * Função que devolve o tipo de dobradiça para um mapa. `vizinhaMesmoLado` é porta sobre a mesma divisória do mesmo lado
 * da dobradiça; `vizinhaOposta` é porta do outro lado da divisória. Chave ausente no mapa lança erro (mapa incompleto).
 */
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

/** Tipo de dobradiça com o mapa padrão. */
export const tipoDeDobradica = tipoDeDobradicaDoRegistro(MAPA_DOBRADICAS_PADRAO);

/** Limite (mm, inclusive) de altura para 2 dobradiças por folha. */
export const LIMITE_DOBRADICAS_2 = 900;
/** Limite (mm, inclusive) de altura para 3 dobradiças por folha; acima disso são 4. */
export const LIMITE_DOBRADICAS_3 = 1600;

/** Dobradiças por folha pela altura da folha (mm): até 900 → 2; até 1600 → 3; acima → 4. */
export function dobradicasPorFolha(alturaMm: number): number {
  if (alturaMm <= LIMITE_DOBRADICAS_2) return 2;
  if (alturaMm <= LIMITE_DOBRADICAS_3) return 3;
  return 4;
}

export interface RegistroFrentes {
  linhasExtras: LinhaFrente[];
  frentes: FrenteModulo[];
  /** Folga (mm) entre frentes vizinhas e entre a frente e a face da caixa; 0 a 10, padrão 2. */
  folga?: number;
  /** Sobreposição padrão do móvel para as frentes que não escolhem a sua. */
  sobreposicao?: SobreposicaoFrente;
  /**
   * `fachada`: registro criado pelas ferramentas da fachada (Dividir frente e Desenhar porta). Nele as ferramentas Porta
   * e Gavetas por espaço continuam valendo (gaveta completa, com caixa e corrediça). Ausente = ativado pela grade.
   */
  origem?: 'fachada';
}

/** Grade em mm: posições de x e z, em ordem crescente. */
export type GradeMm = { xs: number[]; zs: number[] };

/** Medidas para posicionar a grade (linhas em mm e folhas de frente): `L`, `A` e espessura (padrão 18 mm). */
export interface MedidasFrentes {
  L: number;
  A: number;
  esp?: number;
}

const TIPOS_FRENTE: readonly FrenteModulo['tipo'][] = ['porta', 'gavetas', 'nenhuma'];
const MODOS_LINHA: readonly LinhaFrente['modo'][] = ['proporcional', 'fixo_inicio', 'fixo_fim'];

/** Espessura do corpo usada quando o chamador não informa (chapa MDF 18 mm, padrão da família). */
const ESPESSURA_PADRAO = 18;

function garantirRegistro(cx: Caixaria): RegistroFrentes {
  cx.frentes ??= { linhasExtras: [], frentes: [] };
  return cx.frentes;
}

/** Linhas da grade em fórmula (`Afim`), com a posição de referência de cada uma para ordenar e fundir. */
type LinhasAfim = { xs: PosicaoGrade<Afim>[]; zs: PosicaoGrade<Afim>[] };

/** Posição, como fórmula, de uma linha extra entre `inicio` e `fim` (mesma regra de `posicoesDaLinha`). */
function posicaoLinhaAfim(linha: LinhaFrente, inicio: Afim, fim: Afim): Afim {
  if (linha.modo === 'proporcional') return addAfim(inicio, scaleAfim(subAfim(fim, inicio), linha.valor));
  if (linha.modo === 'fixo_inicio') return addAfim(inicio, afim(0, 0, linha.valor));
  return subAfim(fim, afim(0, 0, linha.valor));
}

/**
 * Faces (fórmulas) das divisórias do vão, recursivo pela árvore. `L`, `A` e `esp` só dão a referência de ordem.
 * `aoFolha` recebe cada folha (vão sem divisão) com a sua caixa; a grade não o usa.
 */
function coletarDivisoes(
  vao: Vao,
  caixa: CaixaAfim,
  L: number,
  A: number,
  esp: number,
  saida: LinhasAfim,
  aoFolha?: (vao: Vao, caixa: CaixaAfim) => void,
): void {
  const div = vao.divisao;
  const filhos = vao.filhos;
  if (!div || !filhos || div.itens.length === 0 || filhos.length !== div.itens.length + 1) {
    aoFolha?.(vao, caixa);
    return;
  }

  const eixoZ = div.eixo === 'z';
  const [a, b] = eixoZ ? [caixa.z0, caixa.z1] : [caixa.x0, caixa.x1];
  const dimensao = eixoZ ? A : L;
  const destino = eixoZ ? saida.zs : saida.xs;
  const { posicoes, intervalos } = dividirIntervaloAfim(a, b, div.itens);
  for (const p of posicoes) {
    for (const face of [p, addAfim(p, afim(0, 1, 0))]) {
      destino.push({ v: avaliarAfim(face, dimensao, esp), item: face });
    }
  }
  intervalos.forEach(([s0, s1], c) => {
    const sub = eixoZ ? { ...caixa, z0: s0, z1: s1 } : { ...caixa, x0: s0, x1: s1 };
    coletarDivisoes(filhos[c]!, sub, L, A, esp, saida, aoFolha);
  });
}

/**
 * Grade de frentes da caixa como FÓRMULAS (`Afim` em L, A, esp), com os extremos x 0..L e z `zRodape`..A.
 * Divisórias do interior MAIS as linhas extras do registro. Sem o campo `frentes`, só as divisórias.
 *
 * A ordem das linhas e a fusão das que ficam a menos de 0,5 mm são decididas com os valores de referência
 * (`L`, `A`, `esp`, em geral os padrões dos parâmetros). Depois disso as posições são fórmulas: uma mudança
 * de medida desloca a linha; a ordem só muda se a medida inverter duas linhas (aí a compilação refaz a grade).
 */
export function gradeAfimDaCaixaria(cx: Caixaria, L: number, A: number, esp: number = ESPESSURA_PADRAO): GradeAfim {
  const info = calcularCaixaRaizAfim(cx);
  const saida: LinhasAfim = { xs: [], zs: [] };
  coletarDivisoes(cx.raiz, info.raiz, L, A, esp, saida);
  const inicioX = afim(0, 0, 0);
  const fimX = afim(1, 0, 0);
  const inicioZ = afim(0, 0, info.zRodape);
  for (const linha of cx.frentes?.linhasExtras ?? []) {
    if (linha.eixo === 'x') {
      const item = posicaoLinhaAfim(linha, inicioX, fimX);
      saida.xs.push({ v: avaliarAfim(item, L, esp), item });
    } else {
      const item = posicaoLinhaAfim(linha, inicioZ, fimX);
      saida.zs.push({ v: avaliarAfim(item, A, esp), item });
    }
  }
  return {
    xs: ordenarEixo({ v: 0, item: inicioX }, { v: L, item: fimX }, saida.xs),
    zs: ordenarEixo({ v: info.zRodape, item: inicioZ }, { v: A, item: fimX }, saida.zs),
  };
}

/**
 * Grade (mm) de frentes da caixa, nos valores de `L`, `A` e `esp` dados. Mesma geometria de `gradeAfimDaCaixaria`
 * avaliada numericamente; `P` não entra (a grade só tem divisórias em x e z). `esp` padrão 18 mm.
 */
export function gradeDaCaixaria(
  cx: Caixaria,
  L: number,
  A: number,
  P: number,
  esp: number = ESPESSURA_PADRAO,
): GradeMm {
  void P; // Só há divisórias em x e z; a profundidade não entra na grade de frentes.
  return gradeMm(cx, L, A, esp);
}

/** Grade em mm (x e z), arredondada. Usada pela grade de frentes e pelas trocas de linha. */
function gradeMm(cx: Caixaria, L: number, A: number, esp: number): GradeMm {
  const grade = gradeAfimDaCaixaria(cx, L, A, esp);
  return {
    xs: grade.xs.map((a) => arredondarMm(avaliarAfim(a, L, esp))),
    zs: grade.zs.map((a) => arredondarMm(avaliarAfim(a, A, esp))),
  };
}

/** Arredonda a 0,001 mm e nunca devolve `-0`. */
function arredondarMm(v: number): number {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
}

const ABERTURAS: readonly AberturaFolha[] = ['esquerda', 'direita', 'ambos'];

/** Motivo de recusa de `caixaGaveta` (só vale em gavetas; altura máxima de 40 mm em diante) ou `null`. */
function erroDaCaixaDaGaveta(frente: FrenteModulo): string | null {
  const c = frente.caixaGaveta;
  if (c === undefined) return null;
  if (frente.tipo !== 'gavetas') return 'caixa de gaveta só vale para gavetas';
  if (c === null || typeof c !== 'object') return 'caixa de gaveta inválida';
  if (c.alturaMax !== undefined && !(Number.isFinite(c.alturaMax) && c.alturaMax >= 40)) return 'altura da caixa de gaveta inválida';
  return null;
}

/** Motivo de recusa dos campos de porta, gavetas ou nenhuma (null quando válidos). */
function erroDosCamposDaFrente(frente: FrenteModulo): string | null {
  if (frente.sobreposicao !== undefined && !SOBREPOSICOES.includes(frente.sobreposicao)) return 'sobreposição inválida';
  if (frente.folga !== undefined && !(Number.isFinite(frente.folga) && frente.folga >= 0 && frente.folga <= FOLGA_FRENTES_MAX)) return 'folga inválida';
  const erroCaixa = erroDaCaixaDaGaveta(frente);
  if (erroCaixa !== null) return erroCaixa;
  // Ferragens por imagem (E10): ids do catálogo, sentido e distância valem para porta e gaveta.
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

/** Cópia da frente com só os campos definidos (sem os opcionais, a frente fica igual à de antes). */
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
  return nova;
}

/**
 * Define (ou substitui pelo mesmo id) uma frente. Valida o conjunto de áreas com as demais frentes.
 * Devolve o motivo do erro ou `null`; em erro, não altera a caixa.
 */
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

/** Remove a frente de id `id`, ou devolve 'frente não existe'. */
export function removerFrente(cx: Caixaria, id: string): string | null {
  const registro = cx.frentes;
  const idx = registro?.frentes.findIndex((f) => f.id === id) ?? -1;
  if (!registro || idx < 0) return 'frente não existe';
  registro.frentes.splice(idx, 1);
  return null;
}

/** Id da área de uma célula (coluna `c`, linha `r`), o mesmo formato de `mesclarCelulas`. */
export const idAreaCelula = (c: number, r: number): string => `area-c${c}-r${r}`;

/** Folhas da árvore de vãos (mesma recursão de `gradeAfimDaCaixaria`), com o intervalo de cada uma em mm. */
export function folhasDaCaixaria(
  cx: Caixaria,
  L: number,
  A: number,
  esp: number,
): { id: string; x0: number; x1: number; z0: number; z1: number }[] {
  const info = calcularCaixaRaizAfim(cx);
  const saida: { id: string; x0: number; x1: number; z0: number; z1: number }[] = [];
  const vazio: LinhasAfim = { xs: [], zs: [] };
  coletarDivisoes(cx.raiz, info.raiz, L, A, esp, vazio, (vao, caixa) => {
    saida.push({
      id: vao.id,
      x0: avaliarAfim(caixa.x0, L, esp),
      x1: avaliarAfim(caixa.x1, L, esp),
      z0: avaliarAfim(caixa.z0, A, esp),
      z1: avaliarAfim(caixa.z1, A, esp),
    });
  });
  return saida;
}

/**
 * Células da grade (índices `[primeira, última]`) cujo CENTRO cai dentro de `[a0, a1]`. As faixas das divisórias
 * (as duas faces de 18 mm) não pertencem a folha nenhuma, então ficam de fora. `null` se nenhuma célula cai dentro.
 */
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

/**
 * Ativa o registro de frentes com UMA área por FOLHA da árvore de vãos (vão sem divisão), id `folha-<idDoVao>`.
 * Família sem divisões: uma área cobre tudo. Só cria se a caixa ainda não tem `frentes`. Com frente 'nenhuma'
 * a compilação não gera peça, então a família não muda.
 */
export function ativarFrentesPorArea(cx: Caixaria, medidas: MedidasFrentes): string | null {
  if (cx.frentes !== undefined) return 'frentes já ativas';
  const esp = medidas.esp ?? ESPESSURA_PADRAO;
  const grade = gradeMm(cx, medidas.L, medidas.A, esp);
  const frentes: FrenteModulo[] = [];
  for (const folha of folhasDaCaixaria(cx, medidas.L, medidas.A, esp)) {
    const colunas = intervaloDeCelulas(grade.xs, folha.x0, folha.x1);
    const linhas = intervaloDeCelulas(grade.zs, folha.z0, folha.z1);
    if (colunas === null || linhas === null) continue; // folha sem célula (largura zero): não vira área
    const id = `folha-${folha.id}`;
    frentes.push({ id, area: { id, c0: colunas[0], c1: colunas[1], r0: linhas[0], r1: linhas[1] }, tipo: 'nenhuma' });
  }
  cx.frentes = { linhasExtras: [], frentes };
  return null;
}

function valorDeLinhaValido(modo: LinhaFrente['modo'], valor: number): boolean {
  if (!Number.isFinite(valor)) return false;
  if (modo === 'proporcional') return valor > 0 && valor < 1;
  return valor >= 0;
}

/** Grade em mm com `linhas` como linhas extras (o registro da caixa não muda). */
function gradeComLinhas(cx: Caixaria, linhas: readonly LinhaFrente[], medidas: MedidasFrentes): GradeMm {
  const sem = { ...cx, frentes: { linhasExtras: [...linhas], frentes: [] } };
  return gradeMm(sem, medidas.L, medidas.A, medidas.esp ?? ESPESSURA_PADRAO);
}

/*
 * Remapeamento das áreas quando a grade ganha ou perde UMA linha (índices de célula, ver `frentesGrade.ts`).
 * INSERIR a linha (índice i na grade nova): a célula i-1 vira duas (i-1 e i). Área que atravessa a célula dividida
 * continua inteira e ganha +1 no fim; índices a partir de i sobem +1.
 * REMOVER a linha (índice i na grade antiga): as células i-1 e i viram uma (i-1). Índices a partir de i descem −1;
 * área que tinha células dos dois lados da linha passa a cobrir a célula única (pode sobrepor outra: recusa).
 */
function remapearIntervalo(ini: number, fim: number, i: number, inserir: boolean): [number, number] {
  if (inserir) return [ini >= i ? ini + 1 : ini, fim >= i - 1 ? fim + 1 : fim];
  return [ini >= i ? ini - 1 : ini, fim >= i ? fim - 1 : fim];
}

/** Índice da primeira posição em que as duas grades diferem: a linha inserida (em `depois`) ou a removida (em `antes`). */
function indiceDaMudanca(antes: readonly number[], depois: readonly number[]): number {
  let k = 0;
  while (k < antes.length && k < depois.length && antes[k] === depois[k]) k++;
  return k;
}

/** Áreas remapeadas de `antes` para `depois`. Eixo com o mesmo número de posições (linha fundida ou fora) fica igual. */
function remapearAreas(areas: readonly AreaFrente[], antes: GradeMm, depois: GradeMm): AreaFrente[] {
  const mudouX = antes.xs.length !== depois.xs.length;
  const mudouZ = antes.zs.length !== depois.zs.length;
  const iX = indiceDaMudanca(antes.xs, depois.xs);
  const iZ = indiceDaMudanca(antes.zs, depois.zs);
  return areas.map((a) => {
    let { c0, c1, r0, r1 } = a;
    if (mudouX) [c0, c1] = remapearIntervalo(c0, c1, iX, depois.xs.length > antes.xs.length);
    if (mudouZ) [r0, r1] = remapearIntervalo(r0, r1, iZ, depois.zs.length > antes.zs.length);
    return { ...a, c0, c1, r0, r1 };
  });
}

/** Grava as linhas e as áreas remapeadas, mantendo a ordem das frentes. */
function gravarRemapeamento(cx: Caixaria, linhas: LinhaFrente[], areas: readonly AreaFrente[]): void {
  const registro = garantirRegistro(cx);
  registro.linhasExtras = linhas;
  registro.frentes = registro.frentes.map((f, k) => ({ ...f, area: areas[k]! }));
}

/**
 * Define (ou substitui pelo mesmo id) uma linha extra da grade. `fixo_*` em mm (>= 0);
 * `proporcional` entre 0 e 1 (exclusivos). Com frentes, a linha nova é posicionada na grade ATUAL e as áreas são
 * remapeadas (ver `remapearAreas`): nenhuma frente muda de lugar sem querer. Trocar uma linha de id existente é
 * remover a antiga e adicionar a nova. Em erro, a caixa não muda.
 */
export function definirLinhaExtra(cx: Caixaria, linha: LinhaFrente, medidas: MedidasFrentes): string | null {
  if (typeof linha.id !== 'string' || linha.id.length === 0) return 'id da linha inválido';
  if (linha.eixo !== 'x' && linha.eixo !== 'z') return 'eixo da linha inválido';
  if (!MODOS_LINHA.includes(linha.modo)) return 'modo da linha inválido';
  if (!valorDeLinhaValido(linha.modo, linha.valor)) return 'valor da linha inválido';

  if ((cx.frentes?.linhasExtras ?? []).some((l) => l.id === linha.id)) {
    const erro = removerLinhaExtra(cx, linha.id, medidas);
    if (erro !== null) return erro;
  }
  const atual = cx.frentes ?? { linhasExtras: [], frentes: [] };
  const linhas = [...atual.linhasExtras, { id: linha.id, eixo: linha.eixo, modo: linha.modo, valor: linha.valor }];
  const antes = gradeComLinhas(cx, atual.linhasExtras, medidas);
  const depois = gradeComLinhas(cx, linhas, medidas);
  const areas = remapearAreas(atual.frentes.map((f) => f.area), antes, depois);
  const erro = validarAreas(areas, depois.xs.length - 1, depois.zs.length - 1);
  if (erro !== null) return erro; // inserir não deve sobrepor; a checagem é a rede de segurança
  gravarRemapeamento(cx, linhas, areas);
  return null;
}

/**
 * Remove uma linha extra e remapeia as áreas (inverso de `definirLinhaExtra`). Recusa com
 * 'remover a linha deixaria áreas sobrepostas' só quando o remapeamento sobrepõe áreas. Linha de id
 * inexistente devolve 'linha não existe'. Em erro, a caixa não muda.
 */
export function removerLinhaExtra(cx: Caixaria, id: string, medidas: MedidasFrentes): string | null {
  const registro = cx.frentes;
  if (!registro || !registro.linhasExtras.some((l) => l.id === id)) return 'linha não existe';
  const linhas = registro.linhasExtras.filter((l) => l.id !== id);
  const antes = gradeComLinhas(cx, registro.linhasExtras, medidas);
  const depois = gradeComLinhas(cx, linhas, medidas);
  const areas = remapearAreas(registro.frentes.map((f) => f.area), antes, depois);
  const erro = validarAreas(areas, depois.xs.length - 1, depois.zs.length - 1);
  if (erro === 'áreas sobrepostas') return 'remover a linha deixaria áreas sobrepostas';
  if (erro !== null) return erro;
  gravarRemapeamento(cx, linhas, areas);
  return null;
}

/*
 * Folga e geometria das FRENTES (F1). A frente cobre a área: face externa da caixa recua `folga`; divisória (faixa de
 * `esp` na grade) é coberta até o meio e recua `folga / 2`; linha extra (sem faixa) recua `folga / 2`. Entre frentes
 * vizinhas sobra só a `folga`. Tudo em fórmulas (`Afim`), com `esp` como coeficiente.
 */

/** Folga padrão (mm) entre frentes e até a face da caixa. */
export const FOLGA_FRENTES_PADRAO = 2;
/** Maior folga aceita (mm); a menor é 0. */
export const FOLGA_FRENTES_MAX = 10;
/** Largura mínima (mm) de cada folha de porta (inclui correr, por folha) e de cada gaveta. */
export const LARGURA_MINIMA_FRENTE: Readonly<Record<'porta' | 'gavetas', number>> = { porta: 150, gavetas: 150 };
/** Sobreposição (mm) entre folhas de correr vizinhas: é o trilho onde elas correm. */
export const SOBREPOSICAO_CORRER = 15;
/** Folga central (mm) entre as duas folhas do giro duplo. */
export const FOLGA_CENTRAL_GIRO = 1;

const EPS_AFIM = 1e-9;

/** Retângulo efetivo de uma frente, em fórmulas: x0/x1 em L, z0/z1 em A. */
export interface RetanguloEfetivo {
  x0: Afim;
  x1: Afim;
  z0: Afim;
  z1: Afim;
}

/** Folga do registro (mm); sem o campo, o padrão de 2 mm. */
export const folgaDoRegistro = (registro: RegistroFrentes | undefined): number => registro?.folga ?? FOLGA_FRENTES_PADRAO;

/** Folga efetiva de uma frente: a dela, senão a do registro (padrão do móvel). */
export const folgaDaFrente = (frente: FrenteModulo, registro: RegistroFrentes | undefined): number =>
  frente.folga ?? folgaDoRegistro(registro);

/** Sobreposição efetiva de uma frente: a dela, senão a do registro, senão a padrão. A porta de correr é sempre sobreposta. */
export function sobreposicaoDaFrente(frente: FrenteModulo, registro: RegistroFrentes | undefined): SobreposicaoFrente {
  if (frente.correr === true) return 'sobreposta';
  return frente.sobreposicao ?? registro?.sobreposicao ?? SOBREPOSICAO_PADRAO;
}

/** Motivo de recusa da folga (número de 0 a 10 mm) ou `null`. */
export function validarFolga(folga: number): string | null {
  return folga >= 0 && folga <= FOLGA_FRENTES_MAX ? null : 'folga inválida';
}

/** Grava a sobreposição padrão do móvel (cria o registro se preciso). Devolve o motivo do erro ou `null`. */
export function definirSobreposicaoFrentes(cx: Caixaria, sobreposicao: SobreposicaoFrente): string | null {
  if (!SOBREPOSICOES.includes(sobreposicao)) return 'sobreposição inválida';
  garantirRegistro(cx).sobreposicao = sobreposicao;
  return null;
}

/** Grava a folga do registro de frentes (cria o registro se preciso). Devolve o motivo do erro ou `null`. */
export function definirFolgaFrentes(cx: Caixaria, folga: number): string | null {
  const erro = validarFolga(folga);
  if (erro === null) garantirRegistro(cx).folga = folga;
  return erro;
}

/** Célula k da grade (entre linhas[k] e linhas[k + 1]) é a faixa de uma divisória quando mede exatamente `esp`. */
const celulasDeDivisoria = (linhas: readonly Afim[]): boolean[] =>
  linhas.slice(1).map((l, k) => {
    const d = subAfim(l, linhas[k]!);
    return Math.abs(d.kD) < EPS_AFIM && Math.abs(d.kE - 1) < EPS_AFIM && Math.abs(d.kC) < EPS_AFIM;
  });

type TipoBorda = 'externa' | 'divisoria' | 'linha';

/** Tipo de uma borda: externa na face da caixa; divisória se a célula do outro lado é faixa; senão linha. */
function tipoBorda(faixas: readonly boolean[], face: number, n: number, ini: boolean): TipoBorda {
  if (ini ? face === 0 : face === n - 2) return 'externa';
  return faixas[ini ? face - 1 : face + 1] ? 'divisoria' : 'linha';
}

/**
 * Deslocamento (fórmula) de uma borda: `ini` é x0/z0 (sentido +); `fim` é x1/z1 (sentido −).
 * - externa (face da caixa): sobreposta recua `folga` da face de fora; meia fica na metade da espessura da lateral;
 *   embutida fica dentro do vão (espessura da lateral mais `folga`).
 * - divisória (faixa de `esp` ao lado): sobreposta e meia vão até o meio da faixa e recuam `folga / 2`; embutida para na
 *   face da divisória, com `folga` de sobra.
 * - linha extra (sem espessura): recua `folga / 2` em qualquer sobreposição.
 */
function deslocamentoDaBorda(tipo: TipoBorda, ini: boolean, folga: number, sobreposicao: SobreposicaoFrente): Afim {
  const s = ini ? 1 : -1;
  if (tipo === 'linha') return afim(0, 0, (s * folga) / 2);
  if (tipo === 'externa') {
    if (sobreposicao === 'embutida') return afim(0, s, s * folga);
    if (sobreposicao === 'meia') return afim(0, s / 2, 0);
    return afim(0, 0, s * folga);
  }
  if (sobreposicao === 'embutida') return afim(0, 0, s * folga);
  return afim(0, -s / 2, (s * folga) / 2); // divisória: até o meio da faixa (esp / 2) e recua folga / 2
}

/** Retângulo efetivo (regra da folga) de uma área da grade em fórmulas; `null` se a área sai da grade. */
export function retanguloEfetivo(
  area: AreaFrente,
  grade: GradeAfim,
  folga: number,
  sobreposicao: SobreposicaoFrente = SOBREPOSICAO_PADRAO,
): RetanguloEfetivo | null {
  const r = retanguloDaArea(area, grade);
  if (r === null) return null;
  const fx = celulasDeDivisoria(grade.xs);
  const fz = celulasDeDivisoria(grade.zs);
  const nx = grade.xs.length;
  const nz = grade.zs.length;
  return {
    x0: addAfim(r.x0, deslocamentoDaBorda(tipoBorda(fx, area.c0, nx, true), true, folga, sobreposicao)),
    x1: addAfim(r.x1, deslocamentoDaBorda(tipoBorda(fx, area.c1, nx, false), false, folga, sobreposicao)),
    z0: addAfim(r.z0, deslocamentoDaBorda(tipoBorda(fz, area.r0, nz, true), true, folga, sobreposicao)),
    z1: addAfim(r.z1, deslocamentoDaBorda(tipoBorda(fz, area.r1, nz, false), false, folga, sobreposicao)),
  };
}

/**
 * Largura (fórmula) de cada folha de uma frente de porta ou gaveta, dada a luz útil `util`. Porta de correr: N folhas
 * de (U + (N − 1) × 15) / N; giro duplo: duas metades de (U − 1) / 2; porta de folha única e gaveta: U.
 */
export function larguraDasFolhas(frente: FrenteModulo, util: Afim): Afim[] {
  const folhas = frente.folhas ?? 1;
  if (frente.tipo !== 'porta') return [util];
  if (frente.correr === true) {
    return Array<Afim>(folhas).fill(scaleAfim(addAfim(util, afim(0, 0, (folhas - 1) * SOBREPOSICAO_CORRER)), 1 / folhas));
  }
  if (!(folhas >= 2)) return [util];
  const cada = scaleAfim(subAfim(util, afim(0, 0, (folhas - 1) * FOLGA_CENTRAL_GIRO)), 1 / folhas);
  return Array<Afim>(folhas).fill(cada);
}

/**
 * Recusa a medida `mm` de L, A ou P se alguma folha de porta (ou de correr) ou gaveta ficaria abaixo da largura
 * mínima. Usa os padrões dos parâmetros, com `mm` no lugar do de `id`. Devolve o motivo ('frente <id> ficaria com
 * <n> mm (mínimo <min> mm)') ou `null`. Família sem frentes: `null`. Não altera a família.
 */
export function validarMedidaFrentes(f: Familia, id: 'L' | 'A' | 'P', mm: number): string | null {
  const cx = f.caixaria;
  const registro = cx?.frentes;
  if (cx === undefined || registro === undefined || registro.frentes.length === 0) return null;
  const erroFolga = validarFolga(folgaDoRegistro(registro));
  if (erroFolga !== null) return erroFolga;
  const [L0, A0, P0, esp] = dimensoesDeFrente(f);
  const medidas = { L: L0, A: A0, P: P0 };
  medidas[id] = mm;
  const grade = gradeAfimDaCaixaria(cx, medidas.L, medidas.A, esp);
  for (const frente of registro.frentes) {
    if (frente.tipo === 'nenhuma') continue;
    const r = retanguloEfetivo(frente.area, grade, folgaDaFrente(frente, registro), sobreposicaoDaFrente(frente, registro));
    if (r === null) continue;
    const minimo = LARGURA_MINIMA_FRENTE[frente.tipo];
    for (const largura of larguraDasFolhas(frente, subAfim(r.x1, r.x0))) {
      const valor = avaliarAfim(largura, medidas.L, esp);
      if (valor < minimo) {
        const texto = String(Math.floor(valor));
        return `frente ${frente.id} ficaria com ${texto} mm (mínimo ${minimo} mm)`;
      }
    }
  }
  return null;
}
