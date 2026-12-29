import type { ReactElement } from 'react';
import { MODOS_DAS_FERRAMENTAS, type ModoPlano3D, type ToolId } from '@hestia/tools';
import { configPlano3d, definirModoPlano3d, definirNivelDoPlano3d } from '../editor/plano3d.ts';
import { useT } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { ListaSuspensa, Segmentado } from './kit/index.ts';
import { useInsercaoBloco } from './viewport/inserirBloco.ts';

/*
 * Barra do plano de trabalho 3D (0.2.9): nível ativo (padrão) | face sob o cursor | outro nível (lista). Aparece no 3D enquanto uma
 * ferramenta de desenho ou a inserção da Biblioteca está ativa. A grade e o indicador do plano são desenhados na cena.
 */

export function PlanoTrabalho3DBarra({ niveis }: { niveis: readonly { id: string; name: string }[] }): ReactElement {
  const { t } = useT();
  useUi((s) => s.options.plano3d); // reage à troca de modo
  const cfg = configPlano3d();
  return (
    <div className="plano3d-barra" data-testid="plano3d-barra" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onPointerMove={(e) => e.stopPropagation()}>
      <Segmentado<ModoPlano3D>
        ariaLabel={t('eds_plano3d_aria')}
        value={cfg.modo}
        opcoes={[
          { valor: 'nivel', rotulo: t('eds_plano3d_btn_nivel'), titulo: t('eds_plano3d_modo_nivel') },
          { valor: 'face', rotulo: t('eds_plano3d_btn_face'), titulo: t('eds_plano3d_modo_face') },
          { valor: 'outroNivel', rotulo: t('eds_plano3d_btn_outro'), titulo: t('eds_plano3d_modo_outro') },
        ]}
        onChange={definirModoPlano3d}
      />
      {cfg.modo === 'outroNivel' && (
        <ListaSuspensa
          ariaLabel={t('eds_plano3d_nivel_aria')}
          value={cfg.nivelId ?? ''}
          opcoes={niveis.map((n) => ({ valor: n.id, rotulo: n.name }))}
          onChange={definirNivelDoPlano3d}
        />
      )}
    </div>
  );
}

/** Há uma ferramenta que desenha no 3D ou uma inserção da Biblioteca ativa? (a barra, a grade e as cotas só existem então) */
export function useDesenhandoNo3d(): boolean {
  const inserindo = useInsercaoBloco((s) => s.ativo !== null);
  const tool = useUi((s) => s.tool) as ToolId;
  // Mover e Copiar trabalham na 3D sem plano de desenho.
  return inserindo || (tool !== 'select' && tool !== 'move' && tool !== 'copy' && MODOS_DAS_FERRAMENTAS[tool]?.tresD === 'sim');
}

/** A barra só aparece no 3D com uma ferramenta que desenha no 3D ou uma inserção da Biblioteca ativa. */
export function PlanoBarra({ niveis }: { niveis: readonly { id: string; name: string }[] }): ReactElement | null {
  const desenhando = useDesenhandoNo3d();
  if (!desenhando) return null;
  return <PlanoTrabalho3DBarra niveis={niveis} />;
}
