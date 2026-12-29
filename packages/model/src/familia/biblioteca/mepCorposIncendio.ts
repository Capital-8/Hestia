import type { Corpo, FormaCorpo, Ponto3 } from '../tiposCorpo.ts';

/*
 * Builders paramétricos realistas para equipamentos de incêndio e iluminação de emergência (ficha F7).
 * Todas as expressões usam apenas os parâmetros já declarados em cada família.
 */

const MEDIO_FINO: ('medio' | 'fino')[] = ['medio', 'fino'];
const VM = 'mat_vermelho_incendio';
const LA = 'mat_latao';
const CR = 'mat_cromado';
const PR = 'mat_preto';
const EL = 'mat_eletro';
const VI = 'mat_vidro';
const AL = 'mat_aluminio';
const CZ = 'mat_cinza_quadro';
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

/** Chapa retangular de frente para quem olha a parede: centro (x, z), da profundidade `y` para o fundo em `comp` mm. */
function chapa(id: string, nome: string, papel: Corpo['papel'], x: string, y: string, z: string, largura: string, altura: string, comp: string, material: string, raio = '2'): Corpo {
  return corpo(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura, altura, raioCanto: raio }, comprimento: comp }, [x, y, z], material, FACE);
}

/** Disco (cilindro curto) de frente para quem olha a parede. */
function disco(id: string, nome: string, papel: Corpo['papel'], x: string, y: string, z: string, diametro: string, comp: string, material: string): Corpo {
  return corpo(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos: '16' }, comprimento: comp }, [x, y, z], material, FACE);
}

/** Anel de frente para quem olha a parede (volante, flange, volta de mangueira). */
function anel(id: string, nome: string, papel: Corpo['papel'], x: string, y: string, z: string, externo: string, interno: string, comp: string, material: string): Corpo {
  return corpo(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: externo, diametroInterno: interno, segmentos: '24' }, comprimento: comp }, [x, y, z], material, FACE);
}

/** Extintor de incêndio realista: base protetora, cilindro em revolução com cúpula, válvula latão, gatilho, manômetro, mangueira em varredura e bico. */
export function corposExtintorRealista(ehCo2 = false): Corpo[] {
  const zH = 'hBase + H - 105';
  const saida: Corpo[] = [
    corpo('baseProtetora', 'Saia de apoio', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'D * 1.04', segmentos: '20' },
      comprimento: '18',
    }, ['D / 2', 'D / 2', 'hBase'], PR),
    corpo('cilindroPerfil', 'Cilindro com cúpula', 'corpo', {
      tipo: 'revolucao',
      perfil: {
        tipo: 'poligono',
        pontos: [
          ['0', '0'],
          ['D * 0.5', '0'],
          ['D * 0.5', 'H - 175'],
          ['D * 0.45', 'H - 138'],
          ['D * 0.30', 'H - 112'],
          ['D * 0.16', 'H - 100'],
          ['0', 'H - 100'],
        ],
      },
      angulo: '360',
      segmentos: '24',
    }, ['D / 2', 'D / 2', 'hBase + 10'], VM),
    corpo('valvula', 'Válvula', 'conexao', {
      tipo: 'revolucao',
      perfil: {
        tipo: 'poligono',
        pontos: [['0', '0'], ['18', '0'], ['18', '28'], ['14', '46'], ['0', '46']],
      },
      angulo: '360',
      segmentos: '16',
    }, ['D / 2', 'D / 2', zH], LA),
    corpo('alcaSup', 'Alça superior', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '78', altura: '14', raioCanto: '4' },
      comprimento: '12',
    }, ['D / 2 + 24', 'D / 2', `(${zH}) + 42`], PR),
    corpo('gatilhoInf', 'Cabo inferior', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '72', altura: '12', raioCanto: '4' },
      comprimento: '10',
    }, ['D / 2 + 22', 'D / 2', `(${zH}) + 24`], LA),
    corpo('manometro', 'Manômetro', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '30', segmentos: '14' },
      comprimento: '14',
    }, ['D / 2 - 14', 'D / 2 - 14', `(${zH}) + 28`], CR, ['-90', '0', '0']),
    corpo('mangueira', 'Mangueira', 'tubo', {
      tipo: 'varredura',
      perfil: { tipo: 'circulo', diametro: '16', segmentos: '10' },
      caminho: {
        pontos: [
          ['D / 2 - 18', 'D / 2', `(${zH}) + 26`],
          ['0', 'D / 2', `(${zH}) + 26`],
          ['0', 'D / 2', 'hBase + 120'],
        ],
        raios: ['28'],
        segmentosPorCurva: '6',
      },
    }, ['0', '0', '0'], PR),
  ];

  if (ehCo2) {
    saida.push(corpo('difusorCo2', 'Difusor cônico CO2', 'conexao', {
      tipo: 'transicao',
      perfilA: { tipo: 'circulo', diametro: '24', segmentos: '12' },
      perfilB: { tipo: 'circulo', diametro: '74', segmentos: '16' },
      comprimento: '130',
    }, ['0', 'D / 2', 'hBase + 125'], PR, ['180', '0', '0']));
  } else {
    saida.push(corpo('bico', 'Esguicho', 'conexao', {
      tipo: 'transicao',
      perfilA: { tipo: 'circulo', diametro: '20', segmentos: '12' },
      perfilB: { tipo: 'circulo', diametro: '32', segmentos: '12' },
      comprimento: '55',
    }, ['0', 'D / 2', 'hBase + 125'], PR, ['180', '0', '0']));
  }
  return saida;
}

/**
 * Registro de ângulo com volante de frente, visto pelo visor: centro (x, z), dentro do nicho (face da parede em y = 0,
 * sala em y < 0). Todas as faces ficam atrás da porta, em profundidades distintas.
 */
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

/**
 * Abrigo de hidrante ou mangotinho de parede, montado sobre a face (parede em y = 0, sala em y < 0): caixa oca com fundo
 * do nicho, moldura, porta com visor de vidro, dobradiças e puxador; dentro, carretel com mangueira enrolada e registro
 * (abrigo) ou carretel, mangueira e esguicho (mangotinho). Faces coplanares ficam afastadas ou sobrepostas em 1 mm.
 */
export function corposAbrigoHidranteRealista(mangotinho: boolean): Corpo[] {
  const borda = 'min(L, A) * 0.12';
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
    out.push(
      anel('carretelDisco', 'Aro do carretel', 'tampa', 'L * 0.46', '-P + 14', 'hInst + A * 0.33', `${d} * 1.06`, `${d} * 0.9`, '8', VM),
      disco('carretelFundo', 'Flange de trás do carretel', 'tampa', 'L * 0.46', '-P + 21', 'hInst + A * 0.33', d, '8', AL),
      disco('carretelCubo', 'Cubo do carretel', 'conexao', 'L * 0.46', '-P + 10', 'hInst + A * 0.33', `${d} * 0.2`, '12', CR),
      { ...anel('mangueiraRolo', 'Mangueira aduchada', 'tubo', 'L * 0.46', '-P + 12 + (i - 1) * 8', 'hInst + A * 0.33', `${d} * (1 - (i - 1) * 0.2)`, `${d} * (1 - (i - 1) * 0.2) - ${d} * 0.16`, 'min(14, P * 0.08)', EL), repetir: '4' },
      disco('mangueiraEngate', 'Engate da mangueira', 'conexao', 'L * 0.46', '-P + 8', 'hInst + A * 0.33', `${d} * 0.2`, 'min(20, P * 0.15)', LA),
      ...registroComVolante('L * 0.64', 'clamp(hReg, hInst + A * 0.62, hInst + A * 0.75)'),
    );
  }
  return out;
}

/** Registro de recalque em caixa de passeio no piso: tampa articulada com alça e boca de engate (diâmetro pelo DN do tipo). */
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

/** Detector de fumaça/temperatura de teto com cúpula cônica escalonada, aletas e LED indicador. */
export function corposDetectorRealista(): Corpo[] {
  return [
    corpo('corpo', 'Corpo do detector', 'corpo', {
      tipo: 'revolucao',
      perfil: {
        tipo: 'poligono',
        pontos: [
          ['0', '0'],
          ['L * 0.26', '0'],
          ['L * 0.38', 'A * 0.22'],
          ['L * 0.38', 'A * 0.50'],
          ['L * 0.5', 'A * 0.65'],
          ['L * 0.5', 'A'],
          ['0', 'A'],
        ],
      },
      angulo: '360',
      segmentos: '24',
    }, ['L / 2', 'P / 2', 'hInst'], EL),
    corpo('anelAletas', 'Grade de entrada', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'anel', diametroExterno: 'L * 0.80', diametroInterno: 'L * 0.68', segmentos: '20' },
      comprimento: 'A * 0.22',
    }, ['L / 2', 'P / 2', 'hInst + A * 0.26'], PR),
    corpo('led', 'Indicador LED', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '8', segmentos: '8' },
      comprimento: '4',
    }, ['L * 0.72', 'P / 2', 'hInst + A * 0.52'], VM),
  ];
}

/** Bloco autônomo de iluminação de emergência: caixa clara com contorno escuro, indicador verde e dois faróis orientáveis. */
export function corposBlocoEmergenciaRealista(): Corpo[] {
  return [
    corpo('gabinete', 'Gabinete', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: 'A', raioCanto: '8' },
      comprimento: 'P',
      arredondarArestas: '4',
    }, ['L / 2', '-P', 'hInst + A / 2'], 'mat_placa_claro_ilum', FACE),
    corpo('contorno', 'Contorno do gabinete', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retanguloOco', largura: 'L * 0.9', altura: 'A * 0.78', espessura: 'min(L, A) * 0.05' },
      comprimento: '5',
    }, ['L / 2', '-P - 4', 'hInst + A / 2'], 'mat_placa_preto', FACE),
    corpo('indicadorLuminoso', 'Indicador luminoso verde', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'min(L, A) * 0.09', segmentos: '12' },
      comprimento: '3',
    }, ['L * 0.5', '-P - 2', 'hInst + A * 0.24'], 'mat_placa_verde', FACE),
    corpo('farolEsq', 'Farol esquerdo', 'tampa', {
      tipo: 'revolucao',
      perfil: { tipo: 'poligono', pontos: [['0', '0'], ['22', '0'], ['28', '18'], ['28', '28'], ['0', '28']] },
      angulo: '360',
      segmentos: '16',
    }, ['L * 0.22', '-P - 6', 'hInst + A + 8'], CZ, ['-75', '0', '0']),
    corpo('farolDir', 'Farol direito', 'tampa', {
      tipo: 'revolucao',
      perfil: { tipo: 'poligono', pontos: [['0', '0'], ['22', '0'], ['28', '18'], ['28', '28'], ['0', '28']] },
      angulo: '360',
      segmentos: '16',
    }, ['L * 0.78', '-P - 6', 'hInst + A + 8'], CZ, ['-75', '0', '0']),
    corpo('lenteEsq', 'Lente esquerda', 'visor', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '50', segmentos: '16' },
      comprimento: '4',
    }, ['L * 0.22', '-P - 16', 'hInst + A + 4'], VI, ['-75', '0', '0']),
    corpo('lenteDir', 'Lente direita', 'visor', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '50', segmentos: '16' },
      comprimento: '4',
    }, ['L * 0.78', '-P - 16', 'hInst + A + 4'], VI, ['-75', '0', '0']),
  ];
}

/** Dispositivo de alarme de parede: corpo vermelho e frente própria de cada um (botoeira, corneta com sinalizador ou painel). */
export function corposAlarmeParedeRealista(tipo: 'acionador' | 'avisador' | 'central'): Corpo[] {
  const out: Corpo[] = [
    corpo('caixa', 'Caixa de alarme', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: 'A', raioCanto: '8' },
      comprimento: 'P',
      arredondarArestas: '4',
    }, ['L / 2', '-P', 'hInst + A / 2'], VM, FACE),
  ];
  if (tipo === 'acionador') {
    out.push(
      chapa('frenteElemento', 'Botoeira frontal', 'tampa', 'L / 2', '-P - 5', 'hInst + A / 2', 'L * 0.66', 'A * 0.62', '8', EL, '4'),
      disco('botao', 'Botão de acionamento', 'generico', 'L / 2', '-P - 13', 'hInst + A / 2', 'min(L, A) * 0.34', '10', VM),
      anel('botaoAro', 'Aro do botão', 'generico', 'L / 2', '-P - 8', 'hInst + A / 2', 'min(L, A) * 0.46', 'min(L, A) * 0.36', '6', PR),
      chapa('letreiro', 'Faixa de instrução', 'generico', 'L / 2', '-P - 7', 'hInst + A * 0.9', 'L * 0.6', 'A * 0.07', '4', EL, '1'),
    );
  } else if (tipo === 'avisador') {
    out.push(
      disco('frenteElemento', 'Corneta', 'tampa', 'L / 2', '-P - 6', 'hInst + A * 0.4', 'min(L, A) * 0.7', '8', PR),
      { ...anel('cornetaAro', 'Aro da corneta', 'generico', 'L / 2', '-P - 9', 'hInst + A * 0.4', 'min(L, A) * (0.68 - (i - 1) * 0.2)', 'min(L, A) * (0.6 - (i - 1) * 0.2)', '5', CR), repetir: '3' },
      chapa('sinalizador', 'Sinalizador luminoso', 'visor', 'L / 2', '-P - 16', 'hInst + A * 0.86', 'L * 0.56', 'A * 0.18', '18', EL, '8'),
    );
  } else {
    out.push(
      chapa('frenteElemento', 'Painel visor', 'tampa', 'L / 2', '-P - 5', 'hInst + A * 0.72', 'L * 0.72', 'A * 0.26', '6', PR, '4'),
      chapa('visor', 'Visor', 'visor', 'L / 2', '-P - 8', 'hInst + A * 0.72', 'L * 0.6', 'A * 0.17', '4', 'mat_placa_claro_ilum'),
      { ...disco('led', 'Indicador luminoso', 'generico', 'L * (0.3 + (i - 1) * 0.2)', '-P - 6', 'hInst + A * 0.52', 'min(L, A) * 0.05', '7', 'mat_placa_verde'), repetir: '2' },
      disco('ledAlarme', 'Indicador de alarme', 'generico', 'L * 0.7', '-P - 6', 'hInst + A * 0.52', 'min(L, A) * 0.05', '7', 'mat_placa_amarelo'),
      { ...chapa('tecla', 'Tecla', 'generico', 'L * (0.3 + (i - 1 - floor((i - 1) / 3) * 3) * 0.2)', '-P - 6', 'hInst + A * (0.38 - floor((i - 1) / 3) * 0.1)', 'L * 0.13', 'A * 0.06', '7', EL, '3'), repetir: '9' },
      disco('fechadura', 'Fechadura', 'generico', 'L * 0.88', '-P - 6', 'hInst + A * 0.1', 'min(L, A) * 0.07', '7', CR),
    );
  }
  return out;
}

/**
 * Suporte de extintor (parede e piso): chapa de fixação, apoio com aba e mãos-francesas, cinta que abraça o cilindro e
 * gancho superior; no tipo de piso, também a base no chão e o poste até a prateleira. No tipo de parede, a face da parede
 * fica em y = 0 e a peça entra na sala (y < 0), como a hospedagem de parede; o tipo piso mantém frente em y = 0 e fundo
 * em y = P.
 */
export function corposSuporteParede(): Corpo[] {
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
      // Perfil no plano (u = −Z, v = Y) depois do giro em Y; o comprimento é a espessura em X.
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
  ];
  return out.map((c) => (c.id === 'basePisoCorpo' || c.id === 'posteCorpo' ? { ...c, quando: 'fixacao == "piso"' } : c));
}

/** Grade de ventilação permanente: aro, fundo escuro e venezianas inclinadas; no par, a mesma grade embaixo e em cima. */
export function corposVentilacaoPermanente(): Corpo[] {
  const e = 'min(L, A) * 0.1';
  const passo = `(A - ${e} * 2) / 5`;
  const grade = (sufixo: string, rotulo: string, base: string, quando?: string): Corpo[] =>
    ([
      corpo(`aro${sufixo}`, `Aro da grade ${rotulo}`, 'tampa', {
        tipo: 'extrusao',
        perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'A', espessura: e },
        comprimento: 'P',
      }, ['L / 2', '0', `${base} + A / 2`], AL, FACE),
      chapa(`fundo${sufixo}`, `Fundo da grade ${rotulo}`, 'generico', 'L / 2', 'P - 3', `${base} + A / 2`, `L - ${e} * 2`, `A - ${e} * 2`, '3', PR, '0'),
      {
        ...corpo(`veneziana${sufixo}`, `Veneziana ${rotulo}`, 'generico', {
          tipo: 'extrusao',
          // Perfil no plano (u = −Z, v = Y) depois do giro em Y: lâmina que sobe da frente para o fundo.
          perfil: { tipo: 'poligono', pontos: [['0', '2'], [`0 - ${passo} * 0.35`, '2'], [`0 - ${passo} * 1.0`, 'min(P - 3, 18)'], [`0 - ${passo} * 0.65`, 'min(P - 3, 18)']] },
          comprimento: `L - ${e} * 2`,
        }, [e, '0', `${base} + ${e} + (i - 1) * ${passo}`], AL, ['0', '90', '0']),
        repetir: '5',
      },
    ] as Corpo[]).map((c) => (quando ? { ...c, quando } : c));
  return [...grade('Inf', 'inferior', 'hInf'), ...grade('Sup', 'superior', 'hSup', 'modo == "par"')];
}
