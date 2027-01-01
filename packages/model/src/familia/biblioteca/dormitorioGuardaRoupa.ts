import { FAMILIA_FORMATO, FAMILIA_VERSAO, type Familia, type Ferragem, type Parametro } from '../tipos.ts';
import { conectoresDe } from './conectores.ts';
import { booleano, chapaCorpo, comprimento, derivado, inteiro } from './dormitorioApoio.ts';
import { DERIVADOS_GAVETEIRO, gaveteiroInterno, LUZ_SEM_REFORCO, prateleirasEm, reforcoFrontal, VAO_GAVETA_UNICA } from './marcenariaGuardaRoupa.ts';
import { cabideiro, deitada, emPe, frente, fundo6, lateral, puxadorAlca } from './marcenariaKit.ts';

/*
 * Guarda-roupa: módulo alto de porta de abrir e conjunto que repete esse módulo lado a lado. Medidas em mm.
 *
 * Montagem do módulo: laterais até o piso, base sobre rodapé recuado 40 com sarrafo atrás (e travessa no meio quando a luz passa de
 * 800), topo entre as laterais e fundo de 6 por trás da base e do topo. Em cima, maleiro de até 450 com prateleira fixa; logo
 * abaixo, o tubo de cabide; embaixo, gaveteiro interno com prateleira por cima. Com divisória (pedida, ou sozinha acima de 1100 de luz):
 * cabideiro longo com sapateira de um lado, prateleiras e gavetas do outro. O interior recua 20 para a dobradiça, e a
 * gaveta do lado da dobradiça ganha um engrosso de duas chapas para sair com a porta aberta a 90 graus.
 * Se a altura não dá, somem primeiro as gavetas e depois o maleiro: o cabideiro fica com 900 livres (camisa) no mínimo.
 *
 * As fontes das medidas estão em `marcenariaGuardaRoupa.ts`. Recuos, engrosso e folgas: prática de marcenaria, ESTIMATIVA.
 */

const PARAMETROS_MODULO: Parametro[] = [
  comprimento('L', 'Largura', 900, 300, 2400, 10),
  comprimento('A', 'Altura', 2400, 1200, 2700, 10),
  comprimento('P', 'Profundidade', 600, 350, 950, 10),
  chapaCorpo('mdf18'),
  booleano('divisoria', 'Divisória central', false),
  inteiro('nPortas', 'Portas', 2, 1, 2),
  comprimento('rodape', 'Altura do rodapé', 70, 40, 150, 5, 'tipo'),
  inteiro('nGavetas', 'Gavetas internas', 2, 0, 4),
  derivado('esp', 'Espessura do corpo', 'corpo.esp'),
  derivado('zBase', 'Topo da base', 'rodape + esp'),
  derivado('zTopo', 'Base do topo', 'A - esp'),
  derivado('vao', 'Vão interno', 'zTopo - zBase'),
  derivado('wI', 'Largura interna', 'L - 2 * esp'),
  derivado('yInt', 'Recuo do interior', '20'),
  derivado('pInt', 'Profundidade do interior', 'P - 6 - yInt'),
  // Maleiro: o que sobra acima de um cabideiro de 900 + 75, até 450; abaixo de 250 não vale a pena.
  derivado('hMal', 'Altura livre do maleiro', 'vao - esp - 975 >= 250 ? min(450, vao - esp - 975) : 0'),
  derivado('zTeto', 'Face de baixo do maleiro (ou do topo)', 'hMal > 0 ? zTopo - hMal - esp : zTopo'),
  derivado('zTubo', 'Eixo do tubo de cabide', 'zTeto - 75'),
  // Divisória e colunas.
  derivado('temDiv', 'Tem divisória', '(divisoria && wI >= 500) || wI > 1100 ? 1 : 0'),
  derivado('xDiv', 'Face da divisória', 'esp + floor((wI - esp) / 2)'),
  derivado('wE', 'Luz da coluna esquerda', 'temDiv == 1 ? xDiv - esp : wI'),
  derivado('wD', 'Luz da coluna direita', 'wI - esp - wE'),
  // Gaveteiro: na coluna direita quando há divisória; dividido com um nicho de sapatos quando o vão é largo.
  derivado('xC', 'Face do vão do gaveteiro', 'temDiv == 1 ? xDiv + esp : esp'),
  derivado('wC', 'Luz do vão do gaveteiro', 'temDiv == 1 ? wD : wE'),
  derivado('temNicho', 'Nicho de sapatos ao lado das gavetas', `wC > ${VAO_GAVETA_UNICA} ? 1 : 0`),
  derivado('wMeia', 'Luz do lado das gavetas', 'temNicho == 1 ? floor((wC - esp) / 2) : wC'),
  derivado('engE', 'Engrosso do lado esquerdo', 'temDiv == 1 ? 0 : 2 * esp'),
  derivado('engD', 'Engrosso do lado direito', 'nPortas == 2 && temNicho == 0 ? 2 * esp : 0'),
  derivado('xG', 'Face do vão da gaveta', 'xC + engE'),
  derivado('wG', 'Luz do vão da gaveta', 'wMeia - engE - engD'),
  ...DERIVADOS_GAVETEIRO('(temDiv == 1 ? zTeto - 300 : zTubo - 900)'),
  derivado('hPrat', 'Vão das prateleiras', 'zTeto - zLivre'),
  derivado('nPrat', 'Prateleiras da coluna direita', `temDiv == 1 ? ${prateleirasEm('hPrat')} : 0`),
  derivado('ePrat', 'Luz entre prateleiras', 'floor((hPrat - nPrat * esp) / (nPrat + 1))'),
  derivado('temSap', 'Sapateira sob o cabideiro longo', 'temDiv == 1 && zTubo - zBase - 200 - esp >= 1400 ? 1 : 0'),
  derivado('hPorta', 'Altura da porta', 'A - rodape - 4'),
  derivado('portaEsp', 'Espessura da porta', '18'),
  // Derivado à parte: a ferragem fica no grupo dela, e só a porta responde à escolha do número de portas.
  derivado('nPux', 'Puxadores', 'nPortas'),
];

const FERRAGENS_MODULO: Ferragem[] = [
  { id: 'dobradica', nome: 'Dobradiça', quantidade: '(hPorta <= 900 ? 2 : hPorta <= 1600 ? 3 : hPorta <= 2200 ? 4 : 5) * nPortas' },
  { id: 'puxador', nome: 'Puxador', quantidade: 'nPortas' },
  { id: 'corredica', nome: 'Corrediça telescópica (par)', quantidade: 'nG' },
  { id: 'suporte_cabide', nome: 'Suporte do tubo de cabide', quantidade: '2' },
  { id: 'pino', nome: 'Pino de prateleira', quantidade: '4 * (nPrat + temSap + (temNicho == 1 ? max(0, nG - 1) : 0))' },
  // Quatro por chapa fixa: base, topo, divisória, maleiro, prateleira e divisória do gaveteiro.
  { id: 'minifix', nome: 'Parafuso minifix', quantidade: '8 + 4 * temDiv + (hMal > 0 ? 4 * (temDiv + 1) : 0) + (nG > 0 ? 4 + 4 * temNicho : 0)' },
  { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '16 + 4 * temDiv + (nG > 0 ? 4 : 0)' },
];

export const FAMILIA_GUARDA_ROUPA_MODULO: Familia = {
  formato: FAMILIA_FORMATO,
  versao: FAMILIA_VERSAO,
  id: 'fam_guarda_roupa_modulo',
  nome: 'Guarda-roupa (módulo)',
  categoria: 'marcenaria',
  descricao: 'Módulo alto de guarda-roupa com maleiro, tubo de cabide, gaveteiro interno e nicho de sapatos ou prateleiras, sobre rodapé recuado, com portas de abrir.',
  unidade: 'mm',
  hospedagem: 'nivel',
  origem: 'canto',
  parametros: PARAMETROS_MODULO,
  planos: [
    { id: 'pEsq', nome: 'Esquerda', eixo: 'x', posicao: '0' },
    { id: 'pDir', nome: 'Direita', eixo: 'x', posicao: 'L' },
    { id: 'pFrente', nome: 'Frente', eixo: 'y', posicao: '0' },
  ],
  pecas: [
    lateral('latE', 'Lateral esquerda', '0', '0', '0', 'P', 'A'),
    lateral('latD', 'Lateral direita', 'L - esp', '0', '0', 'P', 'A'),
    deitada('base', 'Base', 'base', 'esp', '0', 'rodape', 'wI', 'P - 6'),
    deitada('topo', 'Topo', 'topo', 'esp', '0', 'zTopo', 'wI', 'P - 6'),
    // Acima de 1800 o fundo não sai de uma chapa: emenda no meio da divisória.
    fundo6('fundo', 'Fundo', 'i == 1 ? esp : xDiv + floor(esp / 2)', 'P - 6', 'rodape', 'n == 1 ? wI : i == 1 ? xDiv + floor(esp / 2) - esp : L - esp - xDiv - floor(esp / 2)', 'A - rodape', { repetir: 'wI > 1800 ? 2 : 1' }),
    emPe('rodapeFrente', 'Rodapé', 'travessa', 'esp', '40', '0', 'wI', 'rodape'),
    emPe('rodapeTras', 'Sarrafo traseiro do rodapé', 'travessa', 'esp', 'P - 60', '0', 'wI', 'rodape'),
    lateral('rodapeMeio', 'Travessa do rodapé', 'i == 1 ? xDiv : i == 2 ? esp + floor(wE / 2) : xDiv + esp + floor(wD / 2)', '40 + esp', '0', 'P - 100 - esp', 'rodape', {
      papel: 'travessa', fita: {}, veio: 'a', repetir: `wI > ${LUZ_SEM_REFORCO} ? (temDiv == 1 && wD > ${LUZ_SEM_REFORCO} ? 3 : 1) : 0`,
    }),
    lateral('divisoria_', 'Divisória central', 'xDiv', '0', 'zBase', 'P - 6', 'vao', { papel: 'divisoria', quando: 'temDiv == 1 && (divisoria || wI > 1100)' }),
    deitada('maleiro', 'Prateleira do maleiro (fixa)', 'prateleira', 'i == 1 ? esp : xDiv + esp', 'yInt', 'zTeto', 'i == 1 ? wE : wD', 'pInt', { repetir: 'temDiv + 1', quando: 'hMal > 0' }),
    reforcoFrontal('maleiroRef', 'Reforço do maleiro', 'i == 1 ? esp : xDiv + esp', 'zTeto', 'i == 1 ? wE : wD', { repetir: 'temDiv + 1', quando: `hMal > 0 && (i == 1 ? wE : wD) > ${LUZ_SEM_REFORCO}` }),
    ...cabideiro('barra', 'Tubo de cabide', 'esp', '(P - 6) / 2 + 20', 'zTubo', 'wE'),
    deitada('sapateira', 'Prateleira de sapatos', 'prateleira', 'esp', 'yInt', 'zBase + 200', 'wE', 'pInt', { quando: 'temSap == 1' }),
    reforcoFrontal('sapateiraRef', 'Reforço da prateleira de sapatos', 'esp', 'zBase + 200', 'wE', { quando: `temSap == 1 && wE > ${LUZ_SEM_REFORCO}` }),
    deitada('prateleira', 'Prateleira', 'prateleira', 'xDiv + esp', 'yInt', 'zLivre + i * ePrat + (i - 1) * esp', 'wD', 'pInt', { repetir: 'nPrat' }),
    reforcoFrontal('prateleiraRef', 'Reforço da prateleira', 'xDiv + esp', 'zLivre + i * ePrat + (i - 1) * esp', 'wD', { repetir: 'nPrat', quando: `wD > ${LUZ_SEM_REFORCO}` }),
    ...gaveteiroInterno(),
    // Engrosso: chapa que recebe a corrediça afastada da lateral por dois calços da mesma espessura.
    lateral('engrossoE', 'Engrosso da lateral (corrediça)', 'xC + esp', 'yInt', 'zBase', 'pInt', 'hBloco', { papel: 'painel', quando: 'nG > 0 && engE > 0' }),
    lateral('calcoE', 'Calço do engrosso', 'xC', 'i == 1 ? yInt : P - 66', 'zBase', '60', 'hBloco', { papel: 'travessa', repetir: '2', quando: 'nG > 0 && engE > 0' }),
    lateral('engrossoD', 'Engrosso da lateral (corrediça)', 'xC + wC - 2 * esp', 'yInt', 'zBase', 'pInt', 'hBloco', { papel: 'painel', quando: 'nG > 0 && engD > 0' }),
    lateral('calcoD', 'Calço do engrosso', 'xC + wC - esp', 'i == 1 ? yInt : P - 66', 'zBase', '60', 'hBloco', { papel: 'travessa', repetir: '2', quando: 'nG > 0 && engD > 0' }),
    frente('porta', 'Porta', 'porta', '(i - 1) * (L / nPortas) + 2', '-portaEsp', 'rodape + 2', 'L / nPortas - 4', 'hPorta', { repetir: 'nPortas' }),
    puxadorAlca('puxador', 'Puxador em alça', 'vertical', 'i == 1 ? (nPortas == 1 ? L - 28 : L / nPortas - 26) : (i - 1) * (L / nPortas) + 14', '-portaEsp', 'clamp(round(A * 0.42), 700, 1050)', 'min(320, round(A * 0.25))', '12', '12', { repetir: 'nPux' }),
  ],
  aninhados: [],
  ferragens: FERRAGENS_MODULO,
  conectores: conectoresDe('torre'),
  tipos: [
    { id: 'gr450', nome: 'Módulo 45 (1 porta)', valores: { L: 450, nPortas: 1 } },
    { id: 'gr600', nome: 'Módulo 60 (1 porta)', valores: { L: 600, nPortas: 1 } },
    { id: 'gr900', nome: 'Módulo 90 (2 portas)', valores: { L: 900, nPortas: 2 } },
    { id: 'gr1200', nome: 'Módulo 120 (2 portas, com divisória)', valores: { L: 1200, nPortas: 2, divisoria: true } },
  ],
  tipoPadrao: 'gr900',
};

/*
 * O motor não soma as ferragens das famílias aninhadas, então o conjunto conta as dele: as mesmas fórmulas do módulo, com a largura
 * do módulo no lugar de `L`, vezes o número de módulos. Só entram os derivados que essas fórmulas usam.
 */
const doModulo = (formula: string): string => formula.replace(/\bL\b/g, 'larguraModulo');
const usados = (formulas: readonly string[], jaTem: ReadonlySet<string> = new Set()): Set<string> => {
  const novos = PARAMETROS_MODULO.filter((p) => p.formula !== undefined && !jaTem.has(p.id) && formulas.some((f) => new RegExp(`\\b${p.id}\\b`).test(f)));
  const todos = new Set([...jaTem, ...novos.map((p) => p.id)]);
  return novos.length === 0 ? todos : usados(novos.map((p) => p.formula!), todos);
};
const DERIVADOS_CONJUNTO = ((ids: ReadonlySet<string>): Parametro[] =>
  PARAMETROS_MODULO.filter((p) => ids.has(p.id)).map((p) => ({ ...p, formula: doModulo(p.formula!) })))(usados(FERRAGENS_MODULO.map((f) => f.quantidade)));

const PARAMETROS_CONJUNTO: Parametro[] = [
  comprimento('L', 'Largura total', 1800, 300, 7200, 10),
  comprimento('A', 'Altura', 2400, 1200, 2700, 10),
  comprimento('P', 'Profundidade', 600, 350, 950, 10),
  comprimento('larguraModulo', 'Largura do módulo', 900, 300, 1600, 10),
  inteiro('nModulos', 'Módulos', 2, 1, 6),
  chapaCorpo('mdf18'),
  booleano('divisoria', 'Divisória central dos módulos', false),
  comprimento('rodape', 'Altura do rodapé', 70, 40, 150, 5, 'tipo'),
  inteiro('nGavetas', 'Gavetas internas por módulo', 2, 0, 4),
  derivado('larguraTotal', 'Largura dos módulos somados', 'nModulos * larguraModulo'),
  derivado('nPortas', 'Portas por módulo', 'larguraModulo > 650 ? 2 : 1'),
  ...DERIVADOS_CONJUNTO,
];

export const FAMILIA_GUARDA_ROUPA_CONJUNTO: Familia = {
  formato: FAMILIA_FORMATO,
  versao: FAMILIA_VERSAO,
  id: 'fam_guarda_roupa_conjunto',
  nome: 'Guarda-roupa (conjunto)',
  categoria: 'marcenaria',
  descricao: 'Conjunto de guarda-roupa que repete o módulo alto lado a lado, com largura e número de módulos, rodapé e gavetas internas configuráveis.',
  unidade: 'mm',
  hospedagem: 'nivel',
  origem: 'canto',
  parametros: PARAMETROS_CONJUNTO,
  planos: [
    { id: 'pEsq', nome: 'Esquerda', eixo: 'x', posicao: '0' },
    { id: 'pDir', nome: 'Direita', eixo: 'x', posicao: 'larguraTotal' },
    { id: 'pFrente', nome: 'Frente', eixo: 'y', posicao: '0' },
  ],
  pecas: [],
  aninhados: [
    {
      id: 'modulos',
      nome: 'Módulo',
      familiaId: 'fam_guarda_roupa_modulo',
      valores: {
        L: 'larguraModulo',
        A: 'A',
        P: 'P',
        nPortas: 'nPortas',
        divisoria: 'divisoria',
        rodape: 'rodape',
        nGavetas: 'nGavetas',
        corpo: 'corpo',
      },
      origem: ['(i - 1) * larguraModulo', '0', '0'],
      repetir: 'nModulos',
    },
  ],
  ferragens: FERRAGENS_MODULO.map((f) => ({ ...f, quantidade: `(${f.quantidade}) * nModulos` })),
  conectores: conectoresDe('torre'),
  tipos: [
    { id: 'gc2', nome: 'Conjunto de 2 módulos', valores: { nModulos: 2, larguraModulo: 900, L: 1800 } },
    { id: 'gc3', nome: 'Conjunto de 3 módulos estreitos', valores: { nModulos: 3, larguraModulo: 600, L: 1800 } },
    { id: 'gc4', nome: 'Conjunto de 4 módulos', valores: { nModulos: 4, larguraModulo: 900, L: 3600 } },
  ],
  tipoPadrao: 'gc2',
};
