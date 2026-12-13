import { modelosDePartida, BIBLIOTECA_BASE, type Familia } from '@hestia/model';
import { useMemo, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Botao, CampoTexto, Dica } from '../kit/index.ts';
import { normalizarTexto } from './familiaNovo.ts';
import { useFamilia } from './familiaStore.ts';
import { Janela } from './FamiliaJanela.tsx';
import { aplicarPecaDaBiblioteca, pecasDaBiblioteca, type PecaDaBiblioteca } from './trocarPeca.ts';

/*
 * Diálogo "Trocar peça…" (botão direito numa peça): lista as peças da biblioteca e dos modelos de partida, com busca, e
 * troca a peça selecionada mantendo o id e a posição. A família em edição não é tocada fora de um passo de desfazer.
 */

/** Limite de linhas desenhadas de uma vez; a busca acha o resto. */
const LIMITE = 200;

function combina(opcao: PecaDaBiblioteca, termos: readonly string[]): boolean {
  if (termos.length === 0) return true;
  const texto = normalizarTexto(`${opcao.peca.nome} ${opcao.familiaNome} ${opcao.peca.papel}`);
  return termos.every((t) => texto.includes(t));
}

export function FamiliaTrocarPeca(): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const sel = useFamilia((s) => s.sel);
  const [busca, setBusca] = useState('');
  const opcoes = useMemo(() => pecasDaBiblioteca([...BIBLIOTECA_BASE, ...modelosDePartida()]), []);
  const termos = useMemo(() => normalizarTexto(busca).split(/\s+/).filter((x) => x !== ''), [busca]);
  const lista = useMemo(() => opcoes.filter((o) => combina(o, termos)).slice(0, LIMITE), [opcoes, termos]);

  const trocar = (opcao: PecaDaBiblioteca): void => {
    if (sel === null) return;
    const motivo = useFamilia.getState().executar(t('cr_menu_trocar'), (f: Familia) => {
      const resultado = aplicarPecaDaBiblioteca(f, sel, opcao);
      if (resultado === 'ok') return null;
      return resultado === 'sem_peca' ? t('cr_trocar_sem_selecao') : t('cr_trocar_vazio');
    });
    if (motivo === null) useFamilia.getState().set({ dialogo: null });
  };

  return (
    <Janela titulo={t('cr_trocar_titulo')} larga>
      {sel === null ? (
        <Dica>{t('cr_trocar_sem_selecao')}</Dica>
      ) : (
        <>
          <div className="fam-troca-busca">
            <CampoTexto
              value={busca}
              onCommit={setBusca}
              onChange={setBusca}
              placeholder={t('cr_trocar_busca')}
              ariaLabel={t('cr_trocar_busca')}
              dataAutofocus
            />
          </div>
          {lista.length === 0 ? (
            <Dica>{t('cr_trocar_vazio')}</Dica>
          ) : (
            <ul className="fam-troca-lista">
              {lista.map((o) => (
                <li key={o.chave} className="fam-troca-item">
                  <span className="fam-troca-nome">{o.peca.nome}</span>
                  <span className="fam-mut">{o.familiaNome} · {o.peca.papel}</span>
                  <Botao variante="small" onClick={() => trocar(o)}>{t('cr_trocar_aplicar')}</Botao>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Janela>
  );
}
