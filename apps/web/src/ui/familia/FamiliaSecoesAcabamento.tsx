import { definirFitaPreset, definirMaterialDaFuncao, definirMaterialDoCorpo, definirMaterialDoGrupo, gruposDePecas, substituirMaterialNaFamilia, type Caixaria, type FuncaoMaterial, type PresetFita } from '@hestia/model';
import { useMemo, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Alternar, Botao, LinhaCampo, Lista } from '../kit/index.ts';
import { ContaGotasPainel } from '../materiais/ContaGotasPainel.tsx';
import { aplicarNaClicada, criarCopiaDoMaterial, resumoFamilia } from './contaGotasFamilia.ts';
import { LinhaSelect } from './FamiliaCaixariaBase.tsx';
import { FamiliaMaterialPicker } from './FamiliaMaterialPicker.tsx';
import { useMateriaisFamilia } from './familiaMateriais3d.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';
import { ROTULO_DO_PADRAO } from './ladosFita.ts';

/*
 * Blocos de Acabamento (E9): material padrão do corpo, materiais por função (0.2.9), ferramenta Material (pincel e
 * conta-gotas no 3D, aplicando na face clicada ou na peça) e ferramenta Fita de borda por clique.
 */

const FUNCOES: readonly FuncaoMaterial[] = ['externo', 'interno', 'frente', 'fundo', 'tampo'];

export function SecaoAcabMaterial({ cx }: { cx?: Caixaria }): ReactElement {
  const { t } = useT();
  const materiais = useMateriaisFamilia();
  const materialAtivo = useFamilia((s) => s.materialAtivo);
  const modo3d = useFamilia((s) => s.modo3d);
  const ferramenta = useFamilia((s) => s.ferramentaMaterial);
  const materialNaFace = useFamilia((s) => s.materialNaFace);
  const set = useFamilia.getState().set;
  const contaGotas = useFamilia((s) => s.contaGotas);
  const familia = useFamilia((s) => s.historico.atual);
  const grupos = useMemo(() => gruposDePecas(familia), [familia]);
  const [grupoSel, setGrupoSel] = useState('');
  const grupoAtual = grupos.find((g) => g.id === grupoSel) ?? grupos[0];
  const materialDoGrupo = grupoAtual === undefined
    ? undefined
    : familia.pecas.find((p) => p.id === grupoAtual.pecaIds[0])?.material;

  return (
    <div className="fam-grp">
      <div className="fam-gh">{t('famc_acab_material')}</div>
      {contaGotas && modo3d === 'material_conta_gotas' ? (
        <ContaGotasPainel
          resumo={{ materialId: contaGotas.materialId, ...resumoFamilia(contaGotas.pecas), elementIds: contaGotas.pecas.map((u) => u.pecaId), levelIds: [] }}
          nomeMaterial={materiais.lista.find((m) => m.id === contaGotas.materialId)?.name ?? contaGotas.materialId}
          materiais={materiais.lista}
          usados={new Set(contaGotas.pecas.length > 0 ? [contaGotas.materialId] : [])}
          selecionados={0}
          onEditar={() => set({ materialAtivo: contaGotas.materialId, ferramentaMaterial: 'pincel' })}
          onTornarUnico={(escopo) => {
            const base = materiais.lista.find((m) => m.id === contaGotas.materialId);
            const clicada = contaGotas.clicada;
            if (!base || !clicada) return;
            const copia = criarCopiaDoMaterial(base, t('matpro_copia_nome', { name: base.name }));
            executarPeca(t('matpro_tornar_unico'), (f) => aplicarNaClicada(f, clicada, escopo, copia.id));
            set({ materialAtivo: copia.id, contaGotas: { ...contaGotas, materialId: copia.id, pecas: [] } });
          }}
          onSubstituir={(mat) => {
            executarPeca(t('matpro_substituir'), (f) => substituirMaterialNaFamilia(f, contaGotas.materialId, mat.id));
            set({ materialAtivo: mat.id, contaGotas: null });
          }}
          onSelecionarTodos={() => {
            const ids = contaGotas.pecas.map((u) => u.pecaId);
            set({ pecasSel: ids });
          }}
          onDesfazer={() => void useFamilia.getState().desfazer()}
        />
      ) : null}
      <div className="fam-hint">{t('fame_mat_dica')}</div>
      <div className="fam-hint">{t('fame_mat_drag')}</div>
      {grupos.length > 0 && grupoAtual !== undefined && (
        <>
          <div className="fam-gh">{t('fame_mat_grupo')}</div>
          <LinhaCampo rotulo={t('fame_mat_grupo_escolha')}>
            {(id) => (
              <Lista
                id={id}
                ariaLabel={t('fame_mat_grupo_escolha')}
                value={grupoAtual.id}
                opcoes={grupos.map((g) => ({ valor: g.id, rotulo: `${g.id} (${g.pecaIds.length})` }))}
                onChange={(v) => setGrupoSel(v)}
              />
            )}
          </LinhaCampo>
          <div className="fam-hint">{t('fame_mat_grupo_dica')}</div>
          <FamiliaMaterialPicker
            materiais={materiais.lista}
            atual={materialDoGrupo}
            rotulo={t('fame_mat_grupo')}
            permitirPadrao
            limite={40}
            aoEscolher={(mat) => executarPeca(t('fame_mat_grupo'), (f) => definirMaterialDoGrupo(f, grupoAtual.id, mat))}
          />
        </>
      )}
      {cx !== undefined && (
        <>
          <FamiliaMaterialPicker
            materiais={materiais.lista}
            atual={cx.materialCorpo}
            rotulo={t('fame_mat_corpo')}
            permitirPadrao
            aoEscolher={(mat) => executarPeca(t('fame_mat_corpo'), (f) => definirMaterialDoCorpo(f, mat))}
          />
          <div className="fam-gh">{t('fame_mat_funcao')}</div>
          {FUNCOES.map((funcao) => (
            <FamiliaMaterialPicker
              key={funcao}
              materiais={materiais.lista}
              atual={cx.materiaisPorFuncao?.[funcao]}
              rotulo={t(`fame_funcao_${funcao}` as 'fame_funcao_externo')}
              permitirPadrao
              limite={40}
              aoEscolher={(mat) => executarPeca(t(`fame_funcao_${funcao}` as 'fame_funcao_externo'), (f) => definirMaterialDaFuncao(f, funcao, mat))}
            />
          ))}
        </>
      )}
      <FamiliaMaterialPicker
        materiais={materiais.lista}
        atual={materialAtivo}
        rotulo={t('fame_mat_ativo')}
        permitirPadrao={false}
        aoEscolher={(mat) => {
          if (mat !== undefined) set({ materialAtivo: mat });
        }}
      />
      <div className="fam-cx-acoes-lin">
        <button
          type="button"
          className={`fam-bt${ferramenta === 'pincel' ? ' on' : ''}`}
          title={t('fame_ferr_pincel_dica')}
          onClick={() => set({ ferramentaMaterial: 'pincel', modo3d: 'material_conta_gotas' })}
        >
          {t('fame_ferr_pincel')}
        </button>
        <button
          type="button"
          className={`fam-bt${ferramenta === 'conta_gotas' ? ' on' : ''}`}
          title={t('fame_ferr_conta_gotas_dica')}
          onClick={() => set({ ferramentaMaterial: 'conta_gotas', modo3d: 'material_conta_gotas' })}
        >
          {t('fame_ferr_conta_gotas')}
        </button>
      </div>
      <Alternar checked={materialNaFace} onChange={(v) => set({ materialNaFace: v })}>{t('fame_mat_so_face')}</Alternar>
      <div className="fam-cx-acoes-lin">
        <button
          type="button"
          className={`fam-bt${modo3d === 'material_conta_gotas' ? ' on' : ''}`}
          title={t('fame_ferr_material_dica')}
          onClick={() => set({ modo3d: modo3d === 'material_conta_gotas' ? 'selecionar' : 'material_conta_gotas', ferramentaMaterial: 'pincel' })}
        >
          {t('fame_ferr_material')}
        </button>
      </div>
    </div>
  );
}

export function SecaoAcabFita(): ReactElement {
  const { t } = useT();
  const fitas = useFamilia((s) => s.catalogo.fitas);
  const fitaAtiva = useFamilia((s) => s.fitaAtiva);
  const modo3d = useFamilia((s) => s.modo3d);
  const sel = useFamilia((s) => s.sel);
  const eixo = useFamilia((s) => s.historico.atual.pecas.find((p) => p.id === s.sel)?.eixo) ?? 'z';
  const set = useFamilia.getState().set;
  const aplicarPreset = (preset: PresetFita): void => {
    if (sel === null) return;
    executarPeca(t('fame_ferr_fita'), (f) => definirFitaPreset(f, sel, preset, fitaAtiva));
  };

  return (
    <div className="fam-grp">
      <div className="fam-gh">{t('famc_acab_fita')}</div>
      <div className="fam-hint">{t('fame_fita_dica')}</div>
      {fitas.length > 0 && (
        <LinhaSelect
          id="acab-fita-ativa"
          rotulo={t('fame_fita_ativa')}
          valor={fitaAtiva}
          opcoes={fitas.map((f): [string, string] => [f.id, f.nome])}
          onChange={(v) => set({ fitaAtiva: v })}
        />
      )}
      {sel !== null && (
        <div className="fam-cx-acoes-lin">
          <Botao onClick={() => aplicarPreset('quatro_lados')}>{t('fame_fita_4lados')}</Botao>
          <Botao onClick={() => aplicarPreset('so_frente')}>{t(ROTULO_DO_PADRAO[eixo].so_frente)}</Botao>
          <Botao onClick={() => aplicarPreset('frente_laterais')}>{t(ROTULO_DO_PADRAO[eixo].frente_laterais)}</Botao>
        </div>
      )}
      <div className="fam-cx-acoes-lin">
        <button
          type="button"
          className={`fam-bt${modo3d === 'fita_borda' ? ' on' : ''}`}
          title={t('fame_ferr_fita_dica')}
          onClick={() => set({ modo3d: modo3d === 'fita_borda' ? 'selecionar' : 'fita_borda' })}
        >
          {t('fame_ferr_fita')}
        </button>
      </div>
    </div>
  );
}
