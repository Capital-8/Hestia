import type { Corpo, FormaCorpo, Ponto3 } from '../tiposCorpo.ts';

/*
 * Apoio comum dos corpos paramétricos realistas do preventivo de incêndio (ficha elet-preventivo-visual): materiais da
 * biblioteca única e construtores de chapa, disco, anel, cilindro e varredura em mm.
 */

const MEDIO_FINO: ('medio' | 'fino')[] = ['medio', 'fino'];
export const VM = 'mat_vermelho_incendio';
export const PR = 'mat_preto';
export const LA = 'mat_latao';
export const CR = 'mat_cromado';
export const EL = 'mat_eletro';
export const AL = 'mat_aluminio';
export const CZ = 'mat_cinza_quadro';
export const VI = 'mat_vidro';
export const BR = 'mat_placa_branco';
export const PRETO_PLACA = 'mat_placa_preto';
export const VERDE = 'mat_placa_verde';
export const AMARELO = 'mat_placa_amarelo';
export const VERMELHO_PLACA = 'mat_placa_vermelho';
export const AMPOLA = 'mat_vidro_ampola_vermelho';
export const FACE: Ponto3 = ['-90', '0', '0'];

export function corpo(id: string, nome: string, papel: Corpo['papel'], forma: FormaCorpo, origem: Ponto3, material: string, rotacao?: Ponto3, vazio = false): Corpo {
  return {
    id,
    nome,
    papel,
    forma,
    quadro: { origem, ...(rotacao ? { rotacao } : {}) },
    material,
    ...(vazio ? { vazio: true } : {}),
    detalhe3d: MEDIO_FINO,
  };
}

/** Chapa retangular de frente para a parede (face em y, corpo para +Y). */
export function chapa(id: string, nome: string, papel: Corpo['papel'], x: string, y: string, z: string, largura: string, altura: string, comp: string, material: string, raio = '2'): Corpo {
  return corpo(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura, altura, raioCanto: raio }, comprimento: comp }, [x, y, z], material, FACE);
}

/** Disco de frente para a parede (face em y, corpo para +Y). */
export function disco(id: string, nome: string, papel: Corpo['papel'], x: string, y: string, z: string, diametro: string, comp: string, material: string, segmentos = '16'): Corpo {
  return corpo(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos: String(segmentos) }, comprimento: comp }, [x, y, z], material, FACE);
}

/** Anel de frente para a parede. */
export function anel(id: string, nome: string, papel: Corpo['papel'], x: string, y: string, z: string, externo: string, interno: string, comp: string, material: string, segmentos = '24'): Corpo {
  return corpo(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: externo, diametroInterno: interno, segmentos: String(segmentos) }, comprimento: comp }, [x, y, z], material, FACE);
}

/** Cilindro em pé (eixo Z), base em z e centro em (x, y). */
export function cilindro(id: string, nome: string, papel: Corpo['papel'], x: string, y: string, z: string, diametro: string, altura: string, material: string, segmentos: string | number = '16'): Corpo {
  return corpo(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos: String(segmentos) }, comprimento: altura }, [x, y, z], material);
}

/** Anel em pé (eixo Z), base em z e centro em (x, y). */
export function anelZ(id: string, nome: string, papel: Corpo['papel'], x: string, y: string, z: string, externo: string, interno: string, altura: string, material: string, segmentos: string | number = '20'): Corpo {
  return corpo(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: externo, diametroInterno: interno, segmentos: String(segmentos) }, comprimento: altura }, [x, y, z], material);
}

/** Cilindro de eixo X (rosca/entrada lateral), crescendo para +X ou -X. */
export function cilindroX(id: string, nome: string, papel: Corpo['papel'], x: string, y: string, z: string, diametro: string, comprimento: string, material: string, lado: 1 | -1 = 1, segmentos: string | number = '12'): Corpo {
  return corpo(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos: String(segmentos) }, comprimento }, [x, y, z], material, ['0', lado > 0 ? '90' : '-90', '0']);
}

/** Cilindro de eixo Y (rosca/entrada de parede), crescendo para +Y ou -Y. */
export function cilindroY(id: string, nome: string, papel: Corpo['papel'], x: string, y: string, z: string, diametro: string, comprimento: string, material: string, lado: 1 | -1 = 1, segmentos: string | number = '12'): Corpo {
  return corpo(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos: String(segmentos) }, comprimento }, [x, y, z], material, [lado > 0 ? '-90' : '90', '0', '0']);
}
