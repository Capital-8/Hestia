import type { Corpo, FormaCorpo, Ponto3 } from '../tiposCorpo.ts';

/*
 * Builders paramétricos realistas para quadros elétricos, tomadas, interruptores, placas e caixas (ficha F7).
 * Todas as expressões usam apenas os parâmetros já declarados em cada família.
 */

const MEDIO_FINO: ('medio' | 'fino')[] = ['medio', 'fino'];
const EL = 'mat_eletro';
const CZ = 'mat_cinza_quadro';
const PR = 'mat_preto';
const CR = 'mat_cromado';
const VI = 'mat_vidro';
const PZ = 'mat_pvc_amarelo';
const FACE: Ponto3 = ['-90', '0', '0'];

function corpo(id: string, nome: string, papel: Corpo['papel'], forma: FormaCorpo, origem: Ponto3, material: string, rotacao?: Ponto3, vazio = false): Corpo {
  return {
    id,
    nome,
    papel,
    forma,
    quadro: { origem, ...(rotacao ? { rotacao } : {}) },
    material,
    ...(vazio ? { vazio: true } : {}),
    detalhe3d: MEDIO_FINO,
  };
}

/** Quadro de distribuição com moldura chanfrada, porta embutida, trinco cromado e visor de barramento. */
export function corposQuadroRealista(profExpr = 'P'): Corpo[] {
  return [
    corpo('caixa', 'Caixa do quadro', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L - 16', altura: 'A - 16', raioCanto: '6' },
      comprimento: `max(20, (${profExpr}) - 12)`,
    }, ['L / 2', '12', 'A / 2'], CZ, FACE),
    corpo('moldura', 'Moldura frontal', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: 'A', raioCanto: '10' },
      comprimento: '14',
      arredondarArestas: '4',
    }, ['L / 2', '0', 'A / 2'], CZ, FACE),
    corpo('portaRebaixo', 'Porta recuada', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L * 0.78', altura: 'A * 0.80', raioCanto: '6' },
      comprimento: '8',
      arredondarArestas: '2',
    }, ['L / 2', '-4', 'A / 2'], CZ, FACE),
    corpo('visorFume', 'Visor frontal', 'visor', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L * 0.56', altura: 'A * 0.24', raioCanto: '4' },
      comprimento: '6',
    }, ['L / 2', '-5', 'A * 0.58'], VI, FACE),
    corpo('fecho', 'Fecho da porta', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '18', altura: '46', raioCanto: '4' },
      comprimento: '10',
    }, ['L * 0.80', '-6', 'A * 0.48'], PR, FACE),
  ];
}

/** Espelho chanfrado + caixa traseira embutida comuns a tomadas, interruptores e placas de pontos. */
function espelhoBase(hBase: string): Corpo[] {
  // O espelho fica 6 mm à frente da face da parede (y = −6..4): o dispositivo colocado no ponto elétrico (frente em y = 0)
  // não pode ficar coplanar com o reboco, senão a placa some no z-fighting e só sobra o contorno da caixa.
  return [
    corpo('caixaFundo', 'Caixa traseira', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'max(24, L - 22)', altura: 'max(24, A - 22)', raioCanto: '4' },
      comprimento: 'max(10, P - 4)',
    }, ['L / 2', '4', `(${hBase}) + A / 2`], PR, FACE),
    corpo('espelho', 'Espelho chanfrado', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: 'A', raioCanto: '6' },
      comprimento: '10',
      arredondarArestas: '3',
    }, ['L / 2', '-6', `(${hBase}) + A / 2`], EL, FACE),
    corpo('mioloMoldura', 'Suporte central', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L * 0.56', altura: 'A * 0.60', raioCanto: '3' },
      comprimento: '4',
    }, ['L / 2', '-8', `(${hBase}) + A / 2`], EL, FACE),
  ];
}

/** Módulo sextavado de tomada 2P+T com os 3 pinos/orifícios característicos. */
function moduloTomada(idPrefix: string, x: string, yFace: string, z: string, diametro: string): Corpo[] {
  return [
    corpo(`${idPrefix}_poco`, 'Poço da tomada', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro, segmentos: '8' },
      comprimento: '5',
    }, [x, yFace, z], EL, FACE),
    corpo(`${idPrefix}_p1`, 'Polo esquerdo', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '5', segmentos: '8' },
      comprimento: '3',
    }, [`(${x}) - 9`, `(${yFace}) - 1`, z], PR, FACE),
    corpo(`${idPrefix}_p2`, 'Polo direito', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '5', segmentos: '8' },
      comprimento: '3',
    }, [`(${x}) + 9`, `(${yFace}) - 1`, z], PR, FACE),
    corpo(`${idPrefix}_t`, 'Pino terra', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '5', segmentos: '8' },
      comprimento: '3',
    }, [x, `(${yFace}) - 1`, `(${z}) - 7`], PR, FACE),
  ];
}

/** Tomada simples (2P+T) ou dupla 2×(2P+T) realista. */
export function corposTomadaRealista(dupla: boolean): Corpo[] {
  const base = espelhoBase('hInst');
  if (!dupla) return [...base, ...moduloTomada('t1', 'L / 2', '-10', 'hInst + A / 2', 'min(L, A) * 0.42')];
  return [
    ...base,
    ...moduloTomada('t1', 'L * 0.32', '-10', 'hInst + A / 2', 'min(L * 0.35, A * 0.42)'),
    ...moduloTomada('t2', 'L * 0.68', '-10', 'hInst + A / 2', 'min(L * 0.35, A * 0.42)'),
  ];
}

/** Interruptor realista com espelho chanfrado e teclas largas salientes. */
export function corposInterruptorRealista(): Corpo[] {
  return [
    ...espelhoBase('hInst'),
    corpo('teclaMod', 'Tecla do interruptor', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L * 0.42', altura: 'A * 0.48', raioCanto: '3' },
      comprimento: '8',
      arredondarArestas: '2',
    }, ['L / 2', '-12', 'hInst + A / 2'], EL, FACE),
  ];
}

/** Placas de comunicação / sensor de parede realistas. */
export function corposPontoComunicacaoRealista(ehSensor = false): Corpo[] {
  const base = espelhoBase('hInst');
  if (ehSensor) {
    base.push(corpo('lenteFresnel', 'Lente do sensor', 'visor', {
      tipo: 'revolucao',
      perfil: { tipo: 'poligono', pontos: [['0', '0'], ['L * 0.26', '0'], ['L * 0.22', '14'], ['0', '18']] },
      angulo: '360',
      segmentos: '16',
    }, ['L / 2', '-8', 'hInst + A / 2'], EL, ['90', '0', '0']));
  } else {
    base.push(corpo('conectorModulo', 'Módulo RJ/Coaxial', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '18', altura: '18', raioCanto: '2' },
      comprimento: '6',
    }, ['L / 2', '-10', 'hInst + A / 2'], PR, FACE));
  }
  return base;
}

/** Complementos realistas para caixas elétricas 4×2 / 4×4 (orelhas de fixação + nocautes), mantendo `parede` exato. */
export function corposExtrasCaixaRetangular(): Corpo[] {
  return [
    corpo('orelhaSup', 'Orelha superior', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '16', altura: '8', raioCanto: '2' },
      comprimento: '3',
    }, ['L / 2', '2', 'A - 7'], 'mat_pvc', FACE),
    corpo('orelhaInf', 'Orelha inferior', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '16', altura: '8', raioCanto: '2' },
      comprimento: '3',
    }, ['L / 2', '2', '7'], 'mat_pvc', FACE),
    corpo('nocauteEsq', 'Nocaute esquerdo', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'min(26, P * 0.52)', segmentos: '12' },
      comprimento: '2',
    }, ['-2', 'P / 2', 'A / 2'], 'mat_pvc', ['0', '90', '0']),
    corpo('nocauteDir', 'Nocaute direito', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'min(26, P * 0.52)', segmentos: '12' },
      comprimento: '2',
    }, ['L', 'P / 2', 'A / 2'], 'mat_pvc', ['0', '90', '0']),
  ];
}

/** Caixa octogonal com 8 lados reais + fundo + orelhas + nocautes. */
export function corposCaixaOctogonalRealista(): Corpo[] {
  return [
    corpo('parede', 'Corpo octogonal', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'L', segmentos: '8' },
      comprimento: 'P - e',
    }, ['L / 2', '0', 'A / 2'], PZ, FACE),
    corpo('vazioInterno', 'Vão octogonal', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'L - 2 * e', segmentos: '8' },
      comprimento: 'P - e + 2',
    }, ['L / 2', '-1', 'A / 2'], PZ, FACE, true),
    corpo('fundo', 'Fundo', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'L', segmentos: '8' },
      comprimento: 'e',
    }, ['L / 2', 'P - e', 'A / 2'], PZ, FACE),
    corpo('orelhaEsq', 'Orelha esquerda', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '14', altura: '14', raioCanto: '3' },
      comprimento: '3',
    }, ['4', '0', 'A / 2'], PZ, FACE),
    corpo('orelhaDir', 'Orelha direita', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '14', altura: '14', raioCanto: '3' },
      comprimento: '3',
    }, ['L - 4', '0', 'A / 2'], PZ, FACE),
  ];
}

/** Caixa de passagem com tampa chanfrada e 4 parafusos cromados nos cantos. */
export function corposCaixaPassagemRealista(): Corpo[] {
  const saida: Corpo[] = [
    corpo('tampa', 'Tampa chanfrada', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L + 4', altura: 'A + 4', raioCanto: '6' },
      comprimento: 'e + 3',
      arredondarArestas: '2',
    }, ['L / 2', '-3', 'A / 2'], CZ, FACE),
    corpo('parede', 'Corpo da caixa', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'A', espessura: 'e' },
      comprimento: 'P - 2 * e',
    }, ['L / 2', 'e', 'A / 2'], CZ, FACE),
    corpo('fundo', 'Fundo', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: 'A' },
      comprimento: 'e',
    }, ['L / 2', 'P - e', 'A / 2'], CZ, FACE),
  ];
  for (const [k, px, pz] of [['p1', '14', '14'], ['p2', 'L - 14', '14'], ['p3', '14', 'A - 14'], ['p4', 'L - 14', 'A - 14']] as const) {
    saida.push(corpo(k, 'Parafuso', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '8', segmentos: '8' },
      comprimento: '4',
    }, [px, '-5', pz], CR, FACE));
  }
  return saida;
}
