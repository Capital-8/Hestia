import type { AncoraDesenhoSimbolo, DesenhoSimbolo, PrimitivoDesenhoSimbolo } from '../../conjuntosSimbolos.ts';

/*
 * Desenhos 2D de TAMANHO DE PAPEL (mm) das placas e módulos elétricos novos (ficha elet-placas-modulos). O conjunto padrão
 * do programa multiplica pela escala da vista, então o mesmo desenho sai com o mesmo tamanho em 1:50 e 1:100. Âncoras e
 * medidas são literais próprios; nada é copiado de terceiros.
 */

type Pt = [number, number];
type Pr = PrimitivoDesenhoSimbolo;

const r = (n: number): number => {
  const v = Math.round(n * 1e6) / 1e6;
  return v === 0 ? 0 : v;
};
const pt = (u: number, v: number): Pt => [r(u), r(v)];
const linha = (u0: number, v0: number, u1: number, v1: number): Pr => ({ tipo: 'linha', de: pt(u0, v0), ate: pt(u1, v1) });
const arco = (cu: number, cv: number, raio: number, deGraus = 0, ateGraus = 360): Pr => ({ tipo: 'arco', centro: pt(cu, cv), raio: r(raio), deGraus, ateGraus });
const contorno = (pontos: Pt[]): Pr => ({ tipo: 'preenchimento', pontos: pontos.map(([u, v]) => pt(u, v)), borda: true, preenchimento: false });
const circulo = (cu: number, cv: number, raio: number): Pr[] => [arco(cu, cv, raio, 0, 360)];
const ponto = (cu: number, cv: number, raio: number): Pr => ({ tipo: 'preenchimento', pontos: Array.from({ length: 24 }, (_, k) => {
  const a = (2 * Math.PI * k) / 24;
  return pt(cu + raio * Math.cos(a), cv + raio * Math.sin(a));
}) });

function desenho(chave: string, nome: string, primitivos: Pr[], ancora: AncoraDesenhoSimbolo): [string, DesenhoSimbolo] {
  return [
    chave,
    {
      id: `desenho_${chave}`,
      nome,
      vistas: ['planta'],
      plano: 'xy',
      primitivos,
      ancora,
      substituiGeometria: true,
    },
  ];
}

/** Encosto na parede (1,4 mm) + haste de 0,8 mm para o ambiente, como os demais pontos de parede. */
const ENCOSTO: Pr[] = [linha(-0.7, 0, 0.7, 0), linha(0, 0, 0, 0.8)];

function tomadaComum(chave: string, nome: string): [string, DesenhoSimbolo] {
  return desenho(chave, nome, [
    ...ENCOSTO,
    contorno([[-1.2, 0.8], [1.2, 0.8], [0, 3.2]]),
    linha(0, 0.8, 0, 3.2),
  ], 'fundo-centro');
}

function tomadaHachurada(chave: string, nome: string): [string, DesenhoSimbolo] {
  const hatch: Pr[] = [];
  for (let k = 1; k <= 4; k++) {
    const dx = (1.2 * k) / 5;
    hatch.push(linha(dx, 0.8, dx, 0.8 + 2.4 * (1 - k / 5)));
  }
  return desenho(chave, nome, [
    ...ENCOSTO,
    contorno([[-1.2, 0.8], [1.2, 0.8], [0, 3.2]]),
    linha(0, 0.8, 0, 3.2),
    ...hatch,
  ], 'fundo-centro');
}

function interruptorComum(chave: string, nome: string, marcas: number): [string, DesenhoSimbolo] {
  const prims: Pr[] = [...ENCOSTO, ...circulo(0, 1.7, 0.9)];
  for (let k = 0; k < marcas; k++) {
    const u = marcas === 1 ? 0 : -0.45 + (0.9 * k) / Math.max(1, marcas - 1);
    prims.push(linha(u, 0.8, u, 2.6));
  }
  return desenho(chave, nome, prims, 'fundo-centro');
}

const DESENHOS: Array<[string, DesenhoSimbolo]> = [
  tomadaComum('fam_tomada_tv', 'Tomada de TV'),
  tomadaHachurada('fam_tomada_dados', 'Tomada de dados'),
  tomadaComum('fam_tomada_telefone', 'Tomada de telefone'),
  desenho('fam_tomada_cabo', 'Saída de cabo', [
    ...ENCOSTO,
    ...circulo(0, 1.7, 0.9),
    ...circulo(0, 1.7, 0.35),
  ], 'fundo-centro'),
  desenho('fam_tomada_cego', 'Módulo cego', [
    ...ENCOSTO,
    contorno([[-0.9, 0.8], [0.9, 0.8], [0.9, 2.6], [-0.9, 2.6]]),
    linha(-0.5, 1.7, 0.5, 1.7),
  ], 'fundo-centro'),
  desenho('fam_tomada_campainha', 'Campainha / cigarra', [
    ...ENCOSTO,
    ...circulo(0, 1.7, 0.9),
    arco(0.9, 1.7, 0.45, -90, 90),
  ], 'fundo-centro'),
  interruptorComum('fam_interruptor_dimmer', 'Interruptor dimerizador', 2),
  interruptorComum('fam_interruptor_bipolar', 'Interruptor bipolar', 2),
  interruptorComum('fam_interruptor_duplo', 'Interruptor duplo', 2),
  interruptorComum('fam_interruptor_triplo', 'Interruptor triplo', 3),
  desenho('fam_interruptor_pulsador', 'Pulsador com luz', [
    ...ENCOSTO,
    ...circulo(0, 1.7, 0.95),
    ponto(0, 1.7, 0.3),
  ], 'fundo-centro'),
  desenho('fam_sensor_presenca_placa', 'Sensor de presença em placa', [
    ...ENCOSTO,
    contorno([[-0.95, 0.8], [0.95, 0.8], [0.7, 2.4], [0, 3.0], [-0.7, 2.4]]),
    ...circulo(0, 1.8, 0.35),
  ], 'fundo-centro'),
  desenho('fam_placa_modular', 'Placa modular configurável', [
    contorno([[-1.2, 0], [1.2, 0], [1.2, 3.6], [-1.2, 3.6]]),
    linha(-1.2, 1.2, 1.2, 1.2),
    linha(-1.2, 2.4, 1.2, 2.4),
    ponto(-0.55, 0.6, 0.22),
    ponto(0.55, 0.6, 0.22),
  ], 'fundo-centro'),
];

/** Desenhos de papel das placas e módulos novos, registrados no conjunto padrão. */
export const DESENHOS_PLACAS_MODULOS: Record<string, DesenhoSimbolo> = Object.fromEntries(DESENHOS);
