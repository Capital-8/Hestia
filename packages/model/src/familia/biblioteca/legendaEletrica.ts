import type { Project } from '../../types.ts';

/*
 * Legenda dos símbolos elétricos (ficha M57): as famílias de ponto e de caixa da 0.2.9 ganham um rótulo curto para a legenda da
 * prancha e para o texto de quantitativo. A legenda do projeto traz só as linhas cujas famílias aparecem em algum componente,
 * na ordem fixa abaixo. Símbolo é texto curto de desenho; a descrição é uma linha em português, sem norma.
 */

export interface ItemLegendaEletrica {
  familiaId: string;
  rotulo: string;
  simbolo: string;
  descricao: string;
}

/** Linha da legenda com a descrição montada a partir do rótulo. */
function item(familiaId: string, rotulo: string, simbolo: string): ItemLegendaEletrica {
  return { familiaId, rotulo, simbolo, descricao: `${rotulo} de instalação elétrica embutida` };
}

/** Linhas da legenda elétrica, na ordem de desenho (pontos, quadro e caixas). */
export const LEGENDA_ELETRICA: readonly ItemLegendaEletrica[] = [
  item('fam_tomada_2p_t', 'Tomada', 'TOM'),
  item('fam_tomada_dupla', 'Tomada dupla', 'TOM2'),
  item('fam_tomada_especifica', 'Tomada de uso específico', 'TUE'),
  item('fam_interruptor_simples', 'Interruptor', 'S'),
  item('fam_interruptor_paralelo', 'Interruptor paralelo', 'S3'),
  item('fam_ponto_tv', 'Ponto de TV', 'TV'),
  item('fam_ponto_dados', 'Ponto de dados', 'D'),
  item('fam_ponto_telefone', 'Ponto de telefone', 'T'),
  item('fam_sensor_presenca', 'Sensor de presença', 'SP'),
  item('fam_quadro_distribuicao_eletrico', 'Quadro de distribuição', 'QD'),
  item('fam_caixa_4x2', 'Caixa 4×2', '4x2'),
  item('fam_caixa_4x4', 'Caixa 4×4', '4x4'),
  item('fam_caixa_octogonal', 'Caixa octogonal', 'OCT'),
  item('fam_caixa_passagem', 'Caixa de passagem', 'CP'),
];

/** Legenda do projeto: só as linhas cuja família aparece em algum componente, na ordem de `LEGENDA_ELETRICA`. */
export function legendaDoProjeto(p: Project): ItemLegendaEletrica[] {
  const presentes = new Set<string>();
  for (const e of Object.values(p.elements)) {
    if (e.kind === 'component') presentes.add(e.familyId);
  }
  return LEGENDA_ELETRICA.filter((i) => presentes.has(i.familiaId));
}

/** Texto da legenda: uma linha "<símbolo> - <rótulo>" por item; vazio quando não há itens. */
export function legendaEletricaTexto(itens: ItemLegendaEletrica[]): string {
  return itens.map((i) => `${i.simbolo} - ${i.rotulo}`).join('\n');
}

const CATEGORIAS_DE_SIMBOLO: Readonly<Record<string, string>> = {
  luminaria: 'LUM',
  iluminacao: 'LUM',
  eletroduto: 'ELE',
  dispositivo_eletrico: 'DIS',
};

/**
 * Legenda automática de UMA vista (`levelId`): as linhas fixas cujas famílias têm componente no nível e, para as demais
 * famílias elétricas usadas (luminárias, eletrodutos e dispositivos fora da lista fixa), uma linha derivada do nome da
 * família. Sem `levelId`, vale o projeto inteiro (comportamento de `legendaDoProjeto`). `planId` fica reservado para a
 * planta de disciplina; a legenda lê os componentes do nível, que é o que a vista desenha.
 */
const CACHE_LEGENDA_ELETRICA = new WeakMap<object, Map<string, { familias: unknown; itens: ItemLegendaEletrica[] }>>();

export function legendaDaVista(p: Project, levelId?: string, planId?: string): ItemLegendaEletrica[] {
  void planId;
  const chave = `${levelId ?? '*'}|${planId ?? ''}`;
  let porChave = CACHE_LEGENDA_ELETRICA.get(p.elements);
  if (!porChave) {
    porChave = new Map();
    CACHE_LEGENDA_ELETRICA.set(p.elements, porChave);
  }
  const guardada = porChave.get(chave);
  if (guardada && guardada.familias === p.componentFamilies) return guardada.itens;
  const porFamilia = new Map<string, string>();
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component') continue;
    if (levelId !== undefined && e.levelId !== levelId) continue;
    const familia = p.componentFamilies?.[e.familyId];
    if (familia?.nome) porFamilia.set(e.familyId, familia.nome);
    else if (!porFamilia.has(e.familyId)) porFamilia.set(e.familyId, '');
  }
  const fixas = LEGENDA_ELETRICA.filter((i) => porFamilia.has(i.familiaId));
  const fixasIds = new Set(fixas.map((i) => i.familiaId));
  const extras: ItemLegendaEletrica[] = [];
  let n = 0;
  for (const familiaId of [...porFamilia.keys()].sort()) {
    if (fixasIds.has(familiaId)) continue;
    const familia = p.componentFamilies?.[familiaId];
    const prefixo = familia ? CATEGORIAS_DE_SIMBOLO[familia.categoria] : undefined;
    if (!prefixo) continue;
    n += 1;
    const rotulo = familia?.nome?.trim() || 'Símbolo elétrico';
    extras.push({ familiaId, rotulo, simbolo: `${prefixo}${n}`, descricao: `${rotulo} de instalação elétrica embutida` });
  }
  const itens = [...fixas, ...extras];
  porChave.set(chave, { familias: p.componentFamilies, itens });
  return itens;
}
