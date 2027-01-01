import type { Peca } from '../tipos.ts';
import { deitada, emPe, FERRAGENS, FRENTE_Z, METAL, par, TOPO } from './marcenariaKit.ts';

/*
 * Peças que só os módulos de closet usam, montadas sobre o kit de marcenaria: reforço frontal de prateleira larga, travessa de
 * fixação na parede, apoio de trás do rodapé, suporte central do tubo e prateleira inclinada de calçado com batente.
 * Só dados (fórmulas em mm); quem calcula é o motor.
 */

type N = string | number;
type Extra = Partial<Peca>;

const s = (v: N): string => String(v);
/** Em chapa de pé, `s` é a borda de baixo (na deitada, é a da frente). */
const FITA_DE_BAIXO = FRENTE_Z;

/** Luz (mm) a partir da qual a prateleira de roupa em 18 mm ganha reforço frontal (regra da casa; a referência conservadora é apoio a cada 500). */
export const LUZ_REFORCO = 800;
/** Luz (mm) máxima do tubo de cabideiro sem suporte no meio (tubo 30 × 15 mm: 1200 mm com 30 kg, Salice). */
export const LUZ_TUBO = 1200;
/** Altura (mm) do sarrafo de reforço, dentro dos 40 a 50 mm usuais. */
export const ALT_REFORCO = 45;
/** Recuo (mm) do rodapé em relação à frente. */
export const RECUO_RODAPE = 40;
/** Folga (mm) entre o eixo do tubo e a prateleira de cima, para tirar o cabide. */
export const FOLGA_TUBO = 60;
/** Eixo do tubo: cerca de 2 cm atrás do meio da profundidade (guia do marceneiro Arauco). */
export const Y_TUBO = 'P / 2 + 20';

/** Sarrafo em pé sob a borda da frente de uma prateleira larga; `z` é a face de baixo da prateleira. Fita na borda de baixo, que fica à vista. */
export function reforcoFrontal(id: string, nome: string, x: N, y: N, z: N, larg: N, extra: Extra = {}): Peca {
  return emPe(id, nome, 'travessa', x, y, `${par(z)} - ${ALT_REFORCO}`, larg, ALT_REFORCO, { fita: FITA_DE_BAIXO, ...extra });
}

/** Travessa de 70 mm encostada no fundo, sob o topo: por ela o móvel é parafusado na parede (o fundo de 6 mm não segura parafuso). */
export function travessaDeParede(id: string, nome: string, x: N, larg: N, extra: Extra = {}): Peca {
  return emPe(id, nome, 'travessa', x, 'P - 6 - esp', 'A - esp - 70', larg, 70, { fita: FITA_DE_BAIXO, ...extra });
}

/** Sarrafo de trás da base, na altura do rodapé: apoia a base larga junto da parede. */
export function apoioDeTras(id: string, nome: string, x: N, larg: N, extra: Extra = {}): Peca {
  return emPe(id, nome, 'travessa', x, 'P - 6 - esp', '0', larg, 'rodape', extra);
}

/** Suporte do meio do tubo: chapinha pendurada na prateleira de cima (`zPrat` = face de baixo dela) até encostar no tubo. */
export function suporteCentral(id: string, nome: string, xMeio: N, zEixo: N, zPrat: N, extra: Extra = {}): Peca {
  return {
    id, nome, papel: 'generica', eixo: 'x', origem: [`${par(xMeio)} - 2.5`, `${Y_TUBO} - 13`, `${par(zEixo)} + 15`], tamanho: ['26', `${par(zPrat)} - ${par(zEixo)} - 15`], espessura: '5',
    material: METAL, veio: 'livre', grupo: FERRAGENS, ...extra,
  };
}

export interface PrateleiraDeCalcado {
  id: string;
  nome: string;
  x: N;
  larg: N;
  /** Canto de baixo do batente, na frente (y, z). */
  y: N;
  z: N;
  /** Profundidade da chapa inclinada, sem o batente. */
  prof: N;
  /** Altura do batente e inclinação em graus (frente mais baixa). */
  batente: N;
  graus: N;
}

/** Avanço em Y do canto do batente ao começo da chapa inclinada: a espessura do batente mais 0,1 mm de cola. */
export const AVANCO_CALCADO = 'esp + 0.1';

/**
 * Prateleira de calçado inclinada, com o batente colado na borda da frente: ele passa da face de cima da chapa, segura o salto ou o
 * bico e, em pé, serve de reforço. As duas chapas giram juntas em torno da largura, em ângulo reto entre si: a prateleira com o fundo mais alto
 * (ângulo positivo) e o batente tombado para a frente (ângulo negativo).
 */
export function prateleiraDeCalcado(p: PrateleiraDeCalcado, extra: Extra = {}): Peca[] {
  return [
    deitada(p.id, p.nome, 'prateleira', p.x, `${par(p.y)} + ${AVANCO_CALCADO}`, `${par(p.z)} + (${AVANCO_CALCADO}) * tan(${s(p.graus)})`, p.larg, p.prof, { fita: {}, inclinacao: s(p.graus), ...extra }),
    emPe(`${p.id}Bat`, `${p.nome}: batente`, 'travessa', p.x, p.y, p.z, p.larg, p.batente, {
      fita: { ...FITA_DE_BAIXO, ...TOPO }, inclinacao: `-(${s(p.graus)})`, ...extra,
    }),
  ];
}
