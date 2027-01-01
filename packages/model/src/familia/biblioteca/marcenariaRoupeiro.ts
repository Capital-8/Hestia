import type { Familia, Peca } from '../tipos.ts';
import { criarAltoPadrao } from './altoPadraoCozinha.ts';
import { conectoresDe } from './conectores.ts';
import { chapaCorpo, comprimento, derivado, FITA, inteiro } from './cozinhaComum.ts';
import { DERIVADOS_GAVETEIRO, gaveteiroInterno, LUZ_SEM_REFORCO, prateleirasEm, reforcoFrontal, VAO_GAVETA_UNICA } from './marcenariaGuardaRoupa.ts';
import { cabideiro, deitada, emPe, FERRAGENS, frente, fundo6, lateral, METAL } from './marcenariaKit.ts';

/*
 * Roupeiro piso-teto de portas de correr. Medidas em mm.
 *
 * Montagem: caixote de rodapé recuado 50, com travessa a cada divisória; base inteira por cima, laterais e divisórias em pé sobre ela,
 * topo entre as laterais e fundo de 6. Uma divisória a cada ~900 no máximo. Os 57 da frente são dos dois trilhos de alumínio (uma
 * pista por plano de folha) e o interior começa a 62, então os 650 de profundidade padrão deixam 582 para o cabide.
 * Vãos, da esquerda para a direita: gaveteiro interno com prateleiras (na ponta, onde uma folha aberta libera o vão inteiro e a
 * gaveta, sempre mais estreita que essa abertura, sai sem engrosso), cabideiro longo com sapateira, cabideiro duplo, e assim por diante, todos com maleiro em cima.
 * Base, topo e rodapé acima de 2700 saem em duas peças, com a emenda no eixo de uma divisória (a chapa tem 2750).
 *
 * Com fonte (guia do marceneiro Arauco): profundidade 660 com porta de correr e vão ≥ 580; demais medidas em
 * `marcenariaGuardaRoupa.ts`. Trilho, perfil e folgas das folhas: prática de marcenaria, ESTIMATIVA, conferir com o kit comprado.
 */

const METALICO: Partial<Peca> = { papel: 'generica', material: METAL, veio: 'livre', grupo: FERRAGENS, fita: {} };
/** Início (y) do perfil da folha `i`: a segunda corre na pista de trás, as outras na da frente. */
const PISTA = 'i == 2 ? 31 : 3';
const X_FOLHA = 'esp + 1 + round((i - 1) * passoFolha)';
/** Emenda de base, topo e rodapé: no eixo da divisória `kE`. */
const EMENDA = 'temEm == 1';
const INTEIRA = 'temEm == 0';
const fitaBase = (l: boolean, o: boolean): Peca['fita'] => ({ s: FITA, ...(l ? { l: FITA } : {}), ...(o ? { o: FITA } : {}) });

/** Contorno do perfil puxador de alumínio, com a cava da pega aberta para a frente. */
const CONTORNO_PERFIL: Peca['contorno'] = {
  tipo: 'poligono',
  pontos: [['0', '0'], ['4', '0'], ['7', '10'], ['17', '10'], ['20', '0'], ['24', '0'], ['24', '22'], ['0', '22']],
};
const perfil = (id: string, nome: string, x: string): Peca => ({
  id, nome, papel: 'generica', eixo: 'z', origem: [x, PISTA, 'zFolha'], tamanho: ['24', '22'], espessura: 'hFolha', contorno: CONTORNO_PERFIL, material: METAL, veio: 'livre',
  grupo: FERRAGENS, repetir: 'nPerfis',
});

export const FAMILIA_ROUPEIRO_CORRER: Familia = criarAltoPadrao({
  id: 'fam_roupeiro_correr',
  nome: 'Roupeiro Piso-Teto Portas de Correr',
  descricao: 'Roupeiro piso-teto de alto padrão com 2 ou 3 portas de correr em perfis de alumínio, maleiro, divisórias, gaveteiro interno, prateleiras e tubos de cabide.',
  parametros: [
    comprimento('L', 'Largura', 2200, 1200, 3600, 10),
    comprimento('A', 'Altura', 2500, 1800, 2800, 10),
    comprimento('P', 'Profundidade', 650, 500, 850, 10),
    comprimento('rodape', 'Altura do rodapé', 80, 0, 150, 10, 'tipo'),
    inteiro('nFolhas', 'Folhas de correr', 2, 2, 3),
    inteiro('nVaos', 'Vãos internos (0 = pela largura)', 0, 0, 6),
    inteiro('nGavetas', 'Gavetas internas', 3, 0, 5),
    chapaCorpo('mdf18'),
    derivado('esp', 'Espessura do corpo', 'corpo.esp'),
    derivado('zBase', 'Topo da base', 'rodape + esp'),
    derivado('zTopo', 'Base do topo', 'A - esp'),
    derivado('lInt', 'Largura interna do vão', 'L - 2 * esp'),
    derivado('hMal', 'Altura livre do maleiro', 'clamp(floor(A * 0.18), 320, 450)'),
    derivado('zMaleiro', 'Cota do maleiro', 'zTopo - hMal - esp'),
    derivado('zTubo', 'Eixo do tubo de cabide', 'zMaleiro - 75'),
    // Folhas: sobrepõem um perfil (24) entre si.
    derivado('lVaoFolhas', 'Largura útil para as folhas', 'lInt - 2'),
    derivado('wFolha', 'Largura de cada folha', 'floor((lVaoFolhas + (nFolhas - 1) * 24) / nFolhas)'),
    derivado('passoFolha', 'Passo horizontal entre folhas', '(lVaoFolhas - wFolha) / (nFolhas - 1)'),
    derivado('zFolha', 'Cota inferior da folha', 'zBase + 12'),
    derivado('hFolha', 'Altura das folhas', 'zTopo - 6 - zFolha'),
    // Derivado à parte: o alumínio fica no grupo das ferragens, e só a folha responde à escolha do número de folhas.
    derivado('nPerfis', 'Jogos de perfis das folhas', 'nFolhas'),
    // Vãos internos: iguais, com a sobra do arredondamento no último.
    derivado('nV', 'Vãos internos', 'max(2, ceil((lInt + esp) / (900 + esp)), min(nVaos, floor((lInt + esp) / (500 + esp))))'),
    derivado('wV', 'Luz de cada vão', 'floor((lInt - (nV - 1) * esp) / nV)'),
    derivado('wU', 'Luz do último vão', 'lInt - (nV - 1) * (wV + esp)'),
    derivado('passoV', 'Passo dos vãos', 'wV + esp'),
    derivado('yInt', 'Início do interior', '62'),
    derivado('pInt', 'Profundidade do interior', 'P - 6 - yInt'),
    derivado('xEm', 'Emenda de base, topo e fundo', 'floor(esp + floor(nV / 2) * passoV - esp / 2)'),
    derivado('temEm', 'Base e topo em duas peças', 'L > 2700 ? 1 : 0'),
    // Gaveteiro no primeiro vão.
    derivado('xC', 'Face do vão do gaveteiro', 'esp'),
    derivado('wC', 'Luz do vão do gaveteiro', 'wV'),
    derivado('temNicho', 'Nicho de sapatos ao lado das gavetas', `wC > min(${VAO_GAVETA_UNICA}, passoFolha - 10) ? 1 : 0`),
    derivado('wMeia', 'Luz do lado das gavetas', 'temNicho == 1 ? floor(min(500, wC - esp - 230, passoFolha - 10)) : wC'),
    derivado('xG', 'Face do vão da gaveta', 'xC'),
    derivado('wG', 'Luz do vão da gaveta', 'wMeia'),
    ...DERIVADOS_GAVETEIRO('(zMaleiro - 300)'),
    derivado('hPrat', 'Vão das prateleiras', 'zMaleiro - zLivre'),
    derivado('nPrat', 'Prateleiras do primeiro vão', prateleirasEm('hPrat')),
    derivado('ePrat', 'Luz entre prateleiras', 'floor((hPrat - nPrat * esp) / (nPrat + 1))'),
    derivado('zTubo2', 'Eixo do tubo de baixo (calças e saias)', 'zBase + 880'),
    derivado('temDuplo', 'Altura para cabideiro duplo', 'zTubo - zTubo2 >= 900 ? 1 : 0'),
    derivado('temSap', 'Sapateira sob o cabideiro longo', 'zTubo - zBase - 200 - esp >= 1300 ? 1 : 0'),
  ],
  pecas: [
    lateral('latE', 'Lateral esquerda', '0', '0', 'zBase', 'P', 'A - zBase'),
    lateral('latD', 'Lateral direita', 'L - esp', '0', 'zBase', 'P', 'A - zBase'),
    deitada('base', 'Base', 'base', '0', '0', 'rodape', 'L', 'P', { fita: fitaBase(true, true), quando: INTEIRA }),
    deitada('baseE', 'Base esquerda', 'base', '0', '0', 'rodape', 'xEm', 'P', { fita: fitaBase(false, true), quando: EMENDA }),
    deitada('baseD', 'Base direita', 'base', 'xEm', '0', 'rodape', 'L - xEm', 'P', { fita: fitaBase(true, false), quando: EMENDA }),
    deitada('topo', 'Topo', 'topo', 'i == 1 ? esp : xEm', '0', 'zTopo', 'n == 1 ? lInt : i == 1 ? xEm - esp : L - esp - xEm', 'P - 6', { repetir: 'temEm + 1' }),
    fundo6('fundo', 'Fundo', 'i == 1 ? esp : xEm', 'P - 6', 'zBase', 'n == 1 ? lInt : i == 1 ? xEm - esp : L - esp - xEm', 'A - zBase', { repetir: 'lInt > 1800 ? 2 : 1' }),
    emPe('rodap', 'Rodapé', 'rodape', 'i == 1 ? 0 : xEm', '50', '0', 'n == 1 ? L : i == 1 ? xEm : L - xEm', 'rodape', { fita: { l: FITA, o: FITA }, repetir: 'temEm + 1', quando: 'rodape > 0' }),
    emPe('rodapTras', 'Sarrafo traseiro do rodapé', 'travessa', 'i == 1 ? 0 : xEm', 'P - 60', '0', 'n == 1 ? L : i == 1 ? xEm : L - xEm', 'rodape', { repetir: 'temEm + 1', quando: 'rodape > 0' }),
    lateral('rodapMeio', 'Travessa do rodapé', 'i == 1 ? 0 : i == n ? L - esp : (i - 1) * passoV', '50 + esp', '0', 'P - 110 - esp', 'rodape', {
      papel: 'travessa', fita: {}, veio: 'a', repetir: 'nV + 1', quando: 'rodape > 0',
    }),
    lateral('divisoria', 'Divisória', 'i * passoV', 'yInt', 'zBase', 'pInt', 'zTopo - zBase', { papel: 'divisoria', repetir: 'nV - 1' }),
    deitada('pratMaleiro', 'Prateleira do maleiro (fixa)', 'prateleira', 'esp + (i - 1) * passoV', 'yInt', 'zMaleiro', 'i == n ? wU : wV', 'pInt', { repetir: 'nV' }),
    reforcoFrontal('maleiroRef', 'Reforço do maleiro', 'esp + (i - 1) * passoV', 'zMaleiro', 'i == n ? wU : wV', { repetir: 'nV', quando: `(i == n ? wU : wV) > ${LUZ_SEM_REFORCO}` }),
    // Primeiro vão: gavetas, nicho e prateleiras.
    ...gaveteiroInterno(),
    deitada('prateleira', 'Prateleira', 'prateleira', 'esp', 'yInt', 'zLivre + i * ePrat + (i - 1) * esp', 'wV', 'pInt', { repetir: 'nPrat' }),
    reforcoFrontal('prateleiraRef', 'Reforço da prateleira', 'esp', 'zLivre + i * ePrat + (i - 1) * esp', 'wV', { repetir: 'nPrat', quando: `wV > ${LUZ_SEM_REFORCO}` }),
    // Demais vãos: tubo em todos; sapateira nos pares; segundo tubo nos ímpares.
    ...cabideiro('cabideiro', 'Tubo de cabide', 'esp + i * passoV', 'yInt + pInt / 2 + 20', 'zTubo', '(i == nV - 1 ? wU : wV)', { repetir: 'nV - 1' }),
    ...cabideiro('cabideiroB', 'Tubo de cabide de baixo', 'esp + 2 * i * passoV', 'yInt + pInt / 2 + 20', 'zTubo2', '(2 * i + 1 == nV ? wU : wV)', { repetir: 'floor((nV - 1) / 2)', quando: 'temDuplo == 1' }),
    deitada('sapateira', 'Prateleira de sapatos', 'prateleira', 'esp + (2 * i - 1) * passoV', 'yInt', 'zBase + 200', '2 * i == nV ? wU : wV', 'pInt', { repetir: 'floor(nV / 2)', quando: 'temSap == 1' }),
    reforcoFrontal('sapateiraRef', 'Reforço da prateleira de sapatos', 'esp + (2 * i - 1) * passoV', 'zBase + 200', '2 * i == nV ? wU : wV', {
      repetir: 'floor(nV / 2)', quando: `temSap == 1 && (2 * i == nV ? wU : wV) > ${LUZ_SEM_REFORCO}`,
    }),
    // Trilhos de alumínio: duas pistas, com abas em cima escondendo o alto da folha e uma guia embaixo de cada roldana.
    deitada('trilhoInf', 'Trilho inferior', 'generica', 'esp', '0', 'zBase', 'lInt', '57', { ...METALICO, espessura: '3' }),
    emPe('guia', 'Trilho inferior: guia da roldana', 'generica', 'esp', '(i - 1) * 28 + 12', 'zBase + 3', 'lInt', '7', { ...METALICO, espessura: '4', repetir: '2' }),
    deitada('trilhoSup', 'Trilho superior', 'generica', 'esp', '0', 'zTopo - 3', 'lInt', '57', { ...METALICO, espessura: '3' }),
    emPe('aba', 'Trilho superior: aba', 'generica', 'esp', 'i == 1 ? 0 : i == 2 ? 27 : 55', 'zTopo - 33', 'lInt', '30', { ...METALICO, espessura: '2', repetir: '3' }),
    // Folhas: painel de 18 encaixado entre dois perfis puxadores e as travessas de alumínio.
    perfil('perfE', 'Perfil puxador esquerdo da folha', X_FOLHA),
    perfil('perfD', 'Perfil puxador direito da folha', `${X_FOLHA} + wFolha - 24`),
    emPe('travessaInf', 'Travessa inferior da folha (roldanas)', 'generica', `${X_FOLHA} + 24`, `(${PISTA}) + 1`, 'zFolha', 'wFolha - 48', '40', { ...METALICO, espessura: '20', repetir: 'nPerfis' }),
    emPe('travessaSup', 'Travessa superior da folha', 'generica', `${X_FOLHA} + 24`, `(${PISTA}) + 1`, 'zFolha + hFolha - 40', 'wFolha - 48', '40', { ...METALICO, espessura: '20', repetir: 'nPerfis' }),
    frente('porta', 'Folha de correr', 'porta', `${X_FOLHA} + 24`, `(${PISTA}) + 2`, 'zFolha + 40', 'wFolha - 48', 'hFolha - 80', { fita: {}, repetir: 'nFolhas' }),
  ],
  ferragens: [
    { id: 'puxador', nome: 'Perfil puxador piso-teto', quantidade: '2 * nFolhas' },
    { id: 'corredica', nome: 'Corrediça telescópica (par)', quantidade: 'nG' },
    { id: 'suporte_cabide', nome: 'Suporte do tubo de cabide', quantidade: '2 * (nV - 1 + temDuplo * floor((nV - 1) / 2))' },
    { id: 'pino', nome: 'Pino de prateleira', quantidade: '4 * (nPrat + temSap * floor(nV / 2) + (temNicho == 1 ? max(0, nG - 1) : 0))' },
    // Quatro por chapa fixa: laterais, divisórias, maleiros, prateleira e divisória do gaveteiro.
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '8 + 4 * (nV - 1) + 4 * nV + (nG > 0 ? 4 + 4 * temNicho : 0)' },
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '16 + 4 * (nV - 1) + (rodape > 0 ? 4 * (nV + 1) : 0)' },
  ],
  conectores: conectoresDe('torre'),
  tipos: [
    { id: 'rc200', nome: 'Roupeiro Correr 2,00 m (2 folhas)', valores: { L: 2000, nFolhas: 2 } },
    { id: 'rc220', nome: 'Roupeiro Correr 2,20 m (2 folhas)', valores: { L: 2200, nFolhas: 2 } },
    { id: 'rc280', nome: 'Roupeiro Correr 2,80 m (3 folhas)', valores: { L: 2800, nFolhas: 3 } },
  ],
  tipoPadrao: 'rc220',
});
