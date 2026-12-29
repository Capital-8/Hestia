import type { Familia } from '../tipos.ts';
import { comprimento, nova } from './novosApoio.ts';
import { corpo, ligEletrocalha, MAT_ACO_GALV, simboloCaixa } from './eletricaReais031Apoio.ts';

/*
 * Caixa de ligação de eletrocalha (ficha 031): peça de passagem/derivação com duas portas retangulares de eletrocalha.
 * Serve de ponto de chegada para calhas e leitos (porta de equipamento no cenário S9): o traçado encontra a caixa e a ele
 * liga a calha. Dimensões típicas de mercado (conferir), editáveis nos parâmetros.
 */

const MAT = MAT_ACO_GALV;

/** Caixa de ligação com duas portas retangulares de eletrocalha (P × A), padrão 100×50 mm. */
export const FAMILIA_ELETROCALHA_CAIXA_LIGACAO: Familia = (() => {
  const base = nova({
    id: 'fam_eletrocalha_caixa_ligacao',
    nome: 'Caixa de ligação de eletrocalha',
    categoria: 'dispositivo_eletrico',
    disciplina: 'eletrico',
    descricao: 'Caixa de ligação para eletrocalha e leito de cabos, padrão 100×50 mm (largura P × altura A), comprimento L livre: duas portas retangulares de eletrocalha nas pontas A e B. Valor típico de mercado (conferir).',
    parametros: [
      comprimento('L', 'Comprimento', 150, 50, 1200, 1),
      comprimento('A', 'Altura', 50, 20, 500, 1),
      comprimento('P', 'Largura', 100, 20, 800, 1),
      comprimento('e', 'Espessura da chapa', 2, 0.5, 10, 0.1),
    ],
    pecas: [],
    conectores: [],
    tipos: [
      { id: 'c50x50', nome: 'Caixa 50 × 50', valores: { L: 150, A: 50, P: 50, e: 2 } },
      { id: 'c100x50', nome: 'Caixa 100 × 50', valores: { L: 150, A: 50, P: 100, e: 2 } },
      { id: 'c150x50', nome: 'Caixa 150 × 50', valores: { L: 150, A: 50, P: 150, e: 2 } },
      { id: 'c200x100', nome: 'Caixa 200 × 100', valores: { L: 150, A: 100, P: 200, e: 2 } },
    ],
    tipoPadrao: 'c100x50',
  });
  return {
    ...base,
    corpos: [
      corpo('caixa', 'Caixa de ligação', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'A', altura: 'P', espessura: 'e' }, comprimento: 'L' }, ['0', '0', 'A / 2'], MAT, ['0', '90', '0']),
    ],
    ligacoes: [
      ligEletrocalha('a', 'Conexão A', ['0', '0', 'A / 2'], ['-1', '0', '0']),
      ligEletrocalha('b', 'Conexão B', ['L', '0', 'A / 2'], ['1', '0', '0']),
    ],
    ifc: { classe: 'IFCJUNCTIONBOX', tipoPredefinido: 'POWER' },
    simbolos: [simboloCaixa('0', '-P / 2', 'L', 'P / 2')],
  };
})();

/** Peças de ligação de eletrocalha (ficha 031). */
export const CALHA_LIGACAO_031: Familia[] = [FAMILIA_ELETROCALHA_CAIXA_LIGACAO];
