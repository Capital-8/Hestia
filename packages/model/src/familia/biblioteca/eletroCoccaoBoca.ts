import type { Corpo, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D } from '../tiposRepresentacao.ts';
import { BRANCO, CINZA, corpoLivre, CROMO, FERRO, FINO, GRAFITE, MEDIO, PRETO } from './eletroFormas.ts';

/*
 * Peças que o fogão e o cooktop têm em comum: a boca (copo de alumínio, espalhador com ranhuras, tampa esmaltada, vela), o
 * botão giratório de perfil torneado e o dedo da trempe. Medidas em mm. Diâmetros da boca (rápido: copo 90 e tampa 100;
 * semirrápido: copo 65 e tampa 75) vêm de um kit de reposição vendido no Brasil; as alturas são estimadas.
 */

type Ex = string;
type Extra = Partial<Omit<Corpo, 'id' | 'nome' | 'forma' | 'quadro'>>;
const ALUMINIO = 'comp_aluminio';
const c = (e: Ex | number): Ex => `(${e})`;

/** Sólido torneado: `pontos` são (raio, altura) e a altura é multiplicada por `k`. */
export function torneado(id: string, nome: string, pontos: ReadonlyArray<readonly [number, number]>, origem: Ponto3, material: string, extra: Extra = {}, k: Ex = '1', rotacao?: Ponto3, segmentos = 36): Corpo {
  return corpoLivre(id, nome, {
    tipo: 'revolucao', angulo: '360', segmentos: String(segmentos),
    perfil: { tipo: 'poligono', pontos: pontos.map(([r, z]): Ponto2 => [String(r), `${z} * ${c(k)}`]) },
  }, origem, material, rotacao, extra);
}

/** Coroa do espalhador vista de cima: dentes entre as ranhuras por onde sai a chama. */
const coroa = (externo: number, interno: number, dentes: number): Ponto2[] =>
  Array.from({ length: dentes * 4 }, (_, i): Ponto2 => {
    const r = i % 4 === 1 || i % 4 === 2 ? externo : interno;
    const a = (360 * (Math.floor(i / 4) + [0, 0.06, 0.56, 0.62][i % 4]!)) / dentes; // units-ok: passo dos dentes em graus
    return [`${r} * cos(${a})`, `${r} * sin(${a})`];
  });

export interface Boca { id: string; nome: string; cx: Ex; cy: Ex; rapida: boolean; quando?: Ex }

/** Queimador completo apoiado em `z0`: 22 mm de altura vezes `k`. */
export function queimador(b: Boca, z0: Ex, k: Ex = '1', termopar = false): Corpo[] {
  const [copo, tampa, dentes] = b.rapida ? [45, 50, 26] : [32.5, 37.5, 20];
  const q: Extra = b.quando === undefined ? {} : { quando: b.quando };
  const em: Ponto3 = [b.cx, b.cy, z0];
  const d = (tampa + 5) * 0.707;
  const haste = (id: string, nome: string, sx: number, material: string, h: number): Corpo =>
    torneado(`${b.id}${id}`, `${b.nome}: ${nome}`, [[0, 0], [3.4, 0], [3.4, 3], [2.2, 3.6], [2.2, h - 1], [1.2, h], [0, h]], [`${c(b.cx)} + ${sx * d}`, `${c(b.cy)} + ${d}`, z0], material, { ...FINO, ...q }, k, undefined, 10);
  return [
    torneado(`${b.id}Copo`, `${b.nome}: copo de alumínio`, [
      [0, 0], [copo + 6, 0], [copo + 5.6, 1.6], [copo - 1, 3.6], [copo - 3, 9], [copo - 0.5, 11], [copo - 0.5, 12.6], [copo - 5, 12.6], [copo - 7, 15.8], [0, 15.8],
    ], em, ALUMINIO, q, k, undefined, 32),
    corpoLivre(`${b.id}Coroa`, `${b.nome}: espalhador com ranhuras`, {
      tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: coroa(copo - 0.5, copo - 6, dentes) }, comprimento: `3.6 * ${c(k)}`,
    }, [b.cx, b.cy, `${c(z0)} + 12.3 * ${c(k)}`], ALUMINIO, undefined, { ...MEDIO, ...q }),
    torneado(`${b.id}Tampa`, `${b.nome}: tampa esmaltada`, [
      [0, 15.5], [tampa - 1, 15.5], [tampa, 16.6], [tampa, 18.6], [tampa - 1.6, 20.2], [tampa - 7, 21.2], [0, 22],
    ], em, PRETO, q, k, undefined, 34),
    haste('Vela', 'vela de acendimento', 1, BRANCO, 15),
    ...(termopar ? [haste('Termopar', 'termopar', -1, CROMO, 16)] : []),
  ];
}

/**
 * Botão giratório que sai de `origem` na direção `eixo` (y, z por mm de avanço) com o giro `rotacao`: espelho cromado,
 * manopla torneada, barra de pega e marca. Avança 24 mm vezes `k`.
 */
export function botao(id: string, nome: string, origem: Ponto3, eixo: readonly [number, number], rotacao: Ponto3 | undefined, marca: string, extra: Extra = {}, k: Ex = '1'): Corpo[] {
  const em = (t: number): Ponto3 => [origem[0], `${c(origem[1])} + ${t * eixo[0]} * ${c(k)}`, `${c(origem[2])} + ${t * eixo[1]} * ${c(k)}`];
  const q: Extra = { ...MEDIO, ...extra };
  return [
    torneado(`${id}Base`, `${nome}: espelho`, [[0, 0], [22.5, 0], [22.5, 1.2], [21, 2], [0, 2]], origem, CROMO, q, k, rotacao, 28),
    torneado(id, nome, [[0, 1.8], [20, 1.8], [20, 4.5], [18.6, 6], [17.6, 15], [16.6, 16.4], [0, 16.6]], origem, GRAFITE, q, k, rotacao, 32),
    corpoLivre(`${id}Pega`, `${nome}: pega`, {
      tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '8.5', altura: '34.5', raioCanto: '3.5' }, comprimento: `20 * ${c(k)}`, chanfrarArestas: '1.2',
    }, em(4), GRAFITE, rotacao, q),
    corpoLivre(`${id}Marca`, `${nome}: marca de posição`, {
      tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [['-0.9', '4'], ['0.9', '4'], ['0.9', '14.5'], ['-0.9', '14.5']] }, comprimento: '0.8',
    }, [origem[0], `${c(origem[1])} + ${eixo[0]} * (24 * ${c(k)} - 0.4)`, `${c(origem[2])} + ${eixo[1]} * (24 * ${c(k)} - 0.4)`], marca, rotacao, { ...q, ...FINO }),
  ];
}

/** Desenho impresso ao lado do botão: quatro pontos em quadro, com o da boca comandada (`ativa`, 0 a 3) maior. */
export function indiceDaBoca(id: string, nome: string, origem: Ponto3, eixo: readonly [number, number], rotacao: Ponto3 | undefined, ativa: number, tinta: string = CINZA, extra: Extra = {}): Corpo[] {
  const ponto = (sufixo: string, i: number, d: string): Corpo => {
    const u = i % 2 === 0 ? -3.6 : 3.6;
    const v = i < 2 ? -3.6 : 3.6;
    return corpoLivre(`${id}${sufixo}`, `${nome}: desenho da boca`, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos: '8' }, comprimento: '0.5' },
      [`${c(origem[0])} + ${u}`, `${c(origem[1])} + ${v * eixo[1] - 0.2 * eixo[0]}`, `${c(origem[2])} + ${-v * eixo[0] - 0.2 * eixo[1]}`], tinta, rotacao, { ...FINO, ...extra });
  };
  return [0, 1, 2, 3].map((i) => ponto(`P${i}`, i, i === ativa ? '5.4' : '2.6'));
}

/** Barra dobrada (trempe) pelos pontos dados: redonda, ou de ferro fundido com cantos quebrados (`fundida`). A ponta não leva curva. */
export function barra(id: string, nome: string, d: Ex, pontos: Ponto3[], raio: Ex, extra: Extra = {}, fechado = false, fundida = false): Corpo {
  const curvas = fechado ? pontos.length : pontos.length - 2;
  return corpoLivre(id, nome, {
    tipo: 'varredura', perfil: fundida ? { tipo: 'retangulo', largura: d, altura: d, chanfroCanto: '2.2' } : { tipo: 'circulo', diametro: d, segmentos: '8' },
    caminho: { pontos, raios: Array.from({ length: curvas }, (_, i) => (i === 1 && !fechado ? '0' : raio)), segmentosPorCurva: fechado ? '6' : '4', ...(fechado ? { fechado: true } : {}) },
  }, ['0', '0', '0'], FERRO, undefined, extra);
}

/** Boca em planta: tampa por dentro e alcance da trempe por fora, em círculos concêntricos, como nas pranchas de layout. */
export const bocaEmPlanta = (cx: Ex, cy: Ex, rapida: boolean): Primitivo2D[] => {
  const [f, g] = rapida ? ['50', '24'] : ['37.5', '17'];
  return [{ tipo: 'circulo', centro: [cx, cy], raio: `${f} * 1.4` }, { tipo: 'circulo', centro: [cx, cy], raio: g }];
};
