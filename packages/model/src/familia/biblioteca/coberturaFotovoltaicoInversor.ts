import type { Familia } from '../tipos.ts';
import type { Corpo, FormaCorpo, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { familiaAparelho, ligacaoDe } from './coberturaApoio.ts';
import { SEXTAVADO } from './coberturaFotovoltaicoCorpos.ts';
import { BRANCO, CINZA, corpoLivre, disco, FINO, frente, gabinete, GRAFITE, MEDIO, PRETO, VISOR } from './eletroFormas.ts';
import { linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';
import { comprimento, derivado, enumerado, inteiro } from './novosApoio.ts';

/*
 * Inversor solar de parede (string, sem bateria). Parede em y = 0 e corpo para -Y: suporte de chapa, dissipador de aletas em pé,
 * carcaça de alumínio fundido e tampa da frente. Embaixo, da esquerda para a direita: chave seccionadora CC, conectores MC4 das
 * séries, antena Wi-Fi na porta USB, comunicação com fio, saída CA e terra. L × A × P é o gabinete; conectores e cabos descem dele.
 */

const ALU = 'comp_aluminio';
const GALV = 'comp_aco_galv';
const Z = (h: string): string => `hInst + ${h}`;
/** Faces: fundo do dissipador, carcaça e tampa (a tampa vai até -P). */
const Y_ALETA = '(0 - 14)';
const Y_CARCACA = '(0 - P * 0.4)';
const Y_TAMPA = '(0 - P * 0.72)';

/** Aletas vistas de cima: pente de 26 dentes num sólido só, com a base colada na carcaça. */
const N_ALETAS = 26;
const aletas = (): Ponto2[] => {
  const w = '(L - 44)';
  const raiz = `${Y_CARCACA} + 4`;
  const pts: Ponto2[] = [['0 - (L - 44) / 2', `${Y_CARCACA} - 6`], ['(L - 44) / 2', `${Y_CARCACA} - 6`]];
  for (let k = N_ALETAS - 1; k >= 0; k--) {
    const u = `(0 - ${w} / 2 + (${w} - 2.4) * ${k} / ${N_ALETAS - 1})`;
    pts.push([`${u} + 2.4`, raiz], [`${u} + 2.4`, Y_ALETA], [u, Y_ALETA], [u, raiz]);
  }
  return pts;
};

/** Tampa vista de cima: quinas da frente em arco largo, o resto reto (a parte de trás encosta na carcaça). */
const contornoTampa = (): Ponto2[] => {
  const r = '(P * 0.17)';
  const arco = (sg: 1 | -1): Ponto2[] => [0, 1, 2, 3, 4, 5, 6].map((k): Ponto2 => {
    const c = Math.cos((k * Math.PI) / 12).toFixed(5); // units-ok: coeficiente de fórmula, dado fixo
    const sn = Math.sin((k * Math.PI) / 12).toFixed(5); // units-ok: coeficiente de fórmula, dado fixo
    return [sg === 1 ? `L / 2 - ${r} + ${r} * ${c}` : `0 - L / 2 + ${r} - ${r} * ${c}`, `0 - P + ${r} - ${r} * ${sn}`];
  });
  return [['L / 2', Y_TAMPA], ['0 - L / 2', Y_TAMPA], ...arco(-1), ...arco(1).reverse()];
};

const PARA_BAIXO: Ponto3 = ['180', '0', '0'];
const cil = (d: string, comprimento: string, segmentos = '20', aresta = '0'): FormaCorpo => ({ tipo: 'extrusao', perfil: segmentos === '6' ? SEXTAVADO(d) : { tipo: 'circulo', diametro: d, segmentos }, comprimento, arredondarArestas: aresta });
/** Cilindro que desce do fundo do gabinete a partir de `z0` (mm abaixo dele). */
const desce = (id: string, nome: string, x: string, y: string, z0: number, d: string, comp: string, material: string, seg = '20', extra: Partial<Corpo> = MEDIO): Corpo =>
  corpoLivre(id, nome, cil(d, comp, seg), [x, y, `hInst - ${z0}`], material, PARA_BAIXO, extra);

/** Posições embaixo do gabinete. CONFERIR: a ordem muda de um fabricante para outro. */
const Y_BOCAS = '(0 - P * 0.57)';
const X_CHAVE = '(L * 0.14)';
const xSerie = (k: string): string => `(L * 0.27 + (${k}) * 25)`;
const Y_MAIS = '(0 - P * 0.57 - 13)';
const Y_MENOS = '(0 - P * 0.57 + 13)';
const X_WIFI = '(L * 0.27 + series * 25 + 20)';
const X_COM = `(${X_WIFI} + 42)`;
const X_CA = '(L * 0.84)';
const X_TERRA = '(L * 0.95)';
const PONTA = 78;

const corposInversor = (): Corpo[] => [
  // Suporte: chapa parafusada na parede, com as abas onde o aparelho engancha.
  gabinete('suporte', 'Suporte de parede', 'L * 0.16', '0 - 3', Z('A * 0.52'), 'L * 0.68', '3', 'A * 0.34', '4', '0', GALV),
  gabinete('suporteAba', 'Suporte: aba de engate', 'i == 1 ? L * 0.2 : L * 0.68', '0 - 16', Z('A * 0.72'), 'L * 0.12', '14', '26', '2', '0', GALV, { ...MEDIO, repetir: '2' }),
  corpoLivre('suporteParafuso', 'Suporte: parafuso com bucha', cil('12', '5', '6'), ['L * (i == 1 || i == 3 ? 0.36 : 0.64)', '0 - 2.5', Z('A * (i < 3 ? 0.58 : 0.82)')], GALV, ['90', '0', '0'], { ...FINO, repetir: '4' }),

  corpoLivre('dissipador', 'Dissipador de aletas', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: aletas() }, comprimento: 'A - 36' }, ['L / 2', '0', Z('20')], ALU),
  gabinete('carcaca', 'Carcaça de alumínio fundido', '4', `${Y_TAMPA} + 2`, Z('3'), 'L - 8', `${Y_CARCACA} - ${Y_TAMPA} - 2`, 'A - 6', '10', '3', CINZA),
  gabinete('junta', 'Junta de vedação', '7', `${Y_TAMPA} - 2`, Z('6'), 'L - 14', '6', 'A - 12', '2', '0', PRETO),
  corpoLivre('tampa', 'Tampa da frente', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: contornoTampa() }, comprimento: 'A', arredondarArestas: '5' }, ['L / 2', '0', 'hInst'], BRANCO),

  // Painel preto no terço de baixo: três LEDs, visor e quatro teclas.
  frente('painel', 'Painel de operação', 'L / 2 - 66', Z('A * 0.19'), '132', '62', '1 - P', '1.8', '9', '0.6', PRETO),
  frente('visor', 'Visor', 'L / 2 - 30', Z('A * 0.19 + 17'), '60', '30', '0 - P - 0.5', '0.8', '2', '0', VISOR, MEDIO),
  ...([['energia', -14, 'comp_indicador_dps_ok_verde'], ['rede', 0, 'comp_indicador_dps_ok_verde'], ['falha', 14, 'comp_indicador_dps_falha_vermelho']] as const)
    .map(([id, dx, cor]) => disco(`led_${id}`, `LED de ${id}`, `L / 2 + (${dx})`, Z('A * 0.19 + 54'), '0 - P - 0.5', '4', '0.9', '0', cor, FINO)),
  disco('tecla', 'Tecla', 'L / 2 + (i - 2.5) * 16', Z('A * 0.19 + 9'), '0 - P - 0.5', '7', '0.8', '0', CINZA, { ...FINO, repetir: '4' }),
  gabinete('etiqueta', 'Etiqueta lateral de dados', 'L - 4.4', '0 - P * 0.66', Z('A * 0.3'), '0.8', 'P * 0.18', 'A * 0.16', '0', '0', 'comp_etiqueta_modulo_branca', FINO),

  // Chave seccionadora CC.
  desce('chaveBase', 'Chave seccionadora CC: base', X_CHAVE, Y_BOCAS, -6, '46', '12', PRETO, '32'),
  desce('chave', 'Chave seccionadora CC: manopla', X_CHAVE, Y_BOCAS, 6, '34', '20', 'comp_alavanca_preta', '24'),
  gabinete('chavePega', 'Chave seccionadora CC: pega', `${X_CHAVE} - 5`, `${Y_BOCAS} - 20`, 'hInst - 32', '10', '40', '22', '4', '1.5', 'comp_alavanca_vermelha', MEDIO),

  // Séries: par MC4 (positivo na frente, negativo atrás), com o toco do cabo.
  ...([['mais', 'positivo', Y_MAIS, 'comp_terminal_fase_vermelho'], ['menos', 'negativo', Y_MENOS, 'comp_terminal_fase_preto']] as const).flatMap(([id, nome, y, cor]) => {
    const x = xSerie('i - 1');
    const q = { ...MEDIO, repetir: 'series' };
    return [
      desce(`${id}Base`, `MC4 ${nome}: conector do painel`, x, y, -8, '22', '14', PRETO, '6', q),
      desce(`${id}Plugue`, `MC4 ${nome}: plugue do cabo`, x, y, 6, '17', '40', PRETO, '16', q),
      desce(`${id}Porca`, `MC4 ${nome}: porca`, x, y, 34, '20', '16', PRETO, '6', { ...FINO, repetir: 'series' }),
      desce(`${id}Cabo`, `MC4 ${nome}: cabo solar`, x, y, 46, '6', String(PONTA - 46), cor, '10', q),
    ];
  }),

  // Antena Wi-Fi na porta USB e tampa da porta de comunicação com fio.
  desce('usb', 'Porta USB', X_WIFI, Y_BOCAS, -6, '27', '12', PRETO, '24'),
  gabinete('wifi', 'Módulo Wi-Fi', `${X_WIFI} - 15`, `${Y_BOCAS} - 10`, 'hInst - 84', '30', '20', '80', '6', '4', GRAFITE, MEDIO),
  desce('wifiAnel', 'Módulo Wi-Fi: porca', X_WIFI, Y_BOCAS, 6, '33', '13', PRETO, '12', FINO),
  desce('com', 'Porta de comunicação RS485', X_COM, Y_BOCAS, -6, '27', '24', PRETO, '24'),
  desce('comCabo', 'Cabo de comunicação', X_COM, Y_BOCAS, 18, '7', String(PONTA - 18), CINZA, '10'),

  // Saída CA: conector com prensa-cabo.
  desce('caBase', 'Saída CA: flange', X_CA, Y_BOCAS, -6, 'dCa + 32', '14', PRETO, '32'),
  desce('caCorpo', 'Saída CA: conector', X_CA, Y_BOCAS, 8, 'dCa + 23', '34', PRETO, '24'),
  desce('caPorca', 'Saída CA: prensa-cabo', X_CA, Y_BOCAS, 42, 'dCa + 17', '18', PRETO, '6'),
  desce('caCabo', 'Saída CA: cabo', X_CA, Y_BOCAS, 60, 'dCa', String(PONTA - 60), 'comp_terminal_fase_preto', '16'),

  // Borne de terra externo.
  desce('terraParafuso', 'Borne de terra', X_TERRA, Y_BOCAS, -5, '12', '12', GALV, '6', MEDIO),
  desce('terraCabo', 'Cabo de terra', X_TERRA, Y_BOCAS, 7, '6', String(PONTA - 7), 'comp_fio_terra_verde_amarelo', '10'),
];

/** Planta: o aparelho visto de cima com o símbolo de conversor (diagonal, CC de um lado e CA do outro). */
const simboloInversor = (): Simbolo2D[] => {
  const h = '(P * 0.16)';
  const cx = 'L * 0.7';
  const cy = '0 - P * 0.34';
  return [simboloPlantaMovel(retanguloSuave('0', '0 - P', 'L', 'P', '12'), [
    linha('4', '4 - P', 'L - 4', '0 - 4'),
    linha('L * 0.16', '0 - P * 0.28', 'L * 0.42', '0 - P * 0.28'),
    linha('L * 0.16', '0 - P * 0.42', 'L * 0.42', '0 - P * 0.42', true),
    { tipo: 'polilinha', pontos: Array.from({ length: 13 }, (_, k): Ponto2 => [`${cx} + L * 0.26 * (${k} / 12 - 0.5)`, `${cy} - P * 0.36 + ${h} * sin(${k * 30})`]) },
  ])];
};

const cc = (k: number, polo: 'positivo' | 'negativo'): ReturnType<typeof ligacaoDe> =>
  ligacaoDe(`cc${k}_${polo}`, `Entrada CC da série ${k}: polo ${polo} (MC4)`, 'eletrica_forca', 'Fotovoltaico CC', 'entrada', [xSerie(String(k - 1)), polo === 'positivo' ? Y_MAIS : Y_MENOS, `hInst - ${PONTA}`], ['0', '0', '-1'], '6',
    { propriedades: { tensaoMaxima: 'tensaoMaxCc' }, ...(k > 1 ? { quando: `series >= ${k}` } : {}) });

export const FAMILIA_INVERSOR_SOLAR: Familia = familiaAparelho({
  id: 'fam_inversor_solar',
  nome: 'Inversor solar',
  categoria: 'dispositivo_eletrico',
  disciplina: 'eletrico',
  descricao: 'Inversor solar de parede ligado à rede, monofásico ou trifásico, de 3 a 12 kW: gabinete L × A × P com dissipador de aletas atrás, suporte de chapa, visor e LED. Embaixo ficam a chave seccionadora CC, os conectores MC4 das séries, a antena Wi-Fi, a comunicação, a saída CA e o terra. hInst é a altura da base do gabinete. Deixe 300 mm livres em cima e 500 mm dos lados e embaixo. CONFERIR: medidas, bitolas e afastamentos no manual do fabricante.',
  hospedagem: 'parede',
  parametros: [
    comprimento('L', 'Largura', 402, 360, 560, 1),
    comprimento('A', 'Altura', 477, 320, 620, 1),
    comprimento('P', 'Profundidade', 148, 130, 260, 1),
    comprimento('hInst', 'Altura de instalação (piso → base)', 1300, 500, 3000, 10),
    enumerado('fases', 'Ligação à rede', 'mono', [['mono', 'Monofásico (F + N ou 2F)'], ['tri', 'Trifásico']], 'tipo'),
    inteiro('series', 'Entradas CC (séries)', 2, 1, 4, 'tipo'),
    { id: 'potencia', nome: 'Potência nominal CA (W)', tipo: 'numero', escopo: 'tipo', padrao: 5000, min: 1000, max: 15000, passo: 100, grupo: 'Elétrica' },
    { id: 'tensao', nome: 'Tensão da rede (V)', tipo: 'enum', escopo: 'tipo', padrao: 220, grupo: 'Elétrica', opcoes: [{ valor: 220, rotulo: '220 V' }, { valor: 380, rotulo: '380 V' }] },
    { id: 'tensaoMaxCc', nome: 'Tensão máxima de entrada CC (V)', tipo: 'numero', escopo: 'tipo', padrao: 600, min: 400, max: 1100, passo: 10, grupo: 'Elétrica' },
    derivado('dCa', 'Diâmetro do cabo CA', 'fases == "tri" ? 18 : 13'),
  ],
  corpos: corposInversor(),
  ligacoes: [
    ...[1, 2, 3, 4].flatMap((k) => [cc(k, 'positivo'), cc(k, 'negativo')]),
    ligacaoDe('eletroduto_cc', 'Eletroduto dos cabos CC que descem do telhado', 'eletroduto', 'Eletrodutos', 'entrada', [`${xSerie('(series - 1) / 2')}`, Y_BOCAS, `hInst - ${PONTA}`], ['0', '0', '-1'], '32'),
    ligacaoDe('eletroduto_ca', 'Eletroduto da saída CA', 'eletroduto', 'Eletrodutos', 'saida', [X_CA, Y_BOCAS, `hInst - ${PONTA}`], ['0', '0', '-1'], '32'),
    // O ponto de força CA fica na boca do prensa-cabo, dentro do eletroduto.
    ligacaoDe('ca', 'Saída CA para o quadro', 'eletrica_forca', 'Elétrica', 'saida', [X_CA, Y_BOCAS, 'hInst - 60'], ['0', '0', '-1'], 'dCa', { propriedades: { potencia: 'potencia', tensao: 'tensao' } }),
    ligacaoDe('comunicacao', 'Comunicação RS485', 'eletrica_dados', 'Dados', 'ambos', [X_COM, Y_BOCAS, `hInst - ${PONTA}`], ['0', '0', '-1'], '7'),
    ligacaoDe('terra', 'Aterramento', 'eletrica_forca', 'Aterramento', 'ambos', [X_TERRA, Y_BOCAS, `hInst - ${PONTA}`], ['0', '0', '-1'], '6'),
  ],
  simbolos: simboloInversor(),
  ifc: { classe: 'IFCTRANSFORMER', tipoPredefinido: 'INVERTER' },
  tipos: [
    { id: 'mono5', nome: 'Monofásico 5 kW (402 × 477 × 148)', valores: { L: 402, A: 477, P: 148, fases: 'mono', series: 2, potencia: 5000, tensao: 220, tensaoMaxCc: 600 } },
    { id: 'mono3', nome: 'Monofásico 3 kW, compacto (375 × 350 × 160)', valores: { L: 375, A: 350, P: 160, fases: 'mono', series: 2, potencia: 3000, tensao: 220, tensaoMaxCc: 500 } },
    { id: 'mono8', nome: 'Monofásico 8 kW (380 × 440 × 167)', valores: { L: 380, A: 440, P: 167, fases: 'mono', series: 3, potencia: 8000, tensao: 220, tensaoMaxCc: 600 } },
    { id: 'tri12', nome: 'Trifásico 12 kW em 220 V (400 × 520 × 241)', valores: { L: 400, A: 520, P: 241, fases: 'tri', series: 4, potencia: 12000, tensao: 220, tensaoMaxCc: 800 } },
  ],
  tipoPadrao: 'mono5',
});
