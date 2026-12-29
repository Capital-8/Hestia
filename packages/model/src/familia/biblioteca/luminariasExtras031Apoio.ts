import type { Familia, Parametro, Tipo, Valor } from '../tipos.ts';
import type { Corpo, FormaCorpo, PapelCorpo, Perfil, Ponto3 } from '../tiposCorpo.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import type { FonteDeLuz } from '../../fonteDeLuz.ts';
import { ligacaoEletrica } from './eletricaApoio.ts';
import { diametroEntradaEletroduto } from './eletricaEntradas.ts';
import { familiaLuminaria } from './luminariasApoio.ts';

/*
 * Apoio das luminárias extras (ficha elet-luz-extras): constantes de material, construtores de corpos e símbolos
 * e montagem comum das famílias. Geometria das famílias nos arquivos luminariasExtras031LuzesA/B/C.ts.
 */

const MEDIO_FINO: ('medio' | 'fino')[] = ['medio', 'fino'];

export const BRANCO = 'mat_eletro';
export const ALUMINIO = 'mat_aluminio';
export const METAL = 'mat_metal';
export const PRETO = 'mat_preto';
export const CINZA = 'mat_cinza_quadro';
export const COBRE = 'mat_cobre';
export const DIFUSOR = 'mat_difusor_branco_aceso';
export const PRISMATICO = 'mat_difusor_prismatico';
export const TECIDO = 'comp_tecido_algodao';

export function corpoEm(
  id: string,
  nome: string,
  papel: PapelCorpo,
  forma: FormaCorpo,
  origem: Ponto3,
  material: string,
  extra: Partial<Corpo> = {},
  rotacao?: Ponto3,
): Corpo {
  return {
    id,
    nome,
    papel,
    forma,
    quadro: { origem, ...(rotacao === undefined ? {} : { rotacao }) },
    material,
    detalhe3d: MEDIO_FINO,
    ...extra,
  };
}

/** Extrusão vertical de perfil retangular (base em zBase, centrada em xc/yc). */
export function blocoZ(
  id: string,
  nome: string,
  papel: PapelCorpo,
  largura: string,
  profundidade: string,
  altura: string,
  xc: string,
  yc: string,
  zBase: string,
  material: string,
  extra: Partial<Corpo> = {},
  raioCanto?: string,
): Corpo {
  const perfil: Perfil = { tipo: 'retangulo', largura, altura: profundidade, ...(raioCanto === undefined ? {} : { raioCanto }) };
  return corpoEm(id, nome, papel, { tipo: 'extrusao', perfil, comprimento: altura }, [xc, yc, zBase], material, extra);
}

/** Extrusão de frente para a parede: largura X, altura Z, profundidade Y para +Y a partir de y0. */
export function blocoY(
  id: string,
  nome: string,
  papel: PapelCorpo,
  larguraX: string,
  alturaZ: string,
  profundidadeY: string,
  xc: string,
  y0: string,
  zc: string,
  material: string,
  extra: Partial<Corpo> = {},
  raioCanto?: string,
  perfil?: Perfil,
): Corpo {
  const p: Perfil = perfil ?? { tipo: 'retangulo', largura: larguraX, altura: alturaZ, ...(raioCanto === undefined ? {} : { raioCanto }) };
  return corpoEm(id, nome, papel, { tipo: 'extrusao', perfil: p, comprimento: profundidadeY }, [xc, y0, zc], material, extra, ['-90', '0', '0']);
}

/** Extrusão ao longo de +X: altura Z, largura Y, comprimento X a partir de x0. */
export function blocoX(
  id: string,
  nome: string,
  papel: PapelCorpo,
  alturaZ: string,
  larguraY: string,
  comprimentoX: string,
  x0: string,
  yc: string,
  zc: string,
  material: string,
  extra: Partial<Corpo> = {},
  perfil?: Perfil,
): Corpo {
  const p: Perfil = perfil ?? { tipo: 'retangulo', largura: alturaZ, altura: larguraY };
  return corpoEm(id, nome, papel, { tipo: 'extrusao', perfil: p, comprimento: comprimentoX }, [x0, yc, zc], material, extra, ['0', '90', '0']);
}

export function cilindroZ(
  id: string,
  nome: string,
  papel: PapelCorpo,
  diametro: string,
  altura: string,
  xc: string,
  yc: string,
  zBase: string,
  material: string,
  extra: Partial<Corpo> = {},
  segmentos = '16',
): Corpo {
  return corpoEm(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos }, comprimento: altura }, [xc, yc, zBase], material, extra);
}

export function cilindroY(
  id: string,
  nome: string,
  papel: PapelCorpo,
  diametro: string,
  comprimento: string,
  xc: string,
  y0: string,
  zc: string,
  material: string,
  extra: Partial<Corpo> = {},
  segmentos = '16',
): Corpo {
  return blocoY(id, nome, papel, diametro, diametro, comprimento, xc, y0, zc, material, extra, undefined, {
    tipo: 'circulo',
    diametro,
    segmentos,
  });
}

export function cilindroX(
  id: string,
  nome: string,
  papel: PapelCorpo,
  diametro: string,
  comprimento: string,
  x0: string,
  yc: string,
  zc: string,
  material: string,
  extra: Partial<Corpo> = {},
  segmentos = '16',
): Corpo {
  return blocoX(id, nome, papel, diametro, diametro, comprimento, x0, yc, zc, material, extra, {
    tipo: 'circulo',
    diametro,
    segmentos,
  });
}

export function ligacaoForca(posicao: Ponto3, direcao: Ponto3): Ligacao {
  return ligacaoEletrica('forca', 'Ponto de força', 'eletrica_forca', posicao, direcao, {
    propriedades: { potencia: 'potencia', tensao: 'tensao' },
  });
}

export function ligacaoEletroduto(id: string, nome: string, posicao: Ponto3, direcao: Ponto3): Ligacao {
  return ligacaoEletrica(id, nome, 'eletroduto', posicao, direcao, { diametro: diametroEntradaEletroduto() });
}

export function simboloPlanta(nome: string, primitivos: Primitivo2D[], quando?: string, id = 'planta'): Simbolo2D {
  return {
    id,
    nome,
    vistas: ['planta'],
    plano: 'xy',
    substituiGeometria: true,
    ...(quando === undefined ? {} : { quando }),
    primitivos,
  };
}

export function mascaraRetangulo(x0 = '0', y0 = '0', x1 = 'L', y1 = 'P', borda = true): Primitivo2D {
  return {
    tipo: 'mascara',
    pontos: [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
    borda,
  };
}

export function mascaraCirculo(cx: string, cy: string, r: string, lados = 16, borda = false): Primitivo2D {
  const pontos: [string, string][] = [];
  for (let i = 0; i < lados; i++) {
    const a = (2 * Math.PI * i) / lados;
    const c = Math.cos(a).toFixed(4); // units-ok: número dentro de fórmula paramétrica da família
    const s = Math.sin(a).toFixed(4); // units-ok: número dentro de fórmula paramétrica da família
    pontos.push([`(${cx}) + (${r}) * ${c}`, `(${cy}) + (${r}) * ${s}`]);
  }
  return { tipo: 'mascara', pontos, borda };
}

export function linhasRadiais(cx: string, cy: string, r0: string, r1: string, graus: readonly number[]): Primitivo2D[] {
  return graus.map((g) => {
    const a = (g * Math.PI) / 180;
    const c = Math.cos(a).toFixed(4); // units-ok: número dentro de fórmula paramétrica da família
    const s = Math.sin(a).toFixed(4); // units-ok: número dentro de fórmula paramétrica da família
    return {
      tipo: 'linha',
      de: [`(${cx}) + (${r0}) * ${c}`, `(${cy}) + (${r0}) * ${s}`],
      ate: [`(${cx}) + (${r1}) * ${c}`, `(${cy}) + (${r1}) * ${s}`],
    };
  });
}

export interface DadosExtra {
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
  tipoPadrao: string;
  simbolos: Simbolo2D[];
  luz?: FonteDeLuz;
  montagemTeto?: Familia['montagemTeto'];
}

export function familiaExtra(d: DadosExtra): Familia {
  const base = familiaLuminaria({
    id: d.id,
    nome: d.nome,
    descricao: d.descricao,
    hospedagem: d.hospedagem,
    origem: d.origem ?? 'canto',
    parametros: d.parametros,
    corpos: d.corpos,
    ligacoes: d.ligacoes,
    tipos: d.tipos,
    simbolos: d.simbolos,
  });
  return {
    ...base,
    ...(d.luz === undefined ? {} : { luz: d.luz }),
    ...(d.montagemTeto === undefined ? {} : { montagemTeto: d.montagemTeto }),
  };
}

export function tipoLuminaria(id: string, nome: string, valores: Record<string, Valor>): Tipo {
  return { id, nome, valores: { DN: 20, ...valores } };
}

