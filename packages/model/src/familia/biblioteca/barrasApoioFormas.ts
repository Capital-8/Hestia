import type { Parametro } from '../tipos.ts';
import type { Caminho, Corpo, FormaCorpo, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Verificacao } from '../tiposRepresentacao.ts';
import { corpo } from './mepCorposComum.ts';
import { comprimento, enumerado } from './novosApoio.ts';

/*
 * Partes comuns das barras de apoio: tubo de inox dobrado, flange soldado com três parafusos sextavados e canopla que encaixa
 * por cima e esconde os parafusos. Só dados e fórmulas em mm. A FRENTE fica em y = 0 e a PAREDE em y = P.
 *
 * De ficha: tubo de 31,75 mm (1 1/4") e 38,1 mm (1 1/2") em inox 304 com parafuso sextavado e bucha (Levevida); parede de 1,5 mm,
 * canopla de 79 a 90 mm e saliência de 95 a 100 mm (Deca Conforto 2310); três parafusos por ponta (MetalCromo). Estimativas:
 * espessura do flange e da canopla, tamanho da cabeça do parafuso e raio de curva do tubo (1,5 vez o diâmetro, pela foto).
 */

/** Parâmetro do acabamento: o valor é o id do material, lido direto pelos corpos. */
export const ACAB = 'acab';
const PARAFUSO = 'comp_inox_escovado';
export const PARA_FRENTE: Ponto3 = ['90', '0', '0'];
export const ZERO: Ponto3 = ['0', '0', '0'];

/** Onde a ponta do tubo entra no flange (distância à parede). */
export const ENTRA = '3.5';
/** Altura da canopla, da parede para a frente. */
const ALTURA_CANOPLA = '14.5';
/** Raio de curva do tubo na ponta que vai à parede; `saliencia` é a distância da parede à face de fora do tubo. */
export const raioNaParede = (saliencia: string): string => `min(1.5 * D, ${saliencia} - D / 2 - ${ALTURA_CANOPLA})`;

type Extra = Partial<Omit<Corpo, 'id' | 'nome' | 'forma' | 'quadro'>>;

export function peca(id: string, nome: string, forma: FormaCorpo, origem: Ponto3, rotacao?: Ponto3, extra: Extra = {}): Corpo {
  return { ...corpo(id, nome, 'conexao', forma, origem, ACAB, rotacao), ...extra };
}

/** Tubo dobrado que segue os pontos, com `raios` nos vértices interiores. */
export function tubo(id: string, nome: string, pontos: Ponto3[], raios: string[], extra: Extra = {}, origem: Ponto3 = ZERO, rotacao?: Ponto3, diametro = 'D'): Corpo {
  const caminho: Caminho = { pontos, ...(raios.length > 0 ? { raios } : {}), segmentosPorCurva: '16' };
  return { ...corpo(id, nome, 'tubo', { tipo: 'varredura', perfil: { tipo: 'circulo', diametro, segmentos: '32' }, caminho }, origem, ACAB, rotacao), ...extra };
}

/** Porca ou cabeça sextavada de raio `r` (centro à quina). */
export const sextavado = (r: number): Ponto2[] => [[r, 0], [r / 2, r * 0.866], [-r / 2, r * 0.866], [-r, 0], [-r / 2, -r * 0.866], [r / 2, -r * 0.866]]
  .map(([u, v]): Ponto2 => [String(Math.round((u ?? 0) * 1000) / 1000), String(Math.round((v ?? 0) * 1000) / 1000)]);

/** Fixação redonda na parede em (`x`, `z`): flange soldado, três parafusos e a canopla (ou o cordão de solda à vista). `dC` é o diâmetro. */
export function fixacaoRedonda(id: string, onde: string, x: string, z: string, dC: string, parede: string, quando?: string): Corpo[] {
  const r = `(${dC}) / 2`;
  const e = quando === undefined ? '' : `(${quando}) && `;
  const o: Ponto3 = [x, parede, z];
  const capa = `${e}fixacao == "canopla"`;
  const vista = `${e}fixacao == "aparente"`;
  const raioFuro = `((${dC}) + D) / 4`;
  const giro = '(i * 120 - 30)';
  const seQuando: Extra = quando === undefined ? {} : { quando };
  return [
    peca(`${id}Flange`, `Flange ${onde}`, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: `fixacao == "aparente" ? (${dC}) : (${dC}) - 6`, segmentos: '48' }, comprimento: '4', arredondarArestas: '0.8' }, o, PARA_FRENTE, seQuando),
    peca(`${id}Parafusos`, `Parafuso sextavado do flange ${onde}`, { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: sextavado(5.5) }, comprimento: '4', chanfrarArestas: '0.6' },
      [`${x} + ${raioFuro} * cos${giro}`, `(${parede}) - 3.9`, `${z} + ${raioFuro} * sin${giro}`], PARA_FRENTE, { ...seQuando, material: PARAFUSO, repetir: '3' }),
    peca(`${id}Canopla`, `Canopla ${onde}`, {
      tipo: 'revolucao', angulo: '360', segmentos: '56',
      perfil: { tipo: 'poligono', pontos: [
        [`${r} - 1.6`, '0.2'], [r, '0.2'], [r, '8.2'], [`${r} - 0.6`, '10'], [`${r} - 2.4`, '11.4'], [`(${dC} + D) / 4`, '13.4'], ['D / 2 + 0.3', ALTURA_CANOPLA], ['D / 2 + 0.3', '13'],
        [`(${dC} + D) / 4`, '12'], [`${r} - 3.4`, '10'], [`${r} - 1.6`, '8.4'],
      ] },
    }, o, PARA_FRENTE, { quando: capa }),
    peca(`${id}Solda`, `Cordão de solda ${onde}`, { tipo: 'revolucao', angulo: '360', segmentos: '40', perfil: { tipo: 'poligono', pontos: [['D / 2 - 1', '3.9'], ['D / 2 + 4', '3.9'], ['D / 2 + 1.4', '5.4'], ['D / 2', '8'], ['D / 2 - 1', '8']] } },
      o, PARA_FRENTE, { quando: vista }),
  ];
}

// ───────────────────────── parâmetros e conferências comuns ─────────────────────────

export const diametroDoTubo = (): Parametro => ({ ...comprimento('D', 'Diâmetro do tubo', 31.75, 25, 45, 0.05), grupo: 'Construção' });
export const acabamento = (): Parametro => enumerado(ACAB, 'Acabamento', 'comp_cromado', [['comp_cromado', 'Inox polido'], ['comp_inox_escovado', 'Inox escovado'], ['comp_branco', 'Pintado de branco'], ['comp_aco_preto_fosco', 'Preto fosco']]);
export const tipoDeFixacao = (): Parametro => enumerado('fixacao', 'Fixação na parede', 'canopla', [['canopla', 'Canopla esconde os parafusos'], ['aparente', 'Flange com parafusos à vista']]);

export const aviso = (id: string, condicao: string, mensagem: string): Verificacao => ({ id, severidade: 'aviso', condicao, mensagem });
/** Folga das conferências de altura (mm): a norma não dá tolerância, 5 mm é escolha do Hestia. */
export const FOLGA = 5;
export const foraDe = (valor: string, alvo: number): string => `abs(${valor} - ${alvo}) > ${FOLGA}`;

export const conferirDiametro = (): Verificacao => aviso('diametro', 'D < 30 || D > 45', 'Tubo de {D} mm fora da faixa de 30 a 45 mm da NBR 9050:2020 (item 7.6.3).');
/** Vão livre e face de fora de barra rente à parede; `saliencia` é o id do parâmetro com a distância da parede à face de fora. */
export const conferirAfastamento = (saliencia: string): Verificacao[] => [
  aviso('vaoLivre', `${saliencia} - D < 40`, 'Vão livre de {vao} mm entre a barra e a parede: a NBR 9050:2020 pede no mínimo 40 mm (item 7.6).'),
  aviso('faceExterna', `${saliencia} > 110`, 'A face de fora da barra está a {' + saliencia + '} mm da parede: o máximo da NBR 9050:2020 é 110 mm (item 7.7.2.2.2 e Anexo C).'),
];
