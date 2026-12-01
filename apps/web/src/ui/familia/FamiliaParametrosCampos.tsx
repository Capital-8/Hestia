import { compilar, type Parametro, type Valor } from '@hestia/model';
import { useEffect, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Alternar, Aviso, Lista } from '../kit/index.ts';
import { lerEntrada, motivoDaEntrada, rotuloDoValor } from './acoes.ts';
import { lerNumeroOpcional } from './familiaDialogos.ts';

/*
 * Campos reutilizáveis das tabelas editáveis. Texto e número gravam ao sair do campo (um passo de desfazer por edição);
 * o valor canônico volta para o campo quando o dono recusa a mudança, com o motivo em aviso inline. A fórmula é validada
 * enquanto se digita.
 */

/** `true` gravou; um texto explica a recusa; `false` recusou sem motivo (o campo só volta ao valor anterior). */
type Resultado = boolean | string;

interface PropsCampoTexto {
  valor: string;
  aoGravar: (texto: string) => Resultado;
  ariaLabel: string;
  classe?: string;
  titulo?: string;
  desabilitado?: boolean;
}

export function CampoTexto({ valor, aoGravar, ariaLabel, classe = '', titulo, desabilitado = false }: PropsCampoTexto): ReactElement {
  const [texto, setTexto] = useState(valor);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => { setTexto(valor); }, [valor]);
  const gravar = (): void => {
    if (texto === valor) return;
    const r = aoGravar(texto);
    if (r === true) {
      setErro(null);
      return;
    }
    setErro(typeof r === 'string' ? r : null);
    setTexto(valor);
  };
  return (
    <div className="fam-campo">
      <input
        className={`fam-dlg-input ${classe}${erro !== null ? ' bad' : ''}`.trim()}
        value={texto}
        aria-label={ariaLabel}
        title={titulo}
        disabled={desabilitado}
        aria-invalid={erro !== null ? true : undefined}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={gravar}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      />
      {erro !== null && <Aviso nivel="erro">{erro}</Aviso>}
    </div>
  );
}

interface PropsCampoNumero {
  valor: number | undefined;
  aoGravar: (valor: number | undefined) => Resultado;
  ariaLabel: string;
  classe?: string;
  titulo?: string;
}

export function CampoNumero({ valor, aoGravar, ariaLabel, classe = '', titulo }: PropsCampoNumero): ReactElement {
  const { t } = useT();
  const [texto, setTexto] = useState(valor === undefined ? '' : String(valor));
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => { setTexto(valor === undefined ? '' : String(valor)); }, [valor]);
  const resetar = (): void => setTexto(valor === undefined ? '' : String(valor));
  const gravar = (): void => {
    if (texto.trim() === '') {
      if (valor === undefined) return;
      const r = aoGravar(undefined);
      if (r === true) setErro(null);
      else setErro(typeof r === 'string' ? r : null);
      resetar();
      return;
    }
    const n = lerNumeroOpcional(texto);
    if (n === undefined || n === null) {
      setErro(t('fam_ui_valor_invalido'));
      resetar();
      return;
    }
    const r = aoGravar(n);
    if (r === true) {
      setErro(null);
      return;
    }
    setErro(typeof r === 'string' ? r : null);
    resetar();
  };
  return (
    <div className="fam-campo">
      <input
        className={`fam-dlg-input ${classe}${erro !== null ? ' bad' : ''}`.trim()}
        value={texto}
        aria-label={ariaLabel}
        title={titulo}
        inputMode="decimal"
        aria-invalid={erro !== null ? true : undefined}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={gravar}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      />
      {erro !== null && <Aviso nivel="erro">{erro}</Aviso>}
    </div>
  );
}

interface PropsCampoFormula {
  valor: string;
  aoGravar: (texto: string) => boolean;
  ariaLabel: string;
  desabilitado: boolean;
  titulo?: string;
}

export function CampoFormula({ valor, aoGravar, ariaLabel, desabilitado, titulo }: PropsCampoFormula): ReactElement {
  const [texto, setTexto] = useState(valor);
  useEffect(() => { setTexto(valor); }, [valor]);
  const compilada = texto.trim() === '' ? null : compilar(texto);
  const erro = compilada !== null && 'erro' in compilada ? compilada.erro.message : undefined;
  const gravar = (): void => {
    if (texto === valor) return;
    if (!aoGravar(texto)) setTexto(valor);
  };
  return (
    <div className="fam-dlg-formula">
      <input
        className={`fam-dlg-input mono${erro !== undefined ? ' bad' : ''}`}
        value={texto}
        aria-label={ariaLabel}
        title={titulo}
        disabled={desabilitado}
        aria-invalid={erro !== undefined ? true : undefined}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={gravar}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      />
      {erro !== undefined && <Aviso nivel="erro">{erro}</Aviso>}
    </div>
  );
}

interface PropsCampoPadrao {
  param: Parametro;
  env: Readonly<Record<string, Valor>>;
  aoGravar: (valor: Valor) => boolean;
}

export function CampoPadrao({ param, env, aoGravar }: PropsCampoPadrao): ReactElement {
  const { t } = useT();
  if (param.formula !== undefined) {
    const resolvido = env[param.id];
    return <span className="fam-dlg-ro mono" title={t('fam_ui_valor_formula')}>{resolvido === undefined ? '—' : String(resolvido)}</span>;
  }
  const aria = t('fam_ui_padrao_de', { id: param.id });
  if (param.tipo === 'booleano') {
    return <Alternar checked={Boolean(param.padrao)} onChange={(v) => { aoGravar(v); }}><span className="fam-sr-only">{aria}</span></Alternar>;
  }
  if (param.tipo === 'enum' || param.tipo === 'chapa') {
    const opcoes = param.opcoes ?? [];
    if (opcoes.length === 0) return <span className="fam-dlg-ro">{t('fam_ui_sem_opcoes')}</span>;
    return (
      <Lista
        ariaLabel={aria}
        value={String(param.padrao)}
        opcoes={opcoes.map((o) => ({ valor: String(o.valor), rotulo: rotuloDoValor(param, o.valor) }))}
        onChange={(v) => { const x = lerEntrada(param, v); if (x !== null) aoGravar(x); }}
      />
    );
  }
  if (param.tipo === 'texto' || param.tipo === 'material') {
    return (
      <CampoTexto
        valor={String(param.padrao)}
        ariaLabel={aria}
        aoGravar={(texto) => {
          const v = lerEntrada(param, texto);
          return v !== null && aoGravar(v);
        }}
      />
    );
  }
  return (
    <CampoNumero
      valor={typeof param.padrao === 'number' ? param.padrao : undefined}
      ariaLabel={aria}
      aoGravar={(n) => {
        if (n === undefined) return t('fam_ui_informe_valor');
        const motivo = motivoDaEntrada(param, String(n));
        if (motivo !== null) return motivo;
        const v = lerEntrada(param, String(n));
        if (v === null) return t('fam_ui_valor_invalido');
        return aoGravar(v) ? true : t('fam_ui_valor_nao_aceito');
      }}
    />
  );
}
