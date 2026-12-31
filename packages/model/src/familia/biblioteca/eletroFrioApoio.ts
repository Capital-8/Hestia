import type { Corpo, Ponto2 } from '../tiposCorpo.ts';
import { corpoLivre, FINO, frente, MEDIO, PRETO } from './eletroFormas.ts';

/*
 * Ajudantes da linha fria e da lava-louças: carcaça de chapa dobrada pelo perfil LATERAL (é assim que o aparelho real é feito:
 * um U de chapa com o nicho do compressor ou o recuo do rodapé recortado), barra de puxador com dois apoios e chapa
 * com rasgos. A forma `grelha` recorta polígonos a cada resolução (dezenas de ms), por isso aletas e rasgos são peças repetidas.
 */

type Extra = NonNullable<Parameters<typeof corpoLivre>[6]>;

/** Extrusão ao longo da largura: `pontos` são (y, z) da família. `raio` nas dobras e `aresta` no encontro com as laterais. */
export function carcaca(id: string, nome: string, x: string, w: string, pontos: Ponto2[], raio: string, aresta: string, material: string, extra: Extra = {}): Corpo {
  return corpoLivre(id, nome, {
    tipo: 'extrusao', perfil: { tipo: 'poligono', pontos, raioCanto: raio }, comprimento: w, arredondarArestas: aresta,
  }, [x, '0', '0'], material, ['90', '0', '90'], extra);
}

/** Barra de puxador vertical em y = 0, parafusada em dois apoios que entram na porta até `yFace`. `cx` é o eixo. */
export function barraVertical(id: string, nome: string, cx: string, z: string, h: string, yFace: string, material: string, extra: Extra = {}): Corpo[] {
  const apoio = (n: string, cz: string): Corpo =>
    frente(`${id}${n}`, `${nome}: apoio ${n === 'A' ? 'de baixo' : 'de cima'}`, `${cx} - 8`, `${cz} - 14`, '16', '28', yFace, `${yFace} - 8`, '7', '1', material, { ...MEDIO, ...extra });
  return [
    corpoLivre(id, nome, {
      tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '24', altura: '14', raioCanto: '6' }, comprimento: h, arredondarArestas: '4',
    }, [cx, '7', z], material, undefined, extra),
    apoio('A', `${z} + 34`),
    apoio('B', `${z} + ${h} - 34`),
  ];
}

/**
 * Rasgos de ventilação numa chapa voltada para trás em y = `yFora`: `linhas` × `colunas` de traços escuros a cada 14 mm,
 * dentro da largura `w` a partir de `x`; `z` é a linha de baixo.
 */
export function rasgosTras(id: string, nome: string, x: string, w: string, z: string, linhas: string, colunas: number, yFora: string, extra: Extra = {}): Corpo {
  const passo = `(${w}) / ${colunas}`;
  return frente(id, nome, `${x} + 7 + ${passo} * (i - 1 - ${colunas} * floor((i - 1) / ${colunas}))`, `${z} + 14 * floor((i - 1) / ${colunas})`, `${passo} - 14`, '6',
    `${yFora}`, '2', '0', '0', PRETO, { ...FINO, repetir: `${colunas} * (${linhas})`, ...extra });
}
