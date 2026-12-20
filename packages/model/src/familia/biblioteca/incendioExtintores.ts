import type { Familia, Valor } from '../tipos.ts';
import type { ClasseIfc, Simbolo2D } from '../tiposRepresentacao.ts';
import type { Corpo } from '../tiposCorpo.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import { corposExtintorRealista } from './incendioRealistaCorpos.ts';
import { simboloCircularComMascara } from './mepCorposLoucas.ts';
import { bloco, comprimento, contornoElipse, derivado, nova } from './novosApoio.ts';

/*
 * Extintores (ficha M90): pó químico (ABC), CO2 e água pressurizada. Todos são equipamentos de piso, de corpo cilíndrico
 * em peças simples: o cilindro (contorno elíptico de 64 lados) e a cabeça com a válvula em cima. Não há ligação de rede:
 * o extintor é um ponto isolado na planta. O símbolo de planta (círculo com a sigla) substitui a projeção das peças.
 * Medidas em mm; todas as dimensões são valor típico de mercado (conferir).
 */

const ME = 'mat_metal';
const PR = 'mat_preto';

function comMep(f: Familia, extra: { ligacoes: Ligacao[]; simbolos: Simbolo2D[]; ifc: ClasseIfc; corpos?: Corpo[] }): Familia {
  return {
    ...f,
    ligacoes: extra.ligacoes,
    simbolos: extra.simbolos,
    ifc: { classe: extra.ifc },
    ...(extra.corpos ? { corpos: extra.corpos, corposSubstituemPecas3d: true } : {}),
  };
}

/** Altura da base padrão (mm): é o valor da nota `incendio.extintor.alturaBase`. */
const H_BASE = 150; // CONFERIR: valor típico de mercado (conferir)

interface DadosExtintor {
  id: string;
  nome: string;
  descricao: string;
  /** Sigla que sai no símbolo de planta, entre aspas duplas na fórmula de texto. */
  sigla: string;
  /** Tipos da família: cilindro `D` × altura `H` (mm). */
  tipos: ReadonlyArray<{ id: string; nome: string; D: number; H: number }>;
}

/** Família de extintor: cilindro e cabeça, sem ligações, com símbolo de círculo e sigla. */
function familiaExtintor(d: DadosExtintor): Familia {
  const primeiro = d.tipos[0];
  if (primeiro === undefined) throw new Error(`${d.id}: família sem tipo`);

  return comMep(
    nova({
      id: d.id,
      nome: d.nome,
      categoria: 'equipamento',
      disciplina: 'hidrossanitario',
      descricao: d.descricao,
      hospedagem: 'nivel',
      etiqueta: 'equipamento',
      parametros: [
        comprimento('D', 'Diâmetro do cilindro', primeiro.D, 100, 250, 5), // CONFERIR: valor típico de mercado (conferir)
        comprimento('H', 'Altura do cilindro', primeiro.H, 300, 900, 10), // CONFERIR: valor típico de mercado (conferir)
        comprimento('hBase', 'Altura da base', H_BASE, 0, 500, 10), // CONFERIR: valor típico de mercado (conferir) — nota incendio.extintor.alturaBase
        derivado('hAlca', 'Altura da alça', 'hBase + H'),
        // L, A e P são a caixa nominal obrigatória da família; acompanham D e H pelo tipo (a validação exige escopo de instância).
        comprimento('L', 'Largura (= D)', primeiro.D, 100, 250, 5), // CONFERIR: valor típico de mercado (conferir)
        comprimento('P', 'Profundidade (= D)', primeiro.D, 100, 250, 5), // CONFERIR: valor típico de mercado (conferir)
        comprimento('A', 'Altura total (= hBase + H)', H_BASE + primeiro.H, 0, 1400, 10), // CONFERIR: valor típico de mercado (conferir)
      ],
      pecas: [
        bloco('cilindro', 'Cilindro', '0', '0', 'hBase', 'D', 'D', 'H - 100', ME, { contorno: contornoElipse('D', 'D') }),
        bloco('cabeca', 'Cabeça e válvula', 'D / 4', 'D / 4', 'hBase + H - 100', 'D / 2', 'D / 2', '100', PR), // CONFERIR: valor típico de mercado (conferir)
      ],
      tipos: d.tipos.map((t): { id: string; nome: string; valores: Record<string, Valor> } => ({
        id: t.id,
        nome: t.nome,
        valores: { D: t.D, H: t.H, L: t.D, P: t.D, A: H_BASE + t.H },
      })),
      tipoPadrao: primeiro.id,
    }),
    {
      ligacoes: [],
      simbolos: [
        simboloCircularComMascara('D / 2', 'D / 2', 'D / 2', 'D / 2', [
          { tipo: 'circulo', centro: ['D / 2', 'D / 2'], raio: 'D / 2' },
          { tipo: 'texto', posicao: ['D / 2', 'D / 2'], texto: `"${d.sigla}"`, altura: 'D * 0.35' },
        ], false),
      ],
      corpos: corposExtintorRealista(d.id === 'fam_inc_extintor_co2' ? 'co2' : d.id === 'fam_inc_extintor_agua' ? 'agua' : 'pqs'),
      ifc: 'IFCFIRESUPPRESSIONTERMINAL',
    },
  );
}

export const FAMILIA_INC_EXTINTOR_PQS: Familia = familiaExtintor({
  id: 'fam_inc_extintor_pqs',
  nome: 'Extintor de pó químico (ABC)',
  descricao: 'Extintor de pó químico (ABC) de piso: cilindro metálico com a cabeça e a válvula em cima. Símbolo de planta: círculo com a sigla PQS. Sem ligação de rede.',
  sigla: 'PQS',
  tipos: [
    { id: 'pqs4', nome: 'Extintor PQS 4 kg (Ø137 × 445)', D: 137, H: 445 }, // CONFERIR: valor típico de mercado (conferir)
    { id: 'pqs6', nome: 'Extintor PQS 6 kg (Ø137 × 590)', D: 137, H: 590 }, // CONFERIR: valor típico de mercado (conferir)
    { id: 'pqs12', nome: 'Extintor PQS 12 kg (Ø180 × 600)', D: 180, H: 600 }, // CONFERIR: valor típico de mercado (conferir)
  ],
});

export const FAMILIA_INC_EXTINTOR_CO2: Familia = familiaExtintor({
  id: 'fam_inc_extintor_co2',
  nome: 'Extintor de CO2',
  descricao: 'Extintor de CO2 de piso: cilindro metálico alto com a cabeça e a válvula em cima. Símbolo de planta: círculo com a sigla CO2. Sem ligação de rede.',
  sigla: 'CO2',
  tipos: [
    { id: 'co2_4', nome: 'Extintor CO2 4 kg (Ø165 × 470)', D: 165, H: 470 }, // CONFERIR: valor típico de mercado (conferir)
    { id: 'co2_6', nome: 'Extintor CO2 6 kg (Ø165 × 620)', D: 165, H: 620 }, // CONFERIR: valor típico de mercado (conferir)
  ],
});

export const FAMILIA_INC_EXTINTOR_AGUA: Familia = familiaExtintor({
  id: 'fam_inc_extintor_agua',
  nome: 'Extintor de água pressurizada',
  descricao: 'Extintor de água pressurizada de piso: cilindro metálico com a cabeça e a válvula em cima. Símbolo de planta: círculo com a sigla AP. Sem ligação de rede.',
  sigla: 'AP',
  tipos: [{ id: 'agua10', nome: 'Extintor de água 10 L (Ø200 × 600)', D: 200, H: 600 }], // CONFERIR: valor típico de mercado (conferir)
});

/** Extintores (ficha M90): pó químico, CO2 e água pressurizada, nesta ordem. */
export const INCENDIO_EXTINTORES: Familia[] = [FAMILIA_INC_EXTINTOR_PQS, FAMILIA_INC_EXTINTOR_CO2, FAMILIA_INC_EXTINTOR_AGUA];
