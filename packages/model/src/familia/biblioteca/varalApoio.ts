import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import { corpoLivre, CROMO, FINO, MEDIO } from './eletroFormas.ts';

/* Atalhos dos três varais: tubo reto ao longo de um eixo e as cores de estrutura à venda. Tudo em fórmulas (mm), sem cálculo. */

type Ex = string;

export const VARAL_CORES: ReadonlyArray<readonly [string, string]> = [['comp_branco', 'Branco'], ['comp_aluminio', 'Alumínio'], ['comp_preto_fosco', 'Preto']];

const GIRO: Record<'x' | 'y' | 'z', Ponto3 | undefined> = { x: ['0', '90', '0'], y: ['-90', '0', '0'], z: undefined };

/** Tubo ou vareta reta que começa em (`x`, `y`, `z`) e cresce no sentido positivo do eixo. */
export function tuboReto(id: string, nome: string, eixo: 'x' | 'y' | 'z', x: Ex, y: Ex, z: Ex, comprimento: Ex, diametro: Ex, material: string, extra: Partial<Corpo> = {}, segmentos = '12'): Corpo {
  return corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos }, comprimento }, [x, y, z], material, GIRO[eixo], extra);
}

/** Corda de polipropileno por uma linha de pontos, dobrando quase viva nas roldanas. */
export function cordaPor(id: string, nome: string, pontos: Ponto3[], extra: Partial<Corpo> = {}): Corpo {
  return corpoLivre(id, nome, { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '4', segmentos: '8' }, caminho: { pontos } }, ['0', '0', '0'], 'comp_pvc_branco_fosco', undefined, extra);
}

/**
 * Roldana de plástico (moitão) pendurada num gancho aberto: gancho de `zGancho` para baixo, corpo em gota e roda em `zRoda`.
 * `esp` é a espessura do corpo, ao longo de x; `giro` vira a argola do gancho.
 */
export function roldana(id: string, nome: string, x: Ex, y: Ex, zGancho: Ex, zRoda: Ex, esp: number, giro: Ex, extra: Partial<Corpo>): Corpo[] {
  const argola: Ponto3[] = [['0', '0', '0'], ['0', '0', '-5'], ['7', '0', '-9'], ['7', '0', '-17'], ['0', '0', '-21'], ['-6', '0', '-17']];
  return [
    corpoLivre(`${id}Gancho`, `${nome}: gancho`, { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '3', segmentos: '8' }, caminho: { pontos: argola, raios: ['2', '4', '4', '4'], segmentosPorCurva: '2' } }, [x, y, zGancho], CROMO, ['0', '0', giro], { ...MEDIO, ...extra }),
    corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [['-12', '-11'], ['12', '-11'], ['12', '3'], ['5', '17'], ['-5', '17'], ['-12', '3']], raioCanto: '3' }, comprimento: String(esp), chanfrarArestas: '1.2' }, [`${x} - ${esp / 2}`, y, zRoda], 'comp_pvc_branco_fosco', ['90', '0', '90'], extra),
    corpoLivre(`${id}Eixo`, `${nome}: eixo`, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '6', segmentos: '12' }, comprimento: String(esp + 2) }, [`${x} - ${esp / 2 + 1}`, y, zRoda], CROMO, ['0', '90', '0'], { ...FINO, ...extra }),
  ];
}
