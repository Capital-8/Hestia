import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import { corpoLivre, FINO } from './eletroFormas.ts';
import { PANO_REDE } from './salaRedePano.ts';
import { VARANDA_REDE } from './salaRedeVaranda.ts';

/*
 * Corpos da rede: pano e varandas (malha de controle com subdivisão), cabeceira costurada, cordas em leque, punho com olhal e a
 * fixação (armador de parede ou suporte de madeira). Um lado é desenhado e o outro é espelho derivado em x = L / 2.
 * Parâmetros calculados usados aqui: xG e zG (apoio do punho no gancho), xA (cabeceira do pano), zE (cota da cabeceira),
 * zB (ponto mais baixo), Hp (altura da malha), wR (largura da rede), cu e su (direção da corda).
 */

type Extra = Partial<Omit<Corpo, 'id' | 'nome' | 'forma' | 'quadro'>>;
const DOIS_LADOS: Extra = { espelho: { eixo: 'x', posicao: 'L / 2' } };
const ZERO: Ponto3 = ['0', '0', '0'];
/** Extrusão deitada ao longo de x. */
const DEITADO_X: Ponto3 = ['90', '0', '90'];

/** Cordas por punho. */
export const CORDAS = 20;
/** Cabeceira: `t` vai de −1 (frente) a 1 (fundo); é a mesma curva das pontas da malha do pano. */
const cabY = (t: string): string => `P / 2 + wR * 0.278 * (${t}) * (1 - 0.1 * (${t}) * (${t}))`;
const cabZ = (t: string): string => `zE + Hp * 0.19 * (${t}) * (${t})`;
/** Ponto a `d` mm do gancho, na direção da cabeceira, deslocado `y` para o lado. */
const naCorda = (d: string, y: string): Ponto3 => [`xG + (${d}) * cu`, `P / 2 + (${y})`, `zG - (${d}) * su`];

const pano = (): Corpo[] => {
  const caixa = { largura: 'L - 2 * xA', profundidade: 'wR', altura: 'Hp' };
  const origem: Ponto3 = ['xA', '(P - wR) / 2', 'zB'];
  return [
    corpoLivre('panoFranzido', 'Pano franzido da rede', { tipo: 'malhaEditavel', ...caixa, ...PANO_REDE, subdivisao: 1 }, origem, 'acabPano', undefined, { papel: 'estofado' } as Extra),
    corpoLivre('varanda', 'Varanda de renda', { tipo: 'malhaEditavel', ...caixa, ...VARANDA_REDE, subdivisao: 1 }, origem, 'acabVaranda', undefined, {
      papel: 'estofado', quando: 'varanda', espelho: { eixo: 'y', posicao: 'P / 2' },
    } as Extra),
  ];
};

const punho = (): Corpo[] => {
  const t = `((2 * i - ${CORDAS + 1}) / ${CORDAS})`;
  return [
    // Cabeceira: as duas tiras costuradas que prendem as cordas ao pano.
    corpoLivre('cabeceira', 'Cabeceira costurada', {
      tipo: 'varredura', perfil: { tipo: 'retangulo', largura: '11', altura: '34', raioCanto: '4' },
      caminho: { suave: true, segmentosPorCurva: '4', pontos: [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].map((k): Ponto3 => ['xA + 6', cabY(String(k)), cabZ(String(k))]) },
    }, ZERO, 'acabPunho', undefined, DOIS_LADOS),
    corpoLivre('corda', 'Corda do punho (mamucaba)', {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '5', segmentos: '8' },
      caminho: { pontos: [naCorda('185', `${t} * 11`), ['xA + 4', cabY(t), cabZ(t)]] },
    }, ZERO, 'acabPunho', undefined, { ...DOIS_LADOS, repetir: String(CORDAS) }),
    corpoLivre('feixe', 'Feixe do punho, enrolado', {
      tipo: 'varreduraMesclada', perfilA: { tipo: 'circulo', diametro: '24', segmentos: '16' }, perfilB: { tipo: 'circulo', diametro: '31', segmentos: '16' },
      caminho: { pontos: [naCorda('78', '0'), naCorda('200', '0')] },
    }, ZERO, 'acabPunho', undefined, DOIS_LADOS),
    corpoLivre('volta', 'Volta de amarração do feixe', {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '33', segmentos: '16' },
      caminho: { pontos: [naCorda('84 + 7 * i', '0'), naCorda('88.5 + 7 * i', '0')] },
    }, ZERO, 'acabPunho', undefined, { ...DOIS_LADOS, ...FINO, repetir: '11' }),
    corpoLivre('olhal', 'Olhal do punho', {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '13', segmentos: '10' },
      caminho: { suave: true, segmentosPorCurva: '4', pontos: [naCorda('92', '-5'), naCorda('55', '-17'), naCorda('18', '-17'), naCorda('0', '0'), naCorda('18', '17'), naCorda('55', '17'), naCorda('92', '5')] },
    }, ZERO, 'acabPunho', undefined, DOIS_LADOS),
  ];
};

/** Armador: gancho de vergalhão com placa de sobrepor; no suporte, a mesma peça vai parafusada no calço do montante. */
const armador = (): Corpo[] => [
  corpoLivre('placa', 'Placa do armador', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '32', altura: '50', raioCanto: '6' }, comprimento: '3.5', arredondarArestas: '1' }, ['xG - 27', 'P / 2', 'A - 25'], 'acabFerragem', DEITADO_X, DOIS_LADOS),
  corpoLivre('gancho', 'Gancho do armador', {
    tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '9', segmentos: '14' },
    caminho: { pontos: [['xG - 25', 'P / 2', 'A - 33'], ['xG + 11.5', 'P / 2', 'A - 33'], ['xG + 11.5', 'P / 2', 'A - 4']], raios: ['12'], segmentosPorCurva: '8' },
  }, ZERO, 'acabFerragem', undefined, DOIS_LADOS),
  corpoLivre('parafuso', 'Parafuso do armador', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '9', segmentos: '16' }, comprimento: '2.4', arredondarArestas: '1.1' },
    ['xG - 23.6', 'P / 2', 'A - 41 + 32 * (i - 1)'], 'acabFerragem', ['0', '90', '0'], { ...DOIS_LADOS, ...FINO, repetir: '2' }),
];

/**
 * Suporte de chão: pés atravessados, viga central apoiada neles e, em cada ponta, duas réguas inclinadas que abraçam a viga, a
 * mão-francesa e o calço do gancho, tudo com parafuso passante. `gM` é a inclinação do montante e `gB` a da mão-francesa.
 */
const suporte = (): Corpo[] => {
  const so = 'fixacao == "suporte"';
  const q: Extra = { ...DOIS_LADOS, quando: so };
  const emPe: Extra = { ...q, variarVeio: 'cruzado' };
  const ripa = (largura: string, altura: string, comprimento: string): Corpo['forma'] => ({ tipo: 'extrusao', perfil: { tipo: 'retangulo', largura, altura, chanfroCanto: '4' }, comprimento, chanfrarArestas: '3' });
  const passante = (id: string, x: string, z: string): Corpo =>
    corpoLivre(id, 'Parafuso passante com arruela', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '22', segmentos: '20' }, comprimento: '150', arredondarArestas: '3' }, [x, 'P / 2 + 75', z], 'acabFerragem', ['90', '0', '0'], { ...q, ...FINO });
  return [
    corpoLivre('pe', 'Pé atravessado', ripa('90', '70', 'P'), ['xP', 'P', '35'], 'acabSuporte', ['90', '0', '0'], q),
    corpoLivre('viga', 'Viga central', ripa('70', '90', 'L - 2 * xP + 200'), ['xP - 100', 'P / 2', '115'], 'acabSuporte', DEITADO_X, { quando: so }),
    corpoLivre('montanteF', 'Régua do montante (frente)', ripa('110', '35', 'cM'), ['xP', 'P / 2 - 52.5', '124'], 'acabSuporte', ['0', '-gM', '0'], emPe),
    corpoLivre('montanteT', 'Régua do montante (fundo)', ripa('110', '35', 'cM'), ['xP', 'P / 2 + 52.5', '124'], 'acabSuporte', ['0', '-gM', '0'], emPe),
    corpoLivre('maoFrancesa', 'Mão-francesa', ripa('70', '66', 'cB'), ['xP + 290', 'P / 2', '140'], 'acabSuporte', ['0', '-gB', '0'], emPe),
    corpoLivre('calco', 'Calço do gancho', ripa('84', '69', '150'), ['xG - 69', 'P / 2', 'A - 150'], 'acabSuporte', undefined, emPe),
    passante('passViga', 'xP', '115'),
    passante('passMao', 'xP - 430 * tan(gM)', '124 + 430'),
    passante('passCalco', 'xG - 70', 'A - 85'),
  ];
};

export const corposRede = (): Corpo[] => [...pano(), ...punho(), ...armador(), ...suporte()];
