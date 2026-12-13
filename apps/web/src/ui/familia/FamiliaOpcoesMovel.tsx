import { definirOpcaoParametro, parametrosEditaveis, temOpcoesDeMovel, type Parametro, type Valor } from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { Alternar, CampoNumero, Dica, Lista, Segmentado } from '../kit/index.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';

/*
 * Painel "Opções do móvel" (0.2.9): num gerador de móvel (sofá, cama, cadeira, mesa), cada opção vira um controle direto, com
 * prévia imediata no 3D. Modelo (tipo) em cima; depois as medidas; depois as opções (botões, caixa de marcar ou número); por
 * último os ajustes finos, recolhidos. Cada escolha é um passo de desfazer e vale também para o móvel ao ser inserido.
 */

const MEDIDAS = ['L', 'A', 'P'];
const eNumero = (p: Parametro): boolean => p.tipo === 'comprimento' || p.tipo === 'numero' || p.tipo === 'inteiro' || p.tipo === 'angulo';

function faixa(p: Parametro): string {
  const un = p.tipo === 'comprimento' ? ' mm' : p.tipo === 'angulo' ? '°' : '';
  return p.min !== undefined && p.max !== undefined ? `${p.min} a ${p.max}${un}` : '';
}

/*
 * Pictogramas (vista lateral esquemática) das escolhas visuais da mesa: o tipo de base e o tipo de tampo aparecem como
 * botões com miniatura em vez de uma lista de texto.
 */
const ICONE_MESA: Readonly<Record<string, string>> = {
  'base:saia': 'M6 8h44v4H6z M9 12h4v20H9z M43 12h4v20h-4z M13 12h30v5H13z',
  'base:cavalete': 'M6 8h44v4H6z M12 12h6v18h-6z M38 12h6v18h-6z M8 30h14v3H8z M34 30h14v3H34z M18 20h20v3H18z',
  'base:pedestal': 'M6 8h44v4H6z M25 12h6v16h-6z M16 28h24v4H16z',
  'base:pedestalDuplo': 'M6 8h44v4H6z M14 12h5v16h-5z M37 12h5v16h-5z M10 28h13v4H10z M33 28h13v4H33z M19 18h18v3H19z',
  'base:metalX': 'M6 8h44v4H6z M12 12l8 18M20 12l-8 18M36 12l8 18M44 12l-8 18 M20 20h16',
  'base:metalTrapezio': 'M6 8h44v4H6z M16 12l-6 19M40 12l6 19M10 31h6M40 31h6 M16 12h24',
  'base:metalEsqui': 'M6 8h44v4H6z M14 12v17M42 12v17M8 31h40l3-4 M8 31l-3-4',
  'base:metalU': 'M6 8h44v4H6z M13 12v19M43 12v19 M13 12h30',
  'tampo:macico': 'M6 12h44v8H6z M16 12v8M26 12v8M36 12v8',
  'tampo:laminado': 'M6 12h44v8H6z M6 14h44',
  'tampo:pedra': 'M6 12h44v6H6z M12 18h32v3H12z',
  'tampo:vidro': 'M6 15h44v3H6z M10 21h4M42 21h4',
};

function EscolhaVisual({ p, valor, aplicar }: { p: Parametro; valor: Valor | undefined; aplicar: (v: Valor) => void }): ReactElement {
  const ops = p.opcoes ?? [];
  return (
    <div className="fam-opc-lin">
      <div className="fam-opc-rot">{p.nome}</div>
      <div className="fam-opc-visual" role="radiogroup" aria-label={p.nome} style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4, minWidth: 0 }}>
        {ops.map((o) => {
          const sel = String(valor) === String(o.valor);
          return (
            <button
              key={String(o.valor)}
              type="button"
              role="radio"
              aria-checked={sel}
              title={o.rotulo ?? String(o.valor)}
              onClick={() => aplicar(o.valor as Valor)}
              style={{ border: sel ? '2px solid var(--accent, #2f6fed)' : '1px solid var(--line-strong, #b8bec6)', borderRadius: 4, background: sel ? 'var(--accent-soft, #e6efff)' : 'var(--panel, #fff)', padding: 2, cursor: 'pointer', minWidth: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', alignItems: 'center', fontSize: 9, lineHeight: 1.1 }}
            >
              <svg viewBox="0 0 56 36" width="100%" height="30" aria-hidden="true">
                <path d={ICONE_MESA[`${p.id}:${String(o.valor)}`] ?? 'M6 8h44v4H6z'} fill="currentColor" fillOpacity="0.8" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
              </svg>
              <span>{o.rotulo ?? String(o.valor)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Linha({ p, valor, aplicar }: { p: Parametro; valor: Valor | undefined; aplicar: (v: Valor) => void }): ReactElement {
  const rotulo = p.nome;
  if (p.tipo === 'booleano') {
    return <div className="fam-opc-lin"><Alternar checked={valor === true} onChange={(v) => aplicar(v)}>{rotulo}</Alternar></div>;
  }
  if (p.tipo === 'enum' && ICONE_MESA[`${p.id}:${String((p.opcoes ?? [])[0]?.valor)}`] !== undefined) {
    return <EscolhaVisual p={p} valor={valor} aplicar={aplicar} />;
  }
  if (p.tipo === 'enum') {
    const ops = (p.opcoes ?? []).map((o) => ({ valor: String(o.valor), rotulo: o.rotulo ?? String(o.valor) }));
    const curto = ops.length <= 4 && ops.reduce((n, o) => n + o.rotulo.length, 0) <= 30;
    return (
      <div className="fam-opc-lin">
        <div className="fam-opc-rot">{rotulo}</div>
        {curto
          ? <Segmentado value={String(valor)} opcoes={ops} onChange={(v) => aplicar(v)} ariaLabel={rotulo} />
          : <Lista ariaLabel={rotulo} value={String(valor)} opcoes={ops} onChange={(v) => aplicar(v)} />}
      </div>
    );
  }
  const un = p.tipo === 'comprimento' ? 'mm' : p.tipo === 'angulo' ? '°' : undefined;
  return (
    <div className="fam-opc-lin fam-opc-num">
      <div className="fam-opc-rot" title={faixa(p)}>{rotulo}{un === undefined ? '' : ` (${un})`}</div>
      <CampoNumero
        value={typeof valor === 'number' ? valor : null}
        decimals={p.tipo === 'inteiro' ? 0 : p.tipo === 'numero' ? 2 : 0}
        {...(p.min === undefined ? {} : { min: p.min })}
        {...(p.max === undefined ? {} : { max: p.max })}
        title={faixa(p)}
        onCommit={(n) => aplicar(n)}
      />
      <span className="fam-opc-faixa">{faixa(p)}</span>
    </div>
  );
}

export function FamiliaOpcoesMovel(): ReactElement | null {
  const familia = useFamilia((s) => s.historico.atual);
  const executar = useFamilia((s) => s.executar);
  const tipoId = useFamilia((s) => s.tipoId);
  const res = useResolucao();
  const [erro, setErro] = useState<string | null>(null);
  if (!temOpcoesDeMovel(familia)) return null;
  const params = parametrosEditaveis(familia);
  const medidas = MEDIDAS.map((id) => params.find((p) => p.id === id)).filter((p): p is Parametro => p !== undefined);
  const eAcab = (p: Parametro): boolean => p.id.startsWith('acab');
  // Escolhas visuais (base e tampo) primeiro, depois os materiais, depois as demais opções na ordem da família.
  const peso = (p: Parametro): number => (ICONE_MESA[`${p.id}:${String((p.opcoes ?? [])[0]?.valor)}`] !== undefined ? 0 : eAcab(p) ? 1 : 2);
  // Materiais primeiro (trocar tecido/madeira é o pedido mais comum), depois as opções de forma na ordem da família.
  const opcoes = params
    .filter((p) => !MEDIDAS.includes(p.id) && (p.tipo === 'enum' || p.tipo === 'booleano' || p.tipo === 'inteiro'))
    .sort((a, b) => peso(a) - peso(b));
  const avisos = familia.parametros.filter((p) => p.id.startsWith('aviso') && Number(res.env[p.id]) === 1);
  const finos = params.filter((p) => !MEDIDAS.includes(p.id) && !opcoes.includes(p) && eNumero(p));
  const aplicar = (p: Parametro) => (v: Valor): void => {
    const motivo = executar(`Opção: ${p.nome}`, (f) => definirOpcaoParametro(f, p.id, v));
    setErro(motivo);
    if (motivo === null) useFamilia.getState().limparValor(p.id);
  };
  const escolherModelo = (id: string): void => {
    executar('Modelo do móvel', (f) => { f.tipoPadrao = id; return null; });
    useFamilia.getState().escolherTipo(id);
  };
  const valorDe = (p: Parametro): Valor | undefined => (res.env[p.id] as Valor | undefined) ?? p.padrao;
  return (
    <div className="fam-grp fam-opc" data-testid="opcoes-movel">
      <div className="fam-gh">Opções do móvel</div>
      {avisos.map((p) => <div key={p.id} role="alert" className="fam-opc-aviso" style={{ margin: '4px 0', padding: '4px 6px', borderRadius: 4, background: 'var(--warn-soft, #fff3d6)', color: 'var(--warn, #7a4b00)', fontSize: 11 }}>{`Atenção: ${p.nome}`}</div>)}
      {familia.tipos.length > 1 && (
        <div className="fam-opc-lin">
          <div className="fam-opc-rot">Modelo</div>
          <Lista ariaLabel="Modelo do móvel" value={tipoId ?? familia.tipoPadrao ?? ''} opcoes={familia.tipos.map((t) => ({ valor: t.id, rotulo: t.nome }))} onChange={escolherModelo} />
        </div>
      )}
      {medidas.length > 0 && (
        <div className="fam-opc-medidas">
          {medidas.map((p) => <Linha key={p.id} p={p} valor={valorDe(p)} aplicar={aplicar(p)} />)}
        </div>
      )}
      {opcoes.map((p) => <Linha key={p.id} p={p} valor={valorDe(p)} aplicar={aplicar(p)} />)}
      {finos.length > 0 && (
        <details className="fam-opc-finos">
          <summary>Ajustes finos ({finos.length})</summary>
          {finos.map((p) => <Linha key={p.id} p={p} valor={valorDe(p)} aplicar={aplicar(p)} />)}
        </details>
      )}
      {erro !== null && <Dica>{erro}</Dica>}
      <Dica>Dica: arraste as alças roxas no 3D para curva, inclinação, quinas e fofura. Clique numa peça da lista para trocar o tecido ou a madeira dela.</Dica>
    </div>
  );
}
