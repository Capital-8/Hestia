import { createEmptyProject } from './defaults.ts';
import { makeLevel } from './level.ts';
import { ProjectStore } from './history.ts';
import { t, type Lang } from './i18n.ts';
import type { LengthUnit } from './units.ts';
import type { Project } from './types.ts';

/** Dados pedidos ao criar um projeto novo (todos opcionais além do nome; "em branco" continua sendo `buildTemplate`). */
export interface DadosNovoProjeto {
  nome: string;
  cliente?: string;
  pavimentos?: number;
  /** Pé-direito entre níveis, em metros. */
  peDireito?: number;
  unidade?: LengthUnit;
}

const CASAS_UNIDADE: Record<LengthUnit, number> = { m: 2, cm: 1, mm: 0, ft: 2, in: 1, 'ft-in': 0 };

/**
 * Cria um projeto novo com níveis e comandos já existentes: um nível por pavimento (térreo + n-1 superiores, com
 * espaçamento igual ao pé-direito), parede padrão na altura informada e unidade de comprimento escolhida. O campo
 * `client` é opcional e aditivo; `SCHEMA_VERSION` não muda.
 */
export function criarProjetoComDados(dados: DadosNovoProjeto, lang: Lang = 'pt'): Project {
  const nome = dados.nome.trim() || t(lang, 'md_doc_untitled_project');
  const pavimentos = Math.max(1, Math.min(100, Math.floor(Number.isFinite(dados.pavimentos) ? (dados.pavimentos as number) : 1)));
  const peDireitoRaw = Number(dados.peDireito);
  const peDireito = Number.isFinite(peDireitoRaw) && peDireitoRaw > 0 ? peDireitoRaw : 2.8;
  const unidade: LengthUnit = dados.unidade && dados.unidade in CASAS_UNIDADE ? dados.unidade : 'm';
  const cliente = typeof dados.cliente === 'string' && dados.cliente.trim() ? dados.cliente.trim() : undefined;

  const inicial = createEmptyProject(undefined, lang);
  if (cliente) inicial.client = cliente;
  const store = new ProjectStore(inicial);
  store.exec({ type: 'setProjectName', name: nome });
  const niveis = Array.from({ length: pavimentos }, (_, i) =>
    makeLevel({
      id: `lv_${i}`,
      name: i === 0 ? t(lang, 'md_doc_level_ground') : t(lang, 'md_doc_level_n', { n: i + 1 }),
      elevation: i * peDireito,
    }),
  );
  store.transaction('novo_projeto', () => {
    for (const antigo of [...store.project.levels]) {
      if (!niveis.some((n) => n.id === antigo.id)) store.exec({ type: 'deleteLevel', id: antigo.id });
    }
    for (const nivel of niveis) store.exec({ type: 'upsertLevel', level: nivel });
    store.exec({ type: 'setDefaults', patch: { wallHeight: peDireito } });
    const atual = store.project.settings.units;
    const smallUnidade: LengthUnit =
      unidade === 'cm' || unidade === 'mm' ? unidade : atual?.smallLength?.unit ?? (lang === 'en' ? 'in' : 'cm');
    store.exec({
      type: 'setSettings',
      patch: {
        units: {
          ...atual,
          length: { unit: unidade, decimals: CASAS_UNIDADE[unidade] },
          smallLength: {
            ...(atual?.smallLength ?? {}),
            unit: smallUnidade,
            decimals: atual?.smallLength?.decimals ?? CASAS_UNIDADE[smallUnidade],
          },
        },
      },
    });
  });
  return store.project;
}
