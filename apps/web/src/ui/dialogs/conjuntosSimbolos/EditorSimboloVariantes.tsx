import {
  chaveDeDesenho, comRegraDeVariante, criarVarianteSimbolo, semRegraDeVariante, type ConjuntoSimbolos, type DesenhoSimbolo,
  type RegraVarianteSimbolo, type SituacaoSimbolo,
} from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { Aviso, Botao, CampoNumero, CampoTexto, Lista } from '../../kit/index.ts';
import { chavesDeDesenhoDaFamilia, varianteDaChave } from './edicaoConjunto.ts';
import { OPCOES_SITUACAO } from './editorSimboloApoio.ts';

/*
 * Variantes do mesmo símbolo (teto, parede, piso; emergência; interruptor de 1/2/3 teclas) e as regras que escolhem
 * cada uma por situação, tipo ou altura de instalação. Cada alteração grava UM passo no conjunto.
 */

export interface EditorSimboloVariantesProps {
  conjunto: ConjuntoSimbolos;
  familiaId: string;
  chaveAtual: string;
  desabilitado?: boolean;
  aoMudarConjunto: (novo: ConjuntoSimbolos) => void;
  aoSelecionarChave: (chave: string) => void;
}

function Num({ rotulo, valor, onChange, desabilitado }: { rotulo: string; valor: number; onChange: (v: number) => void; desabilitado?: boolean }): ReactElement {
  return (
    <label className="ed-campo">
      <span className="ed-rotulo">{rotulo}</span>
      <CampoNumero value={valor} decimals={0} onCommit={onChange} disabled={desabilitado} />
    </label>
  );
}

export function EditorSimboloVariantes({ conjunto, familiaId, chaveAtual, desabilitado, aoMudarConjunto, aoSelecionarChave }: EditorSimboloVariantesProps): ReactElement {
  const { t } = useT();
  const [novo, setNovo] = useState('teto');
  const [erro, setErro] = useState<string | null>(null);
  const chaves = chavesDeDesenhoDaFamilia(conjunto, familiaId);
  const regras = (conjunto.regrasVariantes ?? []).filter((r) => r.familiaId === familiaId);
  const sufixoAtual = varianteDaChave(chaveAtual) ?? '';
  const opcoesVariante = [
    { valor: '', rotulo: String(t('sim_variante_base')) },
    ...chaves.map((k) => ({ valor: varianteDaChave(k) ?? '', rotulo: k.includes('#') ? (varianteDaChave(k) ?? k) : String(t('sim_variante_base')) })),
  ].filter((o, i, arr) => arr.findIndex((x) => x.valor === o.valor) === i);

  const criar = (): void => {
    if (desabilitado) return;
    const res = criarVarianteSimbolo(conjunto, familiaId, novo);
    if (!res) { setErro(t('es_erro_conteudo')); return; }
    setErro(null);
    aoMudarConjunto(res);
    aoSelecionarChave(chaveDeDesenho(familiaId, novo.trim()));
  };

  const proximoId = (): string => {
    const usados = new Set((conjunto.regrasVariantes ?? []).map((r) => r.id));
    let n = 1;
    while (usados.has(`regra_${n}`)) n += 1;
    return `regra_${n}`;
  };

  const adicionarRegra = (): void => {
    if (desabilitado) return;
    const regra: RegraVarianteSimbolo = { id: proximoId(), familiaId, variante: sufixoAtual, situacao: 'parede' };
    const novoConjunto = comRegraDeVariante(conjunto, regra);
    if (!novoConjunto) { setErro(t('es_erro_conteudo')); return; }
    setErro(null);
    aoMudarConjunto(novoConjunto);
  };

  const mudarRegra = (regra: RegraVarianteSimbolo, patch: Partial<RegraVarianteSimbolo>): void => {
    const proxima: RegraVarianteSimbolo = { ...regra, ...patch };
    for (const k of Object.keys(patch) as (keyof RegraVarianteSimbolo)[]) if (proxima[k] === undefined) delete proxima[k];
    const res = comRegraDeVariante(conjunto, proxima);
    if (!res) { setErro(t('es_erro_conteudo')); return; }
    setErro(null);
    aoMudarConjunto(res);
  };

  return (
    <div className="ed-variantes">
      <div className="ed-subtitulo">{t('es_variantes')}</div>
      <div className="ed-linha">
        <span className="ed-rotulo">{t('es_nova_variante')}</span>
        <CampoTexto value={novo} disabled={desabilitado} onCommit={setNovo} />
        <Botao variante="small" disabled={desabilitado || novo.trim() === ''} onClick={criar}>{t('es_variante_criar')}</Botao>
      </div>
      <div className="ed-linha">
        <span className="ed-rotulo">{t('es_regras')}</span>
        <Botao variante="small" disabled={desabilitado} onClick={adicionarRegra}>{t('es_regra_adicionar')}</Botao>
      </div>
      {erro && <Aviso nivel="erro">{erro}</Aviso>}
      {regras.length === 0 && <p className="ed-dica">{t('es_situacao_nenhuma')}</p>}
      {regras.map((r) => (
        <div key={r.id} className="ed-regra">
          <div className="ed-grade">
            <div className="ed-campo">
              <span className="ed-rotulo">{t('es_regra_situacao')}</span>
              <Lista
                value={r.situacao ?? ''}
                disabled={desabilitado}
                opcoes={[
                  { valor: '', rotulo: t('es_situacao_nenhuma') },
                  ...OPCOES_SITUACAO.map((o) => ({ valor: o.valor, rotulo: t(o.chave) })),
                ]}
                onChange={(v) => mudarRegra(r, { situacao: v === '' ? undefined : (v as SituacaoSimbolo) })}
                ariaLabel={t('es_regra_situacao')}
              />
            </div>
            <label className="ed-campo">
              <span className="ed-rotulo">{t('es_regra_tipo')}</span>
              <CampoTexto value={r.tipoId ?? ''} disabled={desabilitado}
                onCommit={(v) => mudarRegra(r, { tipoId: v.trim() === '' ? undefined : v.trim() })} />
            </label>
            <div className="ed-campo">
              <span className="ed-rotulo">{t('es_regra_variante')}</span>
              <Lista
                value={r.variante}
                disabled={desabilitado}
                opcoes={opcoesVariante.some((o) => o.valor === r.variante) ? opcoesVariante : [...opcoesVariante, { valor: r.variante, rotulo: r.variante }]}
                onChange={(v) => mudarRegra(r, { variante: v })}
                ariaLabel={t('es_regra_variante')}
              />
            </div>
            <Num rotulo={t('es_regra_altura_min')} valor={r.alturaMinMm ?? 0} desabilitado={desabilitado}
              onChange={(v) => mudarRegra(r, { alturaMinMm: v > 0 ? v : undefined })} />
            <Num rotulo={t('es_regra_altura_max')} valor={r.alturaMaxMm ?? 0} desabilitado={desabilitado}
              onChange={(v) => mudarRegra(r, { alturaMaxMm: v > 0 ? v : undefined })} />
          </div>
          <Botao variante="small" disabled={desabilitado} onClick={() => aoMudarConjunto(semRegraDeVariante(conjunto, r.id))}>{t('es_regra_remover')}</Botao>
        </div>
      ))}
    </div>
  );
}

export type { DesenhoSimbolo };
