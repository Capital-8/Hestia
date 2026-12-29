import type { Familia } from '@hestia/model';
import { familiaDaBiblioteca } from '@hestia/model';
import { useEffect, useState, type ReactElement } from 'react';
import { editor, useProject } from '../../editor/controller.ts';
import { definirDisciplinaDaVistaAtiva } from '../../editor/ofertaDisciplina.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { disciplinaDaVistaAtiva } from '../../editor/viewVisibility.ts';
import { Dialog } from '../dialogs/Dialog.tsx';
import { Abas, Aviso, Botao, Rodape, Secao } from '../kit/index.ts';
import { PaletaKits } from './PaletaKits.tsx';
import { Miniatura } from '../PaletaMoveis.tsx';
import { desenharMiniatura } from '../familia/preaquecerGaleria.ts';
import { aparelhoLiberadoNaDisciplina, DISCIPLINA_HIDRAULICA, IDS_DA_PALETA, iniciarInsercaoDeAparelho, PALETA_APARELHOS, ultimoAparelho } from './aparelhoSanitario.ts';
import './aparelhoSanitario.css';

/**
 * Paleta "Aparelho sanitário" (ficha M44): os aparelhos e equipamentos hidráulicos em quatro grupos, com a miniatura da Biblioteca. Clicar
 * num cartão fecha a paleta e entra na inserção ao vivo (R gira, Esc cancela); o último aparelho fica no alto para repetir com 1 clique.
 * Fora da disciplina Hidrossanitário a paleta oferece "Mudar para Hidrossanitário".
 */
export function PaletaAparelhos(): ReactElement {
  const { t } = useT();
  const p = useProject();
  const view = useUi((s) => s.view);
  const levelId = useUi((s) => s.levelId);
  const planKind = useUi((s) => s.planKind);
  const planViewId = useUi((s) => s.planViewId);
  const sectionId = useUi((s) => s.sectionId);
  const view3dViewId = useUi((s) => s.view3dViewId);
  // Disciplina única da vista (decisão 0063): a das propriedades dela; 3D sem disciplina mostra todas.
  const daVista = disciplinaDaVistaAtiva(p, { view, levelId, planKind, planViewId, sectionId, view3dViewId });
  const liberado = aparelhoLiberadoNaDisciplina(null, daVista === 'todas' ? null : daVista);
  const fechar = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const familiaDe = (id: string): Familia | undefined => p.componentFamilies?.[id] ?? familiaDaBiblioteca(id);
  const colocar = (id: string): void => {
    fechar();
    iniciarInsercaoDeAparelho(id, editor.store);
  };
  const [aba, setAba] = useState<string>('aparelhos');
  // Prepara as miniaturas em tarefas curtas (uma família por vez, as mais leves primeiro) e fora do clique: o cartão já
  // nasce com a elevação de peças e troca pela silhueta real assim que o cache avisa.
  useEffect(() => {
    let cancelado = false;
    let timer = 0;
    const familias = IDS_DA_PALETA
      .map((id) => familiaDe(id))
      .filter((f): f is Familia => f !== undefined)
      .sort((a, b) => (a.corpos?.length ?? 0) - (b.corpos?.length ?? 0));
    let i = 0;
    const passo = (): void => {
      if (cancelado || i >= familias.length) return;
      desenharMiniatura(familias[i]!);
      i += 1;
      if (i < familias.length) timer = window.setTimeout(passo, 0);
    };
    timer = window.setTimeout(passo, 0);
    return () => {
      cancelado = true;
      window.clearTimeout(timer);
    };
    // Só ao abrir a paleta: a família é a mesma da biblioteca/projeto; pré-aquecer de novo a cada edição do projeto seria desperdício.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const repetir = ultimoAparelho();
  const familiaRepetir = repetir === null ? undefined : familiaDe(repetir);
  return (
    <Dialog id="aparelho-sanitario" title={t('m44_titulo')} sub={t('m44_sub')} size="M" onClose={fechar} footer={<Rodape onFechar={fechar} />}>
      {liberado ? null : (
        <Aviso nivel="aviso">
          <div className="apar-ultimo">
            <span>{t('m44_outra_disciplina')}</span>
            <Botao variante="primary" onClick={() => { definirDisciplinaDaVistaAtiva(DISCIPLINA_HIDRAULICA); useUi.setState((s) => ({ previewTick: s.previewTick + 1 })); }}>{t('m44_mudar_disciplina')}</Botao>
          </div>
        </Aviso>
      )}
      <Abas ariaLabel={t('m44_titulo')} ativa={aba} onChange={setAba} abas={[{ id: 'aparelhos', rotulo: t('m44_aba_aparelhos') }, { id: 'kits', rotulo: t('m45_aba_kits') }]}>
      {aba === 'kits' ? <PaletaKits aoAplicar={fechar} /> : (<>
      {familiaRepetir ? (
        <div className="apar-ultimo" data-ultimo={familiaRepetir.id}>
          <span>{t('m44_ultimo')}</span>
          <Botao disabled={!liberado} onClick={() => colocar(familiaRepetir.id)}>{familiaRepetir.nome}</Botao>
        </div>
      ) : null}
      {PALETA_APARELHOS.map((g) => (
        <Secao key={g.id} titulo={t(g.rotulo)}>
          <div className="apar-grupo" data-grupo={g.id}>
            {g.familias.map((id) => {
              const familia = familiaDe(id);
              if (!familia) return null;
              return (
                <button key={id} type="button" className="apar-cartao" data-familia={id} disabled={!liberado} onClick={() => colocar(id)}>
                  <Miniatura familia={familia} imediata />
                  <span>{familia.nome}</span>
                </button>
              );
            })}
          </div>
        </Secao>
      ))}
      </>)}
      </Abas>
    </Dialog>
  );
}
