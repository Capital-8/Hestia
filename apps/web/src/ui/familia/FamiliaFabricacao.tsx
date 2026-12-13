import {
  definirFitaDaPeca,
  definirFitaPreset,
  definirMaterialDaPeca,
  type Familia,
  type Fita,
  type LadoFitaPeca,
  type Peca,
  type PresetFita,
} from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Lista, LinhaCampo } from '../kit/index.ts';
import { FamiliaMaterialPicker, SeletorFitaQuatroLados } from './FamiliaMaterialPicker.tsx';
import { useMateriaisFamilia } from './familiaMateriais3d.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Grupo Fabricação das propriedades da peça (E9): no Básico mostra esferas de material + diagrama dos 4 lados da fita;
 * no Avançado mantém também o veio, o id livre e os selects por lado.
 */

type LadoFita = LadoFitaPeca;

function alterar(pecaId: string, fn: (p: Peca) => void): (f: Familia) => string | null {
  return (f) => {
    const p = f.pecas.find((x) => x.id === pecaId);
    if (p === undefined) return `peça “${pecaId}” não existe`;
    fn(p);
    return null;
  };
}

export function FamiliaFabricacao({ peca }: { peca: Peca }): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const catalogo = useFamilia((s) => s.catalogo);
  const nivel = useFamilia((s) => s.nivel);
  const fitaAtiva = useFamilia((s) => s.fitaAtiva);
  const materiaisVisuais = useMateriaisFamilia();
  const materiaisParam = familia.parametros.filter((p) => p.tipo === 'chapa' || p.tipo === 'material');
  const fitas = catalogo.fitas;

  // Os mesmos nomes do diagrama do Básico e das colunas da lista: Frente, Fundo, Direita, Esquerda.
  const lados: ReadonlyArray<{ lado: LadoFita; rotulo: string }> = [
    { lado: 'n', rotulo: t('fame_fita_frente') },
    { lado: 's', rotulo: t('fame_fita_fundo') },
    { lado: 'l', rotulo: t('fame_fita_dir') },
    { lado: 'o', rotulo: t('fame_fita_esq') },
  ];

  const veios: ReadonlyArray<{ valor: '' | 'a' | 'b' | 'livre'; rotulo: string }> = [
    { valor: '', rotulo: '—' },
    { valor: 'a', rotulo: 'A' },
    { valor: 'b', rotulo: 'B' },
    { valor: 'livre', rotulo: t('fame_fab_veio_livre') },
  ];

  const trocarVeio = (valor: string): void => {
    executarPeca(t('fame_fab_veio'), alterar(peca.id, (p) => {
      if (valor === '') delete p.veio;
      else p.veio = valor as 'a' | 'b' | 'livre';
    }));
  };

  const trocarMaterial = (valor: string | undefined): void => {
    executarPeca(t('fame_mat_peca'), (f) => definirMaterialDaPeca(f, peca.id, valor));
  };

  const trocarFita = (lado: LadoFita, valor: string | undefined): void => {
    executarPeca(t('fame_ferr_fita'), (f) => definirFitaDaPeca(f, peca.id, lado, valor));
  };

  const aplicarPreset = (preset: PresetFita): void => {
    executarPeca(t('fame_ferr_fita'), (f) => definirFitaPreset(f, peca.id, preset, fitaAtiva));
  };

  return (
    <div className="fam-grp">
      <div className="fam-gh">{t('fame_fab_titulo')}</div>
      <FamiliaMaterialPicker
        materiais={materiaisVisuais.lista}
        atual={peca.material}
        rotulo={t('fame_mat_peca')}
        permitirPadrao={peca.id.startsWith('cx_')}
        aoEscolher={trocarMaterial}
      />
      <SeletorFitaQuatroLados
        fita={peca.fita}
        fitaAtiva={fitaAtiva}
        aoAlternarLado={trocarFita}
        aoAplicarPreset={aplicarPreset}
        aoLimparTodas={() => executarPeca(t('fame_fita_limpar'), (f) => definirFitaPreset(f, peca.id, 'quatro_lados', undefined))}
      />
      {nivel === 'avancado' && (
        <>
          <LinhaCampo rotulo={t('fame_fab_veio')}>
            {(id) => <Lista id={id} value={peca.veio ?? ''} opcoes={veios.map((v) => ({ valor: v.valor, rotulo: v.rotulo }))} onChange={(v) => trocarVeio(v)} />}
          </LinhaCampo>
          <div className="fam-row"><label htmlFor={`fab-${peca.id}-material`}>{t('fame_ferr_material')}</label>
            <input
              id={`fab-${peca.id}-material`}
              className="fam-f mono"
              value={peca.material ?? ''}
              placeholder={t('fame_fab_id_hint')}
              onChange={(e) => trocarMaterial(e.target.value)}
            />
          </div>
          {materiaisParam.length > 0 && (
            <LinhaCampo rotulo={t('fame_fab_param')}>
              {(id) => (
                <Lista
                  id={id}
                  value={materiaisParam.some((m) => m.id === peca.material) ? (peca.material ?? '') : ''}
                  opcoes={[{ valor: '', rotulo: '—' }, ...materiaisParam.map((m) => ({ valor: m.id, rotulo: m.nome }))]}
                  onChange={(v) => trocarMaterial(v)}
                />
              )}
            </LinhaCampo>
          )}
          <div className="fam-fita">
            {lados.map(({ lado, rotulo }) => (
              <SeletorFita
                key={lado}
                pecaId={peca.id}
                lado={lado}
                rotulo={rotulo}
                valor={peca.fita?.[lado] ?? ''}
                fitas={fitas}
                semFitaRotulo={t('fame_fita_limpar')}
                aoTrocar={(ld, v) => trocarFita(ld, v === '' ? undefined : v)}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

interface PropsSeletorFita {
  pecaId: string;
  lado: LadoFita;
  rotulo: string;
  valor: string;
  fitas: readonly Fita[];
  semFitaRotulo: string;
  aoTrocar: (lado: LadoFita, valor: string) => void;
}

function SeletorFita({ pecaId, lado, rotulo, valor, fitas, semFitaRotulo, aoTrocar }: PropsSeletorFita): ReactElement {
  const atual = valor === 'nenhuma' ? '' : valor;
  const foraDoCatalogo = atual !== '' && !fitas.some((f) => f.id === atual);
  const id = `fab-${pecaId}-fita-${lado}`;
  return (
    <div className="fam-fita-lado">
      <label htmlFor={id}>{rotulo}</label>
      <Lista
        id={id}
        value={atual}
        opcoes={[
          { valor: '', rotulo: semFitaRotulo },
          ...(foraDoCatalogo ? [{ valor: atual, rotulo: atual }] : []),
          ...fitas.map((f) => ({ valor: f.id, rotulo: f.nome })),
        ]}
        onChange={(v) => aoTrocar(lado, v)}
      />
    </div>
  );
}
