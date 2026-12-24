import { useState, type ReactElement } from 'react';
import type { ElementoEstrutural, Id, Project, ProjectStore } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { useT } from '../editor/i18n.ts';
import {
  editarMarcaEstrutural,
  elementosParaTrocarMarca,
  rotuloElementoMarca,
  trocarMarcasEstruturais,
  validarMarcaEstrutural,
} from '../editor/marcasEstruturais.ts';
import { Alternar, Botao, Lista } from './kit/index.ts';
import { Row, TextField } from './fields.tsx';
import './MarcaEstruturalIdentity.css';

function common<T, K>(items: T[], get: (t: T) => K): { value: K; mixed: boolean } {
  const first = get(items[0]!);
  return { value: first, mixed: items.some((x) => get(x) !== first) };
}

/** Marca exibida no campo: a estrutural (`marca`) ou, em projeto antigo, o `mark` que ainda sai nas folhas. */
function marcaDeExibicao(e: ElementoEstrutural): string {
  const marca = typeof e.marca === 'string' ? e.marca : '';
  if (marca.trim() !== '') return marca;
  return typeof (e as { mark?: unknown }).mark === 'string' ? (e as { mark: string }).mark : '';
}

/**
 * Grava a marca editada nas peças selecionadas num único passo de desfazer. Ao apagar, limpa também o `mark` antigo
 * para o campo ficar vazio e a folha deixar de exibir o texto antigo; só as peças editadas são tocadas.
 */
export function aplicarMarcaEstrutural(
  store: Pick<ProjectStore, 'exec'>,
  ids: Id[],
  valor: string,
): void {
  const alvo = valor.trim();
  store.exec({
    type: 'updateElements',
    ids,
    patch: {
      marca: alvo,
      marcaFixa: alvo !== '',
      ...(alvo === '' ? { mark: '' } : {}),
    },
  });
}

/**
 * Campo Marca do grupo Identidade para elementos estruturais: edição manual com validação de unicidade (sugerindo a
 * próxima livre), marca fixa automática, caixa "Fixar marca" e troca de marcas com outro elemento do mesmo tipo.
 */
export function MarcaEstruturalIdentity({
  items,
  fieldId,
  project,
}: {
  items: ElementoEstrutural[];
  fieldId: string;
  project: Project;
}): ReactElement {
  const { t } = useT();
  const [erro, setErro] = useState('');
  const [reset, setReset] = useState(0);
  const [trocarAberto, setTrocarAberto] = useState(false);
  if (items.length === 0) return <></>;
  const ids = items.map((e) => e.id);
  const marca = common(items, marcaDeExibicao);
  const fixa = common(items, (e) => e.marcaFixa === true);
  const single = items.length === 1 ? items[0]! : null;

  const commitMarca = (valor: string): void => {
    const alvo = valor.trim();
    if (single) {
      const r = editarMarcaEstrutural(single.id, alvo, project);
      if (!r.ok && r.conflito) {
        setErro(t('rnm_erro_duplicada', {
          marca: alvo,
          elemento: rotuloElementoMarca(project, r.conflito),
          sugestao: r.sugestao ?? '',
        }));
        setReset((n) => n + 1);
        return;
      }
      setErro('');
      return;
    }
    const ignorar = new Set(ids);
    for (const e of items) {
      const r = validarMarcaEstrutural(project, e.id, alvo);
      if (!r.ok && r.conflito) {
        // Marca repetida também entre os próprios elementos selecionados.
        const conflito = r.conflito ?? items.find((x) => x.id !== e.id) ?? e;
        setErro(t('rnm_erro_duplicada', {
          marca: alvo,
          elemento: rotuloElementoMarca(project, conflito),
          sugestao: r.sugestao ?? '',
        }));
        setReset((n) => n + 1);
        return;
      }
    }
    if (alvo !== '' && items.length > 1) {
      const conflito = items.find((e) => (e.marca ?? '').trim() === alvo) ?? items[0]!;
      setErro(t('rnm_erro_duplicada', {
        marca: alvo,
        elemento: rotuloElementoMarca(project, conflito),
        sugestao: rotuloElementoMarca(project, items[0]!),
      }));
      setReset((n) => n + 1);
      return;
    }
    setErro('');
    aplicarMarcaEstrutural(editor.store, [...ignorar], alvo);
  };

  const alternarFixa = (v: boolean): void => {
    editor.store.exec({ type: 'updateElements', ids: [...ids], patch: { marcaFixa: v } });
  };

  const alvosTroca = single ? elementosParaTrocarMarca(project, single.id) : [];

  return (
    <>
      <Row label={t('prd_fld_mark')} htmlFor={fieldId}>
        <TextField
          key={`${fieldId}-${reset}`}
          id={fieldId}
          value={marca.value}
          mixed={marca.mixed}
          invalid={erro !== ''}
          describedBy={erro !== '' ? `${fieldId}-erro` : undefined}
          onCommit={commitMarca}
        />
      </Row>
      <Row label={t('rnm_fixar')} htmlFor={`${fieldId}-fixa`}>
        <Alternar
          id={`${fieldId}-fixa`}
          checked={fixa.mixed ? false : fixa.value}
          mixed={fixa.mixed}
          ariaLabel={t('rnm_fixar')}
          onChange={alternarFixa}
        />
      </Row>
      {single ? (
        <>
          <Row label={t('rnm_trocar_com')} htmlFor={`${fieldId}-trocar`}>
            <Botao
              id={`${fieldId}-trocar`}
              variante="small"
              onClick={() => setTrocarAberto((v) => !v)}
            >
              {t('rnm_trocar')}
            </Botao>
          </Row>
          {trocarAberto ? (
            alvosTroca.length === 0 ? (
              <div className="mei-aviso">{t('rnm_trocar_vazio')}</div>
            ) : (
              <Row label={t('rnm_trocar_com')} htmlFor={`${fieldId}-trocar-alvo`}>
                <Lista
                  id={`${fieldId}-trocar-alvo`}
                  ariaLabel={t('rnm_trocar_com')}
                  value=""
                  opcoes={alvosTroca.map((e) => ({ valor: e.id, rotulo: rotuloElementoMarca(project, e) }))}
                  onChange={(outro) => {
                    if (trocarMarcasEstruturais(single.id, outro, project)) {
                      setErro('');
                      setTrocarAberto(false);
                    }
                  }}
                />
              </Row>
            )
          ) : null}
        </>
      ) : null}
      {erro ? <div id={`${fieldId}-erro`} className="mei-erro" role="alert">{erro}</div> : null}
    </>
  );
}
