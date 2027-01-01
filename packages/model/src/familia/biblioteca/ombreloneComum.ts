import type { Corpo, FormaCorpo, Ponto2 } from '../tiposCorpo.ts';
import type { Parametro } from '../tipos.ts';
import type { Primitivo2D } from '../tiposRepresentacao.ts';
import { opcao } from './geradoresApoio.ts';
import { corpo } from './mepCorposComum.ts';
import { derivado, enumerado } from './novosApoio.ts';
import type { MalhaTecido } from './ombreloneMalha.gerado.ts';
import * as M from './ombreloneMalha.gerado.ts';

/*
 * Partes comuns do ombrelone central e do lateral: copa de tecido (gaiola de dupla face esticada entre as varetas), as oito
 * varetas, as varetas de apoio em par, os garfos de aço e as duas coroas. Tudo parte do centro da copa (`cx`, `cy`) e das alturas
 * `zPonta` (ponta das varetas) e `hc` (queda do tecido, da coroa até a ponta). Medidas em mm.
 */

export const TECIDO = 'tecido';
export const ESTRUTURA = 'estrutura';
export const HASTE = 'haste';
export const METAL = 'comp_inox_escovado';
export const PLASTICO = 'comp_preto_fosco';
export const OCT = 'forma == "octogonal"';
export const QUAD = 'forma == "quadrado"';
export const e = (...c: Array<string | undefined>): string => c.filter((q) => q !== undefined && q !== '').map((q) => `(${q})`).join(' && ');

export const CORES_TECIDO: ReadonlyArray<readonly [string, string]> = [
  ['comp_tecido_algodao', 'Cru'], ['comp_tecido_linho', 'Areia'], ['comp_roupa_cinza', 'Cinza'], ['comp_tecido_blackout', 'Grafite'],
  ['comp_roupa_verde', 'Verde'], ['comp_roupa_azul', 'Azul'], ['comp_roupa_mostarda', 'Mostarda'],
];

/** Parâmetros da copa; `copaX` × `copaY` é o tamanho de ponta a ponta e `alto` a altura da coroa (fórmulas). */
export function parametrosCopa(copaX: string, copaY: string, alto: string): Parametro[] {
  return [
    enumerado('forma', 'Forma da copa', 'octogonal', [['octogonal', 'Redonda (oito gomos)'], ['quadrado', 'Quadrada']]),
    opcao(TECIDO, 'Tecido', 'comp_tecido_algodao', CORES_TECIDO),
    derivado('copaX', 'Largura da copa', copaX),
    derivado('copaY', 'Profundidade da copa', copaY),
    derivado('hc', 'Queda do tecido', 'max(copaX, copaY) * 0.165'),
    derivado('zCoroa', 'Altura da coroa', alto),
    derivado('zPonta', 'Altura livre na ponta das varetas', 'zCoroa - hc'),
    derivado('rX', 'Comprimento em planta das varetas laterais', 'copaX / 2'),
    derivado('rY', 'Comprimento em planta das varetas de frente e fundo', 'copaY / 2'),
    derivado('rD', 'Comprimento em planta das varetas diagonais', `sqrt(copaX * copaX + copaY * copaY) / 2 * (${QUAD} ? 1 : 0.70711)`),
    derivado('azD', 'Direção das varetas diagonais (graus)', 'atan2(copaY, copaX)'),
    derivado('zCarretel', 'Altura do carretel de baixo', 'zPonta + hc * 0.12'),
  ];
}

const n5 = (v: number): string => String(Math.round(v * 1e5) / 1e5);
/** Altura do tecido sobre a vareta, em fração de `hc`, na fração `t` do comprimento: quase reta, com leve curva para cima. */
const curva = (t: number): string => n5(1 - t + 0.035 * Math.sin(Math.PI * t));

export interface Copa {
  cx: string; cy: string;
  /** Largura da vareta. */
  vareta: string;
  /** Raio (planta) onde começa a vareta, na coroa. */
  r0: number;
  /** O braço do ombrelone lateral ocupa o lugar da vareta do fundo (+Y). */
  comBraco?: boolean;
  quando?: string;
  largo?: boolean;
}

/** Varetas de mesmo comprimento: laterais (X), de frente e fundo (Y) e diagonais. `az(i)` é a direção em graus. */
interface Grupo { id: string; nome: string; raio: string; n: number; az: (i: string) => string }
const impar = (i: string): string => `${i} - 2 * floor(${i} / 2) == 1`;
const GRUPOS: readonly Grupo[] = [
  { id: 'X', nome: 'lateral', raio: 'rX', n: 2, az: (i) => `180 * (${i} - 1)` },
  { id: 'Y', nome: 'de frente e fundo', raio: 'rY', n: 2, az: (i) => `180 * ${i} + 90` },
  { id: 'D', nome: 'diagonal', raio: 'rD', n: 4, az: (i) => `(180 * floor(${i} / 2) + (${impar(i)} ? azD : -azD))` },
];

/** Perfil vertical (distância ao centro, altura) extrudado na espessura e virado para a direção `az`; `lado` afasta do eixo. */
function emPe(id: string, nome: string, c: Copa, pontos: Ponto2[], esp: string, lado: string, az: string, material: string, repetir: number): Corpo {
  return {
    ...corpo(id, nome, 'generico', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos }, comprimento: esp, chanfrarArestas: '1.5' },
      [`${c.cx} - sin(${az}) * (${esp} / 2 + ${lado})`, `${c.cy} + cos(${az}) * (${esp} / 2 + ${lado})`, 'zPonta'], material, ['90', '0', az]),
    repetir: String(repetir), ...(c.quando === undefined ? {} : { quando: c.quando }),
  };
}

const TRECHOS = [0.2, 0.36, 0.54, 0.72, 0.88, 0.985];
/** Onde a ripa de apoio pega a vareta (fração do comprimento), como no desenho da referência. */
const APOIO = 0.47;

export function varetas(c: Copa): Corpo[] {
  return GRUPOS.flatMap((g): Corpo[] => {
    const R = g.raio;
    const braco = c.comBraco === true && g.id === 'Y';
    const altura = (t: number): number => 27 - 10 * t;
    const inicio = `hc * (1 - 0.9 * ${c.r0} / ${R}) - 7`;
    const nome = `Vareta ${g.nome}`;
    const vareta = emPe(`vareta${g.id}`, nome, c, [
      [String(c.r0), `${inicio} - 27`],
      ...TRECHOS.map((t): Ponto2 => [`${R} * ${t}`, `hc * ${curva(t)} - ${5 + altura(t)}`]),
      [`${R} - 10`, 'hc * 0.01 - 13'],
      ...[...TRECHOS].reverse().map((t): Ponto2 => [`${R} * ${t}`, `hc * ${curva(t)} - 5`]),
      [String(c.r0), inicio],
    ], c.vareta, '0', g.az('i'), ESTRUTURA, braco ? 1 : g.n);

    // Ripas de apoio em par, uma de cada lado da vareta, do carretel de baixo até o rebite.
    const k = 'ceil(i / 2)';
    const sinal = `(${impar('i')} ? 1 : -1)`;
    const rr = `${R} * ${APOIO}`;
    const zr = `hc * ${curva(APOIO)} - 19`;
    const beta = `atan2(${zr} - hc * 0.12, ${rr} - ${c.r0})`;
    const ponto = (fim: boolean, d: number, h: number): Ponto2 => [
      `${fim ? rr : String(c.r0)} + ${d} * cos(${beta}) - ${h} * sin(${beta})`, `${fim ? zr : 'hc * 0.12'} + ${d} * sin(${beta}) + ${h} * cos(${beta})`];
    const fenda = braco ? `(${k} == 1 ? ${c.vareta} / 2 + 5.5 : 28)` : `(${c.vareta} / 2 + 5.5)`;
    const az = g.az(k);
    const ripas = emPe(`apoio${g.id}`, `Apoio da vareta ${g.nome}`, c, [
      ponto(false, -10, -5), ponto(false, -4, -10), ponto(true, 6, -10), ponto(true, 13, -5), ponto(true, 13, 5), ponto(true, 6, 10), ponto(false, -4, 10), ponto(false, -10, 5),
    ], '10', `${sinal} * ${fenda}`, az, ESTRUTURA, 2 * g.n);
    const rebite: FormaCorpo = { tipo: 'revolucao', angulo: '360', segmentos: '12', perfil: { tipo: 'poligono', pontos: [['0', '-2'], ['6', '-2'], ['6', '1'], ['4', '3'], ['0', '3.5']] } };
    const rebites: Corpo = {
      ...corpo(`rebite${g.id}`, 'Rebite do apoio', 'conexao', rebite, [
        `${c.cx} + cos(${az}) * ${rr} - sin(${az}) * ${sinal} * (${fenda} + 5)`, `${c.cy} + sin(${az}) * ${rr} + cos(${az}) * ${sinal} * (${fenda} + 5)`, `zPonta + ${zr}`,
      ], METAL, [`-90 * ${sinal}`, '0', az]),
      repetir: String(2 * g.n), ...(c.quando === undefined ? {} : { quando: c.quando }),
    };
    // Bolso costurado na borda do tecido, onde entra a ponta da vareta.
    const bolso = emPe(`bolso${g.id}`, 'Bolso da ponta da vareta', c, [
      [`${R} - 62`, 'hc * 62 / ' + R + ' - 24'], [`${R} - 9`, 'hc * 9 / ' + R + ' - 22'], [`${R} - 9`, 'hc * 9 / ' + R + ' - 1'], [`${R} - 62`, 'hc * 62 / ' + R + ' - 1'],
    ], `(${c.vareta} + 5)`, '0', g.az('i'), TECIDO, braco ? 1 : g.n);
    return [vareta, ripas, rebites, bolso];
  });
}

/** Coroa torneada com as forquilhas de aço onde as varetas giram. `z` é a altura do eixo das forquilhas. */
export function coroa(id: string, nome: string, c: Copa, z: string, material: string): Corpo[] {
  const R = 46;
  const q = c.quando === undefined ? {} : { quando: c.quando };
  const torneado: Ponto2[] = [['0', '-34'], [String(R - 12), '-34'], [String(R - 7), '-30'], [String(R - 9), '-16'], [String(R), '-11'], [String(R), '9'], [String(R - 6), '14'], ['0', '14']];
  const esp = `(${c.vareta} + 5)`;
  const forquilha: FormaCorpo = {
    tipo: 'extrusao', comprimento: esp, chanfrarArestas: '1',
    perfil: { tipo: 'poligono', pontos: [[String(R - 4), '-7'], [String(c.r0 + 12), '-8'], [String(c.r0 + 17), '-3'], [String(c.r0 + 17), '3'], [String(c.r0 + 12), '8'], [String(R - 4), '7']] },
  };
  return [
    { ...corpo(id, nome, 'conexao', { tipo: 'revolucao', angulo: '360', segmentos: '32', perfil: { tipo: 'poligono', pontos: torneado } }, [c.cx, c.cy, z], material), ...q },
    ...GRUPOS.map((g): Corpo => ({
      ...corpo(`${id}Forquilha${g.id}`, 'Forquilha de aço', 'conexao', forquilha,
        [`${c.cx} - sin(${g.az('i')}) * ${esp} / 2`, `${c.cy} + cos(${g.az('i')}) * ${esp} / 2`, z], METAL, ['90', '0', g.az('i')]),
      repetir: String(g.n), ...q,
    })),
  ];
}

const copaDe = (id: string, nome: string, m: MalhaTecido, c: Copa, quando: string, altura = 'hc', z = 'zPonta'): Corpo => ({
  ...corpo(id, nome, 'estofado', { tipo: 'malhaEditavel', largura: 'copaX - 16', profundidade: 'copaY - 16', altura, vertices: m.vertices, faces: m.faces, vincos: m.vincos, subdivisao: 1 },
    [`${c.cx} - (copaX - 16) / 2`, `${c.cy} - (copaY - 16) / 2`, z], TECIDO),
  quando: e(c.quando, quando),
});

/** Tecido: copa, respiro (a segunda copa, menor, presa só nas varetas) e aba opcional. */
export function tecido(c: Copa, aba?: string): Corpo[] {
  const resp = c.largo ? [M.RESPIRO_LARGO_OCT, M.RESPIRO_LARGO_QUAD] as const : [M.RESPIRO_OCT, M.RESPIRO_QUAD] as const;
  return [
    copaDe('copaOct', 'Copa de tecido', M.COBERTURA_OCT, c, OCT),
    copaDe('copaQuad', 'Copa de tecido', M.COBERTURA_QUAD, c, QUAD),
    copaDe('respiroOct', 'Respiro', resp[0], c, OCT),
    copaDe('respiroQuad', 'Respiro', resp[1], c, QUAD),
    ...(aba === undefined ? [] : [
      copaDe('abaOct', 'Aba', M.ABA_OCT, c, e(aba, OCT), '150', 'zPonta - 150'),
      copaDe('abaQuad', 'Aba', M.ABA_QUAD, c, e(aba, QUAD), '150', 'zPonta - 150'),
    ]),
  ];
}

// ───────────────────────── planta ─────────────────────────

/** Copa em planta, tracejada (passa acima do plano de corte): contorno de ponta a ponta e as varetas. */
export function copaEmPlanta(cx: string, cy: string): Primitivo2D[] {
  const pontas = Array.from({ length: 8 }, (_, k): [string, string] => {
    const a = (k * Math.PI) / 4;
    const eixo = k % 2 === 0;
    const f = eixo ? '1' : `(${QUAD} ? 1 : 0.70711)`;
    return [`${cx} + ${Math.round(Math.cos(a) * (eixo ? 1 : Math.SQRT2))} * ${f} * copaX / 2`, `${cy} + ${Math.round(Math.sin(a) * (eixo ? 1 : Math.SQRT2))} * ${f} * copaY / 2`];
  });
  return [
    { tipo: 'polilinha', pontos: pontas, fechada: true, tracejado: true },
    ...pontas.map((p): Primitivo2D => ({ tipo: 'linha', de: [cx, cy], ate: p, tracejado: true })),
  ];
}
