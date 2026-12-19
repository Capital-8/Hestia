import type { ReactElement } from 'react';
import { temOpcoesDeMovel } from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { Icon } from '../Icon.tsx';
import { ICONE_FORMA, ROTULO_FORMA, selecionarCorpo, useCorpoSel } from './familiaCorpo.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';

/** Lista de corpos no navegador da família (ícone por forma). Selecionar aqui seleciona o corpo no painel de propriedades. */
export function FamiliaCorpoLista({ avancado }: { avancado: boolean }): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const res = useResolucao();
  // Gerador de móvel: só os corpos ativos para as opções escolhidas (o resto fica escondido, sem sumir da família).
  const ativos = temOpcoesDeMovel(familia) ? new Set((res.corpos ?? []).map((c) => c.id)) : null;
  const corpos = (familia.corpos ?? []).filter((c) => ativos === null || ativos.has(c.id));
  const selecionado = useCorpoSel((s) => s.id);
  if (!avancado && corpos.length === 0) return <></>;
  return (
    <>
      <li className="h">▾ {t('fam_corpo_lista_titulo', { n: corpos.length })}</li>
      {corpos.length === 0 && (
        <li className="l2"><span className="fam-mut">{t('fam_corpo_lista_vazio')}</span></li>
      )}
      {corpos.map((c) => {
        const forma = `${t(ROTULO_FORMA[c.forma.tipo])}${c.vazio ? ` · ${t('fam_corpo_vazio_tag')}` : ''}`;
        return (
          <li key={c.id} className={`l2 fam-corpo-li${c.id === selecionado ? ' sel' : ''}`} title={avancado ? `${c.nome} · ${forma}` : c.nome} onClick={() => selecionarCorpo(c.id)}>
            <Icon name={ICONE_FORMA[c.forma.tipo]} size={14} />
            <span className="fam-corpo-nome" title={c.nome}>{c.nome}</span>
            {avancado && <span className="fam-mut">{forma}</span>}
          </li>
        );
      })}
    </>
  );
}
