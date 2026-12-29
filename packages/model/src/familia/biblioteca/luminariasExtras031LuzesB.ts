import type { Familia } from '../tipos.ts';
import { corposLampadas, parametroLampada, parametrosComuns, parametrosFotometria } from './luminariasApoio.ts';
import { comprimento, derivado, enumerado } from './novosApoio.ts';
import {
  ALUMINIO,
  BRANCO,
  DIFUSOR,
  METAL,
  PRETO,
  TECIDO,
  blocoZ,
  cilindroZ,
  corpoEm,
  familiaExtra,
  ligacaoEletroduto,
  ligacaoForca,
  mascaraCirculo,
  mascaraRetangulo,
  simboloPlanta,
  tipoLuminaria,
} from './luminariasExtras031Apoio.ts';

/*
 * Luminárias extras (ficha elet-luz-extras): 5. pendente com cúpula, 6. poste/jardim, 7. balizador de piso, 8. plafon de embutir.
 */

// ───────────────────────── 5. pendente com cúpula ─────────────────────────

const PENDENTE_CUPULA: Familia = familiaExtra({
  id: 'fam_luminaria_pendente_cupula',
  nome: 'Pendente com cúpula',
  descricao:
    'Pendente com cúpula redonda (abajur cilíndrico) ou domo, difusor branco opaco na base, cabo, canopla junto ao forro e ponto de força no topo. CONFERIR dimensões, cabo e fotometria.',
  hospedagem: 'nivel',
  montagemTeto: { modo: 'pendurada' },
  parametros: [
    ...parametrosComuns(),
    comprimento('L', 'Diâmetro', 320, 120, 800, 1),
    comprimento('A', 'Altura total (queda)', 700, 200, 3000, 1),
    comprimento('P', 'Profundidade', 320, 120, 800, 1),
    comprimento('H', 'Altura da cúpula', 180, 20, 600, 1),
    comprimento('E', 'Espessura do difusor', 4, 1, 15, 1),
    enumerado('estilo', 'Estilo da cúpula', 'redondo', [['redondo', 'Redondo'], ['domo', 'Domo']], 'tipo'),
    derivado('Hef', 'Altura efetiva da cúpula', 'min(H, max(20, A - 80))'),
    derivado('hCanop', 'Altura da canopla', 'min(30, max(8, A * 0.08))'),
    derivado('Db', 'Diâmetro do corpo', 'max(20, min(L, P) - 8)'),
    derivado('Dd', 'Diâmetro do difusor', 'max(16, min(L, P) - 16)'),
    parametroLampada('a60'),
    ...parametrosFotometria(12, 1100, 3000),
  ],
  corpos: [
    // Cúpula aberta embaixo: parede em anel, tampa no alto, aro aceso na boca e a lâmpada pendurada no soquete.
    corpoEm('difusor', 'Aro difusor do pendente', 'visor', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: 'Dd', diametroInterno: 'Dd - 12', segmentos: '24' }, comprimento: 'E' }, ['L / 2', 'P / 2', '0'], DIFUSOR),
    corpoEm('corpoRedondo', 'Cúpula redonda', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: 'Db', diametroInterno: 'Db - 6', segmentos: '24' }, comprimento: 'max(2, Hef - E)' }, ['L / 2', 'P / 2', '0'], TECIDO, { quando: 'estilo == "redondo"' }),
    cilindroZ('tampaCupula', 'Tampa da cúpula redonda', 'corpo', 'Db', 'E', 'L / 2', 'P / 2', 'Hef - E', TECIDO, { quando: 'estilo == "redondo"' }),
    cilindroZ('tampaDomo', 'Tampa da cúpula domo', 'corpo', 'min(L, P) * 0.45', 'E', 'L / 2', 'P / 2', 'Hef - E', BRANCO, { quando: 'estilo == "domo"' }),
    cilindroZ('soquete', 'Soquete do pendente', 'generico', '42', '30', 'L / 2', 'P / 2', 'Hef - E - 30', PRETO),
    ...corposLampadas('pendenteCupula', { a60: { origem: ['L / 2', 'P / 2', 'Hef - E'], rotacao: ['180', '0', '0'], quando: 'Hef >= 120' }, gu10: { origem: ['L / 2', 'P / 2', 'Hef - E - 30'], rotacao: ['180', '0', '0'] } }),
    // Domo oco: casca de 3 mm girada em torno do eixo, da boca (raio R) ao topo (raio 0,45 R).
    corpoEm(
      'corpoDomo',
      'Cúpula domo',
      'corpo',
      { tipo: 'revolucao', perfil: { tipo: 'poligono', pontos: [['min(L, P) / 2 - 3', '0'], ['min(L, P) / 2', '0'], ['min(L, P) * 0.225', 'max(2, Hef)'], ['min(L, P) * 0.225 - 3', 'max(2, Hef)']] }, angulo: '360', segmentos: '24' },
      ['L / 2', 'P / 2', '0'],
      BRANCO,
      { quando: 'estilo == "domo"' },
    ),
    cilindroZ('cabo', 'Cabo de suspensão', 'generico', '8', 'max(1, A - Hef - hCanop)', 'L / 2', 'P / 2', 'Hef', PRETO, {}, '8'),
    cilindroZ('canopla', 'Canopla de teto', 'corpo', 'max(40, min(L * 0.4, 140))', 'hCanop', 'L / 2', 'P / 2', 'A - hCanop', BRANCO),
    cilindroZ('prensas', 'Entradas no topo', 'generico', '14', 'min(6, hCanop)', 'i == 1 ? L / 2 : L / 2 + min(15, L * 0.1)', 'P / 2', 'A - min(6, hCanop)', PRETO, { repetir: '2' }),
  ],
  ligacoes: [
    ligacaoForca(['L / 2', 'P / 2', 'A'], ['0', '0', '1']),
    ligacaoEletroduto('eletroduto', 'Entrada de eletroduto: topo', ['L / 2 + min(15, L * 0.1)', 'P / 2', 'A'], ['0', '0', '1']),
  ],
  tipos: [
    tipoLuminaria('redondo', 'Pendente cúpula redonda', { L: 320, A: 700, P: 320, H: 180, E: 4, estilo: 'redondo', potencia: 12, fluxoLuminoso: 1100, temperaturaCor: 3000 }),
    tipoLuminaria('domo', 'Pendente cúpula domo', { L: 300, A: 700, P: 300, H: 220, E: 4, estilo: 'domo', potencia: 12, fluxoLuminoso: 1100, temperaturaCor: 3000 }),
  ],
  tipoPadrao: 'redondo',
  simbolos: [
    simboloPlanta('Pendente com cúpula (planta)', [
      mascaraCirculo('L / 2', 'P / 2', 'min(L, P) * 0.45'),
      { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'min(L, P) * 0.22' },
      { tipo: 'linha', de: ['L / 2', 'P / 2 - min(L, P) * 0.35'], ate: ['L / 2', 'P / 2 + min(L, P) * 0.35'] },
      { tipo: 'linha', de: ['L / 2 - min(L, P) * 0.35', 'P / 2'], ate: ['L / 2 + min(L, P) * 0.35', 'P / 2'] },
    ]),
  ],
  luz: {
    tipo: 'area',
    forma: 'disco',
    cor: { modo: 'kelvin', kelvin: 3000 },
    fluxoLm: 1100,
    tamanhoMm: { largura: 300, altura: 300 },
    projetaSombra: true,
    lampadaVisivel: true,
    posicaoLocalMm: { x: 160, y: 160, z: -5 },
    direcaoLocal: { x: 0, y: 0, z: -1 },
  },
});

// ───────────────────────── 6. poste / jardim ─────────────────────────

const POSTE_JARDIM: Familia = familiaExtra({
  id: 'fam_luminaria_poste_jardim',
  nome: 'Luminária de poste e jardim',
  descricao:
    'Luminária externa de piso: poste de 1,0 a 3,0 m, balizador baixo e espeto de jardim, com corpo metálico, difusor branco opaco na cabeça e entradas de eletroduto na base. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  parametros: [
    ...parametrosComuns(),
    comprimento('L', 'Largura', 220, 80, 600, 1),
    comprimento('A', 'Altura', 2000, 300, 3000, 1),
    comprimento('P', 'Profundidade', 220, 80, 600, 1),
    enumerado('forma', 'Forma', 'poste', [['poste', 'Poste'], ['balizador', 'Balizador'], ['espeto', 'Espeto']], 'tipo'),
    derivado('hCab', 'Altura da cabeça do poste', 'min(A * 0.28, 280)'),
    derivado('bCorpo', 'Corpo do balizador', 'max(60, A - 190)'),
    derivado('hDif', 'Difusor do balizador', 'max(20, A - 20 - (30 + bCorpo))'),
    derivado('hEspCab', 'Cabeça do espeto', 'min(180, max(60, A * 0.4))'),
    ...parametrosFotometria(20, 2000, 3000),
  ],
  corpos: [
    cilindroZ('basePoste', 'Base do poste', 'generico', 'max(100, min(L, P) * 0.55)', '40', 'L / 2', 'P / 2', '0', METAL, { quando: 'forma == "poste"' }),
    cilindroZ('poste', 'Poste', 'corpo', 'max(30, min(L, P) * 0.22)', 'max(100, A - hCab)', 'L / 2', 'P / 2', '0', ALUMINIO, { quando: 'forma == "poste"' }),
    cilindroZ('difusorPoste', 'Difusor do poste', 'visor', 'min(L, P) * 0.88', 'max(10, hCab * 0.65)', 'L / 2', 'P / 2', 'A - hCab', DIFUSOR, { quando: 'forma == "poste"' }),
    cilindroZ('topoPoste', 'Topo da cabeça do poste', 'corpo', 'min(L, P)', 'max(6, hCab * 0.35)', 'L / 2', 'P / 2', 'A - hCab * 0.35', BRANCO, { quando: 'forma == "poste"' }),
    cilindroZ('baseBalizador', 'Base do balizador', 'generico', 'min(L, P) * 0.7', '30', 'L / 2', 'P / 2', '0', METAL, { quando: 'forma == "balizador"' }),
    cilindroZ('corpoBalizador', 'Corpo do balizador', 'corpo', 'min(L, P) * 0.8', 'bCorpo', 'L / 2', 'P / 2', '30', ALUMINIO, { quando: 'forma == "balizador"' }),
    cilindroZ('difusorBalizador', 'Difusor do balizador', 'visor', 'min(L, P) * 0.82', 'hDif', 'L / 2', 'P / 2', '30 + bCorpo', DIFUSOR, { quando: 'forma == "balizador"' }),
    cilindroZ('tampaBalizador', 'Tampa do balizador', 'corpo', 'min(L, P) * 0.86', '20', 'L / 2', 'P / 2', 'A - 20', BRANCO, { quando: 'forma == "balizador"' }),
    cilindroZ('baseEspeto', 'Base do espeto', 'generico', 'max(40, min(L, P) * 0.4)', '30', 'L / 2', 'P / 2', '0', METAL, { quando: 'forma == "espeto"' }),
    cilindroZ('hasteEspeto', 'Haste do espeto', 'corpo', 'max(24, min(L, P) * 0.22)', 'max(80, A - hEspCab)', 'L / 2', 'P / 2', '0', ALUMINIO, { quando: 'forma == "espeto"' }),
    cilindroZ('difusorEspeto', 'Difusor do espeto', 'visor', 'min(L, P) * 0.8', 'max(10, hEspCab - 20)', 'L / 2', 'P / 2', 'A - hEspCab', DIFUSOR, { quando: 'forma == "espeto"' }),
    cilindroZ('topoEspeto', 'Topo do espeto', 'corpo', 'min(L, P) * 0.86', '20', 'L / 2', 'P / 2', 'A - 20', BRANCO, { quando: 'forma == "espeto"' }),
    cilindroZ('prensas', 'Entradas na base', 'generico', '20', 'min(12, A * 0.05)', 'i == 1 ? L * 0.35 : L * 0.65', 'P / 2', '0', PRETO, { repetir: '2' }),
  ],
  ligacoes: [
    ligacaoForca(['L * 0.35', 'P / 2', '0'], ['0', '0', '-1']),
    ligacaoEletroduto('eletroduto', 'Entrada de eletroduto: base', ['L * 0.65', 'P / 2', '0'], ['0', '0', '-1']),
  ],
  tipos: [
    tipoLuminaria('poste1000', 'Poste 1,0 m', { L: 200, A: 1000, P: 200, forma: 'poste', potencia: 12, fluxoLuminoso: 1200, temperaturaCor: 3000 }),
    tipoLuminaria('poste2000', 'Poste 2,0 m', { L: 220, A: 2000, P: 220, forma: 'poste', potencia: 20, fluxoLuminoso: 2000, temperaturaCor: 3000 }),
    tipoLuminaria('poste3000', 'Poste 3,0 m', { L: 240, A: 3000, P: 240, forma: 'poste', potencia: 30, fluxoLuminoso: 3000, temperaturaCor: 3000 }),
    tipoLuminaria('balizador', 'Balizador baixo', { L: 160, A: 600, P: 160, forma: 'balizador', potencia: 10, fluxoLuminoso: 900, temperaturaCor: 3000 }),
    tipoLuminaria('espeto', 'Espeto de jardim', { L: 120, A: 450, P: 120, forma: 'espeto', potencia: 8, fluxoLuminoso: 700, temperaturaCor: 3000 }),
  ],
  tipoPadrao: 'poste2000',
  simbolos: [
    simboloPlanta('Luminária de poste e jardim (planta)', [
      mascaraCirculo('L / 2', 'P / 2', 'min(L, P) * 0.48'),
      { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'min(L, P) * 0.25' },
      { tipo: 'linha', de: ['L / 2 - min(L, P) * 0.3', 'P / 2 - min(L, P) * 0.3'], ate: ['L / 2 + min(L, P) * 0.3', 'P / 2 + min(L, P) * 0.3'] },
      { tipo: 'linha', de: ['L / 2 - min(L, P) * 0.3', 'P / 2 + min(L, P) * 0.3'], ate: ['L / 2 + min(L, P) * 0.3', 'P / 2 - min(L, P) * 0.3'] },
    ]),
  ],
  luz: {
    tipo: 'spot',
    cor: { modo: 'kelvin', kelvin: 3000 },
    fluxoLm: 2000,
    conesGraus: { interno: 60, externo: 120 },
    projetaSombra: true,
    lampadaVisivel: true,
    posicaoLocalMm: { x: 110, y: 110, z: 1900 },
    direcaoLocal: { x: 0, y: 0, z: -1 },
  },
});

// ───────────────────────── 7. balizador de piso ─────────────────────────

const BALIZADOR_PISO: Familia = familiaExtra({
  id: 'fam_luminaria_balizador_piso',
  nome: 'Luminária de embutir no piso (balizador)',
  descricao:
    'Balizador de piso de corpo baixo, redondo ou quadrado, com base metálica, corpo branco, difusor branco opaco no topo e entradas de eletroduto na base. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  parametros: [
    ...parametrosComuns(),
    comprimento('L', 'Largura', 160, 80, 500, 1),
    comprimento('A', 'Altura', 180, 80, 800, 1),
    comprimento('P', 'Profundidade', 160, 80, 500, 1),
    comprimento('E', 'Espessura do difusor', 16, 2, 30, 1),
    enumerado('formato', 'Formato', 'redondo', [['redondo', 'Redondo'], ['quadrado', 'Quadrado']], 'tipo'),
    derivado('hRodape', 'Altura da base', 'min(20, A * 0.15)'),
    derivado('hCorpo', 'Altura do corpo', 'max(20, A - hRodape - E)'),
    ...parametrosFotometria(8, 700, 3000),
  ],
  corpos: [
    cilindroZ('baseRedonda', 'Base redonda', 'generico', 'L', 'hRodape', 'L / 2', 'P / 2', '0', METAL, { quando: 'formato == "redondo"' }),
    blocoZ('baseQuadrada', 'Base quadrada', 'generico', 'L', 'P', 'hRodape', 'L / 2', 'P / 2', '0', METAL, { quando: 'formato == "quadrado"' }, '8'),
    cilindroZ('corpoRedondo', 'Corpo redondo', 'corpo', 'L - 20', 'hCorpo', 'L / 2', 'P / 2', 'hRodape', BRANCO, { quando: 'formato == "redondo"' }),
    blocoZ('corpoQuadrado', 'Corpo quadrado', 'corpo', 'L - 20', 'P - 20', 'hCorpo', 'L / 2', 'P / 2', 'hRodape', BRANCO, { quando: 'formato == "quadrado"' }),
    cilindroZ('difusorRedondo', 'Difusor redondo', 'visor', 'L - 12', 'E', 'L / 2', 'P / 2', 'A - E', DIFUSOR, { quando: 'formato == "redondo"' }),
    blocoZ('difusorQuadrado', 'Difusor quadrado', 'visor', 'L - 12', 'P - 12', 'E', 'L / 2', 'P / 2', 'A - E', DIFUSOR, { quando: 'formato == "quadrado"' }),
    cilindroZ('prensas', 'Entradas na base', 'generico', '18', 'min(12, max(4, hRodape))', 'i == 1 ? L * 0.35 : L * 0.65', 'P / 2', '0', PRETO, { repetir: '2' }),
  ],
  ligacoes: [
    ligacaoForca(['L * 0.35', 'P / 2', '0'], ['0', '0', '-1']),
    ligacaoEletroduto('eletroduto', 'Entrada de eletroduto: base', ['L * 0.65', 'P / 2', '0'], ['0', '0', '-1']),
  ],
  tipos: [
    tipoLuminaria('redondo', 'Balizador redondo', { L: 160, A: 180, P: 160, E: 16, formato: 'redondo', potencia: 8, fluxoLuminoso: 700, temperaturaCor: 3000 }),
    tipoLuminaria('quadrado', 'Balizador quadrado', { L: 160, A: 180, P: 160, E: 16, formato: 'quadrado', potencia: 8, fluxoLuminoso: 700, temperaturaCor: 3000 }),
  ],
  tipoPadrao: 'redondo',
  simbolos: [
    simboloPlanta('Balizador de piso (planta)', [
      mascaraCirculo('L / 2', 'P / 2', 'min(L, P) * 0.48', 16, true),
      { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'min(L, P) * 0.2' },
      { tipo: 'linha', de: ['L / 2', 'P / 2 - min(L, P) * 0.36'], ate: ['L / 2', 'P / 2 + min(L, P) * 0.36'] },
      { tipo: 'linha', de: ['L / 2 - min(L, P) * 0.36', 'P / 2'], ate: ['L / 2 + min(L, P) * 0.36', 'P / 2'] },
    ]),
  ],
  luz: {
    tipo: 'spot',
    cor: { modo: 'kelvin', kelvin: 3000 },
    fluxoLm: 700,
    conesGraus: { interno: 30, externo: 120 },
    projetaSombra: true,
    lampadaVisivel: true,
    posicaoLocalMm: { x: 80, y: 80, z: 190 },
    direcaoLocal: { x: 0, y: 0, z: 1 },
  },
});

// ───────────────────────── 8. plafon de embutir sem aro ─────────────────────────

const PLAFON_EMBUTIR: Familia = familiaExtra({
  id: 'fam_luminaria_plafon_embutir',
  nome: 'Plafon de embutir sem aro',
  descricao:
    'Plafon de embutir sem aro visível, redondo ou quadrado, com difusor branco opaco rente ao forro, caixa acima do forro e ponto de força/eletroduto no topo. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  montagemTeto: { modo: 'embutida', espessuraMm: 0 },
  parametros: [
    ...parametrosComuns(),
    comprimento('L', 'Largura', 300, 100, 800, 1),
    comprimento('A', 'Altura', 60, 20, 300, 1),
    comprimento('P', 'Profundidade', 300, 100, 800, 1),
    comprimento('E', 'Espessura do difusor', 6, 1, 15, 1),
    enumerado('formato', 'Formato', 'redondo', [['redondo', 'Redondo'], ['quadrado', 'Quadrado']], 'tipo'),
    ...parametrosFotometria(18, 1600, 4000),
  ],
  corpos: [
    cilindroZ('corpoRedondo', 'Caixa redonda', 'corpo', 'L', 'A - E', 'L / 2', 'P / 2', 'E', BRANCO, { quando: 'formato == "redondo"' }),
    blocoZ('corpoQuadrado', 'Caixa quadrada', 'corpo', 'L', 'P', 'A - E', 'L / 2', 'P / 2', 'E', BRANCO, { quando: 'formato == "quadrado"' }),
    cilindroZ('difusorRedondo', 'Difusor redondo', 'visor', 'L - 8', 'E', 'L / 2', 'P / 2', '0', DIFUSOR, { quando: 'formato == "redondo"' }),
    blocoZ('difusorQuadrado', 'Difusor quadrado', 'visor', 'L - 8', 'P - 8', 'E', 'L / 2', 'P / 2', '0', DIFUSOR, { quando: 'formato == "quadrado"' }),
    cilindroZ('prensas', 'Entradas no topo', 'generico', '14', 'min(8, max(2, A - E))', 'i == 1 ? L / 2 : L / 2 - 30', 'P / 2', 'A - min(8, max(2, A - E))', PRETO, { repetir: '2' }),
  ],
  ligacoes: [
    ligacaoForca(['L / 2', 'P / 2', 'A'], ['0', '0', '1']),
    ligacaoEletroduto('eletroduto', 'Entrada de eletroduto: topo', ['L / 2 - 30', 'P / 2', 'A'], ['0', '0', '1']),
  ],
  tipos: [
    tipoLuminaria('redondo300', 'Plafon embutir redondo 300', { L: 300, A: 60, P: 300, E: 6, formato: 'redondo', potencia: 18, fluxoLuminoso: 1600, temperaturaCor: 4000 }),
    tipoLuminaria('quadrado300', 'Plafon embutir quadrado 300', { L: 300, A: 60, P: 300, E: 6, formato: 'quadrado', potencia: 18, fluxoLuminoso: 1600, temperaturaCor: 4000 }),
  ],
  tipoPadrao: 'redondo300',
  simbolos: [
    simboloPlanta(
      'Plafon embutir redondo (planta)',
      [
        mascaraCirculo('L / 2', 'P / 2', 'min(L, P) * 0.46'),
        { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'min(L, P) * 0.22' },
        { tipo: 'linha', de: ['L / 2 - min(L, P) * 0.3', 'P / 2 - min(L, P) * 0.3'], ate: ['L / 2 + min(L, P) * 0.3', 'P / 2 + min(L, P) * 0.3'] },
        { tipo: 'linha', de: ['L / 2 - min(L, P) * 0.3', 'P / 2 + min(L, P) * 0.3'], ate: ['L / 2 + min(L, P) * 0.3', 'P / 2 - min(L, P) * 0.3'] },
      ],
      'formato == "redondo"',
      'plantaRedondo',
    ),
    simboloPlanta(
      'Plafon embutir quadrado (planta)',
      [
        mascaraRetangulo(),
        mascaraRetangulo('min(L, P) * 0.08', 'min(L, P) * 0.08', 'L - min(L, P) * 0.08', 'P - min(L, P) * 0.08', true),
        { tipo: 'linha', de: ['L / 2', 'min(L, P) * 0.08'], ate: ['L / 2', 'P - min(L, P) * 0.08'] },
        { tipo: 'linha', de: ['min(L, P) * 0.08', 'P / 2'], ate: ['L - min(L, P) * 0.08', 'P / 2'] },
      ],
      'formato == "quadrado"',
      'plantaQuadrado',
    ),
  ],
  luz: {
    tipo: 'area',
    forma: 'disco',
    cor: { modo: 'kelvin', kelvin: 4000 },
    fluxoLm: 1600,
    tamanhoMm: { largura: 300, altura: 300 },
    projetaSombra: true,
    lampadaVisivel: true,
    posicaoLocalMm: { x: 150, y: 150, z: -5 },
    direcaoLocal: { x: 0, y: 0, z: -1 },
  },
});

/** Luminárias extras 5 a 8 (pendente, poste/jardim, balizador de piso e plafon de embutir). */
export const LUMINARIAS_EXTRAS_031_B: Familia[] = [
  PENDENTE_CUPULA,
  POSTE_JARDIM,
  BALIZADOR_PISO,
  PLAFON_EMBUTIR,
];
