import type { AncoraDesenhoSimbolo, DesenhoSimbolo, PrimitivoDesenhoSimbolo } from './conjuntosSimbolos.ts';

/*
 * Desenhos 2D de TAMANHO DE PAPEL para os símbolos elétricos e do preventivo que antes acompanhavam a escala da vista.
 * As medidas são milímetros de papel; o conjunto padrão do programa multiplica pela escala (1:50, 1:100) para virar
 * milímetro de modelo, então a planta e a prancha saem com o mesmo tamanho impresso. Nada aqui muda a família, o 3D,
 * os quantitativos ou o IFC: só a representação 2D. Os símbolos de caixa e painel usam o contorno mascarado (branco com
 * borda) para não deixar a projeção de baixo atravessar o desenho.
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
const contorno = (pontos: Pt[]): Pr => ({ tipo: 'preenchimento', pontos: pontos.map(([u, v]) => pt(u, v)), borda: true, preenchimento: false });

function pontosArco(cu: number, cv: number, raio: number, iniGraus: number, fimGraus: number, passos: number): Pt[] {
  const out: Pt[] = [];
  const total = Math.max(2, Math.ceil(passos));
  const ini = (iniGraus * Math.PI) / 180;
  const fim = (fimGraus * Math.PI) / 180;
  for (let i = 0; i < total; i++) {
    const a = ini + ((fim - ini) * i) / total;
    out.push(pt(cu + raio * Math.cos(a), cv + raio * Math.sin(a)));
  }
  return out;
}

/** Círculo vazio: um arco de 0 a 360 graus. */
function circulo(cu: number, cv: number, raio: number): Pr[] {
  return [arco(cu, cv, raio, 0, 360)];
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

/** Parede: encosto de 1,4 mm em v = 0 e haste de 0,8 mm para o ambiente. */
function encostoParede(): Pr[] {
  return [linha(-0.7, 0, 0.7, 0), linha(0, 0, 0, 0.8)];
}

/** Ponto de dados: triângulo hachurado de 2,72 × 2,44 mm sobre a haste (encosto total 3,24 mm). */
function pontoDados(): [string, DesenhoSimbolo] {
  const meiaBase = 1.36;
  const altura = 2.44;
  const hatch: Pr[] = [];
  for (let k = 1; k <= 4; k++) {
    const dx = r((meiaBase * k) / 5);
    const vTop = r(0.8 + altura * (1 - k / 5));
    hatch.push(linha(dx, 0.8, dx, vTop));
  }
  return desenho('fam_ponto_dados', 'Ponto de dados', [
    ...encostoParede(),
    contorno([[-meiaBase, 0.8], [meiaBase, 0.8], [0, 3.24]]),
    linha(0, 0.8, 0, 3.24),
    ...hatch,
  ], 'fundo-centro');
}

/** Ponto de telefone: triângulo de 2,8 × 2,4 mm com haste central e círculo de 0,56 mm. */
function pontoTelefone(): [string, DesenhoSimbolo] {
  return desenho('fam_ponto_telefone', 'Ponto de telefone', [
    ...encostoParede(),
    contorno([[0, 0.8], [1.4, 3.2], [-1.4, 3.2]]),
    linha(-0.96, 2.44, 0.96, 2.44),
    ...circulo(0, 1.88, 0.28),
  ], 'fundo-centro');
}

/** Símbolo de parede do preventivo: máscara retangular de `largura × altura` (mm de papel) com a sigla no centro. */
function incParede(chave: string, nome: string, sigla: string, largura: number, altura: number): [string, DesenhoSimbolo] {
  const x = largura / 2;
  const y = altura / 2;
  return desenho(chave, nome, [
    contorno([[-x, -y], [x, -y], [x, y], [-x, y]]),
    texto(0, 0, sigla),
  ], 'centro');
}

/** Detector de teto: círculo de 3,2 mm de papel com a sigla no centro (texto >= 1,4 mm de papel dentro do contorno). */
function incDetector(chave: string, nome: string, sigla: string): [string, DesenhoSimbolo] {
  return desenho(chave, nome, [
    contorno(pontosArco(0, 0, 1.6, 0, 360, 32)),
    texto(0, 0, sigla),
  ], 'centro');
}

/** Extintor: círculo de 4,6 mm de papel com a sigla no centro (texto >= 1,4 mm de papel dentro do contorno). */
function incExtintor(chave: string, nome: string, sigla: string): [string, DesenhoSimbolo] {
  return desenho(chave, nome, [
    contorno(pontosArco(0, 0, 2.3, 0, 360, 32)),
    texto(0, 0, sigla),
  ], 'centro');
}

const DESENHOS: Array<[string, DesenhoSimbolo]> = [
  // Elétrico: 1:50 de referência, com mínimo legível (caixa 3 × 1,5 mm; spot 3 mm).
  desenho('fam_caixa_4x2', 'Caixa de embutir 4×2', [
    contorno([[-1.5, -0.75], [1.5, -0.75], [1.5, 0.75], [-1.5, 0.75]]),
    linha(-1.5, -0.75, 1.5, 0.75),
    ...circulo(0, 0, 0.3),
  ], 'centro'),
  desenho('fam_luz_spot_embutir', 'Spot de embutir', [
    ...circulo(0, 0, 1.5),
    ...circulo(0, 0, 0.75),
  ], 'centro'),
  desenho('fam_luz_plafon', 'Plafon redondo', circulo(0, 0, 4), 'centro'),
  desenho('fam_luz_piso', 'Luminária de piso', [
    ...circulo(0, 0, 3.5),
    ...circulo(0, 0, 2.5),
  ], 'centro'),
  desenho('fam_luz_pendente', 'Pendente cúpula', [
    ...circulo(0, 0, 2.4),
    linha(0, 0, 0, 3),
    linha(-1.2, 3, 1.2, 3),
  ], 'centro'),
  desenho('fam_luz_painel_led', 'Painel LED', [
    contorno([[-2.6, -2.6], [2.6, -2.6], [2.6, 2.6], [-2.6, 2.6]]),
    linha(-1.8, -1.8, 1.8, 1.8),
    linha(-1.8, 1.8, 1.8, -1.8),
  ], 'centro'),
  desenho('fam_luz_arandela', 'Arandela de parede', [
    ...encostoParede(),
    contorno([[-1.5, 2.0], [1.5, 2.0], [0.9, 3.5], [-0.9, 3.5]]),
    linha(0, 0.8, 0, 2.0),
    linha(-1.5, 2.0, 1.5, 2.0),
  ], 'fundo-centro'),
  desenho('fam_luz_fita_led', 'Fita LED', [
    linha(-3, 0, 3, 0),
    linha(-3, 0.8, 3, 0.8),
  ], 'centro'),
  desenho('fam_luz_lustre', 'Lustre', [
    ...circulo(0, 0, 1.6),
    linha(-2.4, 0, 2.4, 0),
    linha(0, -2.4, 0, 2.4),
  ], 'centro'),
  pontoDados(),
  pontoTelefone(),

  // Preventivo: 1:50 de referência e mínimo legível (contornos dimensionados para a sigla >= 1,4 mm de papel caber).
  incExtintor('fam_inc_extintor_pqs', 'Extintor de pó químico', 'PQS'),
  incExtintor('fam_inc_extintor_co2', 'Extintor de CO2', 'CO2'),
  incExtintor('fam_inc_extintor_agua', 'Extintor de água', 'AP'),
  incParede('fam_inc_hidrante_abrigo', 'Abrigo de hidrante', 'H', 12, 3.4),
  incParede('fam_inc_hidrante_mangotinho', 'Mangotinho', 'M', 10, 5),
  incParede('fam_inc_hidrante_recalque', 'Registro de recalque', 'RR', 8, 6),
  incDetector('fam_inc_detector_fumaca', 'Detector de fumaça', 'DF'),
  incDetector('fam_inc_detector_temperatura', 'Detector de temperatura', 'DT'),
  incParede('fam_inc_acionador_manual', 'Acionador manual de alarme', 'AM', 2.8, 2.8),
  incParede('fam_inc_avisador_sonoro', 'Avisador sonoro', 'AV', 2.8, 2),
  incParede('fam_inc_central_alarme', 'Central de alarme', 'CA', 6, 2),
  incParede('fam_inc_bloco_emergencia', 'Bloco de iluminação de emergência', 'BE', 6, 2),
  incParede('fam_inc_suporte_extintor', 'Suporte de extintor', 'SE', 6, 5),
  incParede('fam_inc_suporte_extintor#parede', 'Suporte de extintor de parede', 'SE', 6, 5),
  incParede('fam_inc_suporte_extintor#piso', 'Suporte de extintor de piso', 'SE', 6, 7),
];

/** Desenhos de papel que completam o conjunto padrão do programa (chaveados por id de família ou id#tipo). */
export const DESENHOS_SIMBOLOS_PAPEL: Record<string, DesenhoSimbolo> = Object.fromEntries(DESENHOS);
