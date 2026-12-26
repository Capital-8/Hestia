import type { ReactElement } from 'react';
import type { ItemMisturaVegetacao, Project } from '@hestia/model';
import { especieDasOpcoes } from '@hestia/tools';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { TypeSelector } from '../TypeSelector.tsx';
import { Group, Row } from '../fields.tsx';
import { Botao, CampoNumero, Lista } from '../kit/index.ts';
import { nomeDaEspecie } from './nomes.ts';
import { ESPECIE_PADRAO, especieOptions, medidaNoProjeto } from './opcoesEspecie.ts';

export type FerramentaVeg = 'planta' | 'pincel' | 'trepadeira';

const editarEspecie = (id: string | null): void => {
  if (id) useUi.setState({ dialog: 'vegetacaoType', dialogArg: id });
};

/** Lista padrão de tipos com as espécies: a mesma da parede, com miniatura, busca, grupos e "Editar tipo". */
export function SeletorEspecie({ especies, rotulo, onSelect }: { especies: readonly string[]; rotulo: string; onSelect: (id: string) => void }): ReactElement {
  const p = useProject();
  const { t, lang } = useT();
  const unica = new Set(especies).size === 1 ? especies[0]! : null;
  return (
    <TypeSelector categoryLabel={rotulo} triggerId="prop-especie" label={t('veg_species')} options={especieOptions(p, lang, especies)} selectedId={unica} editDisabled={unica === null}
      onSelect={onSelect} onEdit={() => editarEspecie(unica)} />
  );
}

/** Mistura das opções do pincel; sem escolha ainda, a espécie ativa sozinha (o mesmo que a ferramenta pinta). */
export function misturaDasOpcoes(p: Pick<Project, 'settings'>, o: ReturnType<typeof useUi.getState>['options']): ItemMisturaVegetacao[] {
  if (o.pincelMistura && o.pincelMistura.length > 0) return o.pincelMistura;
  return [{ ...especieDasOpcoes(p, o), peso: 1 }];
}

/** Espécie da ferramenta ativa: grava espécie e medidas nas opções, que a ferramenta e a prévia leem. */
export function SeletorEspecieFerramenta({ tool }: { tool: FerramentaVeg }): ReactElement {
  const p = useProject();
  const { t } = useT();
  const o = useUi((s) => s.options);
  const especies = tool === 'pincel' ? misturaDasOpcoes(p, o).map((m) => m.especieId) : [o.plantaEspecieId ?? ESPECIE_PADRAO];
  const escolher = (id: string): void => {
    const m = medidaNoProjeto(p, id);
    useUi.setState((s) => ({
      options: { ...s.options, plantaEspecieId: id, plantaAltura: m.altura, plantaCopa: m.copa, ...(tool === 'pincel' ? { pincelMistura: [{ especieId: id, peso: 1, ...m }] } : {}) },
    }));
  };
  return <SeletorEspecie especies={especies} rotulo={t('veg_place')} onSelect={escolher} />;
}

/** Mistura de espécies (pincel e espalhamento): peso de cada uma, tirar e somar outra. A última não sai. */
export function MisturaEspecies({ mistura, onChange }: { mistura: readonly ItemMisturaVegetacao[]; onChange: (m: ItemMisturaVegetacao[]) => void }): ReactElement {
  const p = useProject();
  const { t, lang } = useT();
  const dentro = new Set(mistura.map((m) => m.especieId));
  const fora = especieOptions(p, lang).filter((e) => !dentro.has(e.id));
  return (
    <Group title={t('veg_mix')}>
      {mistura.map((m) => (
        <Row key={m.especieId} label={nomeDaEspecie(m.especieId)}>
          <span className="veg-mix-linha">
            <CampoNumero title={`${nomeDaEspecie(m.especieId)} · ${t('veg_weight')}`} value={m.peso} onCommit={(v) => onChange(mistura.map((x) => (x.especieId === m.especieId ? { ...x, peso: Math.max(0.1, v) } : x)))} decimals={1} />
            <Botao variante="small" disabled={mistura.length < 2} title={t('veg_mix_remove', { name: nomeDaEspecie(m.especieId) })} onClick={() => onChange(mistura.filter((x) => x.especieId !== m.especieId))}>×</Botao>
          </span>
        </Row>
      ))}
      <Row label={t('veg_mix_add')}>
      <Lista ariaLabel={t('veg_mix_add')} value="" ajustar opcoes={[{ valor: '', rotulo: '—' }, ...fora.map((e) => ({ valor: e.id, rotulo: e.name }))]}
        onChange={(id) => { if (id) onChange([...mistura, { especieId: id, peso: 1, ...medidaNoProjeto(p, id) }]); }} />
      </Row>
    </Group>
  );
}
