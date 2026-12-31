import type { Familia } from '../tipos.ts';
import { bloco, chapa, chapaZ, comprimento, derivado, enumerado, inteiro, nova, placaX, placaY, TIPOS_TAMPO, FITA_PVC } from './novosApoio.ts';

/* Aparador da Biblioteca: caixa de chapa sobre pés de madeira, com tampo e portas. Medidas em mm. */

const M = 'comp_carvalho';
const F = { fita: { n: FITA_PVC }, veio: 'b' as const };

export const FAMILIA_APARADOR: Familia = nova({
  id: 'fam_aparador',
  nome: 'Aparador',
  categoria: 'mobiliario',
  descricao: 'Aparador baixo de 850 mm: caixa de chapa sobre 4 pés de madeira, com tampo em madeira, vidro, mármore ou quartzo, 2 a 4 portas e uma prateleira interna.',
  parametros: [
    comprimento('L', 'Largura', 1600, 900, 2400),
    comprimento('A', 'Altura', 850, 750, 950),
    comprimento('P', 'Profundidade', 420, 320, 550),
    inteiro('portas', 'Número de portas', 2, 2, 4),
    chapa('corpo', 'Chapa do corpo', 'mdf18', ['mdf15', 'mdf18', 'mdf25']),
    enumerado('tipoTampo', 'Tipo de tampo', 'madeira', TIPOS_TAMPO),
    derivado('esp', 'Espessura do corpo', 'corpo.esp'),
    derivado('espT', 'Espessura do tampo', 'tipoTampo == "vidro" ? 12 : (tipoTampo == "madeira" ? 30 : 20)'),
    derivado('hPe', 'Altura dos pés', '120'),
    derivado('hC', 'Altura da caixa', 'A - hPe - espT'),
    derivado('wP', 'Largura de cada porta', 'L / portas'),
  ],
  pecas: [
    ...TIPOS_TAMPO.map(([t]) => chapaZ(`tampo_${t}`, `Tampo (${t})`, 'tampo', '0', '0', 'A - espT', 'L', 'P', 'espT', ({ madeira: 'mat_tampo', vidro: 'mat_vidro_incolor', marmore: 'mat_marmore', quartzo: 'mat_quartzo' })[t], { quando: `tipoTampo == "${t}"`, fita: { n: FITA_PVC }, veio: 'a' })),
    bloco('pe1', 'Pé frontal esquerdo', '30', '30', '0', '50', '50', 'hPe', M),
    bloco('pe2', 'Pé frontal direito', 'L - 80', '30', '0', '50', '50', 'hPe', M),
    bloco('pe3', 'Pé traseiro esquerdo', '30', 'P - 80', '0', '50', '50', 'hPe', M),
    bloco('pe4', 'Pé traseiro direito', 'L - 80', 'P - 80', '0', '50', '50', 'hPe', M),
    placaX('latE', 'Lateral esquerda', 'lateral', '0', '18', 'hPe', 'P - 18', 'hC', 'esp', 'corpo', F),
    placaX('latD', 'Lateral direita', 'lateral', 'L - esp', '18', 'hPe', 'P - 18', 'hC', 'esp', 'corpo', F),
    chapaZ('base', 'Base', 'base', 'esp', '18', 'hPe', 'L - 2 * esp', 'P - 18', 'esp', 'corpo', F),
    chapaZ('topo', 'Topo', 'topo', 'esp', '18', 'hPe + hC - esp', 'L - 2 * esp', 'P - 18', 'esp', 'corpo', F),
    placaY('fundo', 'Fundo', 'fundo', 'esp', 'P - 6', 'hPe + esp', 'L - 2 * esp', 'hC - 2 * esp', '6', 'corpo'),
    chapaZ('prateleira', 'Prateleira', 'prateleira', 'esp', '18', 'hPe + hC / 2', 'L - 2 * esp', 'P - 24', 'esp', 'corpo', F),
    placaY('porta', 'Porta', 'porta', '(i - 1) * wP + 2', '0', 'hPe + 2', 'wP - 4', 'hC - 4', '18', 'mat_porta', { repetir: 'portas', fita: { n: FITA_PVC } }),
  ],
  ferragens: [
    { id: 'dobradica', nome: 'Dobradiça 35 mm', quantidade: 'portas * 2' },
    { id: 'puxador', nome: 'Puxador 128 mm', quantidade: 'portas' },
    { id: 'pino', nome: 'Pino de prateleira', quantidade: '4' },
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '8' },
  ],
  tipos: [
    { id: 'aparador160', nome: 'Aparador 1,60 m (2 portas)', valores: { L: 1600, portas: 2 } },
    { id: 'aparador200', nome: 'Aparador 2,00 m (4 portas)', valores: { L: 2000, portas: 4 } },
    { id: 'aparador120', nome: 'Aparador 1,20 m (2 portas)', valores: { L: 1200, portas: 2, P: 380 } },
  ],
  tipoPadrao: 'aparador160',
});
