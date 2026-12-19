import type { Familia, Tipo } from '../tipos.ts';
import { conectoresDe } from './conectores.ts';
import { chapaCorpo, comprimento, derivado, familia, FITA } from './cozinhaComum.ts';

/*
 * Canto em L (ficha E7-cozinha): duas alas de `fam_armario_baixo` sem tampo, uma girada 90°, cobertas por um tampo em L.
 * A ala 2 fica atrás da ala 1, encostada na face de fundo; o tampo é uma peça única com contorno poligonal. Medidas em mm.
 *
 * O envelope do móvel em L é L × P × A: `L` é a largura total (comprimento da ala frontal), `P` a profundidade total
 * (ala lateral + profundidade das alas) e `profAla` a profundidade de cada ala. A caixaria da ala frontal é a mesma
 * árvore editável dos demais módulos (Prateleira, Divisória e Gavetas no Interior), sem duplicar as peças da ala.
 */

const RODAPE = 100;
const TAMPO_ESP = 25;

/** Valores da ala: profundidade da ala, altura do corpo descontando o tampo e porta do armário baixo. */
const VALORES_ALA = (largura: string): Record<string, string> => ({
  L: largura,
  A: `A - ${TAMPO_ESP}`,
  P: 'profAla',
  tampo: '"sem"',
  corpo: 'corpo',
  nPrat: '0',
  nPortas: '2',
});

const TIPOS_CANTO: Tipo[] = [
  { id: 'L60', nome: 'Canto em L 600', valores: { L: 600, ala1: 600, ala2: 600 } },
  { id: 'L90', nome: 'Canto em L 900', valores: { L: 900, ala1: 900, ala2: 900 } },
  { id: 'L120', nome: 'Canto em L 1200', valores: { L: 1200, ala1: 1200, ala2: 1200 } },
];

/** Canto de cozinha em L com duas alas e tampo único poligonal. */
export const FAMILIA_CANTO_L: Familia = (() => {
  const f = familia({
    id: 'fam_canto_l',
    nome: 'Canto em L',
    descricao: 'Canto de cozinha em L com duas alas de armário baixo sem tampo e tampo único em L.',
    parametros: [
      comprimento('L', 'Largura total', 900, 600, 2400, 10),
      comprimento('A', 'Altura', 720, 630, 900, 10),
      comprimento('P', 'Profundidade total', 1780, 1780, 2400, 10),
      comprimento('profAla', 'Profundidade das alas', 560, 300, 700, 10),
      comprimento('ala1', 'Comprimento da ala frontal', 900, 300, 1200, 10),
      comprimento('ala2', 'Comprimento da ala lateral', 900, 300, 1200, 10),
      chapaCorpo(),
      { id: 'mat_porta', nome: 'Material das portas', tipo: 'material', escopo: 'tipo', padrao: 'mat_porta', grupo: 'Material' },
      { id: 'mat_tampo', nome: 'Material do tampo', tipo: 'material', escopo: 'tipo', padrao: 'mat_tampo', grupo: 'Material' },
      { id: 'mat_fundo', nome: 'Material do fundo', tipo: 'material', escopo: 'tipo', padrao: 'mat_fundo', grupo: 'Material' },
      derivado('c1', 'Comprimento efetivo da ala frontal', 'min(ala1, L)'),
      derivado('xRet', 'Largura da ala lateral no tampo', 'profAla + 18 + (c1 > profAla + 18 ? 0 : 1)'),
      derivado('yBack', 'Fundo total do canto', 'profAla + ala2'),
    ],
    pecas: [
      {
        id: 'tampo',
        nome: 'Tampo em L',
        papel: 'tampo',
        eixo: 'z',
        origem: ['0', '-20', `A - ${TAMPO_ESP}`],
        tamanho: ['max(c1, xRet)', 'yBack + 20'],
        espessura: String(TAMPO_ESP),
        material: 'mat_tampo',
        fita: { n: FITA },
        veio: 'a',
        contorno: {
          tipo: 'poligono',
          pontos: [
            ['0', '0'],
            ['c1', '0'],
            ['c1', `profAla + 20`],
            ['xRet', `profAla + 20`],
            ['xRet', 'yBack + 20'],
            ['0', 'yBack + 20'],
          ],
        },
      },
    ],
    aninhados: [
      {
        id: 'ala1',
        nome: 'Ala frontal',
        familiaId: 'fam_armario_baixo',
        valores: VALORES_ALA('c1'),
        origem: ['0', '0', '0'],
      },
      {
        id: 'ala2',
        nome: 'Ala lateral',
        familiaId: 'fam_armario_baixo',
        valores: VALORES_ALA('ala2'),
        origem: ['profAla', 'profAla', '0'],
        rotacao: '90',
      },
    ],
    ferragens: [
      { id: 'dobradica', nome: 'Dobradiça', quantidade: '8' },
      { id: 'puxador', nome: 'Puxador', quantidade: '4' },
    ],
    conectores: conectoresDe('base'),
    tipos: TIPOS_CANTO,
    tipoPadrao: 'L90',
  });

  /*
   * Caixaria da ala frontal: o vão raiz tem exatamente o interior da ala (x = esp..L-esp, y = 0..profAla-21,
   * z = rodape+esp..A-esp-tampo), para os controles de Prateleira/Divisória/Gavetas gerarem peças dentro dela.
   * A carcaça e a fachada continuam vindo das peças da ala aninhada; as peças `cx_*` da carcaça ficam desvinculadas
   * para não duplicar. O fundo virtual desconta `P - (profAla - 21)` para a árvore usar a profundidade da ala.
   */
  const fundoVirtual = 1780 - (560 - 21);
  f.caixaria = {
    versao: 1,
    estrutura: 'sem_topo',
    rodape: { tipo: 'recuado', altura: RODAPE, recuo: 50 },
    fundo: { tipo: 'pregado', espessura: fundoVirtual, recuo: 0 },
    tampo: { espessura: TAMPO_ESP, avancoFrente: 0, avancoEsq: 0, avancoDir: 0, avancoFundo: 0 },
    raiz: { id: 'raiz' },
    pecasDesvinculadas: ['cx_latE', 'cx_latD', 'cx_base', 'cx_trF', 'cx_trT', 'cx_fundo', 'cx_rodape', 'cx_tampo'],
  };
  return f;
})();
