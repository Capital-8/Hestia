import { FAMILIAS_QUADRO, type Component, type Project } from '@hestia/model';
import { tipoSemConexoes } from '../componentes/curvaturaFlexivel.ts';

/*
 * Classe elétrica de uma peça (extraída de `quantitativosEletricos.ts`, ficha F10), compartilhada pelo quantitativo e pelo quadro de
 * cargas. `classeDoPonto` é a classe de um PONTO de circuito: além da categoria da família, vale o nome da família, porque famílias
 * de outra categoria (ex.: `fam_luminaria_teto`, categoria 'equipamento') não seriam reconhecidas e caíam em 'outros'.
 */

export type ClasseEletrica = 'eletroduto' | 'corrugado' | 'curva' | 'luva' | 'caixa' | 'quadro' | 'tomada' | 'interruptor' | 'luminaria' | 'outros';

/** Classe elétrica da peça pela categoria da família e pelo id (regra estável, sem lista de nomes de catálogo). */
export function classeEletrica(p: Project, c: Component): ClasseEletrica | null {
  if (FAMILIAS_QUADRO.includes(c.familyId)) return 'quadro';
  const familia = p.componentFamilies?.[c.familyId];
  const categoria = familia?.categoria;
  if (familia !== undefined && categoria !== 'eletroduto' && categoria !== 'dispositivo_eletrico' && categoria !== 'luminaria') return null;
  const id = c.familyId;
  if (categoria === 'eletroduto') {
    if (tipoSemConexoes(id) !== undefined) return 'corrugado';
    if (/curva/.test(id)) return 'curva';
    if (/luva/.test(id)) return 'luva';
    if (/eletroduto|tubo/.test(id) && !/calha/.test(id)) return 'eletroduto';
    return 'outros';
  }
  if (categoria === 'dispositivo_eletrico' || categoria === 'luminaria') {
    if (/caixa_(4x2|4x4|octogonal|passagem)/.test(id)) return 'caixa';
    if (/tomada/.test(id)) return 'tomada';
    if (/interruptor/.test(id)) return 'interruptor';
    if (categoria === 'luminaria' || /lumin/.test(id)) return 'luminaria';
    return 'outros';
  }
  // Família ausente da biblioteca do projeto ou sem classe conhecida: entra como outros.
  return 'outros';
}

/** Classe de um ponto de circuito: a da categoria da família, com o nome da família como reserva (tomada, interruptor, luminária). */
export function classeDoPonto(p: Project, c: Component): ClasseEletrica | null {
  const k = classeEletrica(p, c);
  if (k === 'tomada' || k === 'interruptor' || k === 'luminaria') return k;
  if (/tomada/.test(c.familyId)) return 'tomada';
  if (/interruptor/.test(c.familyId)) return 'interruptor';
  if (/lumin/.test(c.familyId)) return 'luminaria';
  return k;
}
