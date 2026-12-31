import type { Corpo } from '../tiposCorpo.ts';
import { estofado } from './geradoresApoio.ts';
import { caixa, pernaConica } from './geradoresFormas.ts';

/*
 * Forma dos estofados da Biblioteca (sofá, sofá em L e poltrona) no 3D: base revestida, braços de quinas boleadas com vivo
 * na frente, almofadas de assento e de encosto cheias e pés torneados. Tudo cabe na caixa nominal L × P × A e
 * acompanha a estrutura de `estofadosEstrutura.ts`. Fórmulas em mm, com os parâmetros do sofá.
 */

const TEC = 'acab';
/** Inclinação das almofadas de encosto (graus) e espessura delas. */
const INC = '9';
const ESP_ENC = '(encostoP * 0.8)';
const ESP_PAINEL = '(encostoP * 0.45)';

/** Base revestida de um trecho do sofá, recuada 8 mm da frente das almofadas. */
export function corpoBase(id: string, nome: string, x: string, y: string, w: string, d: string): Corpo {
  return caixa(id, nome, `(${x}) + (${w}) / 2`, `(${y}) + (${d}) / 2 + 4`, 'hp', w, `(${d}) - 8`, 'zAss + 12 - hp', '14', '10', TEC);
}

/** Braço de quinas boleadas e vivo (cordão) na costura da face da frente. */
export function corpoBraco(id: string, nome: string, x: string, y: string, d: string): Corpo[] {
  const xc = `(${x}) + bracoL / 2`;
  const h = '(hB - hp)';
  return [
    {
      id, nome, papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'bracoL', altura: h, raioCanto: 'min(45, bracoL * 0.3)' }, comprimento: d, arredondarArestas: '22' },
      quadro: { origem: [xc, `(${y}) + (${d})`, `hp + ${h} / 2`], rotacao: ['90', '0', '0'] },
      material: TEC,
    },
    {
      id: `${id}Vivo`, nome: `Vivo do ${nome.toLowerCase()}`, papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'bracoL - 36', altura: `${h} - 36`, espessura: '8', raioCanto: 'min(30, bracoL * 0.2)' }, comprimento: '8', arredondarArestas: '3.9' },
      quadro: { origem: [xc, `(${y}) + 7`, `hp + ${h} / 2`], rotacao: ['90', '0', '0'] },
      material: TEC,
    },
  ];
}

/** Painel de trás das costas, revestido, atrás das almofadas. */
export function corpoCostas(id: string, nome: string, x: string, yFundo: string, w: string): Corpo {
  return caixa(id, nome, `(${x}) + (${w}) / 2`, `(${yFundo}) - ${ESP_PAINEL} / 2`, 'hp', w, ESP_PAINEL, 'A - 45 - hp', '26', '22', TEC);
}

/** Almofada de assento (uma por lugar), abaulada. */
export function corpoAssento(id: string, nome: string, x: string, y: string, w: string, d: string, repetir?: string): Corpo {
  return estofado(id, nome, {
    largura: w, profundidade: d, altura: 'hAssento - zAss + 6', fofo: 'fofo', costura: 'false', quadrado: '0.9', segmentos: '18',
  }, { larguraM: 0.62, profundidadeM: 0.7, alturaM: 0.16, fofo: 0.3, costura: false, quadrado: 0.9, segmentos: 18 }, {
    material: TEC, ...(repetir === undefined ? {} : { repetir }), quadro: { origem: [x, y, 'zAss'] },
  });
}

/** Almofada de encosto solta (uma por lugar), apoiada no assento e reclinada contra o painel das costas. */
export function corpoEncosto(id: string, nome: string, x: string, yFundo: string, w: string, repetir?: string): Corpo {
  const alt = `((A - hAssento + 18 - ${ESP_ENC} * sin(${INC})) / cos(${INC}))`;
  return estofado(id, nome, {
    largura: w, profundidade: alt, altura: ESP_ENC, fofo: 'fofo + 0.1', costura: 'false', quadrado: '0.86', segmentos: '18',
  }, { larguraM: 0.62, profundidadeM: 0.42, alturaM: 0.16, fofo: 0.4, costura: false, quadrado: 0.86, segmentos: 18 }, {
    material: TEC, ...(repetir === undefined ? {} : { repetir }),
    quadro: { origem: [x, `(${yFundo}) - ${ESP_PAINEL} - ${alt} * sin(${INC}) + 6`, 'hAssento - 18'], rotacao: [`90 - ${INC}`, '0', '0'] },
  });
}

/** Pé torneado de madeira, mais fino embaixo, centrado em (`x`, `y`). */
export function corpoPe(id: string, nome: string, x: string, y: string, quando?: string): Corpo {
  return pernaConica(id, nome, x, y, '0', '50', '32', 'hp + 2', 'acabPes', quando === undefined ? {} : { quando });
}
