import type { Familia } from '../tipos.ts';
import { criarAltoPadrao } from './altoPadraoCozinha.ts';
import { conectoresDe } from './conectores.ts';
import { chapaCorpo, comprimento as comprimentoAlto, derivado } from './cozinhaComum.ts';
import { caixaDeGaveta, emPe, frente, puxadorAlca, QUATRO_BORDAS } from './marcenariaKit.ts';
import {
  cabeNaChapa, chapaDeFundo, emendaEm, emendas, furoPassaFio, modulosDoRack, passaFio, PINUS, rackDeParede, ripas, sarrafosDeParede, secaoDaRipa, wModulo, xModulo,
} from './marcenariaPainelPecas.ts';
import { comprimento, material, nova } from './novosApoio.ts';

/*
 * Painéis ripados: com fundo (vertical e horizontal) e com rack suspenso. Medidas em mm.
 *
 * Ripado com fundo, da frente para a parede, no padrão de 40 mm: ripa de MDF 25 mm de face e fundo de MDF 15 mm. A partir de 45 mm
 * entram sarrafos de pinus na parede: 15 + 15 + 15 (45 mm), 25 + 15 + 20 (60 mm). Fora dessas medidas a ripa sai maciça.
 *
 * Painel de TV com rack: sarrafo de 20 mm na parede, fundo do corpo, ripas de MDF 18 mm e a placa da TV de MDF 18 mm com
 * revestimento de pedra escura sobre sarrafos de 25 mm (7 mm à frente das ripas), com passa-fio. O rack vai direto na parede, preso
 * por travessa. Montagem por prática de marcenaria (estimativa), a validar com o marceneiro.
 */

/** Início de cada frente do rack: a sobra de poucos milímetros fica igual nas duas pontas. */
const XF = '(L - nMod * wFrente - 4 * (nMod - 1)) / 2 + (i - 1) * (wFrente + 4)';
/** Ripa do painel de TV: tira de MDF 18 mm de face, com fita nas duas bordas longas. */
const RIPA = { sentido: 'vertical', passo: 'passo', largura: 'largRipa', y: 'yFundo - 18', prof: '18', material: 'corpo', secoes: [18] } as const;

export const FAMILIA_PAINEL_RIPADO_RACK: Familia = criarAltoPadrao({
  id: 'fam_painel_ripado_rack',
  nome: 'Painel Ripado TV + Rack Suspenso',
  descricao: 'Conjunto de painel ripado vertical piso-teto com destaque para TV e rack inferior suspenso com gavetas (três até 2,40 m, quatro ou cinco acima) e puxadores perfil.',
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
    ...modulosDoRack('L <= 2400 ? 3 : (L <= 3100 ? 4 : 5)'),
    derivado('hInt', 'Altura interna do rack', 'hRack - 2 * esp'),
    derivado('wFrente', 'Largura de cada frente', 'floor((L - 4 * (nMod - 1)) / nMod)'),
    derivado('hFrente', 'Altura de cada frente', 'hRack - esp - 2'),
    derivado('pCx', 'Profundidade da caixa da gaveta', 'floor((P - esp - 14) / 50) * 50'),
    derivado('yFundo', 'Face da frente do fundo do painel', 'P - 20 - esp'),
    derivado('hPainel', 'Altura do painel acima do rack', 'A - zTopoRack'),
    derivado('passo', 'Passo das ripas', 'largRipa + vaoRipa'),
    derivado('nRipas', 'Número de ripas verticais', 'floor((L + vaoRipa) / passo)'),
    derivado('xRipas', 'Início X das ripas', '(L - nRipas * passo + vaoRipa) / 2'),
    derivado('wTv', 'Largura da placa da TV', '2 * round(L * 0.32)'),
    derivado('hTv', 'Altura da placa da TV', 'hPainel - 200'),
    derivado('xTv', 'Início da placa da TV', '(L - wTv) / 2'),
    derivado('zTv', 'Cota da placa da TV', 'zTopoRack + 100'),
    derivado('nLat', 'Ripas inteiras de cada lado', 'clamp(ceil((xTv + 20 - xRipas) / passo), 1, floor(nRipas / 2))'),
    derivado('nCurtas', 'Ripas curtas sob a placa', 'nRipas - 2 * nLat'),
    derivado('xSar', 'Início dos sarrafos da placa', 'xRipas + nLat * passo'),
    derivado('nSar', 'Vãos entre sarrafos da placa', 'max(1, ceil((hTv - 120) / 500))'),
    ...emendas('L', 'hPainel'),
    derivado('xEmenda', 'Emenda do fundo, sob uma ripa', emendaEm('xRipas + floor(nRipas / 2) * passo + largRipa / 2', 'L')),
    derivado('xCabo', 'Eixo do canal dos cabos', 'nCol == 1 ? L / 2 : min(L / 2, xEmenda) - 80'),
    derivado('zCabo', 'Cota do passa-fio da TV', 'zTv + 60 + round((nSar >= 3 ? 1.5 : 0.5) * (hTv - 120) / nSar)'),
  ],
  pecas: [
    ...chapaDeFundo({
      id: 'painelBase', nome: 'Painel traseiro', papel: 'painel', y: 'yFundo', z: 'zTopoRack', larg: 'L', alt: 'hPainel', esp: 'esp', chapa: 'corpo', material: 'corpo', xEmenda: 'xEmenda', zEmenda: 'hPainel / 2',
      usinagens: [furoPassaFio('furoCabo', 'xCabo', 'zCabo - zTopoRack')],
    }),
    ...sarrafosDeParede({ id: 'sarrafo', nome: 'Sarrafo de fixação na parede', y: 'P - 20', esp: '20', z: 'zTopoRack', alt: 'hPainel', canal: 'xCabo' }),
    // Ripas inteiras só dos lados da placa; por trás dela entram pontas curtas, que somem 30 mm sob a borda.
    ...ripas({ ...RIPA, id: 'ripa', nome: 'Ripa vertical', total: 'nLat', lotes: 1, inicio: 'xRipas', de: 'zTopoRack', comp: 'hPainel' }),
    ...ripas({ ...RIPA, id: 'ripaDir', nome: 'Ripa vertical', total: 'nLat', lotes: 1, inicio: 'xRipas + (nRipas - nLat) * passo', de: 'zTopoRack', comp: 'hPainel' }),
    ...ripas({ ...RIPA, id: 'ripaInf', nome: 'Ripa curta', total: 'nCurtas', lotes: 2, inicio: 'xSar', de: 'zTopoRack', comp: '130' }),
    ...ripas({ ...RIPA, id: 'ripaSup', nome: 'Ripa curta', total: 'nCurtas', lotes: 2, inicio: 'xSar', de: 'A - 130', comp: '130' }),
    emPe('sarrafoTv', 'Sarrafo da placa da TV', 'travessa', 'xSar', 'yFundo - 25', 'zTv + 40 + round((i - 1) * (hTv - 120) / nSar)', 'L - 2 * xSar', '40', { espessura: '25', material: PINUS, repetir: 'nSar + 1' }),
    {
      id: 'painelTv', nome: 'Painel liso TV', papel: 'painel', eixo: 'y', origem: ['xTv', 'yFundo - 43', 'zTv'], tamanho: ['wTv', 'hTv'], espessura: '18', material: 'mat_pedra_escura', chapa: 'mdf18', fita: QUATRO_BORDAS, veio: 'livre',
      usinagens: [furoPassaFio('furoTv', 'xCabo - xTv', 'zCabo - zTv')], quando: cabeNaChapa('wTv', 'hTv'),
    },
    {
      id: 'painelTvMeia', nome: 'Painel liso TV, metade', papel: 'painel', eixo: 'y', origem: ['xTv + (i - 1) * wTv / 2', 'yFundo - 43', 'zTv'], tamanho: ['wTv / 2', 'hTv'], espessura: '18', material: 'mat_pedra_escura', chapa: 'mdf18',
      fita: QUATRO_BORDAS, veio: 'livre', repetir: '2', quando: `!(${cabeNaChapa('wTv', 'hTv')})`,
    },
    passaFio('passaFioTv', 'Passa-fio atrás da TV', 'y', 'xCabo', 'zCabo', 'yFundo - 43'),
    ...rackDeParede({ z: 'zRack', zBase: 'zRack', zTopo: 'zTopoRack', balanco: '18', materialTampo: 'mat_tampo', canal: 'xCabo', usinagensTampo: [furoPassaFio('furoTampo', 'xCabo', 'yFundo - 90 + 18')] }),
    passaFio('passaFioTampo', 'Passa-fio do tampo', 'z', 'xCabo', 'yFundo - 90', 'zTopoRack'),
    frente('frenteGav', 'Frente da gaveta', 'frente_gaveta', XF, '-18', 'zRack', 'wFrente', 'hFrente', { repetir: 'nMod' }),
    puxadorAlca('puxador', 'Puxador perfil', 'horizontal', `${XF} + (wFrente - 200) / 2`, '-18', 'zRack + hFrente - 36', '200', '12', '10', { repetir: 'nMod' }),
    ...caixaDeGaveta({ id: 'gav', nome: 'Gaveta', x: xModulo('i'), vao: wModulo('i'), y: '0', prof: 'pCx', z: 'zRack + esp + 10', alt: 'hInt - 50' }, { repetir: 'nMod' }),
  ],
  ferragens: [
    { id: 'corredica', nome: 'Corrediça telescópica (par)', quantidade: 'nMod' },
    { id: 'puxador', nome: 'Puxador perfil', quantidade: 'nMod' },
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '8 + (nMod - 1) * 4' },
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
  const total = v ? 'L' : 'A';
  const comp = v ? 'A' : 'L';
  const sobRipa = 'iniRipas + floor(nRipas / 2) * passo + rip / 2';
  return nova({
    id: v ? 'fam_painel_ripado_fundo' : 'fam_painel_ripado_horizontal',
    nome: v ? 'Painel ripado vertical com fundo' : 'Painel ripado horizontal',
    categoria: 'marcenaria',
    descricao: v
      ? 'Painel de ripas verticais coladas sobre um fundo de chapa (variação do painel ripado), com largura de ripa e vão ajustáveis e sarrafos de parede a partir de 45 mm de profundidade.'
      : 'Painel de ripas horizontais coladas sobre um fundo de chapa (variação do painel ripado), com altura de ripa e vão ajustáveis e sarrafos de parede a partir de 45 mm de profundidade.',
    hospedagem: 'parede',
    etiqueta: 'painel',
    parametros: [
      comprimento('L', 'Largura', 1800, 300, 3600),
      comprimento('A', 'Altura', 2400, 300, 3000),
      comprimento('P', 'Profundidade', 40, 30, 100, 5),
      comprimento('rip', v ? 'Largura da ripa' : 'Altura da ripa', 40, 20, 120, 5),
      comprimento('vao', 'Vão entre ripas', 20, 5, 80, 5),
      material('materialRipa', 'Material das ripas', 'comp_carvalho'),
      material('materialFundo', 'Material do fundo', 'comp_carvalho'),
      derivado('fundoEsp', 'Espessura do fundo', '15'),
      derivado('espSarrafo', 'Espessura do sarrafo de parede', 'P < 45 ? 0 : (P < 55 ? P - 30 : min(25, P - 40))'),
      derivado('profRipa', 'Profundidade da ripa', 'P - fundoEsp - espSarrafo'),
      derivado('passo', 'Passo das ripas', 'rip + vao'),
      derivado('nRipas', 'Número de ripas', `max(1, floor((${total} + vao) / passo))`),
      derivado('iniRipas', 'Folga em cada ponta', `(${total} - nRipas * passo + vao) / 2`),
      derivado('secao', 'Chapa da ripa (0 = maciça)', secaoDaRipa('rip', 'profRipa', comp)),
      ...emendas('L', 'A'),
      derivado('xEmenda', 'Emenda vertical do fundo', v ? emendaEm(sobRipa, 'L') : 'L / 2'),
      derivado('zEmenda', 'Emenda horizontal do fundo', v ? 'A / 2' : emendaEm(sobRipa, 'A', 2730)),
    ],
    pecas: [
      ...chapaDeFundo({ id: 'fundoRipado', nome: 'Fundo do painel', papel: 'fundo', y: 'profRipa', z: '0', larg: 'L', alt: 'A', esp: 'fundoEsp', chapa: 'mdf15', material: 'materialFundo', xEmenda: 'xEmenda', zEmenda: 'zEmenda' }),
      ...ripas({
        id: 'ripa', nome: 'Ripa', sentido: direcao, total: 'nRipas', lotes: 3, inicio: 'iniRipas', passo: 'passo', largura: 'rip', y: '0', prof: 'profRipa', de: '0', comp,
        material: 'materialRipa', secoes: [25, 15, 'cutelo', 'macica'], codigo: 'secao',
      }),
      ...sarrafosDeParede({ id: 'sarrafo', nome: 'Sarrafo de fixação na parede', y: 'P - espSarrafo', esp: 'espSarrafo', z: '0', alt: 'A', quando: 'espSarrafo > 0' }),
    ],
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
