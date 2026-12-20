import type { Familia, Parametro, Tipo, Valor } from '../tipos.ts';
import type { Corpo, Perfil, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { corpoEletrico, deEletrico, ligacaoEletrica, parametroDnEletrico, parametroPotencia, parametroTensao } from './eletricaApoio.ts';
import { diametroEntradaEletroduto, entradasDeEletroduto, type LadoEntrada } from './eletricaEntradas.ts';
import { simboloLuminariaTetoEsquematico } from './mepSimbolosEletrica.ts';
import { booleano, comprimento, derivado, enumerado, nova } from './novosApoio.ts';

/*
 * Apoio das luminárias (ficha F6, ADR 0061) e da frente de luminárias e lâmpadas reais: construtor próprio (a categoria
 * `luminaria` não cabe em `familiaEletrica` da F5), parâmetros de fotometria, símbolos de teto e os corpos paramétricos
 * das lâmpadas do catálogo (A60, GU10/MR16 e tubular T8). Medidas em mm; valores típicos de mercado (conferir).
 * A luminária é desenhada com a origem no canto (X largura, Y profundidade, Z altura), a face de fixação em z = `hInst`
 * (teto) ou y = 0 (parede). O difusor é um corpo com papel `visor`.
 */

/** Material do corpo das luminárias e da caixa de passagem: PVC branco fosco do catálogo único. */
export const MATERIAL_CORPO = 'comp_pvc_branco_fosco';
/** Material de aros e refletores: alumínio escovado do catálogo único. */
export const MATERIAL_LUMINARIA = 'comp_aluminio';
/** Difusor branco leitoso emissivo/aceso do catálogo único (nunca vidro escuro). */
export const MATERIAL_DIFUSOR = 'comp_difusor_branco';
/** Vidro leitoso branco das lâmpadas A60 e T8. */
export const MATERIAL_LAMPADA = 'comp_leitoso_branco';
/** Material da rosca/base e dos pinos das lâmpadas: prateado. */
export const MATERIAL_LAMPADA_METAL = 'comp_cromado';
/** Material dos fixadores e molas. */
export const MATERIAL_FIXADOR = 'comp_aco';
/** Material do soquete, do driver, das glândulas e dos bocais: branco fosco (sem peças pretas). */
export const MATERIAL_DRIVER = 'comp_pvc_branco_fosco';
/** Espessura padrão do difusor (mm). CONFERIR. */
export const ESPESSURA_DIFUSOR = 3;

/** Medidas típicas de referência das lâmpadas (mm). CONFERIR: valores de mercado, não de fabricante. */
export const LAMPADA_A60 = {
  diametroBulbo: 60,
  comprimentoTotal: 108,
  diametroBase: 27,
  comprimentoBase: 28,
  diametroPescoco: 26,
  comprimentoPescoco: 12,
} as const;

export const LAMPADA_GU10 = {
  diametro: 50,
  comprimentoRefletor: 45,
  diametroPino: 5,
  comprimentoPino: 8,
  espacamentoPinos: 20,
  comprimentoBase: 4,
  espessuraLente: 2,
} as const;

export const LAMPADA_T8 = {
  diametroTubo: 26,
  diametroBocal: 30,
  comprimentoBocal: 18,
} as const;

/** Catálogo de lâmpadas escolhível no tipo da luminária. */
export type CatalogoLampada = 'a60' | 'gu10' | 't8';

export const OPCOES_LAMPADA: ReadonlyArray<readonly [CatalogoLampada, string]> = [
  ['a60', 'A60 (bulbo Ø 60, base E27)'],
  ['gu10', 'GU10/MR16 (refletor, pinos)'],
  ['t8', 'Tubular T8 (bocais)'],
];

/** Parâmetro de fluxo luminoso (lm) do tipo. CONFERIR: valor de catálogo. */
export function parametroFluxo(padrao: number): Parametro {
  return { id: 'fluxoLuminoso', nome: 'Fluxo luminoso (lm)', tipo: 'numero', escopo: 'tipo', padrao, min: 0, max: 20000, passo: 10, grupo: 'Fotometria' };
}

/** Parâmetro de temperatura de cor (K) do tipo. CONFERIR. */
export function parametroTemperatura(padrao: number): Parametro {
  return { id: 'temperaturaCor', nome: 'Temperatura de cor (K)', tipo: 'numero', escopo: 'tipo', padrao, min: 2700, max: 6500, passo: 100, grupo: 'Fotometria' };
}

/** Altura de instalação (mm) da face de fixação: teto (base da luminária) ou parede (fundo da luminária). */
export function parametroHInst(padrao: number, max = 3000): Parametro {
  return comprimento('hInst', 'Altura de instalação', padrao, 0, max, 10);
}

/** Espessura do difusor `E` (mm), comprimento de instância. */
export function parametroEspessura(): Parametro {
  return comprimento('E', 'Espessura do difusor', ESPESSURA_DIFUSOR, 1, 50, 1);
}

/** Parâmetros fotométricos e elétricos do tipo, na ordem de apresentação. */
export function parametrosFotometria(potencia: number, fluxo: number, temperatura: number): Parametro[] {
  return [parametroPotencia(potencia), parametroFluxo(fluxo), parametroTemperatura(temperatura)];
}

/** Parâmetros comuns: DN (bitola do eletroduto de alimentação), diâmetro externo derivado e tensão. */
export function parametrosComuns(): Parametro[] {
  return [parametroDnEletrico([20, 25], 20), deEletrico(), parametroTensao()];
}

/** Parâmetro do catálogo de lâmpadas do tipo (`lampada`): escolhe os sub-corpos da lâmpada no soquete. */
export function parametroLampada(padrao: CatalogoLampada = 'a60'): Parametro {
  return { ...enumerado('lampada', 'Lâmpada (catálogo)', padrao, OPCOES_LAMPADA, 'tipo'), grupo: 'Lâmpada' };
}

/** Recorte de embutir (mm) dos painéis e spots: medida editável de instância. */
export function parametroRecorte(padrao: number): Parametro {
  return comprimento('recorte', 'Recorte de embutir', padrao, 20, 3000, 1);
}

/** Recorte do embutir na profundidade (mm), derivado de L, P e `recorte` (mantém a mesma margem por lado). */
export function parametroRecorteP(): Parametro {
  return derivado('recorteP', 'Recorte de embutir (profundidade)', 'max(50, P - (L - recorte))');
}

/** Driver externo opcional (padrão falso): liga os corpos e as ligações do driver, do cabo e do conector. */
export function parametroDriverExterno(): Parametro {
  return booleano('driverExterno', 'Driver externo', false);
}

/**
 * Ponto de força e eletroduto, com as propriedades elétricas do ponto (potência e tensão). O eletroduto tem o diâmetro do eletroduto
 * do catálogo do DN (catálogo, ficha C8a); `lados` acrescenta entradas de eletroduto laterais na altura `hInst + A / 2` (planta: o eletroduto
 * chega de lado, não só pelo fundo).
 */
export function ligacoesLuminaria(
  forca: { posicao: Ponto3; direcao: Ponto3 },
  eletroduto: { posicao: Ponto3; direcao: Ponto3 },
  lados: readonly LadoEntrada[] = [],
  yCentro = 'P / 2',
): Ligacao[] {
  return [
    ligacaoEletrica('forca', 'Ponto de força', 'eletrica_forca', forca.posicao, forca.direcao, { propriedades: { potencia: 'potencia', tensao: 'tensao' } }),
    ligacaoEletrica('eletroduto', 'Eletroduto de alimentação', 'eletroduto', eletroduto.posicao, eletroduto.direcao, { diametro: diametroEntradaEletroduto() }),
    ...entradasDeEletroduto(lados, 'hInst + A / 2', 'hInst', 'hInst + A', yCentro),
  ];
}

/**
 * Diâmetro (mm, expressão) do soquete da luminária conforme o catálogo `lampada` do tipo: combina com a base da lâmpada avulsa
 * (E27/A60 = 27, GU10 = 28, G13/T8 = 30). Valores típicos de mercado (conferir).
 */
export function diametroSoqueteLampada(): string {
  return 'lampada == "a60" ? 27 : (lampada == "gu10" ? 28 : 30)';
}

/**
 * Ligação de soquete da luminária (entrada para a lâmpada avulsa): mesmo id `soquete` da lâmpada, seção redonda, fluxo de
 * entrada e sistema `Soquete`. A direção aponta para fora do corpo, no sentido em que o corpo da lâmpada se estende.
 */
export function ligacaoSoquete(posicao: Ponto3, direcao: Ponto3, diametro = diametroSoqueteLampada()): Ligacao {
  return ligacaoEletrica('soquete', 'Soquete', 'eletrica_forca', posicao, direcao, {
    sistema: 'Soquete',
    diametro,
    fluxo: 'entrada',
  });
}

/** Ligações do painel com driver externo opcional: entradas do corpo (topo, laterais, fundo) e do driver (cabo e eletroduto). */
export function ligacoesPainel(): Ligacao[] {
  const base = ligacoesLuminaria(
    { posicao: ['L / 2', 'P / 2', 'hInst + A'], direcao: ['0', '0', '1'] },
    { posicao: ['L / 2', 'P', 'hInst + A / 2'], direcao: ['0', '1', '0'] },
    ['esq', 'dir', 'frente'],
  );
  return [
    ...base,
    ligacaoEletrica('eletroduto_driver', 'Eletroduto do driver: fundo', 'eletroduto', ['L / 2', 'P / 2 + 20', 'hInst + A + 15'], ['0', '1', '0'], { diametro: diametroEntradaEletroduto(), quando: 'driverExterno' }),
    ligacaoEletrica('forca_driver', 'Cabo do driver: lateral', 'eletrica_forca', ['L / 2 + 40', 'P / 2', 'hInst + A + 15'], ['1', '0', '0'], { propriedades: { potencia: 'potencia', tensao: 'tensao' }, quando: 'driverExterno' }),
  ];
}

/** Corpo da luminária em PVC branco fosco (papel `corpo`). */
export function corpoLuminaria(id: string, nome: string, forma: Corpo['forma'], quadro: Corpo['quadro'], extra: Partial<Corpo> = {}): Corpo {
  return { ...corpoEletrico(id, nome, 'corpo', forma, quadro), material: MATERIAL_CORPO, ...extra };
}

/** Difusor (papel `visor`) com o material do difusor. */
export function corpoDifusor(id: string, nome: string, forma: Corpo['forma'], quadro: Corpo['quadro'], extra: Partial<Corpo> = {}): Corpo {
  return { ...corpoEletrico(id, nome, 'visor', forma, quadro), material: MATERIAL_DIFUSOR, ...extra };
}

/** Corpo auxiliar da luminária com papel e material escolhidos (base, aro, refletor, soquete, driver, molas...). */
export function corpoAux(id: string, nome: string, papel: Corpo['papel'], forma: Corpo['forma'], quadro: Corpo['quadro'], material: string, extra: Partial<Corpo> = {}): Corpo {
  return { ...corpoEletrico(id, nome, papel, forma, quadro), material, ...extra };
}

/** Círculo de perfil de diâmetro `d` (mm). */
export function circuloPerfil(d: string, segmentos?: string): Perfil {
  return { tipo: 'circulo', diametro: d, ...(segmentos === undefined ? {} : { segmentos }) };
}

/** Anel circular de perfil externo `de` e interno `di` (mm). */
export function anelPerfil(de: string, di: string, segmentos?: string): Perfil {
  return { tipo: 'anel', diametroExterno: de, diametroInterno: di, ...(segmentos === undefined ? {} : { segmentos }) };
}

/** Retângulo centrado de perfil `largura × altura` (mm). */
export function retanguloPerfil(largura: string, altura: string, raioCanto?: string): Perfil {
  return { tipo: 'retangulo', largura, altura, ...(raioCanto === undefined ? {} : { raioCanto }) };
}

/** Arame/quadro: soma um literal a uma expressão de origem. */
function somaExpr(expr: string, valor: number): string {
  return valor === 0 ? expr : `(${expr}) + ${valor}`;
}

/** Quadro de uma das lâmpadas do catálogo; `quando` opcional soma uma condição (ex.: cabeças extras do spot de trilho). */
export interface QuadroLampada {
  origem: Ponto3;
  rotacao?: Ponto3;
  quando?: string;
}

/** Condição final de um sub-corpo de lâmpada: a escolha do catálogo e, quando houver, a condição do chamador. */
function condicaoLampada(catalogo: string, extra?: string): string {
  const base = `lampada == "${catalogo}"`;
  return extra === undefined ? base : `(${extra}) && ${base}`;
}

export interface OpcoesLampadas {
  a60?: QuadroLampada;
  gu10?: QuadroLampada;
  t8?: QuadroLampada;
}

/** Perfil do bulbo + pescoço da lâmpada A60 (revolução em torno do eixo local Z, base em v = 0). */
function perfilBulboA60(): Perfil {
  const { diametroBulbo, diametroPescoco, diametroBase, comprimentoBase, comprimentoTotal } = LAMPADA_A60;
  const R = diametroBulbo / 2;
  const rp = diametroPescoco / 2;
  const rb = diametroBase / 2;
  const v0 = comprimentoBase;
  const pontos: Ponto2[] = [
    ['0', String(v0)],
    [String(Math.max(rb - 1, rp)), String(v0)],
    [String(rp), String(v0 + 4)],
    [String(rp), String(v0 + LAMPADA_A60.comprimentoPescoco)],
    [String(rp + 5), String(v0 + LAMPADA_A60.comprimentoPescoco + 5)],
    [String(R - 5), '51'],
    [String(R - 1), '60'],
    [String(R), '70'],
    [String(R), '88'],
    [String(R - 2), '97'],
    [String(R - 7), '104'],
    [String(rp), String(comprimentoTotal)],
    ['0', String(comprimentoTotal)],
  ];
  return { tipo: 'poligono', pontos };
}

/** Perfil roscado da base E27 (revolução em torno do eixo local Z, de v = 0 a v = comprimentoBase). */
function perfilBaseA60(): Perfil {
  const { diametroBase, comprimentoBase } = LAMPADA_A60;
  const r = diametroBase / 2;
  const re = r - 2;
  const passo = comprimentoBase / 4;
  const pontos: Ponto2[] = [['0', '0'], [String(r), '0']];
  for (let k = 0; k < 4; k++) {
    const v1 = passo * k + passo * 0.25;
    const v2 = passo * k + passo * 0.75;
    pontos.push([String(k % 2 === 0 ? r : re), v1.toFixed(2)]); // units-ok: expressão geométrica paramétrica
    pontos.push([String(k % 2 === 0 ? re : r), v2.toFixed(2)]); // units-ok: expressão geométrica paramétrica
  }
  pontos.push([String(r), String(comprimentoBase)], ['0', String(comprimentoBase)]);
  return { tipo: 'poligono', pontos };
}

/**
 * Sub-corpos das lâmpadas do catálogo, escolhidos pelo parâmetro `lampada` do tipo da luminária:
 * A60 (bulbo Ø 60, pescoço e base E27 Ø 27 roscada), GU10/MR16 (refletor Ø 50 e dois pinos) e tubular T8
 * (tubo Ø 26 com dois bocais no comprimento `L`). Poucos corpos por lâmpada, segmentos baixos (16) para não pesar o
 * desenho; todos condicionados por `quando: 'lampada == ...'`.
 */
export function corposLampadas(prefixo: string, opts: OpcoesLampadas): Corpo[] {
  const out: Corpo[] = [];
  if (opts.a60) {
    const { origem, rotacao, quando } = opts.a60;
    const quadro = { origem, ...(rotacao ? { rotacao } : {}) };
    const q = condicaoLampada('a60', quando);
    out.push(
      corpoAux(`${prefixo}_a60Bulbo`, 'Bulbo e pescoço da lâmpada A60', 'visor', { tipo: 'revolucao', perfil: perfilBulboA60(), angulo: '360', segmentos: '16' }, quadro, MATERIAL_LAMPADA, { quando: q, detalhe3d: ['medio', 'fino'] }),
      corpoAux(`${prefixo}_a60Base`, 'Base E27 roscada da lâmpada A60', 'generico', { tipo: 'revolucao', perfil: perfilBaseA60(), angulo: '360', segmentos: '16' }, quadro, MATERIAL_LAMPADA_METAL, { quando: q, detalhe3d: ['medio', 'fino'] }),
    );
  }
  if (opts.gu10) {
    const { origem, rotacao, quando } = opts.gu10;
    const { diametro, comprimentoRefletor, diametroPino, comprimentoPino, espacamentoPinos, comprimentoBase, espessuraLente } = LAMPADA_GU10;
    const quadro = { origem, ...(rotacao ? { rotacao } : {}) };
    const [ox, oy, oz] = origem;
    const q = condicaoLampada('gu10', quando);
    // A origem é a face de encaixe (fundo do refletor). O refletor (base -> lente) cresce em +Z local; a base e os
    // dois pinos ficam na FACE de encaixe, atrás dela, no eixo do soquete (nunca na lateral).
    const baseFundo = somaExpr(oz, comprimentoBase);
    const pinoFundo = somaExpr(baseFundo, comprimentoPino);
    const lenteZ = `(${oz}) - ${comprimentoRefletor - espessuraLente}`;
    out.push(
      corpoAux(`${prefixo}_gu10Refletor`, 'Refletor facetado da lâmpada GU10/MR16', 'visor', { tipo: 'transicao', perfilA: circuloPerfil(String(diametro - 12), '12'), perfilB: circuloPerfil(String(diametro), '12'), comprimento: String(comprimentoRefletor) }, quadro, MATERIAL_LUMINARIA, { quando: q, detalhe3d: ['medio', 'fino'] }),
      corpoAux(`${prefixo}_gu10Lente`, 'Lente da lâmpada GU10/MR16', 'visor', { tipo: 'extrusao', perfil: circuloPerfil(String(diametro - 4), '16'), comprimento: String(espessuraLente) }, { ...quadro, origem: [ox, oy, lenteZ] }, MATERIAL_DIFUSOR, { quando: q, detalhe3d: ['medio', 'fino'] }),
      corpoAux(`${prefixo}_gu10Base`, 'Base da lâmpada GU10/MR16', 'generico', { tipo: 'extrusao', perfil: circuloPerfil(String(diametro * 0.56), '12'), comprimento: String(comprimentoBase) }, { ...quadro, origem: [ox, oy, baseFundo] }, MATERIAL_CORPO, { quando: q, detalhe3d: ['medio', 'fino'] }),
      corpoAux(`${prefixo}_gu10Pino1`, 'Pino esquerdo da lâmpada GU10/MR16', 'generico', { tipo: 'extrusao', perfil: circuloPerfil(String(diametroPino), '12'), comprimento: String(comprimentoPino) }, { ...quadro, origem: [`(${ox}) - ${espacamentoPinos / 2}`, oy, pinoFundo] }, MATERIAL_LAMPADA_METAL, { quando: q, detalhe3d: ['medio', 'fino'] }),
      corpoAux(`${prefixo}_gu10Pino2`, 'Pino direito da lâmpada GU10/MR16', 'generico', { tipo: 'extrusao', perfil: circuloPerfil(String(diametroPino), '12'), comprimento: String(comprimentoPino) }, { ...quadro, origem: [`(${ox}) + ${espacamentoPinos / 2}`, oy, pinoFundo] }, MATERIAL_LAMPADA_METAL, { quando: q, detalhe3d: ['medio', 'fino'] }),
    );
  }
  if (opts.t8) {
    const { origem, rotacao, quando } = opts.t8;
    const { diametroTubo, diametroBocal, comprimentoBocal } = LAMPADA_T8;
    const [ox, oy, oz] = origem;
    const rot: Ponto3 = rotacao ?? ['0', '90', '0'];
    const q = condicaoLampada('t8', quando);
    const comprimentoTotal = 'L';
    const comprimentoTuboExpr = `max(20, (${comprimentoTotal}) - ${2 * comprimentoBocal})`;
    const xDir = `(${ox}) + ${comprimentoTuboExpr} + ${comprimentoBocal}`;
    const xFim = `(${ox}) + (${comprimentoTotal})`;
    const desloc = (expr: string, delta: number): string => (delta >= 0 ? `(${expr}) + ${delta}` : `(${expr}) - ${-delta}`);
    const pinoPerfil = (): Perfil => circuloPerfil('3', '10');
    const pinoComprimento = '4';
    out.push(
      corpoAux(`${prefixo}_t8Tubo`, 'Tubo da lâmpada T8', 'visor', { tipo: 'extrusao', perfil: circuloPerfil(String(diametroTubo), '16'), comprimento: comprimentoTuboExpr }, { origem: [somaExpr(ox, comprimentoBocal), oy, oz], rotacao: rot }, MATERIAL_LAMPADA, { quando: q, detalhe3d: ['medio', 'fino'] }),
      corpoAux(`${prefixo}_t8BocalEsq`, 'Bocal esquerdo da lâmpada T8', 'generico', { tipo: 'extrusao', perfil: circuloPerfil(String(diametroBocal), '16'), comprimento: String(comprimentoBocal) }, { origem: [ox, oy, oz], rotacao: rot }, MATERIAL_DRIVER, { quando: q, detalhe3d: ['medio', 'fino'] }),
      corpoAux(`${prefixo}_t8BocalDir`, 'Bocal direito da lâmpada T8', 'generico', { tipo: 'extrusao', perfil: circuloPerfil(String(diametroBocal), '16'), comprimento: String(comprimentoBocal) }, { origem: [xDir, oy, oz], rotacao: rot }, MATERIAL_DRIVER, { quando: q, detalhe3d: ['medio', 'fino'] }),
      corpoAux(`${prefixo}_t8PinoE1`, 'Pino esquerdo 1 da lâmpada T8', 'generico', { tipo: 'extrusao', perfil: pinoPerfil(), comprimento: pinoComprimento }, { origem: [ox, desloc(oy, 4.5), oz], rotacao: ['0', '-90', '0'] }, MATERIAL_LAMPADA_METAL, { quando: q, detalhe3d: ['medio', 'fino'] }),
      corpoAux(`${prefixo}_t8PinoE2`, 'Pino esquerdo 2 da lâmpada T8', 'generico', { tipo: 'extrusao', perfil: pinoPerfil(), comprimento: pinoComprimento }, { origem: [ox, desloc(oy, -4.5), oz], rotacao: ['0', '-90', '0'] }, MATERIAL_LAMPADA_METAL, { quando: q, detalhe3d: ['medio', 'fino'] }),
      corpoAux(`${prefixo}_t8PinoD1`, 'Pino direito 1 da lâmpada T8', 'generico', { tipo: 'extrusao', perfil: pinoPerfil(), comprimento: pinoComprimento }, { origem: [xFim, desloc(oy, 4.5), oz], rotacao: rot }, MATERIAL_LAMPADA_METAL, { quando: q, detalhe3d: ['medio', 'fino'] }),
      corpoAux(`${prefixo}_t8PinoD2`, 'Pino direito 2 da lâmpada T8', 'generico', { tipo: 'extrusao', perfil: pinoPerfil(), comprimento: pinoComprimento }, { origem: [xFim, desloc(oy, -4.5), oz], rotacao: rot }, MATERIAL_LAMPADA_METAL, { quando: q, detalhe3d: ['medio', 'fino'] }),
    );
  }
  return out;
}

/** Corpos do driver externo opcional: caixa 80 × 40 × 30, cabo e conector, condicionados a `driverExterno`. */
export function corposDriverExterno(): Corpo[] {
  const quando = 'driverExterno';
  return [
    corpoAux('driver', 'Driver externo', 'generico', { tipo: 'extrusao', perfil: retanguloPerfil('80', '40', '4'), comprimento: '30' }, { origem: ['L / 2', 'P / 2', 'hInst + A'] }, MATERIAL_DRIVER, { quando, detalhe3d: ['medio', 'fino'] }),
    corpoAux('caboDriver', 'Cabo do driver', 'generico', { tipo: 'extrusao', perfil: circuloPerfil('4', '12'), comprimento: '20' }, { origem: ['L / 2 + 40', 'P / 2', 'hInst + A + 15'], rotacao: ['0', '90', '0'] }, MATERIAL_DRIVER, { quando, detalhe3d: ['medio', 'fino'] }),
    corpoAux('conectorDriver', 'Conector do driver', 'generico', { tipo: 'extrusao', perfil: retanguloPerfil('8', '8', '1'), comprimento: '12' }, { origem: ['L / 2 + 60', 'P / 2', 'hInst + A + 15'], rotacao: ['0', '90', '0'] }, MATERIAL_DRIVER, { quando, detalhe3d: ['medio', 'fino'] }),
  ];
}

/**
 * Molas de fixação dos painéis de embutir, junto às quatro bordas do corpo (sobressaem 3 mm para fora do
 * envelope nominal para ficarem visíveis no 3D; o recorte é usado no aro/difusor).
 */
export function corposMolasPainel(): Corpo[] {
  const perfil = retanguloPerfil('8', '14', '1');
  const mola = (id: string, nome: string, origem: Ponto3): Corpo =>
    corpoAux(id, nome, 'generico', { tipo: 'extrusao', perfil, comprimento: '20' }, { origem }, MATERIAL_FIXADOR, { detalhe3d: ['medio', 'fino'] });
  return [
    mola('molaEsq', 'Mola esquerda de fixação', ['1', 'P / 2', 'hInst + 2']),
    mola('molaDir', 'Mola direita de fixação', ['L - 1', 'P / 2', 'hInst + 2']),
    mola('molaFrente', 'Mola frontal de fixação', ['L / 2', '6', 'hInst + 2']),
    mola('molaTras', 'Mola traseira de fixação', ['L / 2', 'P - 6', 'hInst + 2']),
  ];
}

/** Símbolo de teto esquemático: máscara circular, círculo com cruz interna e oito raios. */
export function simboloTeto(): Simbolo2D {
  return simboloLuminariaTetoEsquematico();
}

/**
 * Símbolo de planta de parede (arandela): face da parede em y = 0, barra de encosto, haste e luminária com raios para o
 * ambiente (y < 0, lado da sala), na mesma convenção da hospedagem de parede e do corpo 3D.
 */
export function simboloParede(): Simbolo2D {
  const cx = 'L / 2';
  const cy = '0 - P * 0.60';
  const r = 'min(L, P) * 0.24';
  const r0 = 'min(L, P) * 0.30';
  const r1 = 'min(L, P) * 0.40';
  const meiaBarra = 'min(40, L * 0.35)';
  const espPlaca = 'min(6, P * 0.08)';
  const xBarra = 'min(L, P) * 0.12';
  const primitivos: Primitivo2D[] = [
    { tipo: 'mascara', pontos: [[`${cx} - ${meiaBarra}`, '0'], [`${cx} + ${meiaBarra}`, '0'], [`${cx} + ${meiaBarra}`, `0 - ${espPlaca}`], [`${cx} - ${meiaBarra}`, `0 - ${espPlaca}`]], borda: true },
    { tipo: 'linha', de: [cx, `0 - ${espPlaca}`], ate: [cx, `(${cy}) + (${r})`] },
    { tipo: 'circulo', centro: [cx, cy], raio: r },
    { tipo: 'linha', de: [`${cx} - ${xBarra}`, `${cy} - ${xBarra}`], ate: [`${cx} + ${xBarra}`, `${cy} + ${xBarra}`] },
    { tipo: 'linha', de: [`${cx} - ${xBarra}`, `${cy} + ${xBarra}`], ate: [`${cx} + ${xBarra}`, `${cy} - ${xBarra}`] },
  ];
  for (let k = -2; k <= 2; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const c = Math.cos(a).toFixed(4); // units-ok: expressão geométrica paramétrica
    const s = Math.sin(a).toFixed(4); // units-ok: expressão geométrica paramétrica
    primitivos.push({
      tipo: 'linha',
      de: [`${cx} + (${r0}) * ${c}`, `(${cy}) + (${r0}) * ${s}`],
      ate: [`${cx} + (${r1}) * ${c}`, `(${cy}) + (${r1}) * ${s}`],
    });
  }
  return {
    id: 'planta',
    nome: 'Planta da arandela',
    vistas: ['planta'],
    plano: 'xy',
    substituiGeometria: true,
    primitivos,
  };
}

/** Símbolo de planta da fita linear: retângulo L × P com máscara branca, eixo e travessões de circuito. */
export function simboloLinear(): Simbolo2D {
  return {
    id: 'planta',
    nome: 'Planta da luminária linear',
    vistas: ['planta'],
    plano: 'xy',
    substituiGeometria: true,
    primitivos: [
      { tipo: 'mascara', pontos: [['0', '0'], ['L', '0'], ['L', 'P'], ['0', 'P']], borda: true },
      { tipo: 'linha', de: ['0', 'P / 2'], ate: ['L', 'P / 2'] },
      { tipo: 'linha', de: ['L * 0.1', '0'], ate: ['L * 0.1', 'P'] },
      { tipo: 'linha', de: ['L * 0.9', '0'], ate: ['L * 0.9', 'P'] },
      { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'min(L, P) * 0.36' },
    ],
  };
}

export interface DadosLuminaria {
  id: string;
  nome: string;
  descricao: string;
  hospedagem: 'nivel' | 'parede';
  /** Ponto de inserção: `centro` centraliza a peça no ponto clicado (o insertor compensa o centro local). */
  origem?: Familia['origem'];
  parametros: Parametro[];
  corpos: Corpo[];
  ligacoes: Ligacao[];
  tipos: Tipo[];
  simbolos: Simbolo2D[];
  montagemTeto?: Familia['montagemTeto'];
  aberturaVertical?: Familia['aberturaVertical'];
}

/** Família de luminária: categoria `luminaria`, disciplina elétrica, IFC explícito `IFCLIGHTFIXTURE`, sem peças de marcenaria. */
export function familiaLuminaria(d: DadosLuminaria): Familia {
  const base = nova({
    id: d.id,
    nome: d.nome,
    categoria: 'luminaria',
    disciplina: 'eletrico',
    descricao: d.descricao,
    hospedagem: d.hospedagem,
    parametros: d.parametros,
    pecas: [],
    conectores: [],
    tipos: d.tipos,
    tipoPadrao: d.tipos[0]?.id ?? 'dn20',
  });
  return {
    ...base,
    origem: d.origem ?? base.origem,
    corpos: d.corpos,
    ligacoes: d.ligacoes,
    ifc: { classe: 'IFCLIGHTFIXTURE' },
    simbolos: d.simbolos,
    ...(d.montagemTeto ? { montagemTeto: d.montagemTeto } : {}),
    ...(d.aberturaVertical ? { aberturaVertical: d.aberturaVertical } : {}),
  };
}

/** Tipos por bitola (DN 20 e 25), com as mesmas dimensões nominais: a bitola muda só o eletroduto de alimentação. */
export function tiposLuminaria(valores: Record<string, Valor>): Tipo[] {
  return [20, 25].map((dn) => ({ id: `dn${dn}`, nome: `DN ${dn}`, valores: { DN: dn, ...valores } }));
}
