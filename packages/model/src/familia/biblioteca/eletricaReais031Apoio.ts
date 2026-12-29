import type { Familia, Parametro, Tipo, Valor } from '../tipos.ts';
import type { Corpo, FormaCorpo, PapelCorpo, Perfil, Ponto3 } from '../tiposCorpo.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { familiaEletrica, ligacaoCalha, ligacaoEletrica } from './eletricaApoio.ts';
import { comprimento, derivado } from './novosApoio.ts';

/*
 * Apoio das famílias reais de eletrodutos, conexões e eletrocalhas (ficha elet-duto-real).
 * Medidas em mm, valores típicos de mercado (conferir), sempre editáveis nos parâmetros. As geometrias são próprias,
 * paramétricas e ficam nos arquivos novos `eletricaEletrodutosReais.ts` e `eletricaCalhasReais.ts`; os ids antigos
 * continuam intactos na biblioteca para abrir projetos antigos.
 */

export const DNS_ELE_REAL = [20, 25, 32] as const;

/** Tabelas de medidas reais usuais (mm). CONFERIR: valores típicos de mercado, editáveis. */
export const TABELA_DE_ELE_REAL: ReadonlyArray<readonly [number, number]> = [[20, 20], [25, 25], [32, 32]];
export const TABELA_E_ELE_REAL: ReadonlyArray<readonly [number, number]> = [[20, 2], [25, 2.2], [32, 2.5]];
export const TABELA_DI_CORR_AMARELO: ReadonlyArray<readonly [number, number]> = [[20, 15], [25, 19.5], [32, 25.7]];
export const TABELA_E_CORR_AMARELO: ReadonlyArray<readonly [number, number]> = [[20, 2.5], [25, 2.8], [32, 3.2]];
export const TABELA_DI_CORR_LARANJA: ReadonlyArray<readonly [number, number]> = [[20, 14.6], [25, 18.6], [32, 25.4]];
export const TABELA_E_CORR_LARANJA: ReadonlyArray<readonly [number, number]> = [[20, 2.7], [25, 3.2], [32, 3.3]];

export const MAT_PVC_CINZA = 'mat_pvc_cinza';
export const MAT_PVC_PRETO = 'mat_pvc_preto';
export const MAT_PVC_AMARELO = 'mat_pvc_amarelo';
export const MAT_PVC_LARANJA = 'mat_pvc_laranja';
export const MAT_ACO_GALV = 'mat_aco_galvanizado';

const P = (n: number): string => String(Math.round(n * 1000) / 1000);

/** Fórmula `busca(DN, ...)` de uma tabela por bitola. */
export function buscaTabela(id = 'DN', tabela: ReadonlyArray<readonly [number, number]>): string {
  const partes: string[] = [id];
  for (const [dn, v] of tabela) partes.push(P(dn), P(v));
  return `busca(${partes.join(', ')})`;
}

export function paramDn(dns: readonly number[] = DNS_ELE_REAL, padrao = 20): Parametro {
  return { id: 'DN', nome: 'Diâmetro nominal (DN)', tipo: 'enum', escopo: 'tipo', padrao, grupo: 'Bitola', opcoes: dns.map((dn) => ({ valor: dn, rotulo: `DN ${dn}` })) };
}

export function paramDn2(padrao = 20): Parametro {
  return { id: 'DN2', nome: 'Diâmetro nominal menor (DN2)', tipo: 'enum', escopo: 'tipo', padrao, grupo: 'Bitola', opcoes: DNS_ELE_REAL.map((dn) => ({ valor: dn, rotulo: `DN ${dn}` })) };
}

export function paramDe(tabela = TABELA_DE_ELE_REAL): Parametro {
  return derivado('De', 'Diâmetro externo', buscaTabela('DN', tabela));
}

export function paramE(tabela = TABELA_E_ELE_REAL): Parametro {
  return derivado('e', 'Espessura da parede', buscaTabela('DN', tabela));
}

/** Dimensão derivada de tipo (L, A, P): não editável por fora, recalcula com o DN/tipo. */
export function dimDerivada(id: string, nome: string, formula: string): Parametro {
  return { id, nome, tipo: 'numero', escopo: 'tipo', padrao: 0, formula, min: 0, grupo: 'Dimensões' };
}

/** Dimensão livre de instância (L, A, P), usada nas peças de comprimento livre. */
export function dimLivre(id: string, nome: string, padrao: number, min = 1, max = 6000): Parametro {
  return comprimento(id, nome, padrao, min, max, 1);
}

/** L, A ou P obrigatórios do contrato (comprimento de instância, sem fórmula). */
export function dimInstancia(id: string, nome: string, padrao: number): Parametro {
  return comprimento(id, nome, padrao, 1, 12000, 1);
}

/** Parâmetro numérico editável de tipo/instância. */
export function numeroParam(
  id: string,
  nome: string,
  padrao: number,
  min: number,
  max: number,
  passo: number,
  escopo: 'tipo' | 'instancia' = 'instancia',
  grupo = 'Geometria',
): Parametro {
  return { id, nome, tipo: 'numero', escopo, padrao, min, max, passo, grupo };
}

export function inteiroParam(id: string, nome: string, padrao: number, min: number, max: number, escopo: 'tipo' | 'instancia' = 'tipo'): Parametro {
  return { id, nome, tipo: 'inteiro', escopo, padrao, min, max, passo: 1, grupo: 'Geometria' };
}

/** Tipos com os valores nominais de caixa por DN (L/A/P repetidos no tipo mesmo quando derivados, para consulta e catálogo). */
export function tiposDnValores(
  dns: readonly number[] = DNS_ELE_REAL,
  calc: (dn: number) => { L: number; A: number; P: number; [k: string]: number },
  extra: (dn: number) => Record<string, Valor> = () => ({}),
): Tipo[] {
  return dns.map((dn) => ({ id: `dn${dn}`, nome: `DN ${dn}`, valores: { DN: dn, ...calc(dn), ...extra(dn) } }));
}

export function corpo(
  id: string,
  nome: string,
  papel: PapelCorpo,
  forma: FormaCorpo,
  origem: Ponto3,
  material: string,
  rotacao?: Ponto3,
  extra: Partial<Corpo> = {},
): Corpo {
  return {
    id,
    nome,
    papel,
    forma,
    quadro: { origem, ...(rotacao === undefined ? {} : { rotacao }) },
    material,
    ...extra,
  };
}

export function anel(de = 'De', di = 'De - 2 * e', segmentos = '16'): Perfil {
  return { tipo: 'anel', diametroExterno: de, diametroInterno: di, segmentos };
}

export function retangulo(largura: string, altura: string): Perfil {
  return { tipo: 'retangulo', largura, altura };
}

export function lig(
  id: string,
  nome: string,
  posicao: Ponto3,
  direcao: Ponto3,
  diametro = 'De',
  extra: Partial<Ligacao> = {},
): Ligacao {
  return ligacaoEletrica(id, nome, 'eletroduto', posicao, direcao, { diametro, ...extra });
}

export function ligEletrocalha(id: string, nome: string, posicao: Ponto3, direcao: Ponto3, extra: Partial<Ligacao> = {}): Ligacao {
  return ligacaoCalha(id, nome, posicao, direcao, extra);
}

/** Símbolo 2D de planta (contorno retangular ou círculo) com o mesmo envelope do corpo. */
export function simboloPlanta(nome: string, primitivos: Primitivo2D[]): Simbolo2D {
  return { id: 'planta', nome, vistas: ['planta'], plano: 'xy', primitivos };
}

export function simboloCaixa(x0: string, y0: string, x1: string, y1: string, extra: Primitivo2D[] = []): Simbolo2D {
  return simboloPlanta('Símbolo de planta', [
    { tipo: 'polilinha', pontos: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], fechada: true },
    ...extra,
  ]);
}

export function simboloRedondo(nome: string, raio = 'De / 2', extra: Primitivo2D[] = []): Simbolo2D {
  return simboloPlanta(nome, [
    { tipo: 'circulo', centro: ['0', '0'], raio },
    ...extra,
  ]);
}

/**
 * Símbolo em planta de curva de eletrocalha/leito: faixa em arco de raio Rc e largura P, no MESMO plano da peça
 * instalada. O corpo local vive no plano XZ (largura em X, altura em Y; as curvas saem de A em (0,0,0) para +X/+Y depois
 * de `posicionarConexao`); o renderer de planta usa o giro da instância, então o símbolo projeta (z, x) nos eixos (u, v):
 * centro do arco em (0, Rc), do ângulo −90° até −90° + graus.
 */
export function simboloCalhaCurva(graus: 45 | 90): Simbolo2D {
  const cosG = graus === 90 ? '0' : 'cos(45)';
  const sinG = graus === 90 ? '1' : 'sin(45)';
  const externo = 'Rc + P / 2';
  const interno = 'max(0, Rc - P / 2)';
  const fim = graus === 90 ? '0' : '-45';
  return simboloPlanta(`Planta da curva ${graus}° de eletrocalha`, [
    { tipo: 'arco', centro: ['0', 'Rc'], raio: externo, deGraus: '-90', ateGraus: fim },
    { tipo: 'arco', centro: ['0', 'Rc'], raio: interno, deGraus: '-90', ateGraus: fim },
    { tipo: 'linha', de: ['0', `Rc - (${externo})`], ate: ['0', `Rc - (${interno})`] },
    { tipo: 'linha', de: [`(${externo}) * ${sinG}`, `Rc - (${externo}) * ${cosG}`], ate: [`(${interno}) * ${sinG}`, `Rc - (${interno}) * ${cosG}`] },
  ]);
}

/** Símbolo em planta de tê de eletrocalha/leito: principal ao longo do eixo X do símbolo (±Ce, que é Z local) e ramal em +Y (X local), largura P. */
export function simboloCalhaTe(): Simbolo2D {
  const pts: [string, string][] = [
    ['0 - Ce', '0 - P / 2'], ['Ce', '0 - P / 2'], ['Ce', 'P / 2'],
    ['P / 2', 'P / 2'], ['P / 2', 'Ce'], ['0 - P / 2', 'Ce'],
    ['0 - P / 2', 'P / 2'], ['0 - Ce', 'P / 2'],
  ];
  return simboloPlanta('Planta do tê de eletrocalha', [{ tipo: 'polilinha', pontos: pts, fechada: true }]);
}

/** Símbolo em planta do cruzamento de eletrocalha: duas travessas de largura P até ±Ce nos dois eixos do plano local. */
export function simboloCalhaCruz(): Simbolo2D {
  const pts: [string, string][] = [
    ['0 - P / 2', '0 - Ce'], ['P / 2', '0 - Ce'], ['P / 2', '0 - P / 2'], ['Ce', '0 - P / 2'],
    ['Ce', 'P / 2'], ['P / 2', 'P / 2'], ['P / 2', 'Ce'], ['0 - P / 2', 'Ce'],
    ['0 - P / 2', 'P / 2'], ['0 - Ce', 'P / 2'], ['0 - Ce', '0 - P / 2'], ['0 - P / 2', '0 - P / 2'],
  ];
  return simboloPlanta('Planta do cruzamento de eletrocalha', [{ tipo: 'polilinha', pontos: pts, fechada: true }]);
}

/** Símbolo em planta do tê de eletroduto: corrida em X do símbolo (±Lc/2, que é Z local) e ramal em +Y (X local), largura De. */
export function simboloTeEletroduto(): Simbolo2D {
  const lc2 = 'Lc / 2';
  const pts: [string, string][] = [
    [`0 - ${lc2}`, '0 - De / 2'], [`${lc2}`, '0 - De / 2'], [`${lc2}`, 'De / 2'],
    ['De / 2', 'De / 2'], ['De / 2', 'Ramal'], ['0 - De / 2', 'Ramal'],
    ['0 - De / 2', 'De / 2'], [`0 - ${lc2}`, 'De / 2'],
  ];
  return simboloPlanta('Planta do tê de eletroduto', [{ tipo: 'polilinha', pontos: pts, fechada: true }]);
}

export interface DadosReais {
  id: string;
  nome: string;
  descricao: string;
  parametros: Parametro[];
  corpos: Corpo[];
  ligacoes: Ligacao[];
  ifc: NonNullable<Familia['ifc']>;
  tipos: Tipo[];
  tipoPadrao: string;
  simbolos?: Simbolo2D[];
  hospedagem?: 'nivel' | 'parede';
  montagemTeto?: Familia['montagemTeto'];
}

/** Família elétrica real (categoria eletroduto, disciplina elétrica). */
export function familiaReal(d: DadosReais): Familia {
  const base = familiaEletrica({
    id: d.id,
    nome: d.nome,
    categoria: 'eletroduto',
    descricao: `${d.descricao} Geometria paramétrica própria; valores típicos de mercado (conferir).`,
    hospedagem: d.hospedagem,
    parametros: d.parametros,
    corpos: d.corpos,
    ligacoes: d.ligacoes,
    ifc: d.ifc,
    tipos: d.tipos,
    tipoPadrao: d.tipoPadrao,
    simbolos: d.simbolos,
  });
  return {
    ...base,
    ...(d.montagemTeto ? { montagemTeto: d.montagemTeto } : {}),
  };
}

/** Ondas por módulo do corrugado e passo entre cristas (múltiplo do De: mais ondas num tubo fino, poucas triângulos por metro). */
const ONDAS_POR_MODULO = 16;
const PASSO_CORRUGADO = 'max(De * 1.2, 26)';

/**
 * Parâmetros derivados do corrugado (calculados uma vez por trecho, não um por ponto do perfil): `nMod` módulos de 16 ondas
 * cobrem L com passo ~1,2·De (no mínimo `minOndas` ondas no trecho), `lMod` é o comprimento de cada módulo, `zOnda` a meia onda,
 * e `rc`/`ri`/`rv` os raios de crista, da parede interna e de vale (crista − `amp`, nunca abaixo da parede interna). `de`, `di` e `amp` são expressões.
 */
export function parametrosCorrugados(de: string, di: string, amp: string, minOndas = '0'): Parametro[] {
  return [
    derivado('nMod', 'Módulos de ondas', `max(1, round(max(L / (${PASSO_CORRUGADO}), ${minOndas}) / ${ONDAS_POR_MODULO}))`),
    derivado('lMod', 'Comprimento do módulo de ondas', 'L / nMod'),
    derivado('zOnda', 'Meia onda', `lMod / ${2 * ONDAS_POR_MODULO}`),
    derivado('rc', 'Raio das cristas', `${de} / 2`),
    derivado('ri', 'Raio da parede interna', `${di} / 2`),
    derivado('rv', 'Raio dos vales', `max(ri + 0.2, ${de} / 2 - ${amp})`),
  ];
}

/**
 * Corpos do tubo corrugado: parede externa em onda triangular (crista `rc`, vale `rv`) e parede interna lisa (`ri`), em UM
 * módulo de 16 ondas repetido ao longo de L (`nMod`, `lMod`, `zOnda`, `rc`, `rv` e `ri` vêm de `parametrosCorrugados`). 8 segmentos
 * na volta: a normal é suave e a silhueta de um tubo de 20–32 mm não revela o octógono. Cada módulo termina em crista, então a
 * onda continua sem emenda no módulo seguinte.
 */
export function corposCorrugados(material: string): Corpo[] {
  const n = 2 * ONDAS_POR_MODULO;
  const z = (k: number): string => (k === 0 ? '0' : `${k} * zOnda`);
  const pontos: Array<[string, string]> = [];
  for (let k = 0; k <= n; k++) pontos.push([k % 2 === 1 ? 'rv' : 'rc', z(k)]);
  pontos.push(['ri', z(n)], ['ri', z(0)]);
  return [
    corpo(
      'tubo',
      'Corrugado ondulado',
      'tubo',
      { tipo: 'revolucao', perfil: { tipo: 'poligono', pontos }, angulo: '360', segmentos: '8' },
      ['0', '0', '(i - 1) * lMod'],
      material,
      undefined,
      { repetir: 'nMod' },
    ),
  ];
}

export { derivado } from './novosApoio.ts';
