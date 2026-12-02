import { memo, useCallback, useRef, type CSSProperties, type ReactElement } from 'react';

export interface OpcaoSeletor {
  valor: string;
  rotulo: string;
  desabilitada?: boolean;
  /** Opções vizinhas com o mesmo `grupo` entram num `<optgroup>`. */
  grupo?: string;
}

interface Props {
  id?: string;
  className?: string;
  value: string;
  opcoes: readonly OpcaoSeletor[];
  onChange: (valor: string) => void;
  ariaLabel?: string;
  disabled?: boolean;
  /** Largura mínima pelo maior rótulo (em `ch`, via `--lista-ch`): para listas pequenas que não podem mostrar texto cortado. */
  ajustar?: boolean;
}

export type PropsNativo = Omit<Props, 'onChange'> & { onChange: (valor: string) => void };

/** Largura mínima (em `ch`) para o maior rótulo caber sem corte: listas pequenas (Função, Retorno) usam via `ajustar`. */
export function chDoMaiorRotulo(opcoes: readonly OpcaoSeletor[]): number {
  return opcoes.reduce((m, o) => Math.max(m, [...o.rotulo].length), 0);
}

const opcao = (o: OpcaoSeletor): ReactElement => <option key={o.valor} value={o.valor} disabled={o.desabilitada}>{o.rotulo}</option>;

const blocos = (opcoes: readonly OpcaoSeletor[]): Array<{ grupo?: string; itens: OpcaoSeletor[] }> => {
  const r: Array<{ grupo?: string; itens: OpcaoSeletor[] }> = [];
  for (const o of opcoes) {
    const ultimo = r[r.length - 1];
    if (ultimo !== undefined && ultimo.grupo === o.grupo && o.grupo !== undefined) ultimo.itens.push(o);
    else r.push({ grupo: o.grupo, itens: [o] });
  }
  return r;
};

const iguais = (a: readonly OpcaoSeletor[], b: readonly OpcaoSeletor[]): boolean =>
  a === b || (a.length === b.length && a.every((o, i) => o.valor === b[i]!.valor && o.rotulo === b[i]!.rotulo && o.desabilitada === b[i]!.desabilitada && o.grupo === b[i]!.grupo));

/** Props iguais (inclusive opções de mesmo conteúdo em arrays novos) = o React não toca no `<select>` nativo. */
export const seletorIgual = (a: PropsNativo, b: PropsNativo): boolean =>
  a.id === b.id && a.className === b.className && a.value === b.value && a.ariaLabel === b.ariaLabel && a.disabled === b.disabled && a.ajustar === b.ajustar && a.onChange === b.onChange && iguais(a.opcoes, b.opcoes);

/**
 * `<select>` nativo que o React só toca quando o valor, as opções ou o estado mudam de verdade. Em todo commit que atualiza um
 * `<select>` controlado o React reatribui `option.selected`, e o Chrome FECHA a lista nativa aberta por causa disso: qualquer
 * re-render do painel (seleção adiada, versão do projeto, tick do 3D) fazia a lista "fechar sozinha". Aqui o nó nativo é memoizado
 * e o `onChange` vai por referência estável, então re-render do painel não gera commit no `<select>`.
 */
const Nativo = memo(function Nativo({ id, className, value, opcoes, onChange, ariaLabel, disabled, ajustar }: PropsNativo): ReactElement {
  const escolhida = opcoes.find((o) => o.valor === value);
  const estilo = ajustar ? ({ '--lista-ch': chDoMaiorRotulo(opcoes) } as CSSProperties) : undefined;
  return (
    <select id={id} className={ajustar ? `${className ?? 'select'} lista-ajusta` : (className ?? 'select')} style={estilo} value={value} aria-label={ariaLabel} title={escolhida?.rotulo} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {blocos(opcoes).map((b) => (b.grupo === undefined
        ? b.itens.map(opcao)
        : <optgroup key={`g:${b.grupo}`} label={b.grupo}>{b.itens.map(opcao)}</optgroup>))}
    </select>
  );
}, seletorIgual);

export function SeletorEstavel({ onChange, ...resto }: Props): ReactElement {
  const ultimo = useRef(onChange);
  ultimo.current = onChange;
  const estavel = useCallback((v: string) => ultimo.current(v), []);
  return <Nativo {...resto} onChange={estavel} />;
}
