import type { Corpo, Perfil } from '../tiposCorpo.ts';

/*
 * Formas reais dos geradores de móveis (0.2.9): caixa de quinas arredondadas, placa inclinada (encosto), cilindro,
 * perna cônica e botão. São só atalhos para `Corpo` com extrusão/revolução do motor; tudo em fórmulas (mm).
 */

type Ex = string;
type Extra = Partial<Omit<Corpo, 'id' | 'nome' | 'forma' | 'quadro'>>;

/**
 * Caixa estofada/maciça de quinas arredondadas, de `z0` até `z0 + h`. A planta é `w` × `d` centrada em (`cx`, `cy`); `raio`
 * arredonda as quinas verticais e `aresta` o filete das bordas de cima e de baixo (limitado a metade da altura).
 */
export function caixa(id: string, nome: string, cx: Ex, cy: Ex, z0: Ex, w: Ex, d: Ex, h: Ex, raio: Ex, aresta: Ex, material: string, extra: Extra = {}): Corpo {
  return {
    id, nome, papel: 'corpo',
    forma: {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: w, altura: d, raioCanto: `clamp(${raio}, 0, min(${w}, ${d}) / 2 - 1)` },
      comprimento: h,
      arredondarArestas: `clamp(${aresta}, 0, min(${h} / 2 - 1, ${raio}))`,
    },
    quadro: { origem: [cx, cy, z0] }, material, ...extra,
  };
}

/**
 * Placa em pé (costas/cabeceira/braço lateral) com a face de trás em `yTras`. `larg` × `alt` é o retângulo da placa, `esp`
 * a espessura para a frente, `incl` (graus) o quanto o topo recua. `zBase` é a cota da base da placa.
 * A placa cresce para o ALTO e a espessura vem para a FRENTE (-y).
 */
export function placaInclinada(id: string, nome: string, cx: Ex, yTras: Ex, zBase: Ex, larg: Ex, alt: Ex, esp: Ex, incl: Ex, raio: Ex, aresta: Ex, material: string, extra: Extra = {}): Corpo {
  const len = `((${alt}) / cos(${incl}))`;
  return {
    id, nome, papel: 'corpo',
    forma: {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: larg, altura: len, raioCanto: `clamp(${raio}, 0, min(${larg}, ${len}) / 2 - 1)` },
      comprimento: esp,
      arredondarArestas: `clamp(${aresta}, 0, min(${esp} / 2 - 1, ${raio}))`,
    },
    quadro: {
      origem: [cx, `(${yTras}) - ${len} * sin(${incl}) / 2`, `(${zBase}) + ${len} * cos(${incl}) / 2`],
      rotacao: [`90 - (${incl})`, '0', '0'],
    },
    material, ...extra,
  };
}

/** Cilindro em pé (de `z0` a `z0 + h`), centrado em (`cx`, `cy`), com filete nas bordas. */
export function cilindro(id: string, nome: string, cx: Ex, cy: Ex, z0: Ex, diametro: Ex, h: Ex, aresta: Ex, material: string, extra: Extra = {}): Corpo {
  return {
    id, nome, papel: 'corpo',
    forma: { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos: '32' }, comprimento: h, arredondarArestas: `clamp(${aresta}, 0, min(${h} / 2 - 1, (${diametro}) / 2 - 1))` },
    quadro: { origem: [cx, cy, z0] }, material, ...extra,
  };
}

/** Perna redonda cônica (mais fina embaixo): revolução de um trapézio de `h` de altura, diâmetros `dBase` (topo) e `dPonta` (pé). */
export function pernaConica(id: string, nome: string, cx: Ex, cy: Ex, z0: Ex, dTopo: Ex, dPonta: Ex, h: Ex, material: string, extra: Extra = {}): Corpo {
  const perfil: Perfil = { tipo: 'poligono', pontos: [['0', '0'], [`(${dPonta}) / 2`, '0'], [`(${dTopo}) / 2`, h], ['0', h]] };
  return {
    id, nome, papel: 'corpo',
    forma: { tipo: 'revolucao', perfil, angulo: '360', segmentos: '20' },
    quadro: { origem: [cx, cy, z0] }, material, ...extra,
  };
}

/** Perna quadrada afinada para baixo (pirâmide truncada). */
export function pernaQuadrada(id: string, nome: string, cx: Ex, cy: Ex, z0: Ex, lTopo: Ex, lPonta: Ex, h: Ex, material: string, extra: Extra = {}): Corpo {
  return {
    id, nome, papel: 'corpo',
    forma: {
      tipo: 'transicao',
      perfilA: { tipo: 'retangulo', largura: lPonta, altura: lPonta, raioCanto: '3' },
      perfilB: { tipo: 'retangulo', largura: lTopo, altura: lTopo, raioCanto: '3' },
      comprimento: h,
    },
    quadro: { origem: [cx, cy, z0] }, material, ...extra,
  };
}

/** Botão de capitonê: disco abaulado de `d` mm, com o eixo na direção da normal da placa inclinada (mesma rotação). */
export function botao(id: string, nome: string, cx: Ex, cy: Ex, cz: Ex, d: Ex, incl: Ex, material: string, extra: Extra = {}): Corpo {
  return {
    id, nome, papel: 'corpo',
    forma: { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos: '16' }, comprimento: '14', arredondarArestas: '6' },
    quadro: { origem: [cx, cy, cz], rotacao: [`90 - (${incl})`, '0', '0'] }, material, ...extra,
  };
}
