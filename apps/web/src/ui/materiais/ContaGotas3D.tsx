import { useEffect, useMemo, type ReactElement } from 'react';
import type * as THREE from 'three';
import { DEFAULT_MATERIALS, baseMaterialIdDe, listarMateriaisNaCena, type Material } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { t as traduzir } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Botao } from '../kit/index.ts';
import { ContaGotasPainel } from './ContaGotasPainel.tsx';
import { acaoSubstituir, acaoTornarUnico, elementosQueUsam, resumoDoConta } from './contaGotasAcoes.ts';
import { useContaGotas3d } from './contaGotas3dStore.ts';
import { desligarDestaque3d, ligarDestaque3d } from './destaque3d.ts';

/**
 * Conta-gotas do 3D normal: botão no canto da vista, painel do material capturado (contagem + ações) e destaque
 * verde em todas as superfícies do material enquanto o painel estiver aberto.
 */
export function ContaGotas3D({ scene }: { scene: THREE.Object3D }): ReactElement {
  const projeto = useProject();
  const ativo = useContaGotas3d((s) => s.ativo);
  const alvo = useContaGotas3d((s) => s.alvo);
  const selecionados = useUi((s) => s.selection.length);
  const resumo = useMemo(() => (alvo ? resumoDoConta(projeto, alvo.materialId) : null), [projeto, alvo]);
  const usados = useMemo(() => new Set(listarMateriaisNaCena(projeto).map((u) => u.materialId)), [projeto]);
  const materiais = useMemo<Material[]>(() => {
    const mapa = new Map<string, Material>();
    for (const m of DEFAULT_MATERIALS) mapa.set(m.id, m);
    for (const m of Object.values(projeto.materials)) mapa.set(m.id, m);
    return [...mapa.values()];
  }, [projeto.materials]);

  useEffect(() => {
    if (!alvo) return;
    ligarDestaque3d(scene, alvo.materialId, () => useUi.setState((s) => ({ previewTick: s.previewTick + 1 })));
    return () => {
      desligarDestaque3d(scene);
      useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
    };
  }, [scene, alvo]);

  const nome = alvo ? (projeto.materials[baseMaterialIdDe(alvo.materialId)]?.name ?? alvo.materialId) : '';
  const origem = alvo?.elementId && projeto.elements[alvo.elementId]?.kind === 'furniture' ? 'bloco' : 'projeto';
  return (
    <div className="cg3d-raiz" data-testid="conta-gotas-3d">
      <Botao
        variante="icon"
        icone="eyedropper"
        ligado={ativo}
        aria-label={traduzir('render.materials.eyedropper')}
        title={traduzir('render.materials.eyedropperTip')}
        onClick={() => useContaGotas3d.getState().definirAtivo(!ativo)}
      />
      {alvo && resumo ? (
        <div className="cg3d-painel">
          <Botao variante="small" onClick={() => useContaGotas3d.getState().limpar()}>
            ×
          </Botao>
          <ContaGotasPainel
            resumo={resumo}
            nomeMaterial={nome}
            materiais={materiais}
            usados={usados}
            selecionados={selecionados}
            onEditar={() => useUi.setState({ dialog: 'materials' })}
            onTornarUnico={(escopo) => {
              if (!alvo.elementId) return;
              const r = acaoTornarUnico(
                editor.store,
                { entityId: alvo.elementId, materialId: alvo.materialId, origem },
                escopo,
                (n) => traduzir('matpro_copia_nome', { name: n }),
              );
              if (r.materialId) useContaGotas3d.setState({ alvo: { ...alvo, materialId: r.materialId } });
            }}
            onSubstituir={(mat, soSel) => {
              const r = acaoSubstituir(editor.store, alvo.materialId, mat, soSel ? (useUi.getState().selection as string[]) : undefined);
              if (r.materialId) useContaGotas3d.setState({ alvo: { ...alvo, materialId: mat.id } });
            }}
            onSelecionarTodos={() => useUi.setState({ selection: elementosQueUsam(editor.project, alvo.materialId), selectedLevel: null })}
            onDesfazer={() => editor.undo()}
          />
        </div>
      ) : null}
    </div>
  );
}
