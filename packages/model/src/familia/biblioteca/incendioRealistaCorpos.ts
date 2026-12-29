import type { Corpo } from '../tiposCorpo.ts';
import {
  AL,
  AMPOLA,
  BR,
  CR,
  CZ,
  EL,
  FACE,
  LA,
  PR,
  VI,
  VM,
  VERMELHO_PLACA,
  anel,
  anelZ,
  chapa,
  cilindro,
  corpo,
  disco,
} from './incendioRealistaApoio.ts';

export { corposAlarmeParedeRealista, corposDetectorRealista } from './incendioRealistaAlarmeCorpos.ts';

/*
 * Corpos paramétricos realistas dos itens do preventivo de incêndio (ficha elet-preventivo-visual): extintores, suporte,
 * abrigo de hidrante, mangotinho, registro de recalque e sprinkler. Tudo é geometria própria, em mm, derivada dos
 * parâmetros de cada família; os materiais vêm da biblioteca única do projeto.
 */

// ───────────────────────── extintores ─────────────────────────

/** Extintor realista: base, cilindro com cúpula, etiqueta, válvula, alças, manômetro, mangueira e difusor/corneta. */
export function corposExtintorRealista(tipo: 'pqs' | 'co2' | 'agua'): Corpo[] {
  const co2 = tipo === 'co2';
  const saida: Corpo[] = [
    corpo('baseProtetora', 'Saia de apoio', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'anel', diametroExterno: 'D * 1.04', diametroInterno: 'D * 0.86', segmentos: '20' },
      comprimento: '18',
    }, ['D / 2', 'D / 2', 'hBase'], PR),
    corpo('cilindroPerfil', 'Cilindro com cúpula', 'corpo', {
      tipo: 'revolucao',
      perfil: {
        tipo: 'poligono',
        pontos: [
          ['0', '0'],
          ['D * 0.5', '0'],
          ['D * 0.5', 'H - 105'],
          ['D * 0.46', 'H - 88'],
          ['D * 0.32', 'H - 78'],
          ['D * 0.15', 'H - 73'],
          ['0', 'H - 73'],
        ],
      },
      angulo: '360',
      segmentos: '24',
    }, ['D / 2', 'D / 2', 'hBase + 8'], VM),
    // Etiqueta/faixa branca em volta do cilindro (faixa fina, colada na parede do corpo).
    anelZ('faixaEtiqueta', 'Etiqueta do cilindro', 'generico', 'D / 2', 'D / 2', 'hBase + H * 0.30', 'D * 1.015', 'D * 0.985', 'H * 0.32', BR, 20),
    corpo('etiquetaFrente', 'Quadro da etiqueta', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'D * 0.46', altura: 'H * 0.30', raioCanto: '4' },
      comprimento: '2',
    }, ['D / 2', '-2', 'hBase + H * 0.46'], VERMELHO_PLACA, FACE),
    corpo('valvula', 'Válvula', 'conexao', {
      tipo: 'revolucao',
      perfil: {
        tipo: 'poligono',
        pontos: [['0', '0'], ['D * 0.10', '0'], ['D * 0.10', 'H * 0.07'], ['D * 0.065', 'H * 0.11'], ['0', 'H * 0.11']],
      },
      angulo: '360',
      segmentos: '16',
    }, ['D / 2', 'D / 2', 'hBase + H - 73'], LA),
    corpo('alcaSup', 'Alça superior', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'D * 0.62', altura: '20', raioCanto: '5' },
      comprimento: '12',
    }, ['D / 2 + D * 0.10', 'D / 2', 'hBase + H - 14'], PR),
    corpo('gatilhoInf', 'Gatilho inferior', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'D * 0.54', altura: '16', raioCanto: '4' },
      comprimento: '10',
    }, ['D / 2 + D * 0.06', 'D / 2', 'hBase + H - 36'], LA),
    corpo('mangueira', 'Mangueira', 'tubo', {
      tipo: 'varredura',
      perfil: { tipo: 'circulo', diametro: '14', segmentos: '10' },
      caminho: {
        pontos: co2
          ? [
              ['D / 2 + D * 0.08', 'D / 2 - 8', 'hBase + H - 56'],
              ['D + 10', 'D / 2', 'hBase + H * 0.70'],
              ['D + 10', 'D / 2', 'hBase + H * 0.64'],
            ]
          : [
              ['D / 2 + D * 0.08', 'D / 2 - 8', 'hBase + H - 56'],
              ['D + 10', 'D / 2', 'hBase + H * 0.58'],
              ['D + 10', 'D / 2', 'hBase + H * 0.24'],
            ],
        raios: co2 ? ['14'] : ['26'],
        segmentosPorCurva: '6',
      },
    }, ['0', '0', '0'], PR),
  ];
  if (!co2) {
    saida.push(
      corpo('manometro', 'Manômetro', 'generico', {
        tipo: 'extrusao',
        perfil: { tipo: 'circulo', diametro: '30', segmentos: '14' },
        comprimento: '12',
      }, ['D / 2 - D * 0.18', '-5', 'hBase + H - 48'], CR, FACE),
      corpo('manometroAro', 'Aro do manômetro', 'generico', {
        tipo: 'extrusao',
        perfil: { tipo: 'anel', diametroExterno: '36', diametroInterno: '30', segmentos: '16' },
        comprimento: '4',
      }, ['D / 2 - D * 0.18', '-7', 'hBase + H - 48'], PR, FACE),
    );
  }
  if (co2) {
    saida.push(
      // Corneta preta grande: do gargalo da mangueira para baixo, abrindo no bocal.
      corpo('difusorCo2', 'Difusor cônico CO2', 'conexao', {
        tipo: 'transicao',
        perfilA: { tipo: 'circulo', diametro: 'D * 0.16', segmentos: '12' },
        perfilB: { tipo: 'circulo', diametro: 'D * 0.80', segmentos: '18' },
        comprimento: 'H * 0.30',
      }, ['D + 10', 'D / 2', 'hBase + H * 0.64'], PR, ['180', '0', '0']),
      anel('difusorAro', 'Aro do difusor CO2', 'generico', 'D + 10', 'D / 2', 'hBase + H * 0.64 - H * 0.30', 'D * 0.82', 'D * 0.74', '8', PR),
    );
  } else {
    saida.push(
      corpo('bico', 'Esguicho', 'conexao', {
        tipo: 'transicao',
        perfilA: { tipo: 'circulo', diametro: '18', segmentos: '12' },
        perfilB: { tipo: 'circulo', diametro: '42', segmentos: '12' },
        comprimento: '62',
      }, ['D + 10', 'D / 2', 'hBase + H * 0.24'], PR, ['180', '0', '0']),
    );
  }
  return saida;
}

// ───────────────────────── suporte de extintor ─────────────────────────

/** Suporte de extintor de parede ou de piso (tripé): chapa, apoio, cinta, gancho e pernas do tripé. */
export function corposSuporteExtintorRealista(): Corpo[] {
  const r = 'min(L, P) * 0.38';
  const zCinta = 'hInst + A * 0.72';
  const yParede = (expr: string): string => `fixacao == "parede" ? (${expr}) - P : (${expr})`;
  const out: Corpo[] = [
    chapa('chapaParede', 'Chapa de fixação', 'corpo', 'L / 2', yParede('P - 8'), 'hInst + A / 2', 'L * 0.34', 'A', '8', CZ, '8'),
    { ...disco('parafuso', 'Parafuso de fixação', 'generico', 'L / 2', yParede('P - 12'), 'hInst + A * (0.2 + (i - 1) * 0.72)', '16', '4', CR), repetir: '2' },
    corpo('apoio', 'Apoio do extintor', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L * 0.56', altura: 'P * 0.68', raioCanto: 'min(L, P) * 0.2' },
      comprimento: '10',
    }, ['L / 2', yParede('P * 0.66 - 8'), 'hInst'], CZ),
    chapa('abaApoio', 'Aba do apoio', 'corpo', 'L / 2', yParede('P * 0.32 - 8'), 'hInst + 20', 'L * 0.3', '30', '8', CZ, '4'),
    { ...corpo('maoFrancesa', 'Mão-francesa', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'poligono', pontos: [['0', yParede('P * 0.42')], ['0', yParede('P - 8')], ['A * 0.3', yParede('P - 8')]] },
      comprimento: '8',
    }, ['L * (0.3 + (i - 1) * 0.4) - 4', '0', 'hInst'], CZ, ['0', '90', '0']), repetir: '2' },
    corpo('cinta', 'Cinta de fixação', 'generico', {
      tipo: 'varredura',
      perfil: { tipo: 'circulo', diametro: '14', segmentos: '8' },
      caminho: {
        pontos: [
          [`L / 2 - ${r}`, yParede('P - 8'), zCinta],
          [`L / 2 - ${r}`, yParede(`P - 8 - ${r} * 2`), zCinta],
          [`L / 2 + ${r}`, yParede(`P - 8 - ${r} * 2`), zCinta],
          [`L / 2 + ${r}`, yParede('P - 8'), zCinta],
        ],
        raios: [`${r} * 0.9`, `${r} * 0.9`],
        segmentosPorCurva: '6',
      },
    }, ['0', '0', '0'], AL),
    corpo('gancho', 'Gancho superior', 'generico', {
      tipo: 'varredura',
      perfil: { tipo: 'circulo', diametro: '12', segmentos: '8' },
      caminho: {
        pontos: [
          ['L / 2', yParede('P - 8'), 'hInst + A - 20'],
          ['L / 2', yParede('P - 60'), 'hInst + A - 20'],
          ['L / 2', yParede('P - 60'), 'hInst + A + 12'],
        ],
        raios: ['16'],
        segmentosPorCurva: '6',
      },
    }, ['0', '0', '0'], CR),
    corpo('basePisoCorpo', 'Base de piso', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: 'min(L, P) * 0.04' },
      comprimento: '20',
    }, ['L / 2', 'P / 2', '0'], CZ),
    corpo('posteCorpo', 'Poste do suporte de piso', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '40', altura: '40', raioCanto: '6' },
      comprimento: 'hInst - 20',
    }, ['L / 2', 'P - 40', '20'], CZ),
    // Pernas do tripé de piso: três pes abertos a partir do poste, todos dentro da caixa L × P.
    corpo('pernaTripe1', 'Perna 1 do tripé', 'generico', {
      tipo: 'varredura',
      perfil: { tipo: 'circulo', diametro: '18', segmentos: '8' },
      caminho: {
        pontos: [['L / 2', 'P - 40', '48'], ['L * 0.12', 'P * 0.18', '12']],
        raios: [],
        segmentosPorCurva: '2',
      },
    }, ['0', '0', '0'], CZ),
    corpo('pernaTripe2', 'Perna 2 do tripé', 'generico', {
      tipo: 'varredura',
      perfil: { tipo: 'circulo', diametro: '18', segmentos: '8' },
      caminho: {
        pontos: [['L / 2', 'P - 40', '48'], ['L * 0.88', 'P * 0.18', '12']],
        raios: [],
        segmentosPorCurva: '2',
      },
    }, ['0', '0', '0'], CZ),
    corpo('pernaTripe3', 'Perna 3 do tripé', 'generico', {
      tipo: 'varredura',
      perfil: { tipo: 'circulo', diametro: '18', segmentos: '8' },
      caminho: {
        pontos: [['L / 2', 'P - 40', '48'], ['L / 2', 'P * 0.14', '12']],
        raios: [],
        segmentosPorCurva: '2',
      },
    }, ['0', '0', '0'], CZ),
  ];
  return out.map((c) => (c.id === 'basePisoCorpo' || c.id === 'posteCorpo' || c.id.startsWith('pernaTripe') ? { ...c, quando: 'fixacao == "piso"' } : c));
}

// ───────────────────────── hidrantes e recalque ─────────────────────────

/** Registro de ângulo com volante vermelho, visto de frente (abrigo/mangotinho). */
function registroComVolante(x: string, z: string): Corpo[] {
  return [
    corpo('registroAng', 'Registro globo angular', 'conexao', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'DN + 18', segmentos: '16' },
      comprimento: 'min(80, P - 26)',
    }, [x, '-P + 16', `(${z}) - 40`], LA),
    disco('registroHaste', 'Haste do registro', 'conexao', x, '-P + 10', z, '18', 'min(20, P - 30)', LA),
    anel('registroVolante', 'Volante do registro', 'generico', x, '-P + 6', z, '96', '68', '10', VM),
    chapa('registroRaioH', 'Raio do volante', 'generico', x, '-P + 5', z, '80', '10', '6', VM),
    chapa('registroRaioV', 'Raio do volante vertical', 'generico', x, '-P + 5', z, '10', '80', '6', VM),
    disco('registroTubo', 'Alimentação do registro', 'tubo', x, '-P + 10', `(${z}) - 20`, 'DN', 'min(40, P - 30)', LA),
  ];
}

/** Abrigo de hidrante ou mangotinho de parede, realista: caixa vermelha, porta com visor, mangueira enrolada, registro, esguicho e placa. */
export function corposAbrigoHidranteRealista(mangotinho: boolean): Corpo[] {
  const borda = 'min(L, A) * 0.12';
  const placaX = 'L / 2';
  const out: Corpo[] = [
    corpo('gabinete', 'Caixa metálica', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retanguloOco', largura: 'L - 20', altura: 'A - 20', espessura: '18', raioCanto: '4' },
      comprimento: 'max(20, P - 13)',
    }, ['L / 2', '-P + 8', 'hInst + A / 2'], VM, FACE),
    chapa('fundo', 'Fundo da caixa', 'corpo', 'L / 2', '-4', 'hInst + A / 2', 'L - 20', 'A - 20', '4', AL, '4'),
    corpo('moldura', 'Moldura da porta', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'A', espessura: '38', raioCanto: '8' },
      comprimento: '14',
      arredondarArestas: '3',
    }, ['L / 2', '-P - 8', 'hInst + A / 2'], VM, FACE),
    corpo('portaFolha', 'Porta', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retanguloOco', largura: 'L - 70', altura: 'A - 70', espessura: borda, raioCanto: '6' },
      comprimento: '8',
    }, ['L / 2', '-P - 4', 'hInst + A / 2'], VM, FACE),
    chapa('visor', 'Visor de vidro', 'visor', 'L / 2', '-P - 2', 'hInst + A / 2', `L - 70 - ${borda} * 2 - 4`, `A - 70 - ${borda} * 2 - 4`, '3', VI, '4'),
    chapa('puxador', 'Puxador', 'generico', `L - 35 - ${borda} * 0.5`, '-P - 18', 'hInst + A / 2', '18', '100', '15', CR, '6'),
    { ...chapa('dobradica', 'Dobradiça', 'generico', '24', '-P - 10', 'hInst + A * (0.22 + (i - 1) * 0.56)', '14', '70', '7', CR, '4'), repetir: '2' },
    // Placa de identificação no alto da porta.
    chapa('placaIncendio', 'Placa INCÊNDIO', 'generico', placaX, '-P - 7', 'hInst + A - 28', 'min(L * 0.42, A * 0.34)', '24', '4', BR, '3'),
    chapa('placaIncendioFaixa', 'Faixa vermelha da placa', 'generico', placaX, '-P - 8', 'hInst + A - 28', 'min(L * 0.36, A * 0.28)', '10', '2', VERMELHO_PLACA, '2'),
  ];
  if (mangotinho) {
    const cz = 'hInst + A * 0.4';
    const d = 'min(L, A) * 0.6';
    out.push(
      anel('carretelDisco', 'Carretel', 'tampa', 'L / 2', '-P + 14', cz, d, `${d} * 0.84`, '10', VM),
      disco('carretelFundo', 'Flange de trás do carretel', 'tampa', 'L / 2', '-P + 23', cz, d, '8', AL),
      { ...anel('mangueiraRolo', 'Volta da mangueira', 'tubo', 'L / 2', '-P + 12 + (i - 1) * 6', cz, `${d} * (0.8 - (i - 1) * 0.16)`, `${d} * (0.8 - (i - 1) * 0.16) - ${d} * 0.13`, 'min(24, P * 0.12)', PR), repetir: '3' },
      chapa('carretelRaioH', 'Raio do carretel', 'generico', 'L / 2', '-P + 10', cz, `${d} * 0.9`, '18', '6', VM),
      chapa('carretelRaioV', 'Raio do carretel vertical', 'generico', 'L / 2', '-P + 10', cz, '18', `${d} * 0.9`, '6', VM),
      disco('carretelCubo', 'Cubo do carretel', 'conexao', 'L / 2', '-P + 10', cz, `${d} * 0.2`, '24', CR),
      corpo('esguicho', 'Esguicho do mangotinho', 'conexao', {
        tipo: 'transicao',
        perfilA: { tipo: 'circulo', diametro: 'min(L, A) * 0.08', segmentos: '12' },
        perfilB: { tipo: 'circulo', diametro: 'min(L, A) * 0.14', segmentos: '12' },
        comprimento: 'min(L, A) * 0.12',
      }, ['L * 0.72', '-P + 90', 'hInst + A * 0.72'], CR, ['90', '0', '0']),
      ...registroComVolante('L * 0.56', 'clamp(hReg, hInst + A * 0.74, hInst + A * 0.79)'),
    );
  } else {
    const d = 'min(L, A) * 0.56';
    const cz = 'hInst + A * 0.33';
    out.push(
      anel('carretelDisco', 'Aro do carretel', 'tampa', 'L * 0.46', '-P + 14', cz, `${d} * 1.06`, `${d} * 0.9`, '8', VM),
      disco('carretelFundo', 'Flange de trás do carretel', 'tampa', 'L * 0.46', '-P + 21', cz, d, '8', AL),
      disco('carretelCubo', 'Cubo do carretel', 'conexao', 'L * 0.46', '-P + 10', cz, `${d} * 0.2`, '12', CR),
      { ...anel('mangueiraRolo', 'Mangueira aduchada', 'tubo', 'L * 0.46', '-P + 12 + (i - 1) * 8', cz, `${d} * (1 - (i - 1) * 0.2)`, `${d} * (1 - (i - 1) * 0.2) - ${d} * 0.16`, 'min(14, P * 0.08)', EL), repetir: '4' },
      disco('mangueiraEngate', 'Engate da mangueira', 'conexao', 'L * 0.46', '-P + 8', cz, `${d} * 0.2`, 'min(20, P * 0.15)', LA),
      corpo('esguicho', 'Esguicho do abrigo', 'conexao', {
        tipo: 'transicao',
        perfilA: { tipo: 'circulo', diametro: 'min(L, A) * 0.07', segmentos: '12' },
        perfilB: { tipo: 'circulo', diametro: 'min(L, A) * 0.13', segmentos: '12' },
        comprimento: 'min(L, A) * 0.13',
      }, ['L * 0.76', '-P + 76', 'hInst + A * 0.60'], CR, ['90', '0', '0']),
      ...registroComVolante('L * 0.64', 'clamp(hReg, hInst + A * 0.62, hInst + A * 0.75)'),
    );
  }
  return out;
}

/** Registro de recalque em caixa de passeio no piso: caixa, aro, tampa vermelha com placa e boca de engate. */
export function corposRecalqueRealista(): Corpo[] {
  return [
    corpo('caixaRecalque', 'Caixa de alvenaria/ferro', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L - 30', altura: 'P - 70', raioCanto: '8' },
      comprimento: 'A - 25',
    }, ['L / 2', 'P / 2 + 20', '0'], CZ),
    corpo('aroTampa', 'Aro superior', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'P', espessura: 'min(L, P) * 0.09', raioCanto: '10' },
      comprimento: '25',
      arredondarArestas: '4',
    }, ['L / 2', 'P / 2', 'A - 25'], PR),
    corpo('tampaCentro', 'Tampa de inspeção', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L - min(L, P) * 0.2', altura: 'P - min(L, P) * 0.2', raioCanto: '6' },
      comprimento: '16',
    }, ['L / 2', 'P / 2', 'A - 16'], VM),
    // Placa branca sobre a tampa vermelha (texto INCÊNDIO na tampa).
    corpo('placaIncendio', 'Placa INCÊNDIO da tampa', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L * 0.46', altura: 'P * 0.22', raioCanto: '3' },
      comprimento: '3',
    }, ['L / 2', 'P / 2', 'A - 3'], BR),
    { ...corpo('tampaDobradica', 'Dobradiça da tampa', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '50', altura: '22', raioCanto: '6' },
      comprimento: '8',
    }, ['L * (0.3 + (i - 1) * 0.4)', 'P - min(L, P) * 0.1', 'A - 4'], CR), repetir: '2' },
    corpo('tampaAlca', 'Alça da tampa', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L * 0.28', altura: '18', raioCanto: '8' },
      comprimento: '10',
    }, ['L / 2', 'P * 0.24', 'A - 2'], CR),
    disco('bocaPescoco', 'Pescoço da boca de engate', 'conexao', 'L / 2', '24', 'A * 0.55', 'DN + 12', '36', LA),
    anel('bocaEngate', 'Boca de engate', 'conexao', 'L / 2', '0', 'A * 0.55', 'DN + 44', 'DN', '26', LA),
    { ...chapa('bocaOrelha', 'Orelha do engate', 'conexao', 'L / 2 + (i * 2 - 3) * (DN / 2 + 28)', '6', 'A * 0.55', '20', '24', '18', LA, '4'), repetir: '2' },
    disco('bocaTampao', 'Tampão do engate', 'tampa', 'L / 2', '8', 'A * 0.55', 'DN - 6', '16', VM),
  ];
}

// ───────────────────────── chuveiro automático (sprinkler) ─────────────────────────

/** Sprinkler pendente: rosca e corpo metálicos, arco, defletor, ampola de vidro colorida e roseta. */
export function corposSprinklerRealista(): Corpo[] {
  const cx = 'L / 2';
  const cy = 'P / 2';
  const topo = 'hInst + A';
  const zCorpo = 'hInst + A - 48';
  return [
    // Rosca de entrada no topo (rosca + corpo em latão).
    cilindro('spkRosca', 'Rosca de entrada', 'conexao', cx, cy, 'hInst + A - 14', 'L * 0.50', '14', LA, '14'),
    anelZ('spkRoscaAro', 'Anel da rosca', 'conexao', cx, cy, 'hInst + A - 6', 'L * 0.58', 'L * 0.42', '6', LA, '14'),
    corpo('spkCorpo', 'Corpo do sprinkler', 'corpo', {
      tipo: 'revolucao',
      perfil: {
        tipo: 'poligono',
        pontos: [['0', '0'], ['L * 0.24', '0'], ['L * 0.24', '18'], ['L * 0.30', '26'], ['L * 0.30', '40'], ['L * 0.20', '48'], ['0', '48']],
      },
      angulo: '360',
      segmentos: '16',
    }, [cx, cy, zCorpo], LA),
    // Arco (dois braços) que desce do corpo até o defletor.
    corpo('spkArcoEsq', 'Braço esquerdo do arco', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '5', altura: '5', raioCanto: '2' },
      comprimento: 'A - 56',
    }, ['L * 0.28', cy, 'hInst + 8'], LA),
    corpo('spkArcoDir', 'Braço direito do arco', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '5', altura: '5', raioCanto: '2' },
      comprimento: 'A - 56',
    }, ['L * 0.72', cy, 'hInst + 8'], LA),
    corpo('spkArcoTopo', 'Travessa do arco', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L * 0.44', altura: '5', raioCanto: '2' },
      comprimento: '5',
    }, ['L * 0.5', cy, 'hInst + A - 50'], LA),
    // Defletor em disco na base do bico.
    cilindro('spkDeflector', 'Defletor', 'tampa', cx, cy, 'hInst', 'L', '5', LA, '20'),
    anelZ('spkDeflectorAro', 'Aro do defletor', 'generico', cx, cy, 'hInst', 'L * 0.94', 'L * 0.76', '3', CR, 20),
    // Ampola de vidro colorida no eixo do corpo.
    cilindro('spkAmpola', 'Ampola de vidro', 'visor', cx, cy, 'hInst + 14', '8', 'A * 0.32', AMPOLA, '12'),
    cilindro('spkAmpolaCabo', 'Cápsula da ampola', 'conexao', cx, cy, 'hInst + 10', '12', '10', CR, '12'),
    // Roseta/escutcheon junto ao forro.
    anelZ('spkRoseta', 'Roseta', 'tampa', cx, cy, 'hInst + A - 8', 'L * 0.90', 'L * 0.52', '8', CZ, 20),
    // Entrada no topo (rosca) em relevo.
    cilindro('spkEntradaTopo', 'Entrada de topo', 'conexao', cx, cy, topo, 'L * 0.34', '6', LA, '12'),
  ];
}

