import type { Familia } from '../tipos.ts';
import { criarAltoPadrao } from './altoPadraoCozinha.ts';
import { conectoresDe } from './conectores.ts';
import { chapaCorpo, comprimento, derivado, FITA, inteiro } from './cozinhaComum.ts';

/* Roupeiro de portas de correr. Medidas em mm; montagem PROPOSTA do Hestia, a validar com o marceneiro. */

export const FAMILIA_ROUPEIRO_CORRER: Familia = criarAltoPadrao({
  id: 'fam_roupeiro_correr',
  nome: 'Roupeiro Piso-Teto Portas de Correr',
  descricao: 'Roupeiro piso-teto de alto padrão com 2 ou 3 portas de correr com perfis metálicos verticais, maleiro superior e divisória central.',
  parametros: [
    comprimento('L', 'Largura', 2200, 1200, 3600, 10),
    comprimento('A', 'Altura', 2500, 1800, 2800, 10),
    comprimento('P', 'Profundidade', 650, 500, 850, 10),
    comprimento('rodape', 'Altura do rodapé', 80, 0, 150, 10, 'tipo'),
    inteiro('nFolhas', 'Folhas de correr', 2, 2, 3),
    chapaCorpo('mdf18'),
    derivado('esp', 'Espessura do corpo', 'corpo.esp'),
    derivado('zBase', 'Topo da base', 'rodape + esp'),
    derivado('zMaleiro', 'Cota do maleiro', 'A - esp - clamp(A * 0.18, 320, 480)'),
    derivado('lInt', 'Largura interna do vão', 'L - 2 * esp'),
    derivado('lVaoFolhas', 'Largura útil para as folhas', 'lInt - 2'),
    derivado('wFolha', 'Largura de cada folha', '(lVaoFolhas + (nFolhas - 1) * 20) / nFolhas'),
    derivado('passoFolha', 'Passo horizontal entre folhas', '(lVaoFolhas - wFolha) / (nFolhas - 1)'),
    derivado('zFolha', 'Cota inferior da folha', 'zBase + 8'),
    derivado('hFolha', 'Altura das folhas', 'A - esp - 12 - zFolha'),
  ],
  pecas: [
    { id: 'latE', nome: 'Lateral esquerda', papel: 'lateral', eixo: 'x', origem: ['0', '0', 'zBase'], tamanho: ['P', 'A - zBase'], espessura: 'esp', material: 'corpo', fita: { n: FITA }, veio: 'b' },
    { id: 'latD', nome: 'Lateral direita', papel: 'lateral', eixo: 'x', origem: ['L - esp', '0', 'zBase'], tamanho: ['P', 'A - zBase'], espessura: 'esp', material: 'corpo', fita: { n: FITA }, veio: 'b' },
    { id: 'base', nome: 'Base', papel: 'base', eixo: 'z', origem: ['0', '0', 'rodape'], tamanho: ['L', 'P'], espessura: 'esp', material: 'corpo', fita: { n: FITA }, veio: 'a' },
    { id: 'topo', nome: 'Topo', papel: 'topo', eixo: 'z', origem: ['esp', '0', 'A - esp'], tamanho: ['lInt', 'P'], espessura: 'esp', material: 'corpo', fita: { n: FITA }, veio: 'a' },
    { id: 'fundo', nome: 'Fundo', papel: 'fundo', eixo: 'y', origem: ['esp', 'P - 6', 'zBase'], tamanho: ['lInt', 'A - esp - zBase'], espessura: '6', material: 'mat_fundo', veio: 'livre' },
    { id: 'rodap', nome: 'Rodapé', papel: 'rodape', eixo: 'y', origem: ['esp', '50', '0'], tamanho: ['lInt', 'rodape'], espessura: 'esp', material: 'corpo', fita: { n: FITA }, quando: 'rodape > 0' },
    { id: 'pratMaleiro', nome: 'Maleiro superior', papel: 'prateleira', eixo: 'z', origem: ['esp', '45', 'zMaleiro'], tamanho: ['lInt', 'P - 51'], espessura: 'esp', material: 'corpo', fita: { n: FITA }, veio: 'a' },
    { id: 'divC', nome: 'Divisória central', papel: 'divisoria', eixo: 'x', origem: ['L / 2 - esp / 2', '45', 'zBase'], tamanho: ['P - 51', 'zMaleiro - zBase'], espessura: 'esp', material: 'corpo', fita: { n: FITA }, veio: 'b' },
    { id: 'pratDir', nome: 'Prateleira interna', papel: 'prateleira', eixo: 'z', origem: ['L / 2 + esp / 2', '45', 'zBase + i * (zMaleiro - zBase - 2 * esp) / 3 + (i - 1) * esp'], tamanho: ['L / 2 - 1.5 * esp', 'P - 51'], espessura: 'esp', material: 'corpo', fita: { n: FITA }, repetir: '2' },
    { id: 'cabideiro', nome: 'Cabideiro metálico', papel: 'bloco', eixo: 'z', origem: ['esp', '200', 'zMaleiro - 70'], tamanho: ['L / 2 - 1.5 * esp', '30'], espessura: '24', material: 'mat_metal' },
    { id: 'trilhoInf', nome: 'Trilho inferior', papel: 'generica', eixo: 'z', origem: ['esp', '0', 'zBase'], tamanho: ['lInt', '44'], espessura: '8', material: 'mat_metal' },
    { id: 'trilhoSup', nome: 'Trilho superior', papel: 'generica', eixo: 'z', origem: ['esp', '0', 'A - esp - 12'], tamanho: ['lInt', '44'], espessura: '12', material: 'mat_metal' },
    { id: 'perfE', nome: 'Perfil esquerdo da folha', papel: 'generica', eixo: 'y', origem: ['esp + 1 + (i - 1) * passoFolha', 'i == 2 ? 22 : 2', 'zFolha'], tamanho: ['22', 'hFolha'], espessura: '18', material: 'mat_metal', repetir: 'nFolhas' },
    { id: 'perfD', nome: 'Perfil direito da folha', papel: 'generica', eixo: 'y', origem: ['esp + 1 + (i - 1) * passoFolha + wFolha - 22', 'i == 2 ? 22 : 2', 'zFolha'], tamanho: ['22', 'hFolha'], espessura: '18', material: 'mat_metal', repetir: 'nFolhas' },
    { id: 'porta', nome: 'Folha de correr', papel: 'porta', eixo: 'y', origem: ['esp + 1 + (i - 1) * passoFolha + 22', 'i == 2 ? 22 : 2', 'zFolha'], tamanho: ['wFolha - 44', 'hFolha'], espessura: '18', material: 'mat_porta', fita: { n: FITA, s: FITA, l: FITA, o: FITA }, veio: 'b', repetir: 'nFolhas' },
  ],
  ferragens: [
    { id: 'puxador', nome: 'Perfil puxador piso-teto', quantidade: '2 * nFolhas' },
    { id: 'pino', nome: 'Pino de prateleira', quantidade: '8' },
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '16' },
  ],
  conectores: conectoresDe('torre'),
  tipos: [
    { id: 'rc200', nome: 'Roupeiro Correr 2,00 m (2 folhas)', valores: { L: 2000, nFolhas: 2 } },
    { id: 'rc220', nome: 'Roupeiro Correr 2,20 m (2 folhas)', valores: { L: 2200, nFolhas: 2 } },
    { id: 'rc280', nome: 'Roupeiro Correr 2,80 m (3 folhas)', valores: { L: 2800, nFolhas: 3 } },
  ],
  tipoPadrao: 'rc220',
});
