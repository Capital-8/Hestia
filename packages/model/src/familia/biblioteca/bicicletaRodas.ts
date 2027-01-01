import type { Corpo, Perfil, Ponto2 } from '../tiposCorpo.ts';
import type { MatrizCircular } from '../transformacoes.ts';
import { BORRACHA, DE_LADO, DOIS_LADOS, EIXO_D, EIXO_T, em, emVolta, INOX, peca, PRETO, quando, transversal, tubo, X, type YZ } from './bicicletaApoio.ts';

/*
 * Rodas montadas como na oficina: cubo com dois flanges, 32 raios de 2 mm cruzados três vezes (em cada flange, metade puxa para a
 * frente e metade para trás), aro de parede dupla, pneu e, quando é o caso, o disco de freio.
 * Cruzamento 3: o furo do aro fica a 3 × 360° / 16 = 67,5° do furo do flange.
 */

const emVoltaDoEixo = (c: YZ, quantidade: number): MatrizCircular => ({ tipo: 'circular', quantidade: String(quantidade), eixo: 'x', centro: [X(0), c[0], c[1]] });

/** Seção do pneu: círculo de largura `pneu` que fecha nos talões do aro; a banda fica abaixo dos cravos. */
const PNEU: Perfil = {
  tipo: 'poligono',
  pontos: [-148, -122, -96, -70, -46, -24, 0, 24, 46, 70, 96, 122, 148].map((a): Ponto2 => {
    const c = Math.round(Math.cos((a * Math.PI) / 180) * 1e4) / 1e4;
    const s = Math.round(Math.sin((a * Math.PI) / 180) * 1e4) / 1e4;
    return [`aro / 2 + (pneu - cravo) / 2 + (pneu - cravo) / 2 * ${c}`, `(pneu - cravo) / 2 * ${s}`];
  }),
};

/** Aro de parede dupla: fundo estreito por dentro, laterais retas (pista de freio) e as abas que seguram o talão. */
const ARO: Perfil = {
  tipo: 'poligono',
  pontos: [['aro / 2 - 17', '-5'], ['aro / 2 - 9', '-aroLarg / 2'], ['aro / 2 + 6', '-aroLarg / 2'], ['aro / 2 - 3', '-aroLarg / 2 + 3'],
    ['aro / 2 - 3', 'aroLarg / 2 - 3'], ['aro / 2 + 6', 'aroLarg / 2'], ['aro / 2 - 9', 'aroLarg / 2'], ['aro / 2 - 17', '5']],
};

interface Cubo { flangeE: number; flangeD: number; raio: number; corpoR: number; meia: number }

const perfilCubo = ({ flangeE, flangeD, raio, corpoR, meia }: Cubo): Perfil => ({
  tipo: 'poligono',
  pontos: ([
    [0, -meia], [9, -meia], [9, -flangeD - 7], [corpoR + 2, -flangeD - 4], [raio + 3, -flangeD - 1.6], [raio + 3, -flangeD + 1.6], [corpoR + 2, -flangeD + 5], [corpoR, -flangeD + 14],
    [corpoR, flangeE - 14], [corpoR + 2, flangeE - 5], [raio + 3, flangeE - 1.6], [raio + 3, flangeE + 1.6], [corpoR + 3, flangeE + 4], [corpoR + 3, meia - 9], [9, meia - 7], [9, meia], [0, meia],
  ] as const).map(([r, x]): Ponto2 => [String(r), String(x)]),
});

/** Um dos quatro jogos de 8 raios: flange, furo de partida e sentido do cruzamento. */
const raios = (id: string, c: YZ, x: number, raio: number, furo: number, sentido: 1 | -1): Corpo => {
  const fora = Math.sign(x) * (sentido === 1 ? 1.8 : -1.8);
  return tubo(id, 'Raios (2 mm)', em(x + fora, emVolta(c, String(raio), String(furo))), em(x * 0.06, emVolta(c, 'aro / 2 - 15', String(furo + sentido * 67.5))), '2', INOX, { matriz: emVoltaDoEixo(c, 8) }, 8);
};

/** Só nos pneus largos; o pneu de cidade é liso. Um cravo no topo da roda, repetido 52 vezes na volta; `giro` deita o do ombro para o lado do pneu. */
const cravo = (id: string, c: YZ, x: string, perfil: Perfil, giro: string, desce: string, extra: Partial<Corpo> = {}): Corpo =>
  peca(id, 'Cravos da banda de rodagem', { tipo: 'extrusao', perfil, comprimento: 'cravo + 2' }, [x, c[0], `${c[1]} + rp - (${desce}) - cravo - 2`], BORRACHA, ['0', giro, '0'],
    { matriz: emVoltaDoEixo(c, 52), detalhe3d: ['fino'], quando: 'cravo > 0', ...extra });

/** Banda: no meio, um bloco em S (dois cravos desencontrados por cópia); em cada ombro, um cravo deitado. */
function banda(r: string, c: YZ): Corpo[] {
  const s = ([[0.19, -0.078], [0.19, 0.008], [0, 0.008], [0, 0.078], [-0.19, 0.078], [-0.19, -0.008], [0, -0.008], [0, -0.078]] as const).map(([u, v]): Ponto2 => [`pneu * ${u}`, `rp * ${v}`]);
  return [
    cravo(`${r}CravoMeio`, c, X(0), { tipo: 'poligono', pontos: s }, '0', 'pneu * 0.012 + rp * 0.003'),
    cravo(`${r}CravoOmbro`, c, X('pneu * 0.3'), { tipo: 'retangulo', largura: 'pneu * 0.14', altura: 'rp * 0.072' }, '38', 'pneu * 0.1', DOIS_LADOS),
  ];
}

const polar = (r: number, a: number): Ponto2 => [String(Math.round(r * Math.cos((a * Math.PI) / 180) * 100) / 100), String(Math.round(r * Math.sin((a * Math.PI) / 180) * 100) / 100)];

/** Disco de freio de 160 mm: borda ondulada, pista furada e seis braços inclinados até o cubo. */
export const DISCO: Perfil = {
  tipo: 'contorno',
  externo: { tipo: 'pontos', curva: false, pontos: Array.from({ length: 48 }, (_, k) => polar(k % 2 === 0 ? 80 : 77.6, k * 7.5)) },
  furos: [
    ...Array.from({ length: 6 }, (_, k) => ({
      tipo: 'pontos' as const, curva: false,
      pontos: [polar(27, k * 60 + 6), polar(29, k * 60 + 30), polar(40, k * 60 + 50), polar(61, k * 60 + 70), polar(61.5, k * 60 + 56), polar(61.5, k * 60 + 40), polar(61, k * 60 + 24), polar(44, k * 60 + 12)],
    })),
    ...Array.from({ length: 12 }, (_, k) => ({ tipo: 'pontos' as const, curva: false, pontos: [0, 90, 180, 270].map((a): Ponto2 => {
      const [cy, cz] = polar(k % 2 === 0 ? 68 : 72.5, k * 30);
      const [dy, dz] = polar(3, a);
      return [String(Number(cy) + Number(dy)), String(Number(cz) + Number(dz))];
    }) })),
  ],
};

function roda(r: 'd' | 't', c: YZ, cubo: Cubo, xDisco: number): Corpo[] {
  const nome = r === 'd' ? 'da frente' : 'de trás';
  return [
    peca(`${r}Pneu`, `Pneu ${nome}`, { tipo: 'revolucao', perfil: PNEU, angulo: '360', segmentos: '64' }, em(0, c), BORRACHA, DE_LADO),
    ...banda(r, c),
    peca(`${r}Aro`, `Aro ${nome}`, { tipo: 'revolucao', perfil: ARO, angulo: '360', segmentos: '64' }, em(0, c), 'corMetal', DE_LADO),
    peca(`${r}Cubo`, `Cubo ${nome}`, { tipo: 'revolucao', perfil: perfilCubo(cubo), angulo: '360', segmentos: '18' }, em(0, c), PRETO, DE_LADO),
    raios(`${r}RaioA`, c, cubo.flangeE, cubo.raio, 0, 1),
    raios(`${r}RaioB`, c, cubo.flangeE, cubo.raio, 22.5, -1),
    raios(`${r}RaioC`, c, -cubo.flangeD, cubo.raio, 11.25, 1),
    raios(`${r}RaioD`, c, -cubo.flangeD, cubo.raio, 33.75, -1),
    peca(`${r}Disco`, `Disco de freio ${nome}`, { tipo: 'extrusao', perfil: DISCO, comprimento: '1.8' }, em(xDisco - 0.9, c), INOX, DE_LADO, quando('freio == "disco"')),
    transversal(`${r}DiscoCubo`, 'Fixação do disco no cubo', c, xDisco - 3, '5', '48', PRETO, quando('freio == "disco"')),
  ];
}

/** Afastamento dos discos a partir do plano da bicicleta (cubos de 100 e 135 mm entre gancheiras). */
export const DISCO_D = 40;
export const DISCO_T = 52;

export const CORPOS_RODAS: Corpo[] = [
  ...roda('d', EIXO_D, { flangeE: 24, flangeD: 34, raio: 22, corpoR: 13, meia: 50 }, DISCO_D),
  ...roda('t', EIXO_T, { flangeE: 34, flangeD: 17.5, raio: 22, corpoR: 15, meia: 67.5 }, DISCO_T),
];
