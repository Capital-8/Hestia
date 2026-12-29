import type { AchadoConstrutivo, ChecagemConstrutiva, NivelConstrutivo } from './tipos.ts';

/** Identificadores das regras construtivas registradas no crítico. */
export const REGRAS_CONSTRUTIVAS_IDS = [
  'constr.piso_pegada',
  'constr.parede_superior_vao',
  'constr.parede_apoio',
  'constr.apoio_componentes',
  'constr.guarda_corpo',
  'constr.abertura_colisao',
  'constr.porta_externa',
  'constr.cobertura',
  'constr.escada_ligacao',
  'constr.escada_furo',
  'constr.escada_chegada',
  'constr.guarda_escada',
  'constr.sacada',
  'constr.verga_alinhamento',
  'constr.porta_dobradica',
  'constr.ambiente_resolve',
  'constr.ambiente_acesso',
  'constr.ambiente_janela',
  'constr.pe_direito',
  'constr.piscina',
  'constr.topo_parede',
  'constr.modelo_valido',
  'constr.lajes_resolvem',
  'constr.sem_construcao',
] as const;

export type RegraConstrutivaId = (typeof REGRAS_CONSTRUTIVAS_IDS)[number];

/** Nível padrão de cada regra construtiva. */
export const NIVEL_CONSTRUTIVO: Readonly<Record<RegraConstrutivaId, NivelConstrutivo>> = {
  'constr.piso_pegada': 'grave',
  'constr.parede_superior_vao': 'grave',
  'constr.parede_apoio': 'grave',
  'constr.apoio_componentes': 'grave',
  'constr.guarda_corpo': 'grave',
  'constr.abertura_colisao': 'grave',
  'constr.porta_externa': 'grave',
  'constr.cobertura': 'observacao',
  'constr.escada_ligacao': 'observacao',
  'constr.escada_furo': 'observacao',
  'constr.escada_chegada': 'observacao',
  'constr.guarda_escada': 'observacao',
  'constr.sacada': 'observacao',
  'constr.verga_alinhamento': 'observacao',
  'constr.porta_dobradica': 'observacao',
  'constr.ambiente_resolve': 'observacao',
  'constr.ambiente_acesso': 'observacao',
  'constr.ambiente_janela': 'observacao',
  'constr.pe_direito': 'observacao',
  'constr.piscina': 'observacao',
  'constr.topo_parede': 'observacao',
  'constr.modelo_valido': 'observacao',
  'constr.lajes_resolvem': 'observacao',
  'constr.sem_construcao': 'grave',
};

export interface ClassificacaoChecagem {
  regraId: RegraConstrutivaId;
  nivel: NivelConstrutivo;
  pavimentoNome?: string;
}

/** Extrai o nome do pavimento de checagens por nível, quando o texto o traz. */
function pavimentoDaChecagem(checagem: string): string | undefined {
  const piso = /^piso\/laje cobre a pegada das paredes \(([^()]+)\)$/.exec(checagem);
  if (piso) return piso[1];
  const escada = /^escada liga (.+?) → /.exec(checagem);
  if (escada) return escada[1];
  return undefined;
}

/** Classifica uma checagem construtiva no identificador de regra do crítico. */
export function classificarChecagem(checagem: string): ClassificacaoChecagem | null {
  let regraId: RegraConstrutivaId | null = null;
  if (checagem.startsWith('piso/laje cobre a pegada das paredes')) regraId = 'constr.piso_pegada';
  else if (checagem === 'paredes do pavimento superior apoiadas') regraId = 'constr.parede_superior_vao';
  else if (checagem.startsWith('GEOMETRIA REAL: base de toda parede')) regraId = 'constr.parede_apoio';
  else if (checagem.startsWith('apoio real:')) regraId = 'constr.apoio_componentes';
  else if (checagem.startsWith('GEOMETRIA REAL: guarda-corpos')) regraId = 'constr.guarda_corpo';
  else if (checagem.startsWith('aberturas sem colisão')) regraId = 'constr.abertura_colisao';
  else if (checagem.startsWith('portas externas de giro abrindo para fora')) regraId = 'constr.porta_externa';
  else if (checagem.startsWith('cobertura cobre o pavimento superior')) regraId = 'constr.cobertura';
  else if (checagem.startsWith('escada liga ')) regraId = 'constr.escada_ligacao';
  else if (checagem.startsWith('furo da laje sobre a escada')) regraId = 'constr.escada_furo';
  else if (checagem.startsWith('chegada da escada rente')) regraId = 'constr.escada_chegada';
  else if (checagem.startsWith('guarda-corpo na escada')) regraId = 'constr.guarda_escada';
  else if (checagem.startsWith('sacada da suíte máster') || checagem.startsWith('varanda do pavimento superior')) regraId = 'constr.sacada';
  else if (checagem.startsWith('vergas alinhadas a 2,60 m')) regraId = 'constr.verga_alinhamento';
  else if (checagem.startsWith('portas de giro com a dobradiça')) regraId = 'constr.porta_dobradica';
  else if (checagem.startsWith('todos os ambientes resolvem')) regraId = 'constr.ambiente_resolve';
  else if (checagem.startsWith('todo ambiente com porta ou passagem')) regraId = 'constr.ambiente_acesso';
  else if (checagem.startsWith('quartos e salas com janela/porta envidraçada externa')) regraId = 'constr.ambiente_janela';
  else if (checagem.startsWith('pés-direitos coerentes')) regraId = 'constr.pe_direito';
  else if (checagem.startsWith('piscina e spa dentro do deck')) regraId = 'constr.piscina';
  else if (checagem.startsWith('GEOMETRIA REAL: topo de toda parede')) regraId = 'constr.topo_parede';
  else if (checagem.startsWith('validação do modelo')) regraId = 'constr.modelo_valido';
  else if (checagem.startsWith('lajes resolvem')) regraId = 'constr.lajes_resolvem';
  else if (checagem.startsWith('há construção no projeto')) regraId = 'constr.sem_construcao';
  if (!regraId) return null;
  const pavimentoNome = pavimentoDaChecagem(checagem);
  return { regraId, nivel: NIVEL_CONSTRUTIVO[regraId], ...(pavimentoNome ? { pavimentoNome } : {}) };
}

/** Converte as checagens que falharam em achados estruturados do crítico. */
export function classificarConstrutivo(checagens: readonly ChecagemConstrutiva[]): AchadoConstrutivo[] {
  const out: AchadoConstrutivo[] = [];
  for (const c of checagens) {
    if (c.ok) continue;
    const cls = classificarChecagem(c.checagem);
    if (!cls) continue;
    out.push({
      regraId: cls.regraId,
      nivel: cls.nivel,
      ...(cls.pavimentoNome ? { pavimentoNome: cls.pavimentoNome } : {}),
      evidencia: c.evidencia,
      elementoIds: [],
    });
  }
  return out;
}
