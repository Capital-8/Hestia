import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Corpo, Perfil } from '../tiposCorpo.ts';
import { bloco, contornoElipse, nova } from './novosApoio.ts';
import { caixa, cilindro, pernaConica, pernaQuadrada } from './geradoresFormas.ts';
import { alca, comCorposNo3d, calc, comVeio, contar, medida, opcao, simNao, veio } from './geradoresApoio.ts';

/*
 * Gerador de MESA (0.2.9, alto padrão). Combina uma BASE (saia clássica com espiga, tacos de canto e fixação do tampo com
 * folga; cavalete em I ou A com travessa e cunha passante; pedestal central ou duplo; bases metálicas em X, trapézio,
 * esqui e U invertido, com solda, sapatas niveladoras e chapa de fixação) com um TAMPO (madeira maciça de tábuas
 * coladas, lâmina sobre MDF com fita, pedra ou vidro temperado), borda (reta, chanfro, boleada, faca, engrossada ou
 * orgânica) e, se quiser, extensão (borboleta ou tampos avulsos, aberta ou fechada). Mesas de centro, laterais, de
 * escritório e bancadas usam as mesmas bases e tampos, com proporções próprias. Os avisos (`aviso*`) são derivados: valem 1
 * quando o desenho sai do construtivamente razoável. Todo material vem do catálogo único.
 */

const FORMATOS: ReadonlyArray<readonly [string, string]> = [['retangular', 'Retangular'], ['redondo', 'Redondo'], ['oval', 'Oval']];
const BORDAS: ReadonlyArray<readonly [string, string]> = [['reta', 'Reta'], ['arredondada', 'Arredondada'], ['chanfrada', 'Chanfrada']];
const BORDAS_ESP: ReadonlyArray<readonly [string, string]> = [['nenhuma', 'Simples'], ['faca', 'Faca (bisel inferior)'], ['engrossada', 'Meia-esquadria engrossada'], ['organica', 'Orgânica']];
const PERNAS: ReadonlyArray<readonly [string, string]> = [['retas', 'Retas'], ['torneadas', 'Torneadas'], ['metal', 'Metal']];
const PERFIS_PERNA: ReadonlyArray<readonly [string, string]> = [['conica', 'Cônica (afina por dentro)'], ['reta', 'Reta'], ['chanfrada', 'Chanfrada']];
const POSICOES: ReadonlyArray<readonly [string, string]> = [['canto', 'Nos cantos'], ['recuada', 'Recuadas'], ['central', 'Central']];
const TAMPOS: ReadonlyArray<readonly [string, string]> = [['macico', 'Madeira maciça'], ['laminado', 'Lâmina sobre MDF'], ['pedra', 'Pedra'], ['vidro', 'Vidro temperado']];
const BASES: ReadonlyArray<readonly [string, string]> = [
  ['saia', 'Saia e pernas'], ['cavalete', 'Cavalete'], ['pedestal', 'Pedestal central'], ['pedestalDuplo', 'Pedestal duplo'],
  ['metalX', 'Metálica em X'], ['metalTrapezio', 'Metálica trapézio'], ['metalEsqui', 'Metálica esqui'], ['metalU', 'Metálica em U invertido'],
];
const USOS: ReadonlyArray<readonly [string, string]> = [['jantar', 'Jantar'], ['escritorio', 'Escritório'], ['centro', 'Centro'], ['lateral', 'Lateral'], ['bancada', 'Bancada alta']];
const EXTENSOES: ReadonlyArray<readonly [string, string]> = [['nao', 'Fixa'], ['borboleta', 'Borboleta (tampo central rebatível)'], ['avulsos', 'Tampos avulsos nas pontas']];
const CAVALETES: ReadonlyArray<readonly [string, string]> = [['I', 'Pés em I'], ['A', 'Pés em A'], ['X', 'Pés cruzados em X']];
const COLUNAS: ReadonlyArray<readonly [string, string]> = [['cilindrica', 'Cilíndrica'], ['quadrada', 'Quadrada'], ['torneada', 'Torneada']];
const PES_PEDESTAL: ReadonlyArray<readonly [string, string]> = [['disco', 'Disco'], ['cruz', 'Cruz'], ['estrela', 'Estrela (3 braços)']];
const PERFIS_METAL: ReadonlyArray<readonly [string, string]> = [['tubo', 'Tubo quadrado'], ['chapa', 'Chapa dobrada']];

const MAD: ReadonlyArray<readonly [string, string]> = [
  ['comp_carvalho', 'Carvalho'], ['comp_nogueira', 'Nogueira'], ['comp_freijo', 'Freijó'], ['comp_madeira_clara', 'Madeira clara'],
  ['comp_offwhite', 'Laca off-white'], ['comp_branco', 'Laca branca'], ['comp_grafite', 'Laca grafite'],
];
const ESTRUTURA: ReadonlyArray<readonly [string, string]> = [
  ...MAD, ['comp_aco_preto_fosco', 'Aço preto fosco'], ['comp_inox_escovado', 'Inox escovado'], ['comp_laton', 'Latão'], ['comp_aluminio', 'Alumínio'],
];
const METAIS: ReadonlyArray<readonly [string, string]> = [
  ['comp_aco_preto_fosco', 'Aço preto fosco'], ['comp_inox_escovado', 'Inox escovado'], ['comp_laton', 'Latão'], ['comp_aluminio', 'Alumínio'], ['comp_cobre', 'Cobre'],
];
const PEDRAS: ReadonlyArray<readonly [string, string]> = [['comp_calacatta', 'Mármore claro'], ['comp_preto_sg', 'Granito preto'], ['comp_marmore_escuro', 'Mármore escuro']];
const VIDROS: ReadonlyArray<readonly [string, string]> = [['comp_vidro_incolor', 'Incolor'], ['comp_vidro_fume', 'Fumê'], ['comp_vidro_bronze', 'Bronze'], ['comp_vidro_verde', 'Verde']];
const SAPATAS: ReadonlyArray<readonly [string, string]> = [['comp_grafite', 'Preto'], ['comp_aluminio', 'Alumínio'], ['comp_inox_escovado', 'Inox']];

function parametros(): Parametro[] {
  return [
    medida('L', 'Comprimento do tampo', 1600, 400, 3600),
    medida('A', 'Altura', 750, 300, 1150),
    medida('P', 'Largura do tampo', 900, 400, 1600),
    opcao('uso', 'Uso', 'jantar', USOS),
    opcao('base', 'Base', 'saia', BASES),
    opcao('tampo', 'Tampo', 'macico', TAMPOS),
    opcao('formato', 'Formato do tampo', 'retangular', FORMATOS),
    opcao('borda', 'Borda', 'arredondada', BORDAS),
    opcao('bordaEspecial', 'Acabamento da borda', 'nenhuma', BORDAS_ESP),
    opcao('pernas', 'Pernas', 'retas', PERNAS),
    opcao('perfilPerna', 'Perfil da perna', 'conica', PERFIS_PERNA),
    opcao('posicao', 'Posição das pernas', 'canto', POSICOES),
    medida('balanco', 'Balanço do tampo', 150, 40, 450, 10),
    contar('lugares', 'Lugares desejados', 6, 1, 16),
    simNao('travessasTopo', 'Travessas de topo (tampo maciço)', false),
    opcao('extensivel', 'Extensão', 'nao', EXTENSOES),
    simNao('aberta', 'Mostrar aberta', false),
    medida('ext', 'Extensão total aberta', 450, 200, 900, 10),
    opcao('formaCavalete', 'Cavalete', 'I', CAVALETES),
    simNao('cunha', 'Cunha passante na travessa', true),
    opcao('colunaPedestal', 'Coluna do pedestal', 'cilindrica', COLUNAS),
    opcao('pePedestal', 'Pé do pedestal', 'cruz', PES_PEDESTAL),
    opcao('perfilMetal', 'Perfil da base metálica', 'tubo', PERFIS_METAL),
    medida('tuboMetal', 'Seção do tubo', 40, 25, 60, 5),
    medida('alturaSaia', 'Altura da saia', 90, 60, 160, 5),
    medida('espPedra', 'Espessura da pedra', 25, 20, 30, 1),
    medida('espVidro', 'Espessura do vidro', 12, 8, 19, 1),
    simNao('juncoes', 'Mostrar junções (vista explodida)', false),
    opcao('acab', 'Tampo (madeira)', 'comp_carvalho', MAD),
    opcao('acabPedra', 'Tampo (pedra)', 'comp_calacatta', PEDRAS),
    opcao('acabVidro', 'Tampo (vidro)', 'comp_vidro_incolor', VIDROS),
    opcao('acabPes', 'Pernas, cavalete e pedestal', 'comp_nogueira', ESTRUTURA),
    opcao('acabSaia', 'Saia', 'comp_nogueira', ESTRUTURA),
    opcao('acabMetal', 'Base metálica', 'comp_aco_preto_fosco', METAIS),
    opcao('acabSapata', 'Sapatas niveladoras', 'comp_grafite', SAPATAS),
    veio(),
    medida('raioQuina', 'Raio das quinas', 45, 0, 150, 5),
    // Espessuras e alturas.
    calc('espT', 'Espessura do tampo', 'tampo == "vidro" ? espVidro : tampo == "pedra" ? espPedra : tampo == "laminado" ? 30 : base == "cavalete" ? 48 : 40'),
    calc('hB', 'Altura da base', 'A - espT'),
    calc('eP', 'Espessura da perna', 'pernas == "metal" ? 40 : (pernas == "retas" && tampo == "macico") ? 85 : 60'),
    // Layout das pernas (saia): nos cantos ou recuadas pelo balanço.
    calc('ix', 'Recuo X', 'posicao == "canto" ? 60 : balanco'),
    calc('iy', 'Recuo Y', 'posicao == "canto" ? 60 : min(balanco, P * 0.22)'),
    calc('bx', 'Balanço em X', 'balanco'),
    calc('by', 'Balanço em Y', 'min(balanco, P * 0.22)'),
    calc('lx1', 'Pé esquerdo X', 'formato == "retangular" ? ix : L / 2 - L * 0.28'),
    calc('lx2', 'Pé direito X', 'formato == "retangular" ? L - ix - eP : L / 2 + L * 0.28 - eP'),
    calc('ly1', 'Pé frontal Y', 'formato == "retangular" ? iy : P / 2 - P * 0.28'),
    calc('ly2', 'Pé traseiro Y', 'formato == "retangular" ? P - iy - eP : P / 2 + P * 0.28 - eP'),
    calc('hAv', 'Altura do avental', 'pernas == "metal" ? 50 : alturaSaia'),
    calc('eAv', 'Espessura do avental', 'pernas == "metal" ? 20 : 22'),
    calc('recuoSaia', 'Recuo da saia na perna', '12'),
    calc('ex', 'Afastamento da vista explodida', 'juncoes ? 70 : 0'),
    calc('raioTampo', 'Raio do tampo', 'bordaEspecial == "organica" ? clamp(min(L, P) * 0.28, 40, 400) : borda == "arredondada" ? max(raioQuina, 1) : 1'),
    // Marcadores de base (0 ou 1).
    calc('fSaia', 'Base com saia', 'base == "saia" && posicao != "central" ? 1 : 0'),
    calc('fCav', 'Base de cavalete', 'base == "cavalete" ? 1 : 0'),
    calc('fPed', 'Pedestal central', 'base == "pedestal" || (base == "saia" && posicao == "central") ? 1 : 0'),
    calc('fPed2', 'Pedestal duplo', 'base == "pedestalDuplo" ? 1 : 0'),
    calc('fX', 'Metálica em X', 'base == "metalX" ? 1 : 0'),
    calc('fTrap', 'Metálica trapézio', 'base == "metalTrapezio" ? 1 : 0'),
    calc('fEsq', 'Metálica esqui', 'base == "metalEsqui" ? 1 : 0'),
    calc('fU', 'Metálica em U', 'base == "metalU" ? 1 : 0'),
    calc('fMetal', 'Base metálica', 'fX + fTrap + fEsq + fU'),
    calc('fExt', 'Mesa extensível', 'extensivel != "nao" && formato == "retangular" ? 1 : 0'),
    calc('dd', 'Metade da extensão aberta', 'fExt == 1 && aberta ? ext / 2 : 0'),
    // Tampo: tábuas, bisel, chanfro.
    calc('nTab', 'Número de tábuas', 'max(3, round(P / 140))'),
    calc('wTab', 'Largura da tábua', 'P / nTab'),
    calc('bis', 'Recuo do bisel (faca)', 'min(18, espT * 0.5)'),
    calc('chanfro', 'Chanfro do tampo', 'tampo == "vidro" ? 3 : min(14, espT * 0.4)'),
    calc('aresta', 'Filete do tampo', 'tampo == "vidro" ? (borda == "arredondada" ? 4 : 1) : borda == "arredondada" ? min(10, espT / 2 - 1) : tampo == "pedra" ? 1 : 1.5'),
    // Metal: seção dos perfis (tubo quadrado ou chapa dobrada) e alturas.
    calc('tx', 'Seção do perfil em X (plano y-z)', 'perfilMetal == "chapa" ? 8 : tuboMetal'),
    calc('ty', 'Seção do perfil em Y (plano y-z)', 'perfilMetal == "chapa" ? 70 : tuboMetal'),
    calc('tsx', 'Seção do perfil em X (plano x-z)', 'perfilMetal == "chapa" ? 70 : tuboMetal'),
    calc('tsy', 'Seção do perfil em Y (plano x-z)', 'perfilMetal == "chapa" ? 8 : tuboMetal'),
    calc('hf', 'Topo da estrutura metálica', 'hB - 5'),
    calc('cx1', 'Eixo da estrutura esquerda', 'bx + tx / 2'),
    calc('cx2', 'Eixo da estrutura direita', 'L - bx - tx / 2'),
    calc('cy1', 'Eixo da estrutura frontal', 'by + ty / 2'),
    calc('cy2', 'Eixo da estrutura traseira', 'P - by - ty / 2'),
    // Avisos construtivos (1 = chamar atenção; o nome é a mensagem mostrada ao usuário).
    calc('avisoAltura', 'Altura fora do usual para este uso (jantar e escritório: 740 a 760 mm).', '(uso == "jantar" || uso == "escritorio") ? (A < 730 || A > 770 ? 1 : 0) : uso == "centro" ? (A < 330 || A > 520 ? 1 : 0) : uso == "lateral" ? (A < 420 || A > 680 ? 1 : 0) : (A < 880 || A > 1120 ? 1 : 0)'),
    calc('avisoVao', 'Vão sob a saia menor que 620 mm: as pernas de quem senta batem nela.', 'fSaia == 1 && (uso == "jantar" || uso == "escritorio") && (A - espT - hAv < 620) ? 1 : 0'),
    calc('capacidade', 'Lugares que o tampo comporta (600 mm por pessoa)', 'formato == "retangular" ? 2 * floor(L / 600) + (P >= 700 ? 2 : 0) : floor(3.1416 * (L + P) / 2 / 600)'),
    calc('avisoLugares', 'Tampo pequeno para os lugares pedidos (menos de 600 mm por pessoa).', '(uso == "jantar" && lugares > capacidade) ? 1 : 0'),
    calc('avisoBalanco', 'Balanço grande demais: o tampo pode tombar ou trincar. Reduza o balanço.', '(balanco > 380 || (tampo == "vidro" && balanco > 250) || (tampo == "pedra" && balanco > 300)) ? 1 : 0'),
    calc('avisoBalancoCurto', 'Balanço muito curto: as pernas ficam coladas na borda do tampo.', 'balanco < 60 && base != "pedestal" ? 1 : 0'),
    calc('avisoVidro', 'Vidro fino para este vão: use 12 mm ou mais acima de 1,2 m.', 'tampo == "vidro" && espVidro < 12 && max(L, P) > 1200 ? 1 : 0'),
    calc('avisoPedra', 'Pedra fina para este vão sem saia: use 25 mm ou mais, ou engrosse a borda.', 'tampo == "pedra" && espPedra < 25 && L > 1600 && fSaia == 0 && bordaEspecial != "engrossada" ? 1 : 0'),
    calc('avisoExtensao', 'A extensão só vale para tampo retangular.', 'extensivel != "nao" && formato != "retangular" ? 1 : 0'),
    calc('avisoPedestal', 'Pedestal central em tampo muito comprido: use o pedestal duplo.', '(fPed == 1 && L > 1600 && formato == "retangular") ? 1 : 0'),
    calc('avisoPeso', 'Tampo maciço acima de 1,1 m de largura pode empenar: use travessas ou lâmina.', 'tampo == "macico" && P > 1100 && !travessasTopo ? 1 : 0'),
  ];
}

/** Peças de referência (lista de corte): tampo e, na base com saia, pernas e saias. A geometria 3D vem dos corpos. */
function pecas(): Peca[] {
  const borda = { tipo: 'retangulo' as const, raioCanto: 'raioTampo' };
  const E = 'acabPes';
  const S = 'fSaia == 1';
  return [
    bloco('tampoRet', 'Tampo retangular', '0', '0', 'hB', 'L', 'P', 'espT', 'acab', {
      papel: 'tampo', quando: 'formato == "retangular" && borda != "chanfrada"', contorno: borda, veio: 'a',
    }),
    bloco('tampoRed', 'Tampo redondo', '0', '0', 'hB', 'L', 'P', 'espT', 'acab', {
      papel: 'tampo', quando: 'formato == "redondo" && borda != "chanfrada"', contorno: contornoElipse('L', 'P'), veio: 'a',
    }),
    bloco('tampoOval', 'Tampo oval', '0', '0', 'hB', 'L', 'P', 'espT', 'acab', {
      papel: 'tampo', quando: 'formato == "oval" && borda != "chanfrada"', contorno: contornoElipse('L', 'P', 96), veio: 'a',
    }),
    bloco('pe1', 'Pé frontal esquerdo', 'lx1', 'ly1', '0', 'eP', 'eP', 'hB', E, { quando: S }),
    bloco('pe2', 'Pé frontal direito', 'lx2', 'ly1', '0', 'eP', 'eP', 'hB', E, { quando: S }),
    bloco('pe3', 'Pé traseiro esquerdo', 'lx1', 'ly2', '0', 'eP', 'eP', 'hB', E, { quando: S }),
    bloco('pe4', 'Pé traseiro direito', 'lx2', 'ly2', '0', 'eP', 'eP', 'hB', E, { quando: S }),
    bloco('aventalF', 'Avental frontal', 'lx1 + eP', 'ly1', 'hB - hAv', 'lx2 - lx1 - eP', 'eAv', 'hAv', 'acabSaia', { quando: S }),
    bloco('aventalT', 'Avental traseiro', 'lx1 + eP', 'ly2 + eP - eAv', 'hB - hAv', 'lx2 - lx1 - eP', 'eAv', 'hAv', 'acabSaia', { quando: S }),
    bloco('aventalE', 'Avental lateral esquerdo', 'lx1', 'ly1 + eP', 'hB - hAv', 'eAv', 'ly2 - ly1 - eP', 'hAv', 'acabSaia', { quando: S }),
    bloco('aventalD', 'Avental lateral direito', 'lx2 + eP - eAv', 'ly1 + eP', 'hB - hAv', 'eAv', 'ly2 - ly1 - eP', 'hAv', 'acabSaia', { quando: S }),
  ];
}

type Pt = [string, string];

/** Elipse centrada na origem (a extrusão fica com a origem no centro do tampo), `n` pontos. */
function elipseCentrada(w: string, h: string, n = 72): Perfil {
  const pontos: Pt[] = [];
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n;
    pontos.push([`(${w}) * ${(Math.cos(a) / 2).toFixed(6)}`, `(${h}) * ${(Math.sin(a) / 2).toFixed(6)}`]);
  }
  return { tipo: 'poligono', pontos };
}

/** Placa muito fina (menos de 2 mm): extrusão simples, sem arredondar arestas (o filete não cabe). */
const fina = (id: string, nome: string, cx: string, cy: string, z0: string, w: string, d: string, h: string, material: string, extra: Partial<Omit<Corpo, 'id' | 'nome' | 'forma' | 'quadro'>> = {}): Corpo => ({
  id, nome, papel: 'corpo',
  forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: w, altura: d }, comprimento: h },
  quadro: { origem: [cx, cy, z0] }, material, ...extra,
});

const comQuadro = (c: Corpo, rotacao: [string, string, string]): Corpo => ({ ...c, quadro: { ...c.quadro, rotacao } });

/** Barra reta entre dois pontos de um plano vertical (`yz`: x constante; `xz`: y constante), seção `sx` × `sy`. */
function barra(
  id: string, nome: string, plano: 'yz' | 'xz', p1: [string, string, string], p2: [string, string, string], sx: string, sy: string,
  material: string, quando: string,
): Corpo {
  const dx = `((${p2[0]}) - (${p1[0]}))`;
  const dy = `((${p2[1]}) - (${p1[1]}))`;
  const dz = `((${p2[2]}) - (${p1[2]}))`;
  const comprimento = plano === 'yz' ? `sqrt(${dy} * ${dy} + ${dz} * ${dz})` : `sqrt(${dx} * ${dx} + ${dz} * ${dz})`;
  return {
    id, nome, papel: 'corpo',
    forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: sx, altura: sy, raioCanto: '2' }, comprimento, arredondarArestas: '1' },
    quadro: {
      origem: [p1[0], p1[1], p1[2]],
      rotacao: plano === 'yz' ? [`atan2(-${dy}, ${dz})`, '0', '0'] : ['0', `atan2(${dx}, ${dz})`, '0'],
    },
    material, quando,
  };
}

/** Nó de solda: cordão em torno da emenda (cubo arredondado levemente maior que o perfil). */
const solda = (id: string, nome: string, x: string, y: string, z: string, quando: string): Corpo =>
  caixa(id, nome, x, y, `(${z}) - (tuboMetal + 16) / 2`, 'tx + 22', 'ty + 16', 'tuboMetal + 16', '6', '5', 'acabMetal', { quando });

/** Sapata niveladora: base de rosca sob o pé (disco). */
const sapata = (id: string, nome: string, x: string, y: string, quando: string): Corpo =>
  cilindro(id, nome, x, y, '0', '34', '10', '2', 'acabSapata', { quando });

/** Lajes do tampo redondo ou oval em um grupo de material, com as famílias de borda (normal, chanfro e faca). */
function lajesCurvas(formato: 'redondo' | 'oval', grupo: string, qGrupo: string, material: string, faca: boolean): Corpo[] {
  const q = `formato == "${formato}" && ${qGrupo}`;
  const base = formato === 'redondo' ? 'tampoRed' : 'tampoOval';
  const nome = formato === 'redondo' ? 'Tampo redondo' : 'Tampo oval';
  const n = formato === 'oval' ? 96 : 72;
  const perfil = (w: string, h: string): Perfil => elipseCentrada(w, h, n);
  const quadroTopo = (z: string): { origem: [string, string, string] } => ({ origem: ['L / 2', 'P / 2', z] });
  const lista: Corpo[] = [
    {
      id: `${base}Corpo${grupo}`, nome, papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: perfil('L', 'P'), comprimento: 'espT', arredondarArestas: 'clamp(aresta, 0, espT / 2 - 1)' },
      quadro: quadroTopo('hB'), material, quando: `${q} && borda != "chanfrada" && bordaEspecial != "faca"`,
    },
    {
      id: `${base}Chanfro${grupo}`, nome: `${nome} chanfrado`, papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: perfil('L', 'P'), comprimento: 'espT', chanfrarArestas: 'chanfro' },
      quadro: quadroTopo('hB'), material, quando: `${q} && borda == "chanfrada" && bordaEspecial != "faca"`,
    },
    {
      id: `${base}FacaTopo${grupo}`, nome: `${nome} (faca, faixa de cima)`, papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: perfil('L', 'P'), comprimento: 'espT * 0.5', arredondarArestas: '1' },
      quadro: quadroTopo('hB + espT * 0.5'), material, quando: `${q} && bordaEspecial == "faca"`,
    },
    {
      id: `${base}FacaBisel${grupo}`, nome: `${nome} (faca, bisel inferior)`, papel: 'corpo',
      forma: { tipo: 'transicao', perfilA: perfil('L - 2 * bis', 'P - 2 * bis'), perfilB: perfil('L', 'P'), comprimento: 'espT * 0.5' },
      quadro: quadroTopo('hB'), material, quando: `${q} && bordaEspecial == "faca"`,
    },
  ];
  return faca ? lista : lista.slice(0, 2);
}

/** Lajes retangulares: o tampo inteiro ou, na mesa extensível, metades, folha central e tampos avulsos. */
function lajesRetangulares(grupo: string, qGrupo: string, material: string, completo: boolean, faca: boolean): Corpo[] {
  const out: Corpo[] = [];
  const un = (id: string, nome: string, cx: string, w: string, quando: string): void => {
    const q = `${quando} && ${qGrupo}`;
    const perfil = (largura: string, altura: string): Perfil => ({ tipo: 'retangulo', largura, altura, raioCanto: `clamp(raioTampo, 1, max(2, min(${w}, P) / 2 - 1))` });
    out.push(
      {
        id: `${id}${grupo}`, nome, papel: 'corpo',
        forma: { tipo: 'extrusao', perfil: perfil(w, 'P'), comprimento: 'espT', arredondarArestas: 'clamp(aresta, 0, espT / 2 - 1)' },
        quadro: { origem: [cx, 'P / 2', 'hB'] }, material, quando: `${q} && borda != "chanfrada" && bordaEspecial != "faca"`,
      },
      {
        id: `${id}Chanfro${grupo}`, nome: `${nome} chanfrado`, papel: 'corpo',
        forma: { tipo: 'extrusao', perfil: perfil(w, 'P'), comprimento: 'espT', chanfrarArestas: 'chanfro' },
        quadro: { origem: [cx, 'P / 2', 'hB'] }, material, quando: `${q} && borda == "chanfrada" && bordaEspecial != "faca"`,
      },
      {
        id: `${id}FacaTopo${grupo}`, nome: `${nome} (faca, faixa de cima)`, papel: 'corpo',
        forma: { tipo: 'extrusao', perfil: perfil(w, 'P'), comprimento: 'espT * 0.5', arredondarArestas: '1' },
        quadro: { origem: [cx, 'P / 2', 'hB + espT * 0.5'] }, material, quando: `${q} && bordaEspecial == "faca"`,
      },
      {
        id: `${id}FacaBisel${grupo}`, nome: `${nome} (faca, bisel inferior)`, papel: 'corpo',
        forma: { tipo: 'transicao', perfilA: perfil(`max(2, (${w}) - 2 * bis)`, 'P - 2 * bis'), perfilB: perfil(w, 'P'), comprimento: 'espT * 0.5' },
        quadro: { origem: [cx, 'P / 2', 'hB'] }, material, quando: `${q} && bordaEspecial == "faca"`,
      },
    );
    if (!faca) out.splice(out.length - 2, 2);
  };
  un('tampoRetCorpo', 'Tampo retangular', 'L / 2', 'L', 'formato == "retangular" && fExt == 0');
  if (!completo) return out;
  const B = 'formato == "retangular" && fExt == 1 && extensivel == "borboleta"';
  const V = 'formato == "retangular" && fExt == 1 && extensivel == "avulsos"';
  un('tampoMetadeE', 'Metade esquerda do tampo', 'L / 4 - dd', 'L / 2', B);
  un('tampoMetadeD', 'Metade direita do tampo', '3 * L / 4 + dd', 'L / 2', B);
  un('tampoFolhaCentral', 'Folha central rebatível', 'L / 2', 'max(2, 2 * dd)', `${B} && aberta`);
  un('tampoPrincipal', 'Tampo principal', 'L / 2', 'L', V);
  un('tampoAvulsoE', 'Tampo avulso esquerdo', '-dd / 2', 'max(2, dd)', `${V} && aberta`);
  un('tampoAvulsoD', 'Tampo avulso direito', 'L + dd / 2', 'max(2, dd)', `${V} && aberta`);
  return out;
}

/** Detalhes do tampo: tábuas alternadas e travessas de topo (maciço), fita de borda (lâmina) e borda engrossada. */
function detalhesTampo(): Corpo[] {
  const RET = 'formato == "retangular" && fExt == 0';
  const out: Corpo[] = [];
  out.push(
    // Tábuas coladas: a mesma textura da madeira, deslocada por tábua (veio contínuo no comprimento, tom quase igual).
    fina('tabuaMacica', 'Tábua colada (veio deslocado)', 'L / 2', '(i - 0.5) * wTab', 'A - 0.4',
      'L - 24 - (travessasTopo ? 140 : 0)', 'wTab - 0.6', '0.7', 'acab', { quando: `tampo == "macico" && ${RET} && bordaEspecial != "faca"`, repetir: 'nTab', variarVeio: 'tabuas' }),
    fina('travessaTopoE', 'Travessa de topo esquerda (veio cruzado)', '35', 'P / 2', 'A - 0.4', '68', 'P - 24', '0.7', 'acab', { quando: `tampo == "macico" && ${RET} && travessasTopo && bordaEspecial != "faca"`, variarVeio: 'cruzado' }),
    fina('travessaTopoD', 'Travessa de topo direita (veio cruzado)', 'L - 35', 'P / 2', 'A - 0.4', '68', 'P - 24', '0.7', 'acab', { quando: `tampo == "macico" && ${RET} && travessasTopo && bordaEspecial != "faca"`, variarVeio: 'cruzado' }),
    // Fita de borda (lâmina sobre MDF): anel fino rente à borda, em outra tonalidade.
    {
      id: 'fitaBorda', nome: 'Fita de borda', papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L + 0.8', altura: 'P + 0.8', espessura: '2.4', raioCanto: 'clamp(raioTampo, 1, min(L, P) / 2 - 1)' }, comprimento: 'espT - 1' },
      quadro: { origem: ['L / 2', 'P / 2', 'hB + 0.5'] }, material: 'acab', quando: `tampo == "laminado" && ${RET} && borda != "chanfrada" && bordaEspecial != "faca"`,
    },
  );
  // Borda engrossada (meia-esquadria): anel colado sob o tampo, recuado da borda.
  for (const [g, qg, mat] of [['Mad', '(tampo == "macico" || tampo == "laminado")', 'acab'], ['Ped', 'tampo == "pedra"', 'acabPedra']] as const) {
    out.push({
      id: `bordaEngrossada${g}`, nome: 'Borda engrossada (meia-esquadria)', papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L - 64', altura: 'P - 64', espessura: '30', raioCanto: 'max(1, raioTampo - 32)' }, comprimento: '28', arredondarArestas: '1' },
      quadro: { origem: ['L / 2', 'P / 2', 'hB - 28'] }, material: mat, quando: `${qg} && formato == "retangular" && fExt == 0 && bordaEspecial == "engrossada"`,
    });
  }
  return out;
}

function corposSaia(): Corpo[] {
  const S = 'fSaia == 1';
  const out: Corpo[] = [];
  const pernas = [
    ['1', 'frontal esquerdo', 'lx1 + eP / 2 - ex', 'ly1 + eP / 2', 1, 1],
    ['2', 'frontal direito', 'lx2 + eP / 2 + ex', 'ly1 + eP / 2', -1, 1],
    ['3', 'traseiro esquerdo', 'lx1 + eP / 2 - ex', 'ly2 + eP / 2', 1, -1],
    ['4', 'traseiro direito', 'lx2 + eP / 2 + ex', 'ly2 + eP / 2', -1, -1],
  ] as const;
  const perfilTorneado: Perfil = {
    tipo: 'poligono',
    pontos: [
      ['1', '0'], ['14', '0'], ['18', '20'], ['15', '60'], ['21', '110'], ['17', '190'], ['17', 'hB - 300'], ['24', 'hB - 250'],
      ['20', 'hB - 210'], ['28', 'hB - 150'], ['30', 'hB - 110'], ['30', 'hB - 90'], ['1', 'hB - 90'],
    ],
  };
  for (const [n, nome, x, y, sx, sy] of pernas) {
    // Perna cônica: as faces de fora ficam a prumo e só as de dentro afinam (a ponta desloca para o lado de fora).
    out.push({
      id: `pernaConica${n}`, nome: `Perna ${nome} cônica (afina por dentro)`, papel: 'corpo',
      forma: {
        tipo: 'transicao',
        perfilA: { tipo: 'retangulo', largura: 'eP * 0.55', altura: 'eP * 0.55', raioCanto: '3' },
        perfilB: { tipo: 'retangulo', largura: 'eP', altura: 'eP', raioCanto: '3' },
        comprimento: 'hB', desvio: [`${sx} * eP * 0.225`, `${sy} * eP * 0.225`],
      },
      quadro: { origem: [`(${x}) - ${sx} * eP * 0.225`, `(${y}) - ${sy} * eP * 0.225`, '0'] }, material: 'acabPes',
      quando: `${S} && pernas == "retas" && perfilPerna == "conica"`,
    });
    out.push(pernaQuadrada(`pernaR${n}`, `Perna ${nome} reta`, x, y, '0', 'eP', 'eP', 'hB', 'acabPes', { quando: `${S} && pernas == "retas" && perfilPerna == "reta"` }));
    out.push({
      id: `pernaChanfrada${n}`, nome: `Perna ${nome} chanfrada`, papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'eP', altura: 'eP', chanfroCanto: '9' }, comprimento: 'hB' },
      quadro: { origem: [x, y, '0'] }, material: 'acabPes', quando: `${S} && pernas == "retas" && perfilPerna == "chanfrada"`,
    });
    out.push(pernaConica(`pernaM${n}`, `Perna de metal ${nome}`, x, y, '10', 'eP', '30', 'hB - 10', 'acabMetal', { quando: `${S} && pernas == "metal"` }));
    out.push(cilindro(`sapataMesa${n}`, `Sapata niveladora ${nome}`, x, y, '0', '34', '10', '2', 'acabSapata', { quando: `${S} && pernas == "metal"` }));
    out.push({
      id: `pernaT${n}`, nome: `Perna torneada ${nome}`, papel: 'corpo',
      forma: { tipo: 'revolucao', perfil: perfilTorneado, angulo: '360', segmentos: '28' },
      quadro: { origem: [x, y, '0'] }, material: 'acabPes', quando: `${S} && pernas == "torneadas"`,
    });
    out.push(caixa(`blocoT${n}`, `Bloco quadrado da perna ${nome}`, x, y, 'hB - 90', 'eP', 'eP', '90', '2', '2', 'acabPes', { quando: `${S} && pernas == "torneadas"` }));
    // Taco de canto: triângulo colado nas duas saias e na perna, travando a esquadria (sobe até o tampo).
    out.push({
      id: `tacoCanto${n}`, nome: `Taco de canto ${nome}`, papel: 'corpo',
      forma: {
        tipo: 'extrusao',
        perfil: { tipo: 'poligono', pontos: [['0', '0'], [`${sx} * 120`, '0'], ['0', `${sy} * 120`]] },
        comprimento: 'min(80, hAv - 10)',
      },
      quadro: { origem: [`(${x}) + ${sx} * (eP / 2)`, `(${y}) + ${sy} * (eP / 2)`, 'hB - min(80, hAv - 10)'] }, material: 'acabSaia', quando: `${S} && pernas != "metal"`,
    });
  }
  // Saias recuadas da face de fora da perna, com espiga que entra na perna.
  const zS = 'hB - hAv';
  const esp = (id: string, nome: string, cx: string, cy: string, w: string, d: string): Corpo =>
    caixa(id, nome, cx, cy, `${zS} + 12`, w, d, 'hAv - 24', '1', '1', 'acabSaia', { quando: `${S} && pernas != "metal"` });
  const lenX = 'lx2 - lx1 - eP';
  const lenY = 'ly2 - ly1 - eP';
  const xm = '(lx1 + lx2 + eP) / 2';
  const ym = '(ly1 + ly2 + eP) / 2';
  const yF = 'ly1 + recuoSaia + eAv / 2';
  const yT = 'ly2 + eP - recuoSaia - eAv / 2';
  const xE = 'lx1 + recuoSaia + eAv / 2 - ex';
  const xD = 'lx2 + eP - recuoSaia - eAv / 2 + ex';
  out.push(
    caixa('aventalFCorpo', 'Avental frontal', xm, yF, zS, lenX, 'eAv', 'hAv', '1', '1.5', 'acabSaia', { quando: S }),
    caixa('aventalTCorpo', 'Avental traseiro', xm, yT, zS, lenX, 'eAv', 'hAv', '1', '1.5', 'acabSaia', { quando: S }),
    caixa('aventalECorpo', 'Avental lateral esquerdo', xE, ym, zS, 'eAv', lenY, 'hAv', '1', '1.5', 'acabSaia', { quando: S }),
    caixa('aventalDCorpo', 'Avental lateral direito', xD, ym, zS, 'eAv', lenY, 'hAv', '1', '1.5', 'acabSaia', { quando: S }),
    // Espigas (um terço da espessura da saia, 30 mm para dentro de cada perna, 12 mm de ombro em cima e embaixo).
    esp('espigaF', 'Espiga da saia frontal', xm, yF, `${lenX} + 60`, 'eAv / 3'),
    esp('espigaT', 'Espiga da saia traseira', xm, yT, `${lenX} + 60`, 'eAv / 3'),
    esp('espigaE', 'Espiga da saia lateral esquerda', xE, ym, 'eAv / 3', `${lenY} + 60`),
    esp('espigaD', 'Espiga da saia lateral direita', xD, ym, 'eAv / 3', `${lenY} + 60`),
  );
  // Rasgos (mortises) nas faces das pernas, visíveis na vista explodida: caixa escura rente à face.
  const rasgo = (id: string, nome: string, cx: string, cy: string, w: string, d: string): Corpo =>
    fina(id, nome, cx, cy, `${zS} + 12`, w, d, 'hAv - 24', 'acab', { quando: `${S} && pernas != "metal" && juncoes` });
  out.push(
    rasgo('rasgoF1', 'Rasgo da perna frontal esquerda', 'lx1 + eP - ex + 0.6', yF, '1.4', 'eAv / 3 + 4'),
    rasgo('rasgoF2', 'Rasgo da perna frontal direita', 'lx2 + ex - 0.6', yF, '1.4', 'eAv / 3 + 4'),
    rasgo('rasgoT1', 'Rasgo da perna traseira esquerda', 'lx1 + eP - ex + 0.6', yT, '1.4', 'eAv / 3 + 4'),
    rasgo('rasgoT2', 'Rasgo da perna traseira direita', 'lx2 + ex - 0.6', yT, '1.4', 'eAv / 3 + 4'),
  );
  // Fixação do tampo com folga: grampos em Z (aba presa na saia, aba solta sob o tampo com furo oblongo).
  const grampo = (id: string, nome: string, cx: string, cy: string, sinal: number, horizontalX: boolean): Corpo[] => {
    const q = `${S} && pernas != "metal" && (tampo == "macico" || tampo == "laminado")`;
    const dx = horizontalX ? '38' : '3';
    const dy = horizontalX ? '3' : '38';
    const ax = horizontalX ? '38' : '24';
    const ay = horizontalX ? '24' : '38';
    const cxA = horizontalX ? cx : `(${cx}) + ${sinal} * 13.5`;
    const cyA = horizontalX ? `(${cy}) + ${sinal} * 13.5` : cy;
    return [
      caixa(`${id}V`, `${nome} (aba na saia)`, cx, cy, 'hB - 30', dx, dy, '30', '0.5', '0.3', 'acabMetal', { quando: q }),
      caixa(`${id}H`, `${nome} (aba sob o tampo)`, cxA, cyA, 'hB - 3', ax, ay, '3', '0.5', '0.3', 'acabMetal', { quando: q }),
      fina(`${id}F`, `${nome} (furo oblongo: folga de movimento da madeira)`, cxA, cyA, 'hB - 3.2', horizontalX ? '20' : '5', horizontalX ? '5' : '20', '0.4', 'acabSapata', { quando: q }),
    ];
  };
  out.push(
    ...grampo('grampoF1', 'Grampo Z frontal 1', `${xm} - 0.25 * (${lenX})`, 'ly1 + recuoSaia + eAv + 1.5', 1, true),
    ...grampo('grampoF2', 'Grampo Z frontal 2', `${xm} + 0.25 * (${lenX})`, 'ly1 + recuoSaia + eAv + 1.5', 1, true),
    ...grampo('grampoT1', 'Grampo Z traseiro 1', `${xm} - 0.25 * (${lenX})`, 'ly2 + eP - recuoSaia - eAv - 1.5', -1, true),
    ...grampo('grampoT2', 'Grampo Z traseiro 2', `${xm} + 0.25 * (${lenX})`, 'ly2 + eP - recuoSaia - eAv - 1.5', -1, true),
    ...grampo('grampoE', 'Grampo Z lateral esquerdo', 'lx1 + recuoSaia + eAv + 1.5 - ex', ym, 1, false),
    ...grampo('grampoD', 'Grampo Z lateral direito', 'lx2 + eP - recuoSaia - eAv - 1.5 + ex', ym, -1, false),
  );
  // Pedra e vidro: calços de borracha sobre as pernas, sem grampo (nada trava o tampo).
  for (const [n, , x, y] of pernas) {
    out.push(cilindro(`calco${n}`, `Calço de borracha ${n}`, x, y, 'hB - 3', '36', '3', '0.5', 'acabSapata', { quando: `${S} && (tampo == "pedra" || tampo == "vidro")` }));
  }
  return out;
}

function corposCavalete(): Corpo[] {
  const C = 'fCav == 1';
  const out: Corpo[] = [];
  const tP = '80';
  const footL = 'min(P - 100, max(600, P * 0.85))';
  const headL = 'min(P - 60, P * 0.8)';
  const cxs: Array<[string, string]> = [['1', 'bx + 100'], ['2', 'L - bx - 100']];
  const zBarra = 'hB * 0.42';
  for (const [n, cx] of cxs) {
    out.push(caixa(`sapataCav${n}`, `Sapata do cavalete ${n}`, cx, 'P / 2', '0', '110', footL, '70', '22', '5', 'acabPes', { quando: C }));
    out.push(caixa(`cabecaCav${n}`, `Cabeçote do cavalete ${n}`, cx, 'P / 2', 'hB - 70', `${tP} + 20`, headL, '70', '6', '4', 'acabPes', { quando: C }));
    out.push(caixa(`posteI${n}`, `Pé em I ${n}`, cx, 'P / 2', '70', tP, '120', 'hB - 140', '3', '2', 'acabPes', { quando: `${C} && formaCavalete == "I"` }));
    for (const [s, sinal] of [['a', 1], ['b', -1]] as const) {
      out.push(barra(`posteA${n}${s}`, `Pé em A ${n}${s}`, 'yz', [cx, `P / 2 + ${sinal} * (${footL}) * 0.36`, '70'], [cx, `P / 2 + ${sinal} * (${headL}) * 0.34`, 'hB - 70'], tP, '90', 'acabPes', `${C} && formaCavalete == "A"`));
    }
    for (const [s, sinal] of [['a', 1], ['b', -1]] as const) {
      out.push(barra(`posteX${n}${s}`, `Pé em X ${n}${s}`, 'yz', [cx, `P / 2 + ${sinal} * (${footL}) * 0.4`, '70'], [cx, `P / 2 - ${sinal} * (${headL}) * 0.4`, 'hB - 70'], tP, '90', 'acabPes', `${C} && formaCavalete == "X"`));
    }
    out.push(caixa(`travessaA${n}`, `Travessa do A ${n}`, cx, 'P / 2', `${zBarra} - 40`, tP, `(${footL}) * 0.66`, '80', '3', '2', 'acabPes', { quando: `${C} && formaCavalete == "A"` }));
  }
  // Travessa longitudinal que atravessa os cavaletes, com cunha passante opcional.
  out.push(
    caixa('travessaLong', 'Travessa longitudinal', 'L / 2', 'P / 2', `${zBarra} - 60`, '(cunha ? L - 2 * bx - 200 + 220 : L - 2 * bx - 200 + 80)', '40', '120', '3', '2', 'acabPes', { quando: C }),
  );
  for (const [n, cx, lado] of [['1', 'bx + 100', -1], ['2', 'L - bx - 100', 1]] as const) {
    out.push(comQuadro(
      caixa(`cunha${n}`, `Cunha passante ${n}`, `(${cx}) + ${lado} * (${tP} / 2 + 50)`, 'P / 2', `${zBarra} - 100`, '22', '38', '150', '2', '1', 'acabPes', { quando: `${C} && cunha` }),
      ['0', `${-lado * 4}`, '0'],
    ));
  }
  return out;
}

function corposPedestal(): Corpo[] {
  const out: Corpo[] = [];
  const dmin = 'min(L, P)';
  const colD = 'clamp(min(L, P) * 0.22, 100, 260)';
  const Pd = 'fPed == 1';
  const hCol = 'hB - 55 - 40';
  out.push(cilindro('peDisco', 'Pé em disco', 'L / 2', 'P / 2', '0', `min(560, ${dmin} * 0.55)`, '45', '10', 'acabPes', { quando: `${Pd} && pePedestal == "disco"` }));
  const braco = (id: string, nome: string, rot: string, q: string): Corpo => comQuadro(
    caixa(id, nome, 'L / 2', 'P / 2', '0', `min(900, ${dmin} * 0.78)`, '100', '55', '10', '6', 'acabPes', { quando: q }), ['0', '0', rot]);
  out.push(
    braco('peCruz1', 'Pé em cruz (braço 1)', '0', `${Pd} && pePedestal == "cruz"`),
    braco('peCruz2', 'Pé em cruz (braço 2)', '90', `${Pd} && pePedestal == "cruz"`),
    braco('peEstrela1', 'Pé em estrela (braço 1)', '0', `${Pd} && pePedestal == "estrela"`),
    braco('peEstrela2', 'Pé em estrela (braço 2)', '60', `${Pd} && pePedestal == "estrela"`),
    braco('peEstrela3', 'Pé em estrela (braço 3)', '120', `${Pd} && pePedestal == "estrela"`),
  );
  out.push(
    cilindro('colunaCil', 'Coluna cilíndrica', 'L / 2', 'P / 2', '45', colD, hCol, '6', 'acabPes', { quando: `${Pd} && colunaPedestal == "cilindrica"` }),
    caixa('colunaQuad', 'Coluna quadrada', 'L / 2', 'P / 2', '45', colD, colD, hCol, '8', '5', 'acabPes', { quando: `${Pd} && colunaPedestal == "quadrada"` }),
    {
      id: 'colunaTorn', nome: 'Coluna torneada', papel: 'corpo',
      forma: {
        tipo: 'revolucao', angulo: '360', segmentos: '32',
        perfil: {
          tipo: 'poligono',
          pontos: [['0', '0'], [`(${colD}) * 0.55`, '0'], [`(${colD}) * 0.48`, `(${hCol}) * 0.08`], [`(${colD}) * 0.36`, `(${hCol}) * 0.2`], [`(${colD}) * 0.5`, `(${hCol}) * 0.45`], [`(${colD}) * 0.34`, `(${hCol}) * 0.7`], [`(${colD}) * 0.5`, `(${hCol}) * 0.92`], [`(${colD}) * 0.55`, hCol], ['0', hCol]],
        },
      },
      quadro: { origem: ['L / 2', 'P / 2', '45'] }, material: 'acabPes', quando: `${Pd} && colunaPedestal == "torneada"`,
    },
    caixa('pratoApoio', 'Prato de apoio sob o tampo', 'L / 2', 'P / 2', 'hB - 40', 'min(L * 0.5, max(260, min(L, P) * 0.45))', 'min(P * 0.45, max(260, min(L, P) * 0.45))', '40', '16', '5', 'acabPes', { quando: Pd }),
    caixa('chapaFixPed', 'Chapa de fixação do tampo', 'L / 2', 'P / 2', 'hB - 44', '160', '160', '4', '4', '1', 'acabMetal', { quando: Pd }),
  );
  // Pedestal duplo: duas lâminas verticais sobre sapatas, ligadas por uma travessa longitudinal.
  const D = 'fPed2 == 1';
  for (const [n, cx] of [['1', 'L * 0.27'], ['2', 'L * 0.73']] as const) {
    out.push(
      caixa(`sapataDup${n}`, `Sapata do pedestal ${n}`, cx, 'P / 2', '0', '130', 'P * 0.72', '55', '10', '6', 'acabPes', { quando: D }),
      caixa(`colunaDup${n}`, `Coluna do pedestal ${n}`, cx, 'P / 2', '55', '95', 'P * 0.42', 'hB - 55 - 40', '8', '5', 'acabPes', { quando: D }),
      caixa(`pratoDup${n}`, `Prato de apoio ${n}`, cx, 'P / 2', 'hB - 40', '150', 'P * 0.7', '40', '8', '4', 'acabPes', { quando: D }),
      caixa(`chapaDup${n}`, `Chapa de fixação ${n}`, cx, 'P / 2', 'hB - 44', '90', 'P * 0.5', '4', '3', '1', 'acabMetal', { quando: D }),
    );
  }
  out.push(caixa('travessaDup', 'Travessa longitudinal', 'L / 2', 'P / 2', 'hB * 0.5', 'L * 0.46 + 95', '50', '90', '3', '2', 'acabPes', { quando: D }));
  return out;
}

function corposMetal(): Corpo[] {
  const out: Corpo[] = [];
  const M = 'acabMetal';
  const z0 = '10';
  const ends: Array<[string, string]> = [['1', 'cx1'], ['2', 'cx2']];
  // Estrutura em U invertido: duas pernas e travessa de topo em cada extremidade, ligadas por duas longarinas.
  const U = 'fU == 1';
  for (const [n, cx] of ends) {
    for (const [s, cy] of [['f', 'cy1'], ['t', 'cy2']] as const) {
      out.push(caixa(`uPerna${n}${s}`, `Perna em U ${n}${s}`, cx, cy, z0, 'tx', 'ty', `hf - ${z0} - tuboMetal`, '2', '1', M, { quando: U }));
      out.push(sapata(`uSapata${n}${s}`, `Sapata niveladora ${n}${s}`, cx, cy, U));
      out.push(solda(`uSolda${n}${s}`, `Solda ${n}${s}`, cx, cy, 'hf - tuboMetal', U));
    }
    out.push(caixa(`uTopo${n}`, `Travessa de topo ${n}`, cx, 'P / 2', 'hf - tuboMetal', 'tx', 'cy2 - cy1 + ty', 'tuboMetal', '2', '1', M, { quando: U }));
  }
  // Trapézio: pernas abertas para fora, barra de topo e barra baixa; longarinas no topo.
  const T = 'fTrap == 1';
  const rake = 'min(150, P * 0.12)';
  for (const [n, cx] of ends) {
    for (const [s, cy, sinal] of [['f', 'cy1', -1], ['t', 'cy2', 1]] as const) {
      out.push(barra(`tPerna${n}${s}`, `Perna trapézio ${n}${s}`, 'yz', [cx, `(${cy}) + ${sinal} * (${rake})`, z0], [cx, cy, 'hf - tuboMetal'], 'tx', 'tuboMetal', M, T));
      out.push(sapata(`tSapata${n}${s}`, `Sapata niveladora ${n}${s}`, cx, `(${cy}) + ${sinal} * (${rake})`, T));
      out.push(solda(`tSolda${n}${s}`, `Solda ${n}${s}`, cx, cy, 'hf - tuboMetal', T));
    }
    out.push(caixa(`tTopo${n}`, `Barra de topo ${n}`, cx, 'P / 2', 'hf - tuboMetal', 'tx', 'cy2 - cy1 + ty', 'tuboMetal', '2', '1', M, { quando: T }));
    out.push(caixa(`tBaixo${n}`, `Barra baixa ${n}`, cx, 'P / 2', z0, 'tx', `cy2 - cy1 + 2 * (${rake}) + ty`, 'tuboMetal', '2', '1', M, { quando: T }));
  }
  // X: duas diagonais cruzadas entre barras de topo e de baixo, com longarina central.
  const X = 'fX == 1';
  for (const [n, cx] of ends) {
    out.push(
      barra(`xDiag${n}a`, `Diagonal X ${n}a`, 'yz', [cx, 'cy1', `${z0} + tuboMetal`], [cx, 'cy2', 'hf - tuboMetal'], 'tx', 'tuboMetal', M, X),
      barra(`xDiag${n}b`, `Diagonal X ${n}b`, 'yz', [cx, 'cy2', `${z0} + tuboMetal`], [cx, 'cy1', 'hf - tuboMetal'], 'tx', 'tuboMetal', M, X),
      caixa(`xTopo${n}`, `Barra de topo ${n}`, cx, 'P / 2', 'hf - tuboMetal', 'tx', 'cy2 - cy1 + ty', 'tuboMetal', '2', '1', M, { quando: X }),
      caixa(`xBaixo${n}`, `Barra baixa ${n}`, cx, 'P / 2', z0, 'tx', 'cy2 - cy1 + ty', 'tuboMetal', '2', '1', M, { quando: X }),
      solda(`xSolda${n}`, `Solda do cruzamento ${n}`, cx, 'P / 2', 'hB / 2 + 5', X),
      sapata(`xSapata${n}f`, `Sapata niveladora ${n}f`, cx, 'cy1', X),
      sapata(`xSapata${n}t`, `Sapata niveladora ${n}t`, cx, 'cy2', X),
    );
  }
  out.push(caixa('xLong', 'Longarina central', 'L / 2', 'P / 2', 'hB / 2 - tuboMetal / 2', 'cx2 - cx1', 'tuboMetal', 'tuboMetal', '2', '1', M, { quando: X }));
  // Esqui: dois quadros laterais (patins no chão, com pontas levantadas, dois montantes e longarina superior).
  const E = 'fEsq == 1';
  for (const [s, cy] of [['f', 'cy1'], ['t', 'cy2']] as const) {
    out.push(
      caixa(`eSki${s}`, `Patim ${s}`, 'L / 2', cy, z0, 'cx2 - cx1 + 240', 'tsy', 'tuboMetal', '2', '1', M, { quando: E }),
      caixa(`eTopo${s}`, `Longarina superior ${s}`, 'L / 2', cy, 'hf - tuboMetal', 'cx2 - cx1 + tsx', 'tsy', 'tuboMetal', '2', '1', M, { quando: E }),
      barra(`ePontaE${s}`, `Ponta do patim esquerdo ${s}`, 'xz', ['cx1 - 120 - 70', cy, `${z0} + 70`], ['cx1 - 120', cy, `${z0} + 10`], 'tuboMetal', 'tsy', M, E),
      barra(`ePontaD${s}`, `Ponta do patim direito ${s}`, 'xz', ['cx2 + 120 + 70', cy, `${z0} + 70`], ['cx2 + 120', cy, `${z0} + 10`], 'tuboMetal', 'tsy', M, E),
      solda(`eSoldaE${s}`, `Solda ${s}1`, 'cx1', cy, 'hf - tuboMetal', E),
      solda(`eSoldaD${s}`, `Solda ${s}2`, 'cx2', cy, 'hf - tuboMetal', E),
      sapata(`eSapataE${s}`, `Sapata niveladora ${s}1`, 'cx1', cy, E),
      sapata(`eSapataD${s}`, `Sapata niveladora ${s}2`, 'cx2', cy, E),
    );
    for (const [n, cx] of ends) {
      out.push(caixa(`eMontante${n}${s}`, `Montante ${n}${s}`, cx, cy, `${z0} + tuboMetal`, 'tsx', 'tsy', `hf - ${z0} - 2 * tuboMetal`, '2', '1', M, { quando: E }));
    }
  }
  out.push(caixa('eTravessa', 'Travessa transversal', 'L / 2', 'P / 2', 'hf - tuboMetal', 'tuboMetal', 'cy2 - cy1', 'tuboMetal', '2', '1', M, { quando: E }));
  // Longarinas de topo (U, trapézio e X ligam as duas extremidades abaixo do tampo).
  for (const [f, q] of [['U', U], ['T', T], ['X', X]] as const) {
    for (const [s, cy] of [['f', 'cy1'], ['t', 'cy2']] as const) {
      out.push(caixa(`longarina${f}${s}`, `Longarina ${s}`, 'L / 2', cy, 'hf - tuboMetal', 'cx2 - cx1', 'ty', 'tuboMetal', '2', '1', M, { quando: q }));
    }
  }
  // Chapas de fixação sob o tampo, nos quatro cantos da estrutura.
  for (const [cx, cy, id] of [['cx1', 'cy1', 'a'], ['cx2', 'cy1', 'b'], ['cx1', 'cy2', 'c'], ['cx2', 'cy2', 'd']] as const) {
    out.push(caixa(`chapaFix${id}`, `Chapa de fixação ${id}`, cx, cy, 'hf', '110', '70', '5', '4', '1', M, { quando: 'fMetal == 1' }));
  }
  return out;
}

function corposExtensao(): Corpo[] {
  const X = 'fExt == 1';
  const out: Corpo[] = [];
  // Corrediças sob o tampo: duas réguas metálicas que acompanham a abertura.
  for (const [s, cy] of [['f', '150'], ['t', 'P - 150']] as const) {
    out.push(caixa(`corredica${s}`, `Corrediça ${s === 'f' ? 'frontal' : 'traseira'}`, 'L / 2', cy, 'hB - 14', 'L * 0.76 + 2 * dd', '24', '14', '1', '0.5', 'acabMetal', { quando: X }));
    out.push(caixa(`corredicaPerfil${s}`, `Perfil da corrediça ${s}`, 'L / 2', cy, 'hB - 20', 'L * 0.76 + 2 * dd', '34', '4', '1', '0.5', 'acabMetal', { quando: X }));
  }
  // Folha central guardada (fechada): duas metades dobradas, empilhadas sob o tampo, entre as corrediças.
  out.push(
    caixa('folhaGuardada', 'Folha central guardada (dobrada)', 'L / 2', 'P / 2', 'hB - 2 * min(espT, 22) - 2', 'ext / 2', 'P - 330', '2 * min(espT, 22)', '2', '1', 'acab', { quando: `${X} && extensivel == "borboleta" && !aberta` }),
    caixa('dobradica', 'Dobradiça da folha', 'L / 2', 'P / 2', 'hB - 5', 'ext / 2', '14', '3', '1', '0.5', 'acabMetal', { quando: `${X} && extensivel == "borboleta" && aberta` }),
  );
  return out;
}

function corpos(): Corpo[] {
  const out: Corpo[] = [];
  // Só a madeira tem extensão; o vidro não tem borda faca (a borda do vidro é lapidada).
  const grupos: ReadonlyArray<readonly [string, string, string, boolean, boolean]> = [
    ['', '(tampo == "macico" || tampo == "laminado")', 'acab', true, true],
    ['Pedra', 'tampo == "pedra"', 'acabPedra', false, true],
    ['Vidro', 'tampo == "vidro"', 'acabVidro', false, false],
  ];
  for (const [g, q, m, completo, faca] of grupos) {
    out.push(...lajesRetangulares(g, q, m, completo, faca));
    out.push(...lajesCurvas('redondo', g, q, m, faca), ...lajesCurvas('oval', g, q, m, faca));
  }
  out.push(...detalhesTampo(), ...corposSaia(), ...corposCavalete(), ...corposPedestal(), ...corposMetal(), ...corposExtensao());
  return out;
}

const TIPOS: Familia['tipos'] = [
  { id: 'mesa_jantar', nome: 'Jantar retangular 1,60 × 0,90', valores: { L: 1600, P: 900, A: 750 } },
  { id: 'mesa6', nome: 'Jantar 6 lugares 2,00 × 1,00', valores: { L: 2000, P: 1000 } },
  { id: 'mesa_redonda', nome: 'Redonda Ø 1,20', valores: { L: 1200, P: 1200, formato: 'redondo', lugares: 4 } },
  { id: 'mesa_oval', nome: 'Oval 1,80 × 1,00', valores: { L: 1800, P: 1000, formato: 'oval' } },
  { id: 'mesa_torneada', nome: 'Mesa de pernas torneadas', valores: { L: 1600, P: 900, pernas: 'torneadas' } },
  { id: 'mesa_central', nome: 'Mesa de coluna central', valores: { L: 1200, P: 1200, formato: 'redondo', posicao: 'central', lugares: 4 } },
  { id: 'mesa_metal', nome: 'Mesa de pernas de metal', valores: { L: 1400, P: 800, pernas: 'metal', borda: 'reta' } },
  { id: 'jantar_classica', nome: 'Jantar clássica com saia, 2,00 × 1,00', valores: { L: 2000, P: 1000, lugares: 8, acab: 'comp_nogueira', acabPes: 'comp_nogueira', acabSaia: 'comp_nogueira', travessasTopo: true, borda: 'reta' } },
  { id: 'jantar_cavalete', nome: 'Cavalete rústica em I, 2,20 × 0,95', valores: { L: 2200, P: 950, lugares: 8, base: 'cavalete', formaCavalete: 'I', balanco: 220, acab: 'comp_carvalho', acabPes: 'comp_carvalho', travessasTopo: true, borda: 'reta' } },
  { id: 'jantar_cavalete_A', nome: 'Cavalete em A com laminado, 1,80 × 0,90', valores: { L: 1800, P: 900, lugares: 6, base: 'cavalete', formaCavalete: 'A', tampo: 'laminado', balanco: 200, acab: 'comp_nogueira', acabPes: 'comp_grafite' } },
  { id: 'jantar_cavalete_X', nome: 'Cavalete em X rústica, 2,00 × 0,90', valores: { L: 2000, P: 900, lugares: 6, base: 'cavalete', formaCavalete: 'X', balanco: 220, acab: 'comp_carvalho', acabPes: 'comp_carvalho', travessasTopo: true, borda: 'reta' } },
  { id: 'pedestal_pedra', nome: 'Redonda de pedra com pedestal, Ø 1,20', valores: { L: 1200, P: 1200, formato: 'redondo', base: 'pedestal', pePedestal: 'disco', tampo: 'pedra', espPedra: 25, borda: 'reta', lugares: 4, acabPes: 'comp_aco_preto_fosco', colunaPedestal: 'cilindrica' } },
  { id: 'pedestal_oval_duplo', nome: 'Oval maciça com pedestal duplo, 2,40 × 1,10', valores: { L: 2400, P: 1100, formato: 'oval', base: 'pedestalDuplo', lugares: 8, acab: 'comp_carvalho', acabPes: 'comp_nogueira', borda: 'arredondada', balanco: 300 } },
  { id: 'jantar_x_vidro', nome: 'Base em X com vidro, 1,80 × 0,90', valores: { L: 1800, P: 900, lugares: 6, base: 'metalX', tampo: 'vidro', espVidro: 12, acabMetal: 'comp_inox_escovado', acabVidro: 'comp_vidro_incolor', balanco: 250 } },
  { id: 'jantar_trapezio_pedra', nome: 'Base trapézio com pedra, 2,00 × 1,00', valores: { L: 2000, P: 1000, lugares: 8, base: 'metalTrapezio', tampo: 'pedra', espPedra: 25, acabMetal: 'comp_laton', acabPedra: 'comp_preto_sg', bordaEspecial: 'engrossada', borda: 'reta', balanco: 260 } },
  { id: 'jantar_esqui', nome: 'Base esqui com maciço, 2,00 × 0,95', valores: { L: 2000, P: 950, lugares: 8, base: 'metalEsqui', acab: 'comp_nogueira', acabMetal: 'comp_aco_preto_fosco', bordaEspecial: 'faca', balanco: 250 } },
  { id: 'escritorio_u', nome: 'Escritório em U invertido, 1,40 × 0,70', valores: { L: 1400, P: 700, uso: 'escritorio', lugares: 2, base: 'metalU', tampo: 'laminado', acab: 'comp_offwhite', acabMetal: 'comp_aco_preto_fosco', balanco: 70, borda: 'reta' } },
  { id: 'escritorio_chapa', nome: 'Escritório com chapa dobrada, 1,60 × 0,75', valores: { L: 1600, P: 750, uso: 'escritorio', lugares: 2, base: 'metalU', perfilMetal: 'chapa', tampo: 'laminado', acab: 'comp_carvalho', acabMetal: 'comp_aco_preto_fosco', balanco: 80 } },
  { id: 'centro_pedra', nome: 'Centro de pedra, 1,10 × 0,60', valores: { L: 1100, P: 600, A: 400, uso: 'centro', lugares: 1, base: 'metalU', tampo: 'pedra', espPedra: 25, acabMetal: 'comp_laton', acabPedra: 'comp_calacatta', bordaEspecial: 'engrossada', borda: 'reta', balanco: 80 } },
  { id: 'lateral_redonda', nome: 'Lateral redonda, Ø 0,50', valores: { L: 500, P: 500, A: 550, uso: 'lateral', lugares: 1, formato: 'redondo', base: 'pedestal', pePedestal: 'disco', colunaPedestal: 'torneada', acab: 'comp_nogueira', acabPes: 'comp_nogueira', borda: 'arredondada' } },
  { id: 'bancada_alta', nome: 'Bancada alta de apoio, 1,80 × 0,70', valores: { L: 1800, P: 700, A: 1000, uso: 'bancada', lugares: 4, base: 'metalTrapezio', tampo: 'macico', acab: 'comp_carvalho', acabMetal: 'comp_aco_preto_fosco', balanco: 120, borda: 'reta' } },
  { id: 'extensivel_borboleta', nome: 'Extensível borboleta fechada, 1,40 × 0,90', valores: { L: 1400, P: 900, lugares: 4, extensivel: 'borboleta', ext: 450, acab: 'comp_carvalho' } },
  { id: 'extensivel_borboleta_aberta', nome: 'Extensível borboleta aberta', valores: { L: 1400, P: 900, lugares: 6, extensivel: 'borboleta', aberta: true, ext: 450, acab: 'comp_carvalho' } },
  { id: 'extensivel_avulsos', nome: 'Extensível com tampos avulsos (aberta)', valores: { L: 1600, P: 900, lugares: 8, extensivel: 'avulsos', aberta: true, ext: 600, acab: 'comp_nogueira' } },
  { id: 'explodida_juncoes', nome: 'Junções da saia (vista explodida)', valores: { L: 1600, P: 900, juncoes: true } },
];

export const FAMILIA_GERADOR_MESA: Familia = comCorposNo3d(nova({
  id: 'fam_gerador_mesa',
  nome: 'Mesa',
  categoria: 'mobiliario',
  descricao: 'Mesa paramétrica de alto padrão: base com saia, cavalete, pedestal ou metálica (X, trapézio, esqui, U); tampo maciço, laminado, de pedra ou de vidro; bordas reta, chanfro, boleada, faca ou orgânica; extensível. Junções de marcenaria e serralheria, avisos construtivos e materiais por parte.',
  parametros: parametros(),
  pecas: pecas().map((p) => comVeio(p)),
  corpos: corpos(),
  alcas: [
    alca('alcaComprimentoMesa', 'L', ['L', 'P / 2', 'A + 10'], 'x', 1000, { passo: 50 }),
    alca('alcaLarguraMesa', 'P', ['L / 2', 'P', 'A + 10'], 'y', 1000, { passo: 50 }),
    alca('alcaBalancoMesa', 'balanco', ['bx', '0', 'A + 10'], 'x', 1000, { passo: 10 }),
    alca('alcaQuinaMesa', 'raioQuina', ['L', '0', 'hB + espT'], 'x', 1000, { sentido: -1, passo: 5, quando: 'borda == "arredondada" && formato == "retangular"' }),
  ],
  ferragens: [{ id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '8' }, { id: 'minifix', nome: 'Parafuso minifix', quantidade: '4' }],
  tipos: TIPOS,
  tipoPadrao: 'mesa_jantar',
}));

export const GERADORES_MESA: Familia[] = [FAMILIA_GERADOR_MESA];
