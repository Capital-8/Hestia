import { FAMILIA_FORMATO, FAMILIA_VERSAO, type Familia, type Peca } from '../tipos.ts';
import { conectoresDe } from './conectores.ts';
import { booleano, comprimento, derivado, material } from './geralApoio.ts';
import { chapaDeFundo, emendaEm, emendas, FITA_DEITADA, FITA_EM_PE, ripas, sarrafosDeParede, secaoDaRipa } from './marcenariaPainelPecas.ts';

/*
 * Painel ripado com moldura opcional. Da parede para a frente: sarrafos de pinus (a partir de 55 mm de profundidade), chapa de
 * fundo de MDF 15 mm, ripas coladas e pinadas nela e moldura à frente das ripas. No padrão de 60 mm: 20 + 15 + 25 (moldura de
 * MDF 25 mm e ripa de MDF 18 mm, recuada 7 mm). Mais fundo que isso, a moldura e as ripas saem maciças.
 * A sobra da largura fica igual nas duas pontas. Prática de marcenaria (estimativa), a validar com o marceneiro.
 */

/** Travessa ou montante da moldura: tira de MDF 25 mm quando o relevo é de 25 mm e cabe na chapa; senão, barra maciça. */
function moldura(id: string, nome: string, deitada: boolean, x: string, z: string, larg: string, alt: string): Peca[] {
  const chapa = `relevo == 25 && ${deitada ? larg : alt} <= 2730`;
  const base: Peca = {
    id, nome, papel: deitada ? 'travessa' : 'painel', eixo: 'y', origem: [x, '0', z], tamanho: [larg, alt], espessura: 'relevo', material: 'material', veio: deitada ? 'a' : 'b',
    quando: `moldura && (${chapa})`,
  };
  return [{ ...base, chapa: 'mdf25', fita: deitada ? FITA_DEITADA : FITA_EM_PE }, { ...base, id: `${id}Mac`, nome: `${nome} (maciça)`, quando: `moldura && !(${chapa})` }];
}

export const FAMILIA_PAINEL_RIPADO: Familia = {
  formato: FAMILIA_FORMATO,
  versao: FAMILIA_VERSAO,
  id: 'fam_painel_ripado',
  nome: 'Painel ripado',
  categoria: 'marcenaria',
  descricao: 'Painel de ripas verticais coladas em chapa de fundo e preso na parede por sarrafos, com moldura frontal opcional e vão ajustável entre as ripas.',
  unidade: 'mm',
  hospedagem: 'parede',
  origem: 'canto',
  parametros: [
    comprimento('L', 'Largura', 1200, 250, 3600),
    comprimento('A', 'Altura', 2400, 300, 3000),
    comprimento('P', 'Profundidade', 60, 40, 150),
    comprimento('larguraRipa', 'Largura da ripa', 60, 20, 200, 5),
    comprimento('vaoRipa', 'Vão entre ripas', 20, 0, 100, 5),
    comprimento('larguraMoldura', 'Largura da moldura', 50, 20, 100, 5),
    booleano('moldura', 'Moldura', true),
    material('material', 'Material', 'comp_carvalho'),
    derivado('espFundo', 'Espessura do fundo', '15'),
    derivado('espSarrafo', 'Espessura do sarrafo de parede', 'P >= 55 ? min(25, P - 40) : 0'),
    derivado('relevo', 'Relevo à frente do fundo', 'P - espFundo - espSarrafo'),
    derivado('altRipa', 'Altura da ripa', 'A - (moldura ? 2 * larguraMoldura : 0)'),
    derivado('larguraUtil', 'Largura útil entre molduras', 'L - (moldura ? 2 * larguraMoldura : 0)'),
    derivado('largRipa', 'Largura usada na ripa', 'min(larguraRipa, larguraUtil)'),
    derivado('passo', 'Passo das ripas', 'largRipa + vaoRipa'),
    // Com moldura as pontas também levam vão; sem ela, a ripa pode encostar na borda.
    derivado('nRipas', 'Número de ripas', 'max(1, floor((larguraUtil + (moldura ? -vaoRipa : vaoRipa)) / passo))'),
    derivado('xRipas', 'Início das ripas', '(L - nRipas * passo + vaoRipa) / 2'),
    derivado('profRipa', 'Espessura da ripa', 'moldura ? (relevo <= 30 ? 18 : relevo - 10) : relevo'),
    derivado('secao', 'Chapa da ripa (0 = maciça)', secaoDaRipa('largRipa', 'profRipa', 'altRipa')),
    ...emendas('L', 'A'),
    derivado('xEmenda', 'Emenda do fundo, sob uma ripa', emendaEm('xRipas + floor(nRipas / 2) * passo + largRipa / 2', 'L')),
  ],
  planos: [],
  pecas: [
    ...ripas({
      id: 'ripa', nome: 'Ripa', sentido: 'vertical', total: 'nRipas', lotes: 3, inicio: 'xRipas', passo: 'passo', largura: 'largRipa', y: 'relevo - profRipa', prof: 'profRipa',
      de: 'moldura ? larguraMoldura : 0', comp: 'altRipa', material: 'material', secoes: [18, 25, 'cutelo', 'macica'], codigo: 'secao',
    }),
    ...moldura('molduraInf', 'Moldura inferior', true, '0', '0', 'L', 'larguraMoldura'),
    ...moldura('molduraSup', 'Moldura superior', true, '0', 'A - larguraMoldura', 'L', 'larguraMoldura'),
    ...moldura('molduraEsq', 'Moldura esquerda', false, '0', 'larguraMoldura', 'larguraMoldura', 'A - 2 * larguraMoldura'),
    ...moldura('molduraDir', 'Moldura direita', false, 'L - larguraMoldura', 'larguraMoldura', 'larguraMoldura', 'A - 2 * larguraMoldura'),
    ...chapaDeFundo({ id: 'fundo', nome: 'Fundo do painel', papel: 'fundo', y: 'relevo', z: '0', larg: 'L', alt: 'A', esp: 'espFundo', chapa: 'mdf15', material: 'material', xEmenda: 'xEmenda', zEmenda: 'A / 2' }),
    ...sarrafosDeParede({ id: 'sarrafo', nome: 'Sarrafo de fixação na parede', y: 'P - espSarrafo', esp: 'espSarrafo', z: '0', alt: 'A', quando: 'espSarrafo > 0' }),
  ],
  aninhados: [],
  ferragens: [],
  conectores: conectoresDe('painel'),
  tipos: [
    { id: 'ripado1200', nome: 'Painel 1200', valores: { L: 1200 } },
    { id: 'ripado1800', nome: 'Painel 1800', valores: { L: 1800 } },
    { id: 'ripado2400', nome: 'Painel 2400', valores: { L: 2400 } },
  ],
  tipoPadrao: 'ripado1200',
};
