import { useState, type ReactElement } from 'react';
import type { Id, Material, ResumoUsoMaterial } from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { Botao } from '../kit/index.ts';
import { SeletorMateriais } from './SeletorMateriais.tsx';
import './materiaisPro.css';

export interface ContaGotasPainelProps {
  resumo: ResumoUsoMaterial;
  nomeMaterial: string;
  /** Alvo clicado é bloco/componente (a cópia vale só para a instância). */
  readOnly?: boolean;
  /** Biblioteca única para o "Substituir por outro". */
  materiais: readonly Material[];
  usados: ReadonlySet<Id>;
  /** Há elementos selecionados (habilita "só nos selecionados"). */
  selecionados: number;
  onEditar: () => void;
  onTornarUnico: (escopo: 'elemento' | 'face') => void;
  onSubstituir: (material: Material, soSelecionados: boolean) => void;
  onSelecionarTodos: () => void;
  onDesfazer?: () => void;
}

/**
 * Painel do material capturado pelo conta-gotas (3D normal, Render e editor de móveis): contagem de faces, elementos
 * e pavimentos e as ações Editar, Tornar único, Substituir e Selecionar todos que usam.
 */
export function ContaGotasPainel({
  resumo,
  nomeMaterial,
  readOnly = false,
  materiais,
  usados,
  selecionados,
  onEditar,
  onTornarUnico,
  onSubstituir,
  onSelecionarTodos,
  onDesfazer,
}: ContaGotasPainelProps): ReactElement {
  const { t } = useT();
  const [aberto, setAberto] = useState<'unico' | 'subst' | null>(null);
  const [soSel, setSoSel] = useState(false);
  return (
    <div className="cg-painel" data-testid="conta-gotas-painel">
      <p className="cg-resumo" role="status">
        <strong>{nomeMaterial}</strong>
        <br />
        {t('matpro_uso_resumo', { faces: resumo.faces, elementos: resumo.elementos, pavimentos: resumo.pavimentos })}
      </p>
      <div className="cg-acoes">
        <Botao variante="small" onClick={onEditar} data-acao="editar">
          {t('matpro_editar')}
        </Botao>
        <Botao variante="small" disabled={readOnly} ligado={aberto === 'unico'} onClick={() => setAberto(aberto === 'unico' ? null : 'unico')} data-acao="unico">
          {t('matpro_tornar_unico')}
        </Botao>
        <Botao variante="small" disabled={readOnly} ligado={aberto === 'subst'} onClick={() => setAberto(aberto === 'subst' ? null : 'subst')} data-acao="substituir">
          {t('matpro_substituir')}
        </Botao>
        <Botao variante="small" onClick={onSelecionarTodos} data-acao="selecionar">
          {t('matpro_selecionar_todos')}
        </Botao>
        {onDesfazer ? (
          <Botao variante="small" onClick={onDesfazer} data-acao="desfazer">
            {t('matpro_desfazer')}
          </Botao>
        ) : null}
      </div>
      {aberto === 'unico' ? (
        <div className="cg-sub" data-testid="conta-gotas-unico">
          <Botao
            variante="small"
            onClick={() => {
              onTornarUnico('elemento');
              setAberto(null);
            }}
          >
            {t('matpro_unico_elemento')}
          </Botao>
          <Botao
            variante="small"
            onClick={() => {
              onTornarUnico('face');
              setAberto(null);
            }}
          >
            {t('matpro_unico_face')}
          </Botao>
        </div>
      ) : null}
      {aberto === 'subst' ? (
        <div className="cg-sub" data-testid="conta-gotas-substituir">
          <div className="cg-acoes">
            <Botao variante="small" ligado={!soSel} onClick={() => setSoSel(false)}>
              {t('matpro_subst_todos', { n: resumo.elementos })}
            </Botao>
            <Botao variante="small" ligado={soSel} disabled={selecionados === 0} onClick={() => setSoSel(true)}>
              {t('matpro_subst_sel', { n: selecionados })}
            </Botao>
          </div>
          <SeletorMateriais
            materiais={materiais}
            usados={usados}
            compacto
            altura={220}
            onEscolher={(m) => {
              onSubstituir(m, soSel);
              setAberto(null);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
