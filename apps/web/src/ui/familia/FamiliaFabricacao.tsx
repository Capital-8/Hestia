import {
  definirFitaDaPeca,
  definirFitaQuatroLados,
  definirMaterialDaPeca,
  type Familia,
  type Fita,
  type LadoFitaPeca,
  type Peca,
} from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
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

  const lados: ReadonlyArray<{ lado: LadoFita; rotulo: string }> = [
    { lado: 'n', rotulo: t('fame_fita_n') },
    { lado: 's', rotulo: t('fame_fita_s') },
    { lado: 'l', rotulo: t('fame_fita_l') },
    { lado: 'o', rotulo: t('fame_fita_o') },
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

  const aplicarQuatroLados = (valor: string | undefined): void => {
    executarPeca(t('fame_fita_4lados'), (f) => definirFitaQuatroLados(f, peca.id, valor));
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
        aoAplicarTodas={() => aplicarQuatroLados(fitaAtiva)}
        aoLimparTodas={() => aplicarQuatroLados(undefined)}
      />
      {nivel === 'avancado' && (
        <>
          <div className="fam-row"><label htmlFor={`fab-${peca.id}-veio`}>{t('fame_fab_veio')}</label>
            <select id={`fab-${peca.id}-veio`} className="fam-f" value={peca.veio ?? ''} onChange={(e) => trocarVeio(e.target.value)}>
              {veios.map((v) => <option key={v.valor} value={v.valor}>{v.rotulo}</option>)}
            </select>
          </div>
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
            <div className="fam-row"><label htmlFor={`fab-${peca.id}-material-sel`}>{t('fame_fab_param')}</label>
              <select
                id={`fab-${peca.id}-material-sel`}
                className="fam-f"
                value={materiaisParam.some((m) => m.id === peca.material) ? peca.material : ''}
                onChange={(e) => trocarMaterial(e.target.value)}
              >
                <option value="">—</option>
                {materiaisParam.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
              </select>
            </div>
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
      <select id={id} className="fam-f" value={atual} onChange={(e) => aoTrocar(lado, e.target.value)}>
        <option value="">{semFitaRotulo}</option>
        {foraDoCatalogo && <option value={atual}>{atual}</option>}
        {fitas.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
      </select>
    </div>
  );
}
