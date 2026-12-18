import type { Familia } from '../tipos.ts';
import { simboloCircularComMascara, simboloComMascara } from './mepCorposLoucas.ts';
import { bloco, comprimento, nova } from './novosApoio.ts';

/*
 * Marcadores do plano de emergência: "você está aqui" (painel de parede com o mapa da rota) e ponto de encontro (poste com
 * placa, no lado de fora). São peças que o usuário coloca como qualquer componente (mover, copiar, girar, espelhar e as
 * demais ferramentas valem sem código próprio). O plano de emergência da prancha os encontra pela família. Sem ligações.
 * Medidas em mm; valores típicos de mercado (conferir).
 */

export const FAMILIA_INC_VOCE_AQUI = 'fam_inc_voce_aqui';
export const FAMILIA_INC_PONTO_ENCONTRO = 'fam_inc_ponto_encontro';

const PLACA_VERDE = 'mat_placa_verde';
const PLACA_VERMELHO = 'mat_placa_vermelho';
const PLACA_BRANCO = 'mat_placa_branco';
const METAL = 'mat_metal';

/** Painel de parede com o mapa "você está aqui": moldura branca, ponto vermelho e o texto no símbolo de planta. */
export const INC_VOCE_AQUI: Familia = {
  ...nova({
    id: FAMILIA_INC_VOCE_AQUI,
    nome: 'Você está aqui (plano de emergência)',
    categoria: 'equipamento',
    disciplina: 'hidrossanitario',
    descricao: 'Painel de parede do plano de emergência, na altura de leitura hInst (piso → base). O plano de emergência da prancha marca "você está aqui" na posição desta peça. Sem ligação de rede. CONFERIR dimensões e altura.',
    hospedagem: 'parede',
    etiqueta: 'equipamento',
    parametros: [
      comprimento('L', 'Largura', 600, 200, 2000, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Altura', 450, 150, 1500, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Espessura', 20, 5, 60, 1),
      comprimento('hInst', 'Altura da base (piso → base)', 1300, 0, 2500, 10), // CONFERIR: valor típico de mercado (conferir)
    ],
    pecas: [
      bloco('moldura', 'Moldura', '0', '0', 'hInst', 'L', 'P', 'A', METAL),
      bloco('mapa', 'Mapa', '20', '-2', 'hInst + 20', 'L - 40', '2', 'A - 40', PLACA_BRANCO),
      bloco('ponto', 'Ponto você está aqui', 'L / 2 - 25', '-4', 'hInst + A / 2 - 25', '50', '2', '50', PLACA_VERMELHO),
    ],
    tipos: [{ id: 'padrao', nome: 'Painel 600 × 450', valores: { L: 600, A: 450 } }],
    tipoPadrao: 'padrao',
  }),
  ligacoes: [],
  ifc: { classe: 'IFCBUILDINGELEMENTPROXY' },
  simbolos: [
    simboloCircularComMascara('L / 2', 'P / 2', 'min(L, 300) / 2', 'min(L, 300) / 2', [{ tipo: 'texto', posicao: ['L / 2', 'P / 2'], texto: '"VA"', altura: 'min(L, 300) * 0.4' }]),
  ],
};

/** Ponto de encontro: poste de 2,4 m com placa verde quadrada; símbolo de planta triangular com "PE". */
export const INC_PONTO_ENCONTRO: Familia = {
  ...nova({
    id: FAMILIA_INC_PONTO_ENCONTRO,
    nome: 'Ponto de encontro (plano de emergência)',
    categoria: 'equipamento',
    disciplina: 'hidrossanitario',
    descricao: 'Poste com placa verde do ponto de encontro, no lado de fora da edificação. O plano de emergência da prancha o desenha com o símbolo de ponto de encontro. Sem ligação de rede. CONFERIR dimensões.',
    hospedagem: 'nivel',
    etiqueta: 'equipamento',
    parametros: [
      comprimento('L', 'Largura da placa', 600, 200, 2000, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('A', 'Altura da placa', 600, 200, 2000, 10), // CONFERIR: valor típico de mercado (conferir)
      comprimento('H', 'Altura total', 2400, 1500, 4000, 50), // CONFERIR: valor típico de mercado (conferir)
      comprimento('P', 'Espessura da placa', 20, 5, 60, 1),
    ],
    pecas: [
      bloco('poste', 'Poste', 'L / 2 - 30', 'L / 2 - 30', '0', '60', '60', 'H', METAL),
      bloco('placa', 'Placa', '0', 'L / 2 - P / 2', 'H - A', 'L', 'P', 'A', PLACA_VERDE),
    ],
    tipos: [{ id: 'padrao', nome: 'Placa 600 × 600', valores: { L: 600, A: 600 } }],
    tipoPadrao: 'padrao',
  }),
  ligacoes: [],
  ifc: { classe: 'IFCBUILDINGELEMENTPROXY' },
  simbolos: [
    simboloComMascara(
      [['0', '0'], ['L', '0'], ['L / 2', 'L * 0.87']],
      [{ tipo: 'texto', posicao: ['L / 2', 'L * 0.3'], texto: '"PE"', altura: 'L * 0.28' }],
    ),
  ],
};

/** Marcadores do plano de emergência. */
export const INCENDIO_PLANO_EMERGENCIA: Familia[] = [INC_VOCE_AQUI, INC_PONTO_ENCONTRO];
