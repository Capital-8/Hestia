import {
  ACABAMENTOS_MOVEIS,
  APELIDOS_MATERIAL_CORPO,
  CATALOGO_PADRAO,
  MAPA_MATERIAL_PECA,
  MATERIAIS_PACOTE_MOVEIS,
  definicoesPorFonte,
  materialDoAcabamento,
  materialDoCatalogoUnico,
  type Material,
} from '@hestia/model';
import { useMemo } from 'react';
import { useProject } from '../../editor/controller.ts';
import { combinarMateriaisComPacote } from '../../editor/garantirMateriaisPacote.ts';
import { useI18n } from '../../editor/i18n.ts';

/*
 * Integra o catálogo único de materiais (`catalogoMateriaisUnico.ts`) e os materiais do projeto ao editor 3D de móveis
 * (E9): devolve os `Material[]` para as esferas PBR (`MaterialSphereThumb`), o mapa id → `#rrggbb` para o
 * `VisualizadorFamilia` e o mapa id → `Material` (aparência completa: textura, escala/veio e rugosidade) para o 3D.
 */

const CORES_PADRAO_MOVEL: Readonly<Record<string, string>> = {
  corpo: '#d8b98b',
  mat_porta: '#e9d6b4',
  mat_tampo: '#8c6a4a',
  mat_fundo: '#b9b2a6',
};

export interface MapaMateriaisFamilia {
  lista: Material[];
  cores: Record<string, string>;
  /** Aparência completa por id (o 3D do editor usa a MESMA textura/escala/rugosidade do 3D normal e do render). */
  porId: Record<string, Material>;
  /** Ids próprios do projeto (vencem o catálogo na resolução de material do editor, como no 3D do projeto). */
  projeto: Set<string>;
}

/** Constrói a lista unificada de materiais (padrões do móvel + projeto, sem repetição de id) e o mapa de cores 3D. */
export function montarMateriaisFamilia(materiaisProjeto: readonly Material[] = []): MapaMateriaisFamilia {
  const porId = new Map<string, Material>();
  const cores: Record<string, string> = { ...CORES_PADRAO_MOVEL };

  for (const ch of CATALOGO_PADRAO.chapas) {
    if (ch.cor !== undefined) cores[ch.id] = ch.cor;
  }
  const mapaProj = new Map(materiaisProjeto.map((m) => [m.id, m]));
  // Materiais PBR do pacote de móveis aparecem logo no topo do seletor Acabamento.
  for (const id of MATERIAIS_PACOTE_MOVEIS) {
    const m = mapaProj.get(id);
    if (m) {
      porId.set(m.id, m);
      cores[m.id] = m.color;
    }
  }
  for (const a of ACABAMENTOS_MOVEIS) {
    const m = materialDoAcabamento(a);
    porId.set(m.id, m);
    cores[m.id] = m.color;
  }
  for (const d of definicoesPorFonte('placa')) {
    const m = materialDoCatalogoUnico(d.id);
    if (m) {
      porId.set(m.id, m);
      cores[m.id] = m.color;
    }
  }
  for (const m of materiaisProjeto) {
    if (!porId.has(m.id)) {
      // Apelido antigo (`mat_*`) do catálogo único usa a aparência canônica no seletor de móvel; o id é preservado.
      const canonico = MAPA_MATERIAL_PECA[m.id];
      porId.set(m.id, canonico !== undefined ? (materialDoCatalogoUnico(m.id) ?? m) : m);
    }
    cores[m.id] = m.color;
  }
  // Apelidos `mat_*` das peças/corpos das famílias novas: o 3D pinta pelo acabamento `comp_*` equivalente. Sem isto a
  // peça de estofado/couro/madeira cai no bege neutro e o material escolhido no gerador não aparece.
  for (const [apelido, acabamento] of Object.entries(MAPA_MATERIAL_PECA)) {
    const cor = cores[acabamento];
    if (cor !== undefined) cores[apelido] = cor;
    const visual = porId.get(acabamento);
    if (visual !== undefined && !porId.has(apelido)) porId.set(apelido, { ...visual, id: apelido });
  }
  for (const [apelido, canonico] of Object.entries(APELIDOS_MATERIAL_CORPO)) {
    const cor = cores[canonico];
    if (cor !== undefined) cores[apelido] = cor;
    const visual = porId.get(canonico);
    if (visual !== undefined && !porId.has(apelido)) porId.set(apelido, { ...visual, id: apelido });
  }

  return {
    lista: Array.from(porId.values()),
    cores,
    porId: Object.fromEntries(porId),
    projeto: new Set(materiaisProjeto.map((m) => m.id)),
  };
}

/** Hook React que mantém a lista e o mapa de cores sincronizados com os materiais do projeto ativo (inclui pacote PBR). */
export function useMateriaisFamilia(): MapaMateriaisFamilia {
  const projetoMats = useProject().materials;
  const lang = useI18n((s) => s.lang);
  return useMemo(() => montarMateriaisFamilia(Object.values(combinarMateriaisComPacote(projetoMats, lang))), [projetoMats, lang]);
}

/** Nome legível de um id de acabamento ou material. */
export function nomeDoMaterialFamilia(id: string | undefined, lista: readonly Material[]): string {
  if (id === undefined || id === '') return '—';
  return lista.find((m) => m.id === id)?.name ?? id;
}
