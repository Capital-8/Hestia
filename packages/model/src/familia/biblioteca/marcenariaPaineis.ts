import type { Familia } from '../tipos.ts';
import { criarAltoPadrao } from './altoPadraoCozinha.ts';
import { conectoresDe } from './conectores.ts';
import { chapaCorpo, comprimento as comprimentoAlto, derivado, FITA } from './cozinhaComum.ts';
import { chapaZ, comprimento, material, nova, placaX, placaY } from './novosApoio.ts';

/* Painéis ripados: com fundo (vertical e horizontal) e com rack suspenso. Medidas em mm; montagem PROPOSTA do Hestia, a validar com o marceneiro. */

export const FAMILIA_PAINEL_RIPADO_RACK: Familia = criarAltoPadrao({
  id: 'fam_painel_ripado_rack',
  nome: 'Painel Ripado TV + Rack Suspenso',
  descricao: 'Conjunto de painel ripado vertical piso-teto com destaque para TV e rack inferior suspenso com três gavetas e puxadores perfil.',
  categoria: 'mobiliario',
  hospedagem: 'parede',
  parametros: [
    comprimentoAlto('L', 'Largura', 2200, 1200, 3600, 10),
    comprimentoAlto('A', 'Altura', 2200, 1400, 2800, 10),
    comprimentoAlto('P', 'Profundidade', 380, 280, 600, 10),
    comprimentoAlto('zRack', 'Altura do rack em relação ao piso', 250, 150, 450, 10, 'tipo'),
    comprimentoAlto('hRack', 'Altura do rack suspenso', 320, 220, 450, 10, 'tipo'),
    comprimentoAlto('largRipa', 'Largura da ripa', 45, 25, 80, 5, 'tipo'),
    comprimentoAlto('vaoRipa', 'Vão entre ripas', 15, 5, 40, 5, 'tipo'),
    chapaCorpo('mdf18'),
    derivado('esp', 'Espessura do corpo', 'corpo.esp'),
    derivado('zTopoRack', 'Topo do rack suspenso', 'zRack + hRack'),
    derivado('pRack', 'Profundidade do rack', 'P - esp'),
    derivado('wGav', 'Largura de cada gaveta', '(L - 4 * esp) / 3'),
    derivado('hGav', 'Altura da frente da gaveta', 'hRack - 2 * esp - 4'),
    derivado('pGav', 'Profundidade da gaveta', 'pRack - 20'),
    derivado('nRipas', 'Número de ripas verticais', 'min(64, floor((L + vaoRipa) / (largRipa + vaoRipa)))'),
    derivado('xRipas', 'Início X das ripas', '(L - (nRipas * largRipa + (nRipas - 1) * vaoRipa)) / 2'),
  ],
  pecas: [
    { id: 'painelBase', nome: 'Painel traseiro', papel: 'painel', eixo: 'y', origem: ['0', 'P - esp', 'zRack'], tamanho: ['L', 'A - zRack'], espessura: 'esp', material: 'corpo', veio: 'a' },
    { id: 'ripa', nome: 'Ripa vertical', papel: 'painel', eixo: 'x', origem: ['xRipas + (i - 1) * (largRipa + vaoRipa)', 'P - esp - 22', 'zTopoRack'], tamanho: ['22', 'A - zTopoRack'], espessura: 'largRipa', material: 'corpo', repetir: 'nRipas' },
    { id: 'painelTv', nome: 'Painel liso TV', papel: 'painel', eixo: 'y', origem: ['L * 0.18', 'P - esp - 40', 'zTopoRack + 100'], tamanho: ['L * 0.64', 'A - zTopoRack - 200'], espessura: '18', material: 'mat_pedra_escura', fita: { n: FITA, s: FITA, l: FITA, o: FITA } },
    { id: 'baseRack', nome: 'Base do rack', papel: 'base', eixo: 'z', origem: ['0', '0', 'zRack'], tamanho: ['L', 'pRack'], espessura: 'esp', material: 'corpo', fita: { n: FITA } },
    { id: 'topoRack', nome: 'Tampo do rack', papel: 'tampo', eixo: 'z', origem: ['0', '0', 'zTopoRack - esp'], tamanho: ['L', 'pRack'], espessura: 'esp', material: 'mat_tampo', fita: { n: FITA } },
    { id: 'latERack', nome: 'Lateral esquerda do rack', papel: 'lateral', eixo: 'x', origem: ['0', '0', 'zRack + esp'], tamanho: ['pRack', 'hRack - 2 * esp'], espessura: 'esp', material: 'corpo', fita: { n: FITA } },
    { id: 'latDRack', nome: 'Lateral direita do rack', papel: 'lateral', eixo: 'x', origem: ['L - esp', '0', 'zRack + esp'], tamanho: ['pRack', 'hRack - 2 * esp'], espessura: 'esp', material: 'corpo', fita: { n: FITA } },
    { id: 'div1', nome: 'Divisória 1 do rack', papel: 'divisoria', eixo: 'x', origem: ['esp + wGav', '0', 'zRack + esp'], tamanho: ['pRack', 'hRack - 2 * esp'], espessura: 'esp', material: 'corpo', fita: { n: FITA } },
    { id: 'div2', nome: 'Divisória 2 do rack', papel: 'divisoria', eixo: 'x', origem: ['2 * esp + 2 * wGav', '0', 'zRack + esp'], tamanho: ['pRack', 'hRack - 2 * esp'], espessura: 'esp', material: 'corpo', fita: { n: FITA } },
  ],
  aninhados: [
    {
      id: 'gavetas',
      nome: 'Gaveta do rack',
      familiaId: 'fam_gaveta',
      valores: { L: 'wGav', A: 'hGav', P: 'pGav' },
      origem: ['esp + (i - 1) * (wGav + esp)', '0', 'zRack + esp + 2'],
      repetir: '3',
    },
  ],
  ferragens: [
    { id: 'corredica', nome: 'Corrediça telescópica', quantidade: '3' },
    { id: 'puxador', nome: 'Puxador perfil', quantidade: '3' },
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '12' },
  ],
  conectores: conectoresDe('painel'),
  tipos: [
    { id: 'pr180', nome: 'Painel + Rack 1,80 m', valores: { L: 1800 } },
    { id: 'pr220', nome: 'Painel + Rack 2,20 m', valores: { L: 2200 } },
    { id: 'pr280', nome: 'Painel + Rack 2,80 m', valores: { L: 2800 } },
  ],
  tipoPadrao: 'pr220',
});

function ripadoFundo(direcao: 'vertical' | 'horizontal'): Familia {
  const v = direcao === 'vertical';
  return nova({
    id: v ? 'fam_painel_ripado_fundo' : 'fam_painel_ripado_horizontal',
    nome: v ? 'Painel ripado vertical com fundo' : 'Painel ripado horizontal',
    categoria: 'marcenaria',
    descricao: v
      ? 'Painel de ripas verticais sobre um fundo de chapa (variação do painel ripado), com largura de ripa e vão ajustáveis.'
      : 'Painel de ripas horizontais sobre um fundo de chapa (variação do painel ripado), com altura de ripa e vão ajustáveis.',
    hospedagem: 'parede',
    etiqueta: 'painel',
    parametros: [
      comprimento('L', 'Largura', 1800, 300, 3600),
      comprimento('A', 'Altura', 2400, 300, 3000),
      comprimento('P', 'Profundidade', 40, 30, 100, 5),
      comprimento('rip', v ? 'Largura da ripa' : 'Altura da ripa', 40, 20, 120, 5),
      comprimento('vao', 'Vão entre ripas', 20, 5, 80, 5),
      material('materialRipa', 'Material das ripas', 'comp_carvalho'),
      derivado('fundoEsp', 'Espessura do fundo', '15'),
      derivado('nRipas', 'Número de ripas', v ? 'min(64, floor((L + vao) / (rip + vao)))' : 'min(64, floor((A + vao) / (rip + vao)))'),
      derivado('profRipa', 'Profundidade da ripa', 'P - fundoEsp'),
    ],
    pecas: [
      placaY('fundoRipado', 'Fundo do painel', 'fundo', '0', '0', '0', 'L', 'A', 'fundoEsp', 'mat_porta'),
      v
        ? placaX('ripa', 'Ripa', 'painel', '(i - 1) * (rip + vao)', 'fundoEsp', '0', 'profRipa', 'A', 'rip', 'materialRipa', { repetir: 'nRipas' })
        : chapaZ('ripa', 'Ripa', 'painel', '0', 'fundoEsp', '(i - 1) * (rip + vao)', 'L', 'profRipa', 'rip', 'materialRipa', { repetir: 'nRipas' }),
    ],
    ferragens: [{ id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: 'nRipas * 2' }],
    tipos: [
      { id: 'ripado120', nome: 'Painel 1200', valores: { L: 1200 } },
      { id: 'ripado180', nome: 'Painel 1800', valores: { L: 1800 } },
      { id: 'ripado240', nome: 'Painel 2400', valores: { L: 2400 } },
    ],
    tipoPadrao: 'ripado180',
  });
}

export const FAMILIA_RIPADO_FUNDO: Familia = ripadoFundo('vertical');
export const FAMILIA_RIPADO_HORIZONTAL: Familia = ripadoFundo('horizontal');
