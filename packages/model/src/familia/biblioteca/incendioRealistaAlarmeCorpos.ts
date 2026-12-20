import type { Corpo } from '../tiposCorpo.ts';
import {
  AMARELO,
  BR,
  CR,
  CZ,
  EL,
  FACE,
  LA,
  PR,
  PRETO_PLACA,
  VERDE,
  VERMELHO_PLACA,
  VI,
  VM,
  anel,
  chapa,
  cilindro,
  cilindroX,
  cilindroY,
  corpo,
  disco,
} from './incendioRealistaApoio.ts';

/*
 * Corpos paramétricos realistas de detecção e alarme de incêndio (ficha elet-preventivo-visual): detectores de teto,
 * acionador manual, avisador sonoro, central de alarme e bloco de emergência. Medidas em mm.
 */

// ───────────────────────── detectores de teto ─────────────────────────

/** Detector de fumaça ou de temperatura: disco branco com base, ranhuras laterais, entradas em relevo e LED. */
export function corposDetectorRealista(tipo: 'fumaca' | 'temperatura'): Corpo[] {
  const out: Corpo[] = [
    corpo('corpo', 'Corpo do detector', 'corpo', {
      tipo: 'revolucao',
      perfil: {
        tipo: 'poligono',
        pontos: [
          ['0', '0'],
          ['L * 0.42', '0'],
          ['L * 0.48', 'A * 0.14'],
          ['L * 0.5', 'A * 0.30'],
          ['L * 0.5', 'A * 0.62'],
          ['L * 0.44', 'A * 0.72'],
          ['0', 'A * 0.72'],
        ],
      },
      angulo: '360',
      segmentos: '24',
    }, ['L / 2', 'P / 2', 'hInst'], EL),
    // Base de fixação no forro (acima do corpo).
    cilindro('base', 'Base de fixação', 'tampa', 'L / 2', 'P / 2', 'hInst + A * 0.70', 'L * 0.86', 'A * 0.30', CZ, '20'),
    corpo('anelAletas', 'Grade de entrada', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'anel', diametroExterno: 'L * 0.80', diametroInterno: 'L * 0.68', segmentos: '20' },
      comprimento: 'A * 0.18',
    }, ['L / 2', 'P / 2', 'hInst + A * 0.24'], PRETO_PLACA),
    // Ranhuras laterais em quatro lados (frente, fundo, esquerda e direita).
    chapa('ranhuraFrente', 'Ranhuras laterais (frente)', 'generico', 'L / 2', 'P * 0.04', 'hInst + A * 0.34', 'L * 0.42', 'A * 0.10', '3', PRETO_PLACA, '1'),
    chapa('ranhuraFundo', 'Ranhuras laterais (fundo)', 'generico', 'L / 2', 'P * 0.94', 'hInst + A * 0.34', 'L * 0.42', 'A * 0.10', '3', PRETO_PLACA, '1'),
    chapa('ranhuraEsq', 'Ranhuras laterais (esquerda)', 'generico', 'L * 0.04', 'P / 2', 'hInst + A * 0.34', '3', 'A * 0.10', 'P * 0.42', PRETO_PLACA, '1'),
    chapa('ranhuraDir', 'Ranhuras laterais (direita)', 'generico', 'L * 0.94', 'P / 2', 'hInst + A * 0.34', '3', 'A * 0.10', 'P * 0.42', PRETO_PLACA, '1'),
    // LED indicador na face inferior.
    cilindro('led', 'Indicador LED', 'generico', 'L * 0.72', 'P / 2', 'hInst', '7', '3', VERMELHO_PLACA, '10'),
    // Entradas em relevo nos pontos das ligações (topo, fundo, esquerda, direita e frente).
    cilindro('conectorTopo', 'Conector de topo', 'conexao', 'L / 2', 'P / 2', 'hInst + A - 5', '18', '5', PR, '12'),
    cilindroY('conectorFundo', 'Conector do fundo', 'conexao', 'L / 2', 'P', 'hInst + A * 0.5', '18', '5', PR, 1),
    cilindroX('conectorEsq', 'Conector esquerdo', 'conexao', '0', 'P / 2', 'hInst + A * 0.5', '18', '5', PR, -1),
    cilindroX('conectorDir', 'Conector direito', 'conexao', 'L', 'P / 2', 'hInst + A * 0.5', '18', '5', PR, 1),
    cilindroY('conectorFrente', 'Conector da frente', 'conexao', 'L / 2', '0', 'hInst + A * 0.5', '18', '5', PR, -1),
  ];
  if (tipo === 'temperatura') {
    out.push(cilindro('sensorTermico', 'Sensor térmico', 'generico', 'L / 2', 'P / 2', 'hInst', '10', 'A * 0.12', LA, '12'));
  } else {
    out.push(cilindro('camaraFumaca', 'Câmara de fumaça', 'generico', 'L / 2', 'P / 2', 'hInst', 'L * 0.42', 'A * 0.08', PRETO_PLACA, '16'));
  }
  return out;
}

// ───────────────────────── alarme e emergência de parede ─────────────────────────

/** Acionador manual: caixa vermelha quadrada, tampa de vidro, botão, martelo/lacre, placa e entradas em relevo. */
function corposAcionadorRealista(): Corpo[] {
  const out: Corpo[] = [
    corpo('caixa', 'Caixa de alarme', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: 'A', raioCanto: '8' },
      comprimento: 'P',
      arredondarArestas: '4',
    }, ['L / 2', '-P', 'hInst + A / 2'], VM, FACE),
    chapa('frenteElemento', 'Moldura frontal', 'tampa', 'L / 2', '-P - 4', 'hInst + A / 2', 'L * 0.84', 'A * 0.82', '5', VM, '5'),
    // Tampa de vidro sobre a janela de acionamento.
    chapa('tampaVidro', 'Tampa de vidro', 'visor', 'L / 2', '-P - 7', 'hInst + A * 0.44', 'L * 0.62', 'A * 0.42', '2', VI, '3'),
    disco('botao', 'Botão de acionamento', 'generico', 'L / 2', '-P - 9', 'hInst + A * 0.44', 'min(L, A) * 0.20', '8', VERMELHO_PLACA),
    anel('botaoAro', 'Aro do botão', 'generico', 'L / 2', '-P - 8', 'hInst + A * 0.44', 'min(L, A) * 0.30', 'min(L, A) * 0.22', '5', PRETO_PLACA),
    // Etiqueta/letreiro branco com o aviso genérico (sem marca).
    chapa('letreiro', 'Etiqueta de instrução', 'generico', 'L / 2', '-P - 7', 'hInst + A * 0.82', 'L * 0.56', 'A * 0.12', '3', BR, '2'),
    // Martelo e lacre ao lado da tampa de vidro.
    chapa('martelo', 'Martelo do acionador', 'generico', 'L * 0.79', '-P - 8', 'hInst + A * 0.25', 'L * 0.08', 'A * 0.20', '6', EL, '3'),
    cilindro('lacre', 'Lacre do acionador', 'generico', 'L * 0.79', '-P - 10', 'hInst + A * 0.18', '8', '5', AMARELO, '10'),
  ];
  // Entradas em relevo no topo e na base (eletroduto de alimentação e laço).
  for (const sufixo of ['Topo', 'Base'] as const) {
    out.push(
      cilindro(`entrada${sufixo}Esq`, `Entrada ${sufixo.toLowerCase()} esquerda`, 'conexao', 'L * 0.30', '-P / 2', sufixo === 'Topo' ? 'hInst + A - 5' : 'hInst', '16', '5', PR, '10'),
      cilindro(`entrada${sufixo}Dir`, `Entrada ${sufixo.toLowerCase()} direita`, 'conexao', 'L * 0.70', '-P / 2', sufixo === 'Topo' ? 'hInst + A - 5' : 'hInst', '16', '5', PR, '10'),
    );
  }
  return out;
}

/** Avisador sonoro (sirene): caixa vermelha, corneta clara saliente, aro da corneta, sinalizador e entradas. */
function corposAvisadorRealista(): Corpo[] {
  const out: Corpo[] = [
    corpo('caixa', 'Caixa de alarme', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: 'A', raioCanto: '10' },
      comprimento: 'P',
      arredondarArestas: '4',
    }, ['L / 2', '-P', 'hInst + A / 2'], VM, FACE),
    // Corneta em transição circular, saindo da frente da caixa para -Y.
    corpo('frenteElemento', 'Corneta', 'tampa', {
      tipo: 'transicao',
      perfilA: { tipo: 'circulo', diametro: 'min(L, A) * 0.24', segmentos: '14' },
      perfilB: { tipo: 'circulo', diametro: 'min(L, A) * 0.78', segmentos: '20' },
      comprimento: 'P * 0.55',
    }, ['L / 2', '-P + 4', 'hInst + A * 0.42'], EL, ['90', '0', '0']),
    anel('cornetaAro', 'Aro da corneta', 'generico', 'L / 2', '-P - P * 0.55 + 2', 'hInst + A * 0.42', 'min(L, A) * 0.80', 'min(L, A) * 0.66', '5', PR),
    // Sinalizador estroboscópico no alto da caixa.
    disco('sinalizador', 'Sinalizador luminoso', 'visor', 'L / 2', '-P - 4', 'hInst + A * 0.86', 'min(L, A) * 0.24', '10', VI),
    anel('sinalizadorAro', 'Aro do sinalizador', 'generico', 'L / 2', '-P - 5', 'hInst + A * 0.86', 'min(L, A) * 0.30', 'min(L, A) * 0.23', '4', CR),
  ];
  for (const sufixo of ['Topo', 'Base'] as const) {
    out.push(
      cilindro(`entrada${sufixo}Esq`, `Entrada ${sufixo.toLowerCase()} esquerda`, 'conexao', 'L * 0.30', '-P / 2', sufixo === 'Topo' ? 'hInst + A - 5' : 'hInst', '16', '5', PR, '10'),
      cilindro(`entrada${sufixo}Dir`, `Entrada ${sufixo.toLowerCase()} direita`, 'conexao', 'L * 0.70', '-P / 2', sufixo === 'Topo' ? 'hInst + A - 5' : 'hInst', '16', '5', PR, '10'),
    );
  }
  return out;
}

/** Central de alarme: gabinete branco/cinza, porta, visor, 6 laços, LEDs, botões e entradas em relevo. */
function corposCentralRealista(): Corpo[] {
  const out: Corpo[] = [
    corpo('caixa', 'Gabinete', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: 'A', raioCanto: '18' },
      comprimento: 'P',
      arredondarArestas: '6',
    }, ['L / 2', '-P', 'hInst + A / 2'], EL, FACE),
    chapa('porta', 'Porta do painel', 'tampa', 'L / 2', '-P - 3', 'hInst + A / 2', 'L * 0.92', 'A * 0.94', '5', BR, '12'),
    chapa('frenteElemento', 'Painel de comando', 'tampa', 'L / 2', '-P - 6', 'hInst + A * 0.70', 'L * 0.62', 'A * 0.34', '3', PRETO_PLACA, '8'),
    // Visor circular escuro com o mostrador dos laços.
    disco('visor', 'Visor', 'visor', 'L * 0.34', '-P - 8', 'hInst + A * 0.74', 'A * 0.30', '4', PRETO_PLACA, '20'),
    chapa('visorLcd', 'Visor alfanumérico', 'visor', 'L * 0.34', '-P - 10', 'hInst + A * 0.74', 'A * 0.16', 'A * 0.06', '2', 'mat_placa_claro_ilum', '2'),
  ];
  // 6 laços (L1..L6) com LEDs em duas colunas de três, como no painel real.
  for (let n = 1; n <= 6; n += 1) {
    const col = (n - 1) % 2;
    const lin = Math.floor((n - 1) / 2);
    const x = `L * ${0.26 + col * 0.16}`;
    const z = `hInst + A * ${0.80 - lin * 0.07}`;
    out.push(
      disco(`ledL${n}`, `LED do laço ${n}`, 'generico', x, '-P - 12', z, '7', '3', n % 2 === 0 ? VERDE : VERMELHO_PLACA, '10'),
      chapa(`rotuloL${n}`, `Rótulo do laço ${n}`, 'generico', `L * ${0.57 + col * 0.14}`, '-P - 8', z, 'L * 0.10', 'A * 0.014', '2', PRETO_PLACA, '1'),
    );
  }
  // LEDs de status (alarme, falha de laço, falha de sirene, falha de fonte).
  const status: Array<[string, string, string]> = [
    ['ledAlarme', 'Indicador de alarme', 'hInst + A * 0.86'],
    ['ledFalhaLaco', 'Indicador de falha de laço', 'hInst + A * 0.80'],
    ['ledFalhaSirene', 'Indicador de falha de sirene', 'hInst + A * 0.74'],
    ['ledFalhaFonte', 'Indicador de falha de fonte', 'hInst + A * 0.68'],
  ];
  for (const [id, nome, z] of status) {
    out.push(disco(id, nome, 'generico', 'L * 0.74', '-P - 10', z, '8', '3', id === 'ledAlarme' ? VERMELHO_PLACA : AMARELO, '10'));
  }
  // Botões de comando na parte inferior do painel.
  for (let n = 1; n <= 4; n += 1) {
    out.push(disco(`botao${n}`, `Botão ${n}`, 'generico', `L * ${0.28 + ((n - 1) % 2) * 0.16}`, '-P - 8', `hInst + A * ${0.42 - Math.floor((n - 1) / 2) * 0.09}`, 'min(L, A) * 0.045', '4', PRETO_PLACA, '12'));
  }
  // Dobradiça e fechadura da porta.
  out.push(
    { ...chapa('dobradica', 'Dobradiça da porta', 'generico', 'L * 0.05', '-P - 8', 'hInst + A * (0.25 + (i - 1) * 0.5)', '10', '50', '5', CR, '2'), repetir: '2' },
    disco('fechadura', 'Fechadura', 'generico', 'L * 0.92', '-P - 9', 'hInst + A * 0.15', 'min(L, A) * 0.04', '4', CR, '12'),
  );
  // Entradas de eletroduto/cabo em relevo na base e no topo.
  for (const sufixo of ['Topo', 'Base'] as const) {
    for (let n = 1; n <= 3; n += 1) {
      out.push(cilindro(`entrada${sufixo}${n}`, `Entrada ${sufixo.toLowerCase()} ${n}`, 'conexao', `L * ${0.20 + (n - 1) * 0.30}`, '-P / 2', sufixo === 'Topo' ? 'hInst + A - 6' : 'hInst', '16', '6', PR, '10'));
    }
  }
  return out;
}

/** Bloco de iluminação de emergência de dois faróis: caixa branca 275 × 260 × 70, dois faróis articulados e LED de carga. */
function corposBlocoEmergenciaRealista(): Corpo[] {
  const hCaixa = 'A * 0.42';
  const hFarol = 'A * 0.42';
  const zFarol = 'hInst + A * 0.79';
  const out: Corpo[] = [
    corpo('gabinete', 'Gabinete', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: hCaixa, raioCanto: '10' },
      comprimento: 'P',
      arredondarArestas: '4',
    }, ['L / 2', '-P', 'hInst + ' + 'A * 0.21'], 'mat_placa_claro_ilum', FACE),
    chapa('contorno', 'Moldura da frente', 'tampa', 'L / 2', '-P - 3', 'hInst + A * 0.21', 'L * 0.86', `A * 0.30`, '4', PRETO_PLACA, '8'),
    chapa('etiqueta', 'Etiqueta do bloco', 'generico', 'L * 0.32', '-P - 5', 'hInst + A * 0.21', 'L * 0.30', 'A * 0.09', '2', BR, '3'),
    disco('indicadorLuminoso', 'Indicador luminoso de carga', 'generico', 'L * 0.72', '-P - 5', 'hInst + A * 0.21', 'min(L, A) * 0.055', '3', VERDE, '10'),
    // Dois faróis articulados no alto da caixa.
    corpo('farolEsq', 'Farol esquerdo', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L * 0.36', altura: hFarol, raioCanto: '12' },
      comprimento: 'P * 0.55',
    }, ['L * 0.27', '-P - 8', zFarol], CZ, FACE),
    corpo('farolDir', 'Farol direito', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L * 0.36', altura: hFarol, raioCanto: '12' },
      comprimento: 'P * 0.55',
    }, ['L * 0.73', '-P - 8', zFarol], CZ, FACE),
    chapa('lenteEsq', 'Lente esquerda', 'visor', 'L * 0.27', '-P - 12', zFarol, 'L * 0.28', 'A * 0.30', '4', VI, '8'),
    chapa('lenteDir', 'Lente direita', 'visor', 'L * 0.73', '-P - 12', zFarol, 'L * 0.28', 'A * 0.30', '4', VI, '8'),
    // Hastes articuladas entre a caixa e os faróis.
    cilindro('hasteFarolEsq', 'Haste do farol esquerdo', 'generico', 'L * 0.27', '-P / 2', 'hInst + A * 0.36', '18', 'A * 0.24', CZ, '12'),
    cilindro('hasteFarolDir', 'Haste do farol direito', 'generico', 'L * 0.73', '-P / 2', 'hInst + A * 0.36', '18', 'A * 0.24', CZ, '12'),
    // Entradas de alimentação na base e no topo.
    cilindro('entradaBaseEsq', 'Entrada de base esquerda', 'conexao', 'L * 0.30', '-P / 2', 'hInst', '16', '6', PR, '10'),
    cilindro('entradaBaseDir', 'Entrada de base direita', 'conexao', 'L * 0.70', '-P / 2', 'hInst', '16', '6', PR, '10'),
    cilindro('entradaTopo', 'Entrada de topo', 'conexao', 'L / 2', '-P / 2', 'hInst + A * 0.42', '16', '6', PR, '10'),
  ];
  return out;
}

/** Dispositivo de parede de alarme/emergência: acionador, avisador (sirene), central ou bloco de dois faróis. */
export function corposAlarmeParedeRealista(tipo: 'acionador' | 'avisador' | 'central' | 'bloco'): Corpo[] {
  if (tipo === 'acionador') return corposAcionadorRealista();
  if (tipo === 'avisador') return corposAvisadorRealista();
  if (tipo === 'central') return corposCentralRealista();
  return corposBlocoEmergenciaRealista();
}
