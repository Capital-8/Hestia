import type { AncoraDesenhoSimbolo, DesenhoSimbolo, PrimitivoDesenhoSimbolo } from './conjuntosSimbolos.ts';
import { DESENHOS_SIMBOLOS_PAPEL } from './conjuntoSimbolosPapel.ts';
import { DESENHOS_PLACAS_MODULOS } from './familia/biblioteca/pecasEletricasModulosSimbolos.ts';

/*
 * Desenhos 2D do padrão do programa para instalações elétricas de planta. Medidas em milímetros de PAPEL: o conjunto
 * padrão usa a escala de papel, então o desenho mantém o tamanho na prancha e a âncora fica no ponto do modelo.
 * Ângulos em graus; círculos são arcos de 0 a 360; áreas cheias são preenchimentos com arcos aproximados por 24+
 * pontos. Nada aqui depende de fórmula da família: os desenhos são literais.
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
const texto = (u: number, v: number, t: string, altura = 1.8): Pr => ({ tipo: 'texto', posicao: pt(u, v), texto: t, altura: r(altura) });
const preenchimento = (pontos: Pt[]): Pr => ({ tipo: 'preenchimento', pontos: pontos.map(([u, v]) => pt(u, v)) });

function pontosArco(cu: number, cv: number, raio: number, iniGraus: number, fimGraus: number, passos: number, incluirFim = false): Pt[] {
  const out: Pt[] = [];
  const total = Math.max(2, Math.ceil(passos));
  const ini = (iniGraus * Math.PI) / 180;
  const fim = (fimGraus * Math.PI) / 180;
  const ultimo = incluirFim ? total : total - 1;
  for (let i = 0; i <= ultimo; i++) {
    const a = ini + ((fim - ini) * i) / total;
    out.push(pt(cu + raio * Math.cos(a), cv + raio * Math.sin(a)));
  }
  return out;
}

/** Círculo vazio: um arco de 0 a 360 graus. */
function circulo(cu: number, cv: number, raio: number): Pr[] {
  return [arco(cu, cv, raio, 0, 360)];
}

/** Círculo cheio aproximado (32 lados, acima do mínimo de 24 pontos). */
function circuloCheio(cu: number, cv: number, raio: number): Pt[] {
  return pontosArco(cu, cv, raio, 0, 360, 32);
}

/** Metade de círculo cheia entre dois ângulos (a corda é o diâmetro). */
function meiaLuaCheia(cu: number, cv: number, raio: number, iniGraus: number, fimGraus: number): Pt[] {
  return pontosArco(cu, cv, raio, iniGraus, fimGraus, 24, true);
}

function retangulo(u0: number, v0: number, u1: number, v1: number): Pr[] {
  return [
    linha(u0, v0, u1, v0),
    linha(u1, v0, u1, v1),
    linha(u1, v1, u0, v1),
    linha(u0, v1, u0, v0),
  ];
}

/** Haste de parede: traço de 3 mm sobre a parede (v = 0) e linha de 2,5 mm para o ambiente. */
function hasteParede(cu = 0, larguraBarra = 3, comprimento = 2.5): Pr[] {
  return [
    linha(cu - larguraBarra / 2, 0, cu + larguraBarra / 2, 0),
    linha(cu, 0, cu, comprimento),
  ];
}

function trianguloContorno(cu: number, vBase: number, comprimento: number, base: number): Pr[] {
  const esq = cu - base / 2;
  const dir = cu + base / 2;
  const ponta = vBase + comprimento;
  return [
    linha(esq, vBase, dir, vBase),
    linha(dir, vBase, cu, ponta),
    linha(cu, ponta, esq, vBase),
  ];
}

function trianguloCheio(cu: number, vBase: number, comprimento: number, base: number): Pt[] {
  return [pt(cu - base / 2, vBase), pt(cu + base / 2, vBase), pt(cu, vBase + comprimento)];
}

/** Metade do triângulo dividida pelo eixo da haste (u = 0). */
function trianguloMeioCheio(cu: number, vBase: number, comprimento: number, base: number): Pt[] {
  return [pt(cu, vBase), pt(cu + base / 2, vBase), pt(cu, vBase + comprimento)];
}

function trianguloTomada(cu: number, vBase: number, modo: 'vazio' | 'metade' | 'cheio'): Pr[] {
  const out = trianguloContorno(cu, vBase, 3.5, 3);
  if (modo === 'metade') out.push(preenchimento(trianguloMeioCheio(cu, vBase, 3.5, 3)));
  else if (modo === 'cheio') out.push(preenchimento(trianguloCheio(cu, vBase, 3.5, 3)));
  return out;
}

function desenho(chave: string, nome: string, primitivos: Pr[], ancora?: AncoraDesenhoSimbolo): [string, DesenhoSimbolo] {
  return [
    chave,
    {
      id: `desenho_${chave.replace(/#/g, '_')}`,
      nome,
      vistas: ['planta'],
      plano: 'xy',
      primitivos,
      ...(ancora ? { ancora } : {}),
      substituiGeometria: true,
    },
  ];
}

function tomadaSimples(chave: string, nome: string, modo: 'vazio' | 'metade' | 'cheio', especifica = false): [string, DesenhoSimbolo] {
  const primitivos: Pr[] = [
    ...hasteParede(),
    ...trianguloTomada(0, 2.5, modo),
  ];
  if (especifica) {
    primitivos.push(linha(-0.7, 0.9, 0.7, 0.9), linha(-0.7, 1.8, 0.7, 1.8));
  }
  return desenho(chave, nome, primitivos, 'fundo-centro');
}

function tomadaDupla(chave: string, nome: string, modo: 'vazio' | 'metade' | 'cheio'): [string, DesenhoSimbolo] {
  const centros = [-1.8, 1.8];
  return desenho(chave, nome, [
    linha(centros[0]! - 1.5, 0, centros[1]! + 1.5, 0),
    linha(centros[0]!, 0, centros[0]!, 2.5),
    linha(centros[1]!, 0, centros[1]!, 2.5),
    ...trianguloTomada(centros[0]!, 2.5, modo),
    ...trianguloTomada(centros[1]!, 2.5, modo),
  ], 'fundo-centro');
}

/** Traço de círculo cheio, usado em pontos e botões. */
function pontoCheio(cu: number, cv: number, raio: number): Pr {
  return preenchimento(circuloCheio(cu, cv, raio));
}

/** Hachura de diagonais dentro de um retângulo (retângulo hachurado). */
function hachuraDiagonais(u0: number, v0: number, u1: number, v1: number, passo = 0.9): Pr[] {
  const min = Math.min(u0, u1);
  const max = Math.max(u0, u1);
  const minV = Math.min(v0, v1);
  const maxV = Math.max(v0, v1);
  const out: Pr[] = [];
  for (let c = minV - max; c < maxV - min; c += passo) {
    const lo = Math.max(min, minV - c);
    const hi = Math.min(max, maxV - c);
    if (hi - lo < 1e-6) continue;
    out.push(linha(lo, lo + c, hi, hi + c));
  }
  return out;
}

function altoFalante(cu: number, cv: number): Pr[] {
  return [
    linha(cu - 1.3, cv - 0.45, cu - 0.55, cv - 0.45),
    linha(cu - 1.3, cv + 0.45, cu - 0.55, cv + 0.45),
    linha(cu - 1.3, cv - 0.45, cu - 1.3, cv + 0.45),
    linha(cu - 0.55, cv - 0.45, cu + 0.75, cv - 1.05),
    linha(cu + 0.75, cv - 1.05, cu + 0.75, cv + 1.05),
    linha(cu + 0.75, cv + 1.05, cu - 0.55, cv + 0.45),
  ];
}

function quadroGeral(): [string, DesenhoSimbolo] {
  return desenho('fam_quadro_geral', 'Quadro geral', [
    ...retangulo(-4, -2.5, 4, 2.5),
    linha(-4, -2.5, 4, 2.5),
    preenchimento([pt(-4, -2.5), pt(4, -2.5), pt(4, 2.5)]),
  ], 'centro');
}

function caixaTelefone(): [string, DesenhoSimbolo] {
  return desenho('fam_caixa_telefone', 'Caixa de telefone', [
    ...retangulo(-3, -2, 3, 2),
    ...hachuraDiagonais(-3, -2, 3, 2, 0.9),
  ], 'centro');
}

function refletor(): [string, DesenhoSimbolo] {
  const rOut = 2.5;
  const rIn = 1.2;
  const desloc: Pt = [0.4, 0.3];
  const externo = pontosArco(0, 0, rOut, 0, 360, 32, true);
  const interno = pontosArco(desloc[0], desloc[1], rIn, 0, 360, 24, true);
  // Anel fechado: os dois arcos começam e terminam no mesmo ângulo (0/360), então a emenda radial coincide e não sobra linha.
  const anel = [...externo, ...interno.reverse()];
  return desenho('fam_refletor', 'Refletor', [
    ...circulo(0, 0, rOut),
    ...circulo(desloc[0], desloc[1], rIn),
    preenchimento(anel),
  ], 'centro');
}

function saidaSom(chave: string, nome: string, teto: boolean): [string, DesenhoSimbolo] {
  if (teto) {
    return desenho(chave, nome, [
      ...circulo(0, 0, 2),
      ...altoFalante(0, 0),
    ], 'centro');
  }
  return desenho(chave, nome, [
    ...hasteParede(),
    ...circulo(0, 4.5, 2),
    ...altoFalante(0, 4.5),
  ], 'fundo-centro');
}

function relogio(chave: string, nome: string, teto: boolean): [string, DesenhoSimbolo] {
  if (teto) {
    return desenho(chave, nome, [
      ...circulo(0, 0, 2),
      linha(0, 0, 0, 1.2),
      linha(0, 0, 0.95, 0),
    ], 'centro');
  }
  return desenho(chave, nome, [
    ...hasteParede(),
    ...circulo(0, 4.5, 2),
    linha(0, 4.5, 0, 5.7),
    linha(0, 4.5, 0.95, 4.5),
  ], 'fundo-centro');
}

function tomadaPiso(): [string, DesenhoSimbolo] {
  return desenho('fam_tomada_piso', 'Tomada de piso', [
    ...retangulo(-3, -3, 3, 3),
    ...trianguloContorno(0, -1.5, 3.5, 3),
  ], 'centro');
}

function caixaPassagemPiso(): [string, DesenhoSimbolo] {
  return desenho('fam_caixa_passagem_piso', 'Caixa de passagem de piso', [
    ...retangulo(-3, -3, 3, 3),
    texto(0, 0, 'P'),
  ], 'centro');
}

function botaoCampainha(chave: string, nome: string, parede: boolean): [string, DesenhoSimbolo] {
  if (parede) {
    return desenho(chave, nome, [
      ...hasteParede(),
      ...circulo(0, 4.5, 2),
      pontoCheio(0, 4.5, 0.5),
    ], 'fundo-centro');
  }
  return desenho(chave, nome, [
    ...retangulo(-3, -3, 3, 3),
    ...circulo(0, 0, 2),
    pontoCheio(0, 0, 0.5),
  ], 'centro');
}

function campainha(): [string, DesenhoSimbolo] {
  return desenho('fam_campainha', 'Campainha', [
    ...hasteParede(),
    ...circulo(0, 4.5, 2),
    arco(2, 4.5, 0.8, -90, 90),
  ], 'fundo-centro');
}

function cigarra(): [string, DesenhoSimbolo] {
  return desenho('fam_cigarra', 'Cigarra', [
    ...hasteParede(),
    ...circulo(0, 4.5, 2),
    linha(1.7, 6.2, 2.5, 7.0),
    pontoCheio(3.0, 7.5, 0.4),
  ], 'fundo-centro');
}

function interruptorTomada(): [string, DesenhoSimbolo] {
  return desenho('fam_interruptor_tomada', 'Interruptor + tomada', [
    linha(-4.5, 0, 4.5, 0),
    linha(-2.5, 0, -2.5, 2.5),
    linha(2.5, 0, 2.5, 2.5),
    ...circulo(-2.5, 4.5, 2),
    ...trianguloTomada(2.5, 2.5, 'vazio'),
  ], 'fundo-centro');
}

const legDrawings: Array<[string, DesenhoSimbolo]> = [
  desenho('fam_interruptor_simples#duplo', 'Interruptor 2 teclas', [
    ...circulo(0, 0, 2),
    linha(0, -2, 0, 2),
  ], 'centro'),
  desenho('fam_interruptor_simples#triplo', 'Interruptor 3 teclas', [
    ...circulo(0, 0, 2),
    ...[0, 120, 240].map((g) => {
      const a = (g * Math.PI) / 180;
      return linha(0, 0, 2 * Math.cos(a), 2 * Math.sin(a));
    }),
  ], 'centro'),
  desenho('fam_interruptor_paralelo#intermediario', 'Interruptor intermediário', [
    ...circulo(0, 0, 2),
    preenchimento(meiaLuaCheia(0, 0, 2, 90, 270)),
  ], 'centro'),
  interruptorTomada(),
  tomadaPiso(),
  caixaPassagemPiso(),
  botaoCampainha('fam_botao_campainha_parede', 'Botão de campainha de parede', true),
  botaoCampainha('fam_botao_campainha_piso', 'Botão de campainha de piso', false),
  campainha(),
  cigarra(),
  quadroGeral(),
  caixaTelefone(),
  desenho('fam_medidor', 'Medidor', [
    ...retangulo(-4, -2.5, 4, 2.5),
    texto(0, 0, 'Med'),
  ], 'centro'),
  desenho('fam_ponto_luz_emergencia', 'Ponto de luz de emergência', [
    ...circulo(0, 0, 2),
    preenchimento(meiaLuaCheia(0, 0, 2, -45, 135)),
  ], 'centro'),
  refletor(),
  desenho('fam_lampada_sinalizacao', 'Lâmpada de sinalização', [
    ...circulo(0, 0, 2),
    linha(-1.4, -1.4, 1.4, 1.4),
    linha(-1.4, 1.4, 1.4, -1.4),
  ], 'centro'),
  desenho('fam_minuteria', 'Minuteria', [
    ...circulo(0, 0, 2),
    texto(0, 0, 'M'),
  ], 'centro'),
  saidaSom('fam_saida_som_teto', 'Saída de som de teto', true),
  saidaSom('fam_saida_som_parede', 'Saída de som de parede', false),
  relogio('fam_relogio_teto', 'Relógio de teto', true),
  relogio('fam_relogio_parede', 'Relógio de parede', false),
];

const treeDrawings: Array<[string, DesenhoSimbolo]> = [
  tomadaSimples('fam_tomada_2p_t#baixa', 'Tomada baixa', 'vazio'),
  tomadaSimples('fam_tomada_2p_t#media', 'Tomada média', 'metade'),
  tomadaSimples('fam_tomada_2p_t#alta', 'Tomada alta', 'cheio'),
  tomadaDupla('fam_tomada_dupla#baixa', 'Tomada dupla baixa', 'vazio'),
  tomadaDupla('fam_tomada_dupla#media', 'Tomada dupla média', 'metade'),
  tomadaDupla('fam_tomada_dupla#alta', 'Tomada dupla alta', 'cheio'),
  tomadaSimples('fam_tomada_especifica#baixa', 'Tomada de uso específico baixa', 'vazio', true),
  tomadaSimples('fam_tomada_especifica#media', 'Tomada de uso específico média', 'metade', true),
  tomadaSimples('fam_tomada_especifica#alta', 'Tomada de uso específico alta', 'cheio', true),
  desenho('fam_interruptor_simples', 'Interruptor simples', [
    ...hasteParede(),
    ...circulo(0, 4.5, 2),
  ], 'fundo-centro'),
  desenho('fam_interruptor_paralelo', 'Interruptor paralelo', [
    ...hasteParede(),
    ...circulo(0, 4.5, 2),
    pontoCheio(0, 4.5, 2),
  ], 'fundo-centro'),
  desenho('fam_ponto_tv', 'Ponto de TV', [
    ...hasteParede(),
    ...circulo(0, 4.5, 2),
    preenchimento(meiaLuaCheia(0, 4.5, 2, -90, 90)),
  ], 'fundo-centro'),
  desenho('fam_sensor_presenca', 'Sensor de presença', [
    ...hasteParede(),
    ...retangulo(-1.8, 2.5, 1.8, 5),
    texto(0, 3.75, 'SP'),
  ], 'fundo-centro'),
  desenho('fam_caixa_passagem', 'Caixa de passagem', [
    ...circulo(0, 2, 2),
    texto(0, 2, 'P'),
  ], 'fundo-centro'),
  desenho('fam_quadro_distribuicao_eletrico', 'Quadro de distribuição', [
    preenchimento([pt(-4, 0), pt(4, 0), pt(4, 2.5), pt(-4, 2.5)]),
    ...retangulo(-4, 0, 4, 2.5),
    linha(-4, -0.5, 4, -0.5),
  ], 'fundo-centro'),
  // De sobrepor: o mesmo retângulo, sem a linha paralela que marca o embutimento na parede.
  desenho('fam_quadro_distribuicao_eletrico#sobrepor', 'Quadro de distribuição de sobrepor', [
    preenchimento([pt(-4, 0), pt(4, 0), pt(4, 2.5), pt(-4, 2.5)]),
    ...retangulo(-4, 0, 4, 2.5),
  ], 'fundo-centro'),
  // Quadro geral: o retângulo dividido pela diagonal, metade cheia, com a mesma marca de embutir.
  desenho('fam_quadro_distribuicao_eletrico#geral', 'Quadro geral', [
    preenchimento([pt(-4, 0), pt(4, 0), pt(4, 2.5)]),
    ...retangulo(-4, 0, 4, 2.5),
    linha(-4, 0, 4, 2.5),
    linha(-4, -0.5, 4, -0.5),
  ], 'fundo-centro'),
  desenho('fam_quadro_distribuicao_eletrico#geral-sobrepor', 'Quadro geral de sobrepor', [
    preenchimento([pt(-4, 0), pt(4, 0), pt(4, 2.5)]),
    ...retangulo(-4, 0, 4, 2.5),
    linha(-4, 0, 4, 2.5),
  ], 'fundo-centro'),
  desenho('fam_luminaria_plafon_redondo', 'Plafon redondo', circulo(0, 0, 2.5), 'centro'),
  desenho('fam_luminaria_pendente', 'Pendente', [
    ...circulo(0, 0, 2.2),
    linha(0, 2.2, 0, 4),
    linha(-1.2, 4, 1.2, 4),
  ], 'centro'),
  desenho('fam_luminaria_spot_embutido', 'Spot embutido', [
    ...circulo(0, 0, 2.5),
    ...circulo(0, 0, 1.25),
  ], 'centro'),
  desenho('fam_luminaria_painel_led_quadrado', 'Painel LED quadrado', [
    ...retangulo(-2.5, -2.5, 2.5, 2.5),
    linha(-2.5, -2.5, 2.5, 2.5),
    linha(-2.5, 2.5, 2.5, -2.5),
  ], 'centro'),
  desenho('fam_luminaria_linear', 'Luminária linear', [
    ...retangulo(-3.5, -1.25, 3.5, 1.25),
    ...circulo(0, 0, 1),
  ], 'centro'),
  desenho('fam_luminaria_painel_led_retangular', 'Painel LED retangular', [
    ...retangulo(-3.5, -1.25, 3.5, 1.25),
    linha(-3.5, 0, 3.5, 0),
    linha(0, -1.25, 0, 1.25),
  ], 'centro'),
  desenho('fam_luminaria_arandela', 'Arandela', [
    ...hasteParede(),
    linha(-1.7, 2.8, 1.7, 2.8),
    linha(1.7, 2.8, 1.1, 4.3),
    linha(1.1, 4.3, -1.1, 4.3),
    linha(-1.1, 4.3, -1.7, 2.8),
    linha(0, 2.5, 0, 2.8),
  ], 'fundo-centro'),
];

/** Desenhos do padrão do programa, chaveados por id de família (ou `id#variante`). */
export const DESENHOS_ELETRICOS_PADRAO: Record<string, DesenhoSimbolo> = Object.fromEntries([
  ...treeDrawings,
  ...legDrawings,
  ...Object.entries(DESENHOS_SIMBOLOS_PAPEL),
  ...Object.entries(DESENHOS_PLACAS_MODULOS),
]);

/** Cópia rasa do mapa de desenhos do padrão (os desenhos em si são imutáveis por convenção). */
export function desenhosEletricosPadrao(): Record<string, DesenhoSimbolo> {
  return { ...DESENHOS_ELETRICOS_PADRAO };
}
