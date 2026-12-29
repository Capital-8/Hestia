import type { Corpo } from '../tiposCorpo.ts';
import {
  FACE,
  FRENTE_MODULO,
  JANELA_CENTRAL_4X2,
  JANELA_TECLAS_4X2,
  JANELA_TOMADA_4X2,
  MAT_CONTATO,
  MAT_METAL,
  MAT_MODULO_VERMELHO,
  MAT_PLACA_BRANCA,
  MAT_PRETO_FURO,
  MAT_BRANCO_MODULO,
  anelar,
  cond,
  corposChapaPlaca,
  faceModulo,
  furo,
  furosTomada,
  led,
  opDetalhe,
  redondo,
  retalho,
  teclasFixas,
  teclasRepetidas,
  type JanelaPlaca,
  type OpcoesSlot,
} from './pecasEletricasPlacas.ts';

/*
 * Corpos dos módulos encaixados e das placas com um módulo ou dois módulos: tomada 10 A e 20 A, dupla, teclas 1/2/3, tomada
 * com interruptor, bipolar, dimerizador, sensor, campainha, TV, dados, telefone, saída de cabo, cego e pulsador com luz.
 * A face preenche a janela (ou a célula da grade 3 × 2 da placa 4×4) e avança até dentro da caixa; o detalhe visível fica
 * ligeiramente à frente da face, recuado em relação à frente da placa. A face é branca em 127 V e vermelha em 220 V; o LED
 * laranja é opcional.
 */

const INTERRUPTOR_LIKE = new Set(['tecla', 'tecla2', 'tecla3', 'bipolar', 'dimmer', 'pulsador', 'sensor']);
const TOMADA_LIKE = new Set(['tomada10', 'tomada20', 'tomada_dupla', 'tomada_interruptor']);

/** Dimensões da célula 3 × 2 da janela 4×4 (70% da placa) e centro da posição `slot` (1 a 6). */
export function celula4x4(slot: number): { x: string; z: string; largura: string; altura: string } {
  const col = (slot - 1) % 3;
  const linha = Math.floor((slot - 1) / 3);
  const x = col === 1 ? 'L / 2' : `L / 2 + ${col - 1} * (L * 0.70 / 3)`;
  const z = linha === 0 ? 'hInst + A / 2 + A * 0.70 / 4' : 'hInst + A / 2 - A * 0.70 / 4';
  return { x, z, largura: 'L * 0.70 / 3', altura: 'A * 0.70 / 2' };
}

/** Janela da placa 4×2 de um só módulo conforme o tipo (teclas 57% × 57% ou tomada/comunicação 58% × 30%). */
export function janelaDoModuloUnico(tipo: string): JanelaPlaca {
  if (INTERRUPTOR_LIKE.has(tipo)) return JANELA_TECLAS_4X2;
  if (TOMADA_LIKE.has(tipo)) return JANELA_TOMADA_4X2;
  return JANELA_CENTRAL_4X2;
}

/** Detalhe sobre a face: `recuo` mm à frente do plano `frente` do módulo. */
function ySobre(op: OpcoesSlot, recuo: number): string {
  return `(${op.frente ?? FRENTE_MODULO}) - ${recuo}`;
}

/** Célula cega lisa (tampa) que preenche por inteiro uma posição sem módulo. */
export function corposTampa4x4(slots: readonly number[], moderno: boolean): Corpo[] {
  return slots.flatMap((slot) => {
    const c = celula4x4(slot);
    return faceModulo({ prefixo: `tampaPosicao${slot}`, ...c, moderno });
  });
}

/** Módulo tomada 2P+T (10 A ou 20 A) ou tomada dupla dentro de um módulo. */
export function corposModuloTomada(op: OpcoesSlot, corrente: 10 | 20, dupla = false): Corpo[] {
  const base = faceModulo(op);
  if (dupla) {
    const larg = op.largura ?? '24';
    const alt = op.altura ?? '40';
    const alto = `(${op.z}) + (${alt}) * 0.24`;
    const baixo = `(${op.z}) - (${alt}) * 0.24`;
    const dx = `(${larg}) * 0.16`;
    const dz = `(${alt}) * 0.10`;
    return [
      ...base,
      furo(op, 'pino1_e', `(${op.x}) - (${dx})`, `(${alto}) + (${dz})`, '3.2'),
      furo(op, 'pino1_d', `(${op.x}) + (${dx})`, `(${alto}) + (${dz})`, '3.2'),
      furo(op, 'terra1', op.x, `(${alto}) - (${dz})`, '3.2'),
      furo(op, 'pino2_e', `(${op.x}) - (${dx})`, `(${baixo}) + (${dz})`, '3.2'),
      furo(op, 'pino2_d', `(${op.x}) + (${dx})`, `(${baixo}) + (${dz})`, '3.2'),
      furo(op, 'terra2', op.x, `(${baixo}) - (${dz})`, '3.2'),
      ...led(op),
    ];
  }
  return [...base, ...furosTomada(op, corrente), ...led(op)];
}

/** Módulo interruptor com 1, 2 ou 3 teclas (a face fica atrás das teclas e as teclas preenchem a janela). */
export function corposModuloTeclas(op: OpcoesSlot, quantidade: 1 | 2 | 3): Corpo[] {
  const faceOp: OpcoesSlot = { ...op, frente: '-4.2' };
  return [...faceModulo(faceOp), ...teclasFixas(op, quantidade), ...led(op)];
}

/** Módulo tomada com interruptor (tomada na parte superior e tecla na inferior). */
export function corposModuloTomadaInterruptor(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  const larg = op.largura ?? '24';
  const alt = op.altura ?? '40';
  const zTomada = `(${op.z}) + (${alt}) * 0.18`;
  const teclaZ = `(${op.z}) - (${alt}) * 0.22`;
  const tecla = op.moderno === false
    ? [retalho(`${op.prefixo}_tecla`, 'Tecla do interruptor', 'tampa', op.x, ySobre(op, 0.4), teclaZ, `(${larg}) * 0.66`, `(${alt}) * 0.32`, '0.4', MAT_PLACA_BRANCA, '0', FACE, { ...(op.quando !== undefined ? { quando: op.quando } : {}), ...(op.repetir !== undefined ? { repetir: op.repetir } : {}) })]
    : [
        retalho(`${op.prefixo}_tecla_clara`, 'Tecla do interruptor (127 V)', 'tampa', op.x, ySobre(op, 0.4), teclaZ, `(${larg}) * 0.66`, `(${alt}) * 0.32`, '0.4', MAT_PLACA_BRANCA, '0', FACE, { quando: cond(op.quando, 'tensao == 127')!, ...(op.repetir !== undefined ? { repetir: op.repetir } : {}) }),
        retalho(`${op.prefixo}_tecla_vermelha`, 'Tecla do interruptor (220 V)', 'tampa', op.x, ySobre(op, 0.4), teclaZ, `(${larg}) * 0.66`, `(${alt}) * 0.32`, '0.4', MAT_MODULO_VERMELHO, '0', FACE, { quando: cond(op.quando, 'tensao == 220')!, ...(op.repetir !== undefined ? { repetir: op.repetir } : {}) }),
      ];
  return [...base, ...furosTomada({ ...op, prefixo: `${op.prefixo}_t` }, 10, zTomada), ...tecla, ...led(op)];
}

/** Módulo interruptor bipolar: tecla larga com dois traços de polo. */
export function corposModuloBipolar(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  const larg = op.largura ?? '24';
  const alt = op.altura ?? '40';
  const w = `(${larg}) * 0.72`;
  const h = `(${alt}) * 0.74`;
  const chave = op.moderno === false
    ? [retalho(`${op.prefixo}_tecla`, 'Tecla bipolar', 'tampa', op.x, ySobre(op, 0.35), op.z, w, h, '0.35', MAT_PLACA_BRANCA, '0', FACE, { ...(op.quando !== undefined ? { quando: op.quando } : {}), ...(op.repetir !== undefined ? { repetir: op.repetir } : {}) })]
    : [
        retalho(`${op.prefixo}_tecla_clara`, 'Tecla bipolar (127 V)', 'tampa', op.x, ySobre(op, 0.35), op.z, w, h, '0.35', MAT_PLACA_BRANCA, '0', FACE, { quando: cond(op.quando, 'tensao == 127')!, ...(op.repetir !== undefined ? { repetir: op.repetir } : {}) }),
        retalho(`${op.prefixo}_tecla_vermelha`, 'Tecla bipolar (220 V)', 'tampa', op.x, ySobre(op, 0.35), op.z, w, h, '0.35', MAT_MODULO_VERMELHO, '0', FACE, { quando: cond(op.quando, 'tensao == 220')!, ...(op.repetir !== undefined ? { repetir: op.repetir } : {}) }),
      ];
  return [
    ...base,
    ...chave,
    redondo(`${op.prefixo}_traco1`, 'Traço de polo 1', 'generico', `(${op.x}) - (${larg}) * 0.08`, ySobre(op, 0.5), op.z, '1.2', '0.15', MAT_PRETO_FURO, '8', FACE, opDetalhe(op)),
    redondo(`${op.prefixo}_traco2`, 'Traço de polo 2', 'generico', `(${op.x}) + (${larg}) * 0.08`, ySobre(op, 0.5), op.z, '1.2', '0.15', MAT_PRETO_FURO, '8', FACE, opDetalhe(op)),
    ...led(op),
  ];
}

/** Módulo dimerizador com botão giratório e aro. */
export function corposModuloDimmer(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  const larg = op.largura ?? '24';
  const alt = op.altura ?? '40';
  const menor = `min(${larg}, ${alt})`;
  return [
    ...base,
    anelar(`${op.prefixo}_aro`, 'Aro do botão giratório', op.x, ySobre(op, 0.25), op.z, `(${menor}) * 0.52`, `(${menor}) * 0.40`, '0.25', MAT_PRETO_FURO, FACE, opDetalhe(op)),
    redondo(`${op.prefixo}_botao`, 'Botão giratório', 'tampa', op.x, ySobre(op, 0.42), op.z, `(${menor}) * 0.36`, '0.17', MAT_BRANCO_MODULO, '12', FACE, opDetalhe(op)),
    redondo(`${op.prefixo}_marca`, 'Marca do botão', 'generico', `(${op.x}) + (${larg}) * 0.09`, ySobre(op, 0.5), `(${op.z}) + (${alt}) * 0.06`, '1.4', '0.08', MAT_PRETO_FURO, '8', FACE, opDetalhe(op)),
    ...led(op),
  ];
}

/** Módulo sensor de presença com lente e núcleo óptico. */
export function corposModuloSensor(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  const larg = op.largura ?? '24';
  const alt = op.altura ?? '40';
  const menor = `min(${larg}, ${alt})`;
  return [
    ...base,
    redondo(`${op.prefixo}_lente`, 'Lente do sensor', 'visor', op.x, ySobre(op, 0.3), op.z, `(${menor}) * 0.38`, '0.3', MAT_BRANCO_MODULO, '12', FACE, opDetalhe(op)),
    redondo(`${op.prefixo}_nucleo`, 'Núcleo da lente', 'generico', op.x, ySobre(op, 0.45), `(${op.z}) - (${alt}) * 0.04`, `(${menor}) * 0.14`, '0.15', MAT_PRETO_FURO, '8', FACE, opDetalhe(op)),
    ...led(op),
  ];
}

/** Módulo campainha (cigarra) com grade circular e três rasgos. */
export function corposModuloCampainha(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  const larg = op.largura ?? '24';
  const alt = op.altura ?? '40';
  const menor = `min(${larg}, ${alt})`;
  return [
    ...base,
    redondo(`${op.prefixo}_grade`, 'Grade da campainha', 'tampa', op.x, ySobre(op, 0.22), op.z, `(${menor}) * 0.38`, '0.22', MAT_PRETO_FURO, '12', FACE, opDetalhe(op)),
    retalho(`${op.prefixo}_rasgo1`, 'Rasgo da grade 1', 'generico', op.x, ySobre(op, 0.34), `(${op.z}) + (${alt}) * 0.10`, `(${menor}) * 0.22`, '1.2', '0.12', MAT_METAL, '0', FACE, opDetalhe(op)),
    retalho(`${op.prefixo}_rasgo2`, 'Rasgo da grade 2', 'generico', op.x, ySobre(op, 0.34), op.z, `(${menor}) * 0.22`, '1.2', '0.12', MAT_METAL, '0', FACE, opDetalhe(op)),
    retalho(`${op.prefixo}_rasgo3`, 'Rasgo da grade 3', 'generico', op.x, ySobre(op, 0.34), `(${op.z}) - (${alt}) * 0.10`, `(${menor}) * 0.22`, '1.2', '0.12', MAT_METAL, '0', FACE, opDetalhe(op)),
    ...led(op),
  ];
}

/** Módulo tomada de TV: conector coaxial com aro metálico e pino central. */
export function corposModuloTv(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  const larg = op.largura ?? '24';
  const alt = op.altura ?? '40';
  const menor = `min(${larg}, ${alt})`;
  return [
    ...base,
    redondo(`${op.prefixo}_poco`, 'Poço do conector de TV', 'generico', op.x, ySobre(op, 0.2), op.z, `(${menor}) * 0.28`, '0.2', MAT_PRETO_FURO, '12', FACE, opDetalhe(op)),
    anelar(`${op.prefixo}_aro`, 'Aro metálico do conector de TV', op.x, ySobre(op, 0.35), op.z, `(${menor}) * 0.33`, `(${menor}) * 0.24`, '0.15', MAT_METAL, FACE, opDetalhe(op)),
    redondo(`${op.prefixo}_pino`, 'Pino central do conector de TV', 'generico', op.x, ySobre(op, 0.5), op.z, `(${menor}) * 0.10`, '0.15', MAT_CONTATO, '8', FACE, opDetalhe(op)),
    ...led(op),
  ];
}

/** Módulo tomada de dados RJ45: janela escura com quatro contatos dourados visíveis. */
export function corposModuloDados(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  const larg = op.largura ?? '24';
  const alt = op.altura ?? '40';
  const contatos: Corpo[] = [];
  for (let k = 0; k < 4; k++) {
    const x = `(${op.x}) + (${larg}) * ${(-0.09 + k * 0.06).toFixed(2)}`; // units-ok: número dentro de fórmula paramétrica da família
    contatos.push(retalho(`${op.prefixo}_contato${k + 1}`, `Contato ${k + 1}`, 'generico', x, ySobre(op, 0.35), `(${op.z}) - (${alt}) * 0.10`, `(${larg}) * 0.04`, `(${alt}) * 0.16`, '0.15', MAT_CONTATO, '0', FACE, opDetalhe(op)));
  }
  return [
    ...base,
    retalho(`${op.prefixo}_janela`, 'Janela RJ45', 'generico', op.x, ySobre(op, 0.2), `(${op.z}) + (${alt}) * 0.03`, `(${larg}) * 0.62`, `(${alt}) * 0.34`, '0.2', MAT_PRETO_FURO, '0', FACE, opDetalhe(op)),
    ...contatos,
    ...led(op),
  ];
}

/** Módulo tomada de telefone: janela menor com contatos. */
export function corposModuloTelefone(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  const larg = op.largura ?? '24';
  const alt = op.altura ?? '40';
  return [
    ...base,
    retalho(`${op.prefixo}_janela`, 'Janela de telefone', 'generico', op.x, ySobre(op, 0.2), `(${op.z}) + (${alt}) * 0.03`, `(${larg}) * 0.46`, `(${alt}) * 0.28`, '0.2', MAT_PRETO_FURO, '0', FACE, opDetalhe(op)),
    retalho(`${op.prefixo}_contato1`, 'Contato 1', 'generico', `(${op.x}) - (${larg}) * 0.10`, ySobre(op, 0.35), `(${op.z}) - (${alt}) * 0.08`, `(${larg}) * 0.05`, `(${alt}) * 0.14`, '0.15', MAT_CONTATO, '0', FACE, opDetalhe(op)),
    retalho(`${op.prefixo}_contato2`, 'Contato 2', 'generico', `(${op.x}) + (${larg}) * 0.04`, ySobre(op, 0.35), `(${op.z}) - (${alt}) * 0.08`, `(${larg}) * 0.05`, `(${alt}) * 0.14`, '0.15', MAT_CONTATO, '0', FACE, opDetalhe(op)),
    ...led(op),
  ];
}

/** Módulo saída de cabo: passa-cabo com anel e furo central. */
export function corposModuloCabo(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  const larg = op.largura ?? '24';
  const alt = op.altura ?? '40';
  const menor = `min(${larg}, ${alt})`;
  return [
    ...base,
    anelar(`${op.prefixo}_anel`, 'Anel do passa-cabo', op.x, ySobre(op, 0.25), op.z, `(${menor}) * 0.36`, `(${menor}) * 0.24`, '0.25', MAT_METAL, FACE, opDetalhe(op)),
    redondo(`${op.prefixo}_furo`, 'Furo do passa-cabo', 'generico', op.x, ySobre(op, 0.3), op.z, `(${menor}) * 0.22`, '0.2', MAT_PRETO_FURO, '8', FACE, opDetalhe(op)),
    ...led(op),
  ];
}

/** Módulo cego: tampa lisa (sem relevo) que preenche a posição. */
export function corposModuloCego(op: OpcoesSlot): Corpo[] {
  return faceModulo(op);
}

/** Módulo pulsador com luz: botão redondo e LED laranja. */
export function corposModuloPulsador(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  const larg = op.largura ?? '24';
  const alt = op.altura ?? '40';
  const menor = `min(${larg}, ${alt})`;
  const botao = op.moderno === false
    ? [redondo(`${op.prefixo}_botao`, 'Botão pulsador', 'tampa', op.x, ySobre(op, 0.4), `(${op.z}) + (${alt}) * 0.06`, `(${menor}) * 0.36`, '0.16', MAT_BRANCO_MODULO, '12', FACE, opDetalhe(op))]
    : [
        redondo(`${op.prefixo}_botao_claro`, 'Botão pulsador (127 V)', 'tampa', op.x, ySobre(op, 0.4), `(${op.z}) + (${alt}) * 0.06`, `(${menor}) * 0.36`, '0.16', MAT_BRANCO_MODULO, '12', FACE, { ...opDetalhe(op), quando: cond(op.quando, 'tensao == 127')! }),
        redondo(`${op.prefixo}_botao_vermelho`, 'Botão pulsador (220 V)', 'tampa', op.x, ySobre(op, 0.4), `(${op.z}) + (${alt}) * 0.06`, `(${menor}) * 0.36`, '0.16', MAT_MODULO_VERMELHO, '12', FACE, { ...opDetalhe(op), quando: cond(op.quando, 'tensao == 220')! }),
      ];
  return [...base, ...botao, ...led(op)];
}

/** Placa 4×2 de um único módulo (tomada, interruptor ou ponto de comunicação) com a caixa traseira reaproveitada. */
export function corposPlacaComModulo(tipo: string, moderno = true): Corpo[] {
  const janela = janelaDoModuloUnico(tipo);
  const op: OpcoesSlot = {
    prefixo: 'modulo',
    x: 'L / 2',
    z: `hInst + A / 2 + (${janela.dz})`,
    largura: janela.largura,
    altura: janela.altura,
    moderno,
  };
  return [...corposChapaPlaca({ janela, barras: true }), ...corposPorTipo(tipo, op)];
}

function corposPorTipo(tipo: string, op: OpcoesSlot): Corpo[] {
  switch (tipo) {
    case 'tomada10': return corposModuloTomada(op, 10);
    case 'tomada20': return corposModuloTomada(op, 20);
    case 'tomada_dupla': return corposModuloTomada(op, 10, true);
    case 'tecla': return corposModuloTeclas(op, 1);
    case 'tecla2': return corposModuloTeclas(op, 2);
    case 'tecla3': return corposModuloTeclas(op, 3);
    case 'tomada_interruptor': return corposModuloTomadaInterruptor(op);
    case 'bipolar': return corposModuloBipolar(op);
    case 'dimmer': return corposModuloDimmer(op);
    case 'sensor': return corposModuloSensor(op);
    case 'campainha': return corposModuloCampainha(op);
    case 'tv': return corposModuloTv(op);
    case 'dados': return corposModuloDados(op);
    case 'telefone': return corposModuloTelefone(op);
    case 'cabo': return corposModuloCabo(op);
    case 'cego': return corposModuloCego(op);
    case 'pulsador': return corposModuloPulsador(op);
    default: return faceModulo(op);
  }
}

/** Exporta o construtor por chave para o configurador escolher o módulo de cada posição. */
export function corposModuloPorTipo(tipo: string, op: OpcoesSlot): Corpo[] {
  return corposPorTipo(tipo, op);
}

/** Duas posições empilhadas (cima e baixo) na placa 4×2, dentro da janela 57% × 57%, sem sobreposição. */
function celulasDuas4x2(): [
  { x: string; z: string; largura: string; altura: string },
  { x: string; z: string; largura: string; altura: string },
] {
  const largura = 'L * 0.57';
  const altura = 'A * 0.57 / 2 - 1';
  const dz = 'A * 0.57 / 4 + 0.5';
  return [
    { x: 'L / 2', z: `hInst + A / 2 + (${dz})`, largura, altura },
    { x: 'L / 2', z: `hInst + A / 2 - (${dz})`, largura, altura },
  ];
}

/** Espelho 4×2 de duas posições empilhadas, com o preenchimento central entre os dois módulos. */
function chapaDuasPosicoes4x2(): Corpo[] {
  return [
    ...corposChapaPlaca({ janela: JANELA_TECLAS_4X2, barras: true }),
    retalho('espelhoPreenchimentoMeio', 'Preenchimento central do espelho', 'tampa', 'L / 2', '-5.9', 'hInst + A / 2', 'L * 0.57', '2', '5.9', MAT_PLACA_BRANCA, '0', FACE),
  ];
}

/** Tomada simples (10 A ou 20 A) em placa 4×2 ou tomada dupla em duas posições empilhadas na mesma placa 4×2. */
export function corposTomadaPlaca(opcoes: { dupla: boolean; corrente: 10 | 20; moderno: boolean }): Corpo[] {
  const { dupla, corrente, moderno } = opcoes;
  if (!dupla) {
    const janela = JANELA_TOMADA_4X2;
    const op: OpcoesSlot = {
      prefixo: 't1',
      x: 'L / 2',
      z: `hInst + A / 2 + (${janela.dz})`,
      largura: janela.largura,
      altura: janela.altura,
      moderno,
    };
    return [...corposChapaPlaca({ janela, barras: true }), ...corposModuloTomada(op, corrente)];
  }
  const [topo, base] = celulasDuas4x2();
  return [
    ...chapaDuasPosicoes4x2(),
    ...corposModuloTomada({ prefixo: 't1', ...topo, moderno }, corrente),
    ...corposModuloTomada({ prefixo: 't2', ...base, moderno }, corrente),
  ];
}

/** Interruptor de 1 a 3 teclas na placa 4×2; o número de teclas vem do parâmetro `teclas` (ou de L nos legados). */
export function corposInterruptorPlaca(moderno: boolean, teclasExpr?: string): Corpo[] {
  const janela = JANELA_TECLAS_4X2;
  const op: OpcoesSlot = {
    prefixo: 'interruptor',
    x: 'L / 2',
    z: 'hInst + A / 2',
    largura: janela.largura,
    altura: janela.altura,
    moderno,
  };
  const faceOp: OpcoesSlot = { ...op, frente: '-4.2' };
  const nTeclas = teclasExpr ?? (moderno ? 'teclas' : 'clamp(round((L - 60) / 20), 1, 3)');
  return [
    ...corposChapaPlaca({ janela, barras: true }),
    ...faceModulo(faceOp),
    ...teclasRepetidas(op, nTeclas),
    ...led(op),
  ];
}

/** Tomada com interruptor em placa 4×2: tecla em cima e tomada embaixo, sem sobrepor. */
export function corposTomadaInterruptorPlaca(moderno: boolean): Corpo[] {
  const [topo, base] = celulasDuas4x2();
  return [
    ...chapaDuasPosicoes4x2(),
    ...corposModuloTeclas({ prefixo: 's1', ...topo, moderno }, 1),
    ...corposModuloTomada({ prefixo: 't1', ...base, moderno }, 10),
  ];
}

/** Placas de comunicação/sensor de parede em placa 4×2 de um módulo. */
export function corposComunicacaoPlaca(tipo: 'tv' | 'dados' | 'telefone' | 'sensor', moderno: boolean): Corpo[] {
  return corposPlacaComModulo(tipo, moderno);
}
