import type { Corpo } from '../tiposCorpo.ts';
import {
  FACE,
  FACE_TECLA,
  MAT_CONTATO,
  MAT_METAL,
  MAT_MODULO_VERMELHO,
  MAT_PLACA_BRANCA,
  MAT_PRETO_FURO,
  MAT_BRANCO_MODULO,
  anelar,
  cond,
  corposEspelhoBase,
  faceModulo,
  furo,
  furosTomada,
  led,
  opDetalhe,
  redondo,
  retalho,
  teclasFixas,
  teclasRepetidas,
  type OpcoesSlot,
} from './pecasEletricasPlacas.ts';

/*
 * Corpos dos módulos encaixados (um módulo = 25 mm de largura) e das placas com um módulo ou dois módulos: tomada 10 A
 * e 20 A, dupla, teclas 1/2/3, tomada com interruptor, bipolar, dimerizador, sensor, campainha, TV, dados, telefone,
 * saída de cabo, cego e pulsador com luz. A face é branca em 127 V e vermelha em 220 V; o LED laranja é opcional.
 */

/** Módulo tomada 2P+T (10 A ou 20 A) ou tomada dupla dentro de um módulo. */
export function corposModuloTomada(op: OpcoesSlot, corrente: 10 | 20, dupla = false): Corpo[] {
  const base = faceModulo(op);
  if (dupla) {
    const alto = `(${op.z}) + 9`;
    const baixo = `(${op.z}) - 9`;
    return [
      ...base,
      furo(op, 'pino1_e', `(${op.x}) - 5`, `(${alto}) + 3`, '3.2'),
      furo(op, 'pino1_d', `(${op.x}) + 5`, `(${alto}) + 3`, '3.2'),
      furo(op, 'terra1', op.x, `(${alto}) - 3`, '3.2'),
      furo(op, 'pino2_e', `(${op.x}) - 5`, `(${baixo}) + 3`, '3.2'),
      furo(op, 'pino2_d', `(${op.x}) + 5`, `(${baixo}) + 3`, '3.2'),
      furo(op, 'terra2', op.x, `(${baixo}) - 3`, '3.2'),
      ...led(op),
    ];
  }
  return [...base, ...furosTomada(op, corrente), ...led(op)];
}

/** Módulo interruptor com 1, 2 ou 3 teclas. */
export function corposModuloTeclas(op: OpcoesSlot, quantidade: 1 | 2 | 3): Corpo[] {
  return [...faceModulo(op), ...teclasFixas(op, quantidade), ...led(op)];
}

/** Módulo tomada com interruptor (tomada na parte superior e tecla na inferior). */
export function corposModuloTomadaInterruptor(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  const zTomada = `(${op.z}) + 8`;
  const teclaZ = `(${op.z}) - 10`;
  const tecla = op.moderno === false
    ? [retalho(`${op.prefixo}_tecla`, 'Tecla do interruptor', 'tampa', op.x, '-10', teclaZ, '18', '14', '4', MAT_PLACA_BRANCA, '2', FACE_TECLA, { arred: '1', ...(op.quando !== undefined ? { quando: op.quando } : {}), ...(op.repetir !== undefined ? { repetir: op.repetir } : {}) })]
    : [
        retalho(`${op.prefixo}_tecla_clara`, 'Tecla do interruptor (127 V)', 'tampa', op.x, '-10', teclaZ, '18', '14', '4', MAT_PLACA_BRANCA, '2', FACE_TECLA, { arred: '1', quando: cond(op.quando, 'tensao == 127')!, ...(op.repetir !== undefined ? { repetir: op.repetir } : {}) }),
        retalho(`${op.prefixo}_tecla_vermelha`, 'Tecla do interruptor (220 V)', 'tampa', op.x, '-10', teclaZ, '18', '14', '4', MAT_MODULO_VERMELHO, '2', FACE_TECLA, { arred: '1', quando: cond(op.quando, 'tensao == 220')!, ...(op.repetir !== undefined ? { repetir: op.repetir } : {}) }),
      ];
  return [...base, ...furosTomada({ ...op, prefixo: `${op.prefixo}_t` }, 10, zTomada), ...tecla, ...led(op)];
}

/** Módulo interruptor bipolar: tecla larga com dois traços de polo. */
export function corposModuloBipolar(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  const extra = { arred: '1' };
  const chave = op.moderno === false
    ? [retalho(`${op.prefixo}_tecla`, 'Tecla bipolar', 'tampa', op.x, '-10', op.z, '18', '28', '4', MAT_PLACA_BRANCA, '2', FACE_TECLA, { ...extra, ...(op.quando !== undefined ? { quando: op.quando } : {}), ...(op.repetir !== undefined ? { repetir: op.repetir } : {}) })]
    : [
        retalho(`${op.prefixo}_tecla_clara`, 'Tecla bipolar (127 V)', 'tampa', op.x, '-10', op.z, '18', '28', '4', MAT_PLACA_BRANCA, '2', FACE_TECLA, { ...extra, quando: cond(op.quando, 'tensao == 127')!, ...(op.repetir !== undefined ? { repetir: op.repetir } : {}) }),
        retalho(`${op.prefixo}_tecla_vermelha`, 'Tecla bipolar (220 V)', 'tampa', op.x, '-10', op.z, '18', '28', '4', MAT_MODULO_VERMELHO, '2', FACE_TECLA, { ...extra, quando: cond(op.quando, 'tensao == 220')!, ...(op.repetir !== undefined ? { repetir: op.repetir } : {}) }),
      ];
  return [
    ...base,
    ...chave,
    redondo(`${op.prefixo}_traco1`, 'Traço de polo 1', 'generico', `(${op.x}) - 3`, '-10', op.z, '1.2', '1', MAT_PRETO_FURO, '8', FACE, opDetalhe(op)),
    redondo(`${op.prefixo}_traco2`, 'Traço de polo 2', 'generico', `(${op.x}) + 3`, '-10', op.z, '1.2', '1', MAT_PRETO_FURO, '8', FACE, opDetalhe(op)),
    ...led(op),
  ];
}

/** Módulo dimerizador com botão giratório e aro. */
export function corposModuloDimmer(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  return [
    ...base,
    anelar(`${op.prefixo}_aro`, 'Aro do botão giratório', op.x, '-10', op.z, '18', '14', '2', MAT_PRETO_FURO, FACE, opDetalhe(op)),
    redondo(`${op.prefixo}_botao`, 'Botão giratório', 'tampa', op.x, '-12', op.z, '14', '4', MAT_BRANCO_MODULO, '20', FACE, opDetalhe(op)),
    redondo(`${op.prefixo}_marca`, 'Marca do botão', 'generico', `(${op.x}) + 3`, '-13', `(${op.z}) + 2`, '1.4', '1', MAT_PRETO_FURO, '8', FACE, opDetalhe(op)),
    ...led(op),
  ];
}

/** Módulo sensor de presença com lente e núcleo óptico. */
export function corposModuloSensor(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  return [
    ...base,
    redondo(`${op.prefixo}_lente`, 'Lente do sensor', 'visor', op.x, '-10', op.z, '16', '4', MAT_BRANCO_MODULO, '20', FACE, opDetalhe(op)),
    redondo(`${op.prefixo}_nucleo`, 'Núcleo da lente', 'generico', op.x, '-11', `(${op.z}) - 2`, '5', '1', MAT_PRETO_FURO, '12', FACE, opDetalhe(op)),
    ...led(op),
  ];
}

/** Módulo campainha (cigarra) com grade circular e três rasgos. */
export function corposModuloCampainha(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  return [
    ...base,
    redondo(`${op.prefixo}_grade`, 'Grade da campainha', 'tampa', op.x, '-10', op.z, '16', '3', MAT_PRETO_FURO, '20', FACE, opDetalhe(op)),
    retalho(`${op.prefixo}_rasgo1`, 'Rasgo da grade 1', 'generico', op.x, '-11', `(${op.z}) + 4`, '9', '1.2', '1', MAT_METAL, '0.5', FACE, opDetalhe(op)),
    retalho(`${op.prefixo}_rasgo2`, 'Rasgo da grade 2', 'generico', op.x, '-11', op.z, '9', '1.2', '1', MAT_METAL, '0.5', FACE, opDetalhe(op)),
    retalho(`${op.prefixo}_rasgo3`, 'Rasgo da grade 3', 'generico', op.x, '-11', `(${op.z}) - 4`, '9', '1.2', '1', MAT_METAL, '0.5', FACE, opDetalhe(op)),
    ...led(op),
  ];
}

/** Módulo tomada de TV: conector coaxial com aro metálico e pino central. */
export function corposModuloTv(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  return [
    ...base,
    redondo(`${op.prefixo}_poco`, 'Poço do conector de TV', 'generico', op.x, '-10', op.z, '12', '1', MAT_PRETO_FURO, '16', FACE, opDetalhe(op)),
    anelar(`${op.prefixo}_aro`, 'Aro metálico do conector de TV', op.x, '-10', op.z, '14', '10', '3', MAT_METAL, FACE, opDetalhe(op)),
    redondo(`${op.prefixo}_pino`, 'Pino central do conector de TV', 'generico', op.x, '-11', op.z, '4', '2', MAT_CONTATO, '12', FACE, opDetalhe(op)),
    ...led(op),
  ];
}

/** Módulo tomada de dados RJ45: janela escura com quatro contatos dourados visíveis. */
export function corposModuloDados(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  const contatos: Corpo[] = [];
  for (let k = 0; k < 4; k++) {
    const x = `(${op.x}) + (${-4.5 + k * 3})`;
    contatos.push(retalho(`${op.prefixo}_contato${k + 1}`, `Contato ${k + 1}`, 'generico', x, '-10.5', `(${op.z}) - 4`, '1.4', '5', '1', MAT_CONTATO, '0.4', FACE, opDetalhe(op)));
  }
  return [
    ...base,
    retalho(`${op.prefixo}_janela`, 'Janela RJ45', 'generico', op.x, '-10', `(${op.z}) + 1`, '16', '12', '2', MAT_PRETO_FURO, '1.5', FACE, opDetalhe(op)),
    ...contatos,
    ...led(op),
  ];
}

/** Módulo tomada de telefone: janela menor com contatos. */
export function corposModuloTelefone(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  return [
    ...base,
    retalho(`${op.prefixo}_janela`, 'Janela de telefone', 'generico', op.x, '-10', `(${op.z}) + 1`, '12', '10', '2', MAT_PRETO_FURO, '1.5', FACE, opDetalhe(op)),
    retalho(`${op.prefixo}_contato1`, 'Contato 1', 'generico', `(${op.x}) - 3`, '-10.5', `(${op.z}) - 3`, '1.4', '5', '1', MAT_CONTATO, '0.4', FACE, opDetalhe(op)),
    retalho(`${op.prefixo}_contato2`, 'Contato 2', 'generico', `(${op.x}) + 1`, '-10.5', `(${op.z}) - 3`, '1.4', '5', '1', MAT_CONTATO, '0.4', FACE, opDetalhe(op)),
    ...led(op),
  ];
}

/** Módulo saída de cabo: passa-cabo com anel e furo central. */
export function corposModuloCabo(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  return [
    ...base,
    anelar(`${op.prefixo}_anel`, 'Anel do passa-cabo', op.x, '-10', op.z, '16', '10', '3', MAT_METAL, FACE, opDetalhe(op)),
    redondo(`${op.prefixo}_furo`, 'Furo do passa-cabo', 'generico', op.x, '-10.5', op.z, '10', '1', MAT_PRETO_FURO, '16', FACE, opDetalhe(op)),
    ...led(op),
  ];
}

/** Módulo cego: tampa lisa com friso discreto. */
export function corposModuloCego(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  return [
    ...base,
    retalho(`${op.prefixo}_friso`, 'Friso da tampa cega', 'generico', op.x, '-9', op.z, '14', '26', '1', MAT_PLACA_BRANCA, '2', FACE, opDetalhe(op)),
  ];
}

/** Módulo pulsador com luz: botão redondo e LED laranja. */
export function corposModuloPulsador(op: OpcoesSlot): Corpo[] {
  const base = faceModulo(op);
  const botao = op.moderno === false
    ? [redondo(`${op.prefixo}_botao`, 'Botão pulsador', 'tampa', op.x, '-10', `(${op.z}) + 3`, '12', '4', MAT_BRANCO_MODULO, '16', FACE, opDetalhe(op))]
    : [
        redondo(`${op.prefixo}_botao_claro`, 'Botão pulsador (127 V)', 'tampa', op.x, '-11', `(${op.z}) + 3`, '12', '4', MAT_BRANCO_MODULO, '16', FACE, { ...opDetalhe(op), quando: cond(op.quando, 'tensao == 127')! }),
        redondo(`${op.prefixo}_botao_vermelho`, 'Botão pulsador (220 V)', 'tampa', op.x, '-11', `(${op.z}) + 3`, '12', '4', MAT_MODULO_VERMELHO, '16', FACE, { ...opDetalhe(op), quando: cond(op.quando, 'tensao == 220')! }),
      ];
  return [...base, ...botao, ...led(op)];
}

/** Placa 4×2/4×4 com um único módulo (tomada, interruptor ou ponto de comunicação) e caixa traseira reutilizada. */
export function corposPlacaComModulo(tipo: string, moderno = true): Corpo[] {
  const op: OpcoesSlot = { prefixo: 'modulo', x: 'L / 2', z: 'hInst + A / 2', moderno };
  return [...corposEspelhoBase(), ...corposPorTipo(tipo, op)];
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

/** Tomada simples (10 A ou 20 A) ou dupla, com caixa traseira e face por tensão. */
export function corposTomadaPlaca(opcoes: { dupla: boolean; corrente: 10 | 20; moderno: boolean }): Corpo[] {
  const base = corposEspelhoBase();
  const moderno = opcoes.moderno;
  if (!opcoes.dupla) {
    return [...base, ...corposModuloTomada({ prefixo: 't1', x: 'L / 2', z: 'hInst + A / 2', moderno }, opcoes.corrente)];
  }
  return [
    ...base,
    ...corposModuloTomada({ prefixo: 't1', x: 'L / 2 - 13', z: 'hInst + A / 2', moderno }, opcoes.corrente),
    ...corposModuloTomada({ prefixo: 't2', x: 'L / 2 + 13', z: 'hInst + A / 2', moderno }, opcoes.corrente),
  ];
}

/** Interruptor de 1 a 3 teclas (o número sai de L, como nos tipos legados simples/duplo/triplo). */
export function corposInterruptorPlaca(moderno: boolean): Corpo[] {
  const op: OpcoesSlot = { prefixo: 'interruptor', x: 'L / 2', z: 'hInst + A / 2', moderno };
  const nTeclas = 'clamp(round((L - 60) / 20), 1, 3)';
  return [...corposEspelhoBase(), ...faceModulo(op), ...teclasRepetidas(op, nTeclas), ...led(op)];
}

/** Tomada com interruptor em uma placa 4×2 (dois módulos encaixados). */
export function corposTomadaInterruptorPlaca(moderno: boolean): Corpo[] {
  return [
    ...corposEspelhoBase(),
    ...corposModuloTomada({ prefixo: 't1', x: 'L / 2 - 13', z: 'hInst + A / 2', moderno }, 10),
    ...corposModuloTeclas({ prefixo: 's1', x: 'L / 2 + 13', z: 'hInst + A / 2', moderno }, 1),
  ];
}

/** Ponto de comunicação: TV, dados, telefone ou sensor de presença. */
export function corposComunicacaoPlaca(tipo: 'tv' | 'dados' | 'telefone' | 'sensor', moderno: boolean): Corpo[] {
  return corposPlacaComModulo(tipo, moderno);
}
