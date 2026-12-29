import { useState, type ReactElement } from 'react';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { Lista } from '../kit/index.ts';
import type { ChaveModelo } from './modelosBase.ts';
import {
  definirDisciplinaDaFamilia,
  disciplinaEfetivaDaFamilia,
  opcoesDisciplinaDaFamilia,
} from './familiaDisciplina.ts';
import { mostrarSistemas } from './camadas.ts';
import { useFamilia } from './familiaStore.ts';
import './familiaCorpo.css';

/*
 * Seletor da disciplina da família (0.2.9) no painel de propriedades do editor de famílias. A disciplina da família vale
 * para os componentes dela no projeto; as do projeto só entram na lista quando o editor está aberto sobre um projeto.
 */

/** Rótulo traduzido de cada disciplina embutida (as do projeto usam o nome declarado por ele). */
export const ROTULO_DISCIPLINA_FAMILIA: Readonly<Record<string, ChaveModelo>> = {
  arquitetura: 'galeria_disc_arquitetura',
  hidrossanitario: 'galeria_disc_hidrossanitario',
  eletrico: 'galeria_disc_eletrico',
  hvac: 'galeria_disc_hvac',
  estrutura: 'galeria_disc_estrutura',
};

export interface ListaDisciplinaDaFamiliaProps {
  valor: string;
  opcoes: ReadonlyArray<{ valor: string; rotulo: string }>;
  onChange: (valor: string) => void;
  id?: string;
}

/** Parte visual do seletor (lista do kit), separada do estado para os testes de renderização. */
export function ListaDisciplinaDaFamilia({ valor, opcoes, onChange, id = 'fam-disciplina' }: ListaDisciplinaDaFamiliaProps): ReactElement {
  const { t } = useT();
  return (
    <div className="fam-grp">
      <div className="fam-gh">{t('fam_ui_disciplina_titulo')}</div>
      <div className="fam-row">
        <label htmlFor={id}>{t('fam_ui_disciplina_rotulo')}</label>
        <Lista id={id} value={valor} opcoes={opcoes} onChange={onChange} ajustar />
      </div>
      <div className="fam-hint">{t('fam_ui_disciplina_dica')}</div>
    </div>
  );
}

/** Painel ligado ao editor: lê a família e o projeto abertos e grava a escolha numa transação (um desfazer). */
export function FamiliaDisciplina(): ReactElement | null {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const nivel = useFamilia((s) => s.nivel);
  const projeto = useProject();
  const valor = disciplinaEfetivaDaFamilia(familia);
  const [erro, setErro] = useState<string | null>(null);
  if (!mostrarSistemas(familia.categoria, nivel)) return null;

  const opcoes = opcoesDisciplinaDaFamilia(projeto).map((o) => {
    const chave = ROTULO_DISCIPLINA_FAMILIA[o.id];
    return { valor: o.id, rotulo: chave === undefined ? o.nome : t(chave) };
  });
  // Família importada de outro projeto pode trazer uma disciplina que este projeto não declara: mostra o id em vez de sumir.
  if (!opcoes.some((o) => o.valor === valor)) opcoes.push({ valor, rotulo: valor });

  const escolher = (id: string): void => {
    const motivo = useFamilia.getState().executar(t('fam_ui_disciplina_acao'), (f) => definirDisciplinaDaFamilia(f, id));
    setErro(motivo);
  };

  return (
    <>
      <ListaDisciplinaDaFamilia valor={valor} opcoes={opcoes} onChange={escolher} />
      {erro !== null && <div className="fam-aviso-erro" role="alert">{erro}</div>}
    </>
  );
}
