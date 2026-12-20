import {
  desvincularSimbolo, duplicarSimboloPadrao, renomearSimbolo, restaurarSimboloPadrao, vincularSimbolo,
  type ConjuntoSimbolos, type DesenhoSimbolo, type VinculoSimbolo,
} from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { Aviso, Botao, CampoTexto, Lista } from '../../kit/index.ts';

/*
 * Biblioteca do usuário no conjunto: duplicar um símbolo do conjunto padrão, renomear, restaurar o padrão e vincular
 * o desenho a outras famílias ou tipos. Tudo gravado pelo modelo (um passo de desfazer por mudança).
 */

export interface EditorSimboloBibliotecaProps {
  conjunto: ConjuntoSimbolos;
  chaveAtual: string;
  desenho: DesenhoSimbolo;
  familias: readonly { id: string; nome: string }[];
  tipos?: readonly string[];
  desabilitado?: boolean;
  aoMudarConjunto: (novo: ConjuntoSimbolos) => void;
}

export function EditorSimboloBiblioteca({ conjunto, chaveAtual, desenho, familias, tipos, desabilitado, aoMudarConjunto }: EditorSimboloBibliotecaProps): ReactElement {
  const { t } = useT();
  const [aviso, setAviso] = useState<string | null>(null);
  const [familiaSel, setFamiliaSel] = useState(familias[0]?.id ?? '');
  const [tipoSel, setTipoSel] = useState('');
  const familiaEfetiva = familias.some((f) => f.id === familiaSel) ? familiaSel : (familias[0]?.id ?? '');

  const duplicar = (): void => {
    const res = duplicarSimboloPadrao(conjunto, chaveAtual, desenho.nome);
    if (!res) { setAviso(t('es_erro_conteudo')); return; }
    setAviso(null);
    aoMudarConjunto(res);
  };

  const renomear = (nome: string): void => {
    const limpo = nome.trim();
    if (limpo === '' || limpo === desenho.nome) return;
    aoMudarConjunto(renomearSimbolo(conjunto, desenho.id, limpo));
  };

  const restaurar = (): void => {
    setAviso(null);
    aoMudarConjunto(restaurarSimboloPadrao(conjunto, chaveAtual));
  };

  const vincular = (): void => {
    if (familiaEfetiva === '') return;
    const vinculo: VinculoSimbolo = { familiaId: familiaEfetiva, ...(tipoSel.trim() !== '' ? { tipoId: tipoSel.trim() } : {}) };
    aoMudarConjunto(vincularSimbolo(conjunto, chaveAtual, vinculo));
  };

  const vinculos = desenho.vinculos ?? [];
  return (
    <div className="ed-biblioteca">
      <div className="ed-subtitulo">{t('es_biblioteca')}</div>
      <p className="ed-dica">{t('es_duplicar_padrao_dica')}</p>
      <div className="ed-botoes">
        <Botao variante="small" disabled={desabilitado} onClick={duplicar}>{t('es_duplicar_padrao')}</Botao>
        <Botao variante="small" disabled={desabilitado} onClick={restaurar}>{t('es_restaurar_padrao')}</Botao>
      </div>
      <label className="ed-campo">
        <span className="ed-rotulo">{t('es_renomear')}</span>
        <CampoTexto value={desenho.nome} disabled={desabilitado} onCommit={renomear} />
      </label>
      <div className="ed-subtitulo">{t('es_vincular')}</div>
      <div className="ed-grade">
        <div className="ed-campo">
          <span className="ed-rotulo">{t('es_familia')}</span>
          <Lista
            value={familiaEfetiva}
            disabled={desabilitado || familias.length === 0}
            opcoes={familias.map((f) => ({ valor: f.id, rotulo: f.nome }))}
            onChange={setFamiliaSel}
            ariaLabel={t('es_familia')}
          />
        </div>
        {tipos && tipos.length > 0 ? (
          <div className="ed-campo">
            <span className="ed-rotulo">{t('es_tipo')}</span>
            <Lista
              value={tipoSel}
              disabled={desabilitado}
              opcoes={[{ valor: '', rotulo: t('es_situacao_nenhuma') }, ...tipos.map((x) => ({ valor: x, rotulo: x }))]}
              onChange={setTipoSel}
              ariaLabel={t('es_tipo')}
            />
          </div>
        ) : (
          <label className="ed-campo">
            <span className="ed-rotulo">{t('es_tipo')}</span>
            <CampoTexto value={tipoSel} disabled={desabilitado} onCommit={setTipoSel} />
          </label>
        )}
      </div>
      <Botao variante="small" disabled={desabilitado || familiaEfetiva === ''} onClick={vincular}>{t('es_vincular_acao')}</Botao>
      <div className="ed-subtitulo">{t('es_vinculos')}</div>
      {vinculos.length === 0 ? <p className="ed-dica">{t('es_nenhum_vinculo')}</p> : (
        <ul className="ed-lista-vinculos">
          {vinculos.map((v) => (
            <li key={`${v.familiaId}#${v.tipoId ?? ''}`} className="ed-linha">
              <span>{v.familiaId}{v.tipoId ? ` · ${v.tipoId}` : ''}</span>
              <Botao variante="small" disabled={desabilitado}
                onClick={() => aoMudarConjunto(desvincularSimbolo(conjunto, chaveAtual, v.familiaId, v.tipoId))}>
                {t('es_desvincular')}
              </Botao>
            </li>
          ))}
        </ul>
      )}
      {aviso && <Aviso nivel="erro">{aviso}</Aviso>}
    </div>
  );
}
