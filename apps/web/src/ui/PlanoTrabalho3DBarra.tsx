import type { ReactElement } from 'react';
import { MODOS_DAS_FERRAMENTAS, type ModoPlano3D, type ToolId } from '@hestia/tools';
import {
  configPlano3d,
  definirGradePlano3d,
  definirModoPlano3d,
  definirNivelDoPlano3d,
  fixarFacePlano3d,
  guardarPlanoLivre3d,
  iniciarTresPontosPlano3d,
  levantarPlano3d,
  olharDeFrentePlano3d,
  planoNoEixo3d,
  useCapturaPlano3d,
  usarPlanoGuardado3d,
} from '../editor/plano3d.ts';
import { useT } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Botao, ListaSuspensa, Segmentado } from './kit/index.ts';
import { useInsercaoBloco } from './viewport/inserirBloco.ts';

/*
 * Barra do plano de trabalho 3D (0.2.9): nível ativo (padrão) | face sob o cursor | outro nível (lista) | livre. Aparece no 3D enquanto
 * uma ferramenta de desenho ou a inserção da Biblioteca está ativa. A grade e o indicador do plano são desenhados na cena.
 *
 * Livre (proposta/plano-trabalho-3d): uma segunda linha cria o plano (Em pé, 3 pontos, X/Y/Z), gira a câmera para ele (De frente),
 * escolhe a grade e guarda o plano para voltar a ele. Com Face, "Fixar face" transforma a face apontada num plano livre.
 */

/** Passos da grade do plano livre (m). */
const GRADES = [0, 0.01, 0.05, 0.1, 0.5] as const;

export function PlanoTrabalho3DBarra({ niveis }: { niveis: readonly { id: string; name: string }[] }): ReactElement {
  const { t } = useT();
  useUi((s) => s.options.plano3d); // reage à troca de modo
  const capturando = useCapturaPlano3d((s) => s.pontos !== null);
  const cfg = configPlano3d();
  const mm = (m: number): string => (m >= 0.1 ? `${Math.round(m * 100)} cm` : `${Math.round(m * 1000)} mm`);
  return (
    <div className="plano3d-barra" data-testid="plano3d-barra" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onPointerMove={(e) => e.stopPropagation()}>
      <Segmentado<ModoPlano3D>
        ariaLabel={t('eds_plano3d_aria')}
        value={cfg.modo}
        opcoes={[
          { valor: 'nivel', rotulo: t('eds_plano3d_btn_nivel'), titulo: t('eds_plano3d_modo_nivel') },
          { valor: 'face', rotulo: t('eds_plano3d_btn_face'), titulo: t('eds_plano3d_modo_face') },
          { valor: 'outroNivel', rotulo: t('eds_plano3d_btn_outro'), titulo: t('eds_plano3d_modo_outro') },
          { valor: 'livre', rotulo: t('eds_plano3d_btn_livre'), titulo: t('eds_plano3d_modo_livre') },
        ]}
        onChange={definirModoPlano3d}
      />
      {cfg.modo === 'face' && (
        <Botao variante="small" title={t('eds_plano3d_fixar_titulo')} data-testid="plano3d-fixar" onClick={() => fixarFacePlano3d()}>
          {t('eds_plano3d_fixar')}
        </Botao>
      )}
      {cfg.modo === 'livre' && (
        <div className="plano3d-livre" data-testid="plano3d-livre">
          <Botao variante="small" title={t('eds_plano3d_empe_titulo')} data-testid="plano3d-empe" ligado={cfg.livre?.origem === 'emPe'} onClick={() => levantarPlano3d()}>
            {t('eds_plano3d_empe')}
          </Botao>
          <Botao variante="small" title={t('eds_plano3d_3p_titulo')} data-testid="plano3d-3p" ligado={capturando || cfg.livre?.origem === 'tresPontos'} onClick={() => iniciarTresPontosPlano3d()}>
            {t('eds_plano3d_3p')}
          </Botao>
          <span className="plano3d-eixos" role="group" aria-label={t('eds_plano3d_eixo_aria')}>
            {(['x', 'y', 'z'] as const).map((eixo) => (
              <Botao
                key={eixo}
                variante="small"
                title={t('eds_plano3d_eixo_titulo', { eixo: eixo.toUpperCase() })}
                data-testid={`plano3d-eixo-${eixo}`}
                ligado={cfg.livre?.origem === 'eixo' && cfg.livre.eixo === eixo}
                onClick={() => planoNoEixo3d(eixo)}
              >
                {eixo.toUpperCase()}
              </Botao>
            ))}
          </span>
          <Botao variante="small" title={t('eds_plano3d_frente_titulo')} data-testid="plano3d-frente" disabled={!cfg.livre} onClick={() => olharDeFrentePlano3d()}>
            {t('eds_plano3d_frente')}
          </Botao>
          <ListaSuspensa
            ariaLabel={t('eds_plano3d_grade_aria')}
            value={String(cfg.gradeM ?? 0)}
            opcoes={GRADES.map((g) => ({ valor: String(g), rotulo: g === 0 ? t('eds_plano3d_grade_sem') : mm(g) }))}
            onChange={(v) => definirGradePlano3d(Number(v))}
          />
          <Botao variante="small" title={t('eds_plano3d_guardar_titulo')} data-testid="plano3d-guardar" disabled={!cfg.livre} onClick={() => guardarPlanoLivre3d()}>
            {t('eds_plano3d_guardar')}
          </Botao>
          {(cfg.guardados?.length ?? 0) > 0 && (
            <ListaSuspensa
              ariaLabel={t('eds_plano3d_guardados_aria')}
              value={cfg.livre?.nome ?? ''}
              opcoes={[
                ...(cfg.livre?.nome ? [] : [{ valor: '', rotulo: '—' }]),
                ...(cfg.guardados ?? []).map((g) => ({ valor: g.nome ?? '', rotulo: t('eds_plano3d_guardado_item', { n: g.nome ?? '' }) })),
              ]}
              onChange={(v) => { if (v) usarPlanoGuardado3d(v); }}
            />
          )}
        </div>
      )}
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
