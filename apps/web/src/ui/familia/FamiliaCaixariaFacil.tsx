import {
  alterarDivisaoItem,
  definirEspacoDaDivisao,
  dividirVaoEmIguais,
  espacosAntesDasDivisoes,
  estadoCadeadoDaDivisao,
  moverDivisao,
  cotaDoChao,
  espacoDeChao,
  portasNoVao,
  prateleirasDeNPartes,
  type DivisaoItem,
  type ModoDivisao,
} from '@hestia/model';
import { useEffect, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Icon } from '../Icon.tsx';
import { LinhaNumero, MODOS_DIVISAO } from './FamiliaCaixariaBase.tsx';
import { executarPeca } from './familiaPecaAviso.ts';
import { gravarCadeadoDaDivisao } from './pecaArrastoGravar.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Controles do pacote "facilidade": N partes e N portas sem teto de 4, e mover prateleira ou divisória já criada com setas
 * e cota editável. Os termos de oficina (espaço no lugar de vão) vêm do dicionário (`famf_*`), nos sete idiomas.
 */

const LIMITE_PARTES = 32;
const LIMITE_PORTAS = 12;
/** Quantidades de porta de um toque, ao lado do campo "Quantidade de portas". */
const ATALHOS_PORTAS = [2, 3, 4, 6];
/** "N partes (N−1 prateleiras)": o número de prateleiras aparece junto do número de partes. */
function rotuloDePartes(n: number, t: (k: 'famf_n_partes' | 'famf_n_partes_uma', v: Record<string, number>) => string): string {
  const m = prateleirasDeNPartes(n);
  return m === 1 ? t('famf_n_partes_uma', { n }) : t('famf_n_partes', { n, m });
}

/** Campo numérico inteiro que confirma no Enter ou ao sair; volta ao valor anterior se inválido. */
function CampoInteiro({ id, rotulo, valor, min, max, onConfirmar }: {
  id: string; rotulo: string; valor: number; min: number; max: number; onConfirmar: (n: number) => void;
}): ReactElement {
  const [texto, setTexto] = useState(String(valor));
  useEffect(() => setTexto(String(valor)), [valor]);
  const confirmar = (): void => {
    const n = Number(texto);
    if (texto.trim() !== '' && Number.isInteger(n) && n >= min && n <= max) onConfirmar(n);
    else setTexto(String(valor));
  };
  return (
    <div className="fam-row" style={{ padding: 0 }}>
      <label htmlFor={id}>{rotulo}</label>
      <input id={id} type="number" min={min} max={max} step={1} className="fam-f mono" value={texto}
        onChange={(e) => setTexto(e.target.value)} onBlur={confirmar}
        onKeyDown={(e) => { if (e.key === 'Enter') confirmar(); }} />
    </div>
  );
}

/** "Partes no clique": Livre, 2 a 4, 6, 8 e qualquer número de 2 a 32 (a prateleira ou divisória divide o espaço em N iguais). */
export function PartesNoClique(): ReactElement {
  const { t } = useT();
  const partes = useFamilia((s) => s.partesDivisao);
  const set = useFamilia.getState().set;
  return (
    <>
      <div className="fam-row">
        <label>{t('famf_partes_clique')}</label>
        <div className="fam-cx-pills" style={{ padding: 0 }}>
          {[1, 2, 3, 4, 5, 6, 8].map((n) => (
            <button key={n} type="button" className={`fam-cx-pill${partes === n ? ' on' : ''}`}
              onClick={() => set({ partesDivisao: n })}>{n === 1 ? t('famf_livre') : rotuloDePartes(n, t)}</button>
          ))}
        </div>
      </div>
      <CampoInteiro id="cx-tool-partes-n" rotulo={t('famf_outro_numero')} valor={partes} min={1} max={LIMITE_PARTES}
        onConfirmar={(n) => set({ partesDivisao: n })} />
    </>
  );
}

/** Quantidade de portas do estilo "N folhas lado a lado" (também alimenta a frente do sistema de frentes). */
export function QuantidadeDePortas(): ReactElement {
  const { t } = useT();
  const nPortas = useFamilia((s) => s.nPortas);
  const gravar = (n: number): void => {
    const s = useFamilia.getState();
    s.set(s.estiloPorta === 'giro_n' ? { nPortas: n, folhasPorta: n } : { nPortas: n });
  };
  return (
    <>
      <div className="fam-row">
        <label>{t('famf_porta_quantidade')}</label>
        <div className="fam-cx-pills" style={{ padding: 0 }}>
          {ATALHOS_PORTAS.map((n) => (
            <button key={n} type="button" className={`fam-cx-pill${nPortas === n ? ' on' : ''}`} onClick={() => gravar(n)}>{n}</button>
          ))}
        </div>
      </div>
      <CampoInteiro id="cx-tool-portas-n" rotulo={t('famf_outro_numero')} valor={nPortas} min={2} max={LIMITE_PORTAS} onConfirmar={gravar} />
    </>
  );
}

/** Dividir o espaço selecionado: 2×, 3×, 4× e qualquer número de partes, na horizontal (prateleiras) ou na vertical (divisórias). */
export function DividirEmN({ vaoId }: { vaoId: string }): ReactElement {
  const { t } = useT();
  const [n, setN] = useState(5);
  const dividir = (eixo: 'x' | 'z', partes: number): void => {
    executarPeca(`Dividir espaço em ${partes}`, (f) => dividirVaoEmIguais(f, vaoId, eixo, partes));
  };
  return (
    <>
      {([['z', 'famf_dividir_h'], ['x', 'famf_dividir_v']] as const).map(([eixo, chave]) => (
        <div className="fam-row" key={eixo}>
          <label>{t(chave)}</label>
          <div className="fam-cx-pills" style={{ padding: 0 }}>
            {[2, 3, 4].map((k) => (
              <button key={k} type="button" className="fam-cx-pill" onClick={() => dividir(eixo, k)}>{k}×</button>
            ))}
            <button type="button" className="fam-cx-pill" title={t('famf_dividir_n')} onClick={() => dividir(eixo, n)}>{n}×</button>
          </div>
        </div>
      ))}
      <CampoInteiro id="cx-vao-dividir-n" rotulo={t('famf_dividir_n')} valor={n} min={2} max={LIMITE_PARTES} onConfirmar={setN} />
    </>
  );
}

/** "N portas neste espaço": folhas de giro lado a lado cobrindo só a área do espaço selecionado (ex.: um quadrante). */
export function PortasNoEspaco({ vaoId }: { vaoId: string }): ReactElement {
  const { t } = useT();
  const nPortas = useFamilia((s) => s.nPortas);
  const montagem = useFamilia((s) => s.montagemFrente);
  return (
    <>
      <div className="fam-cx-sub" title={t('famf_portas_aqui_dica')}>{t('famf_portas_aqui')}</div>
      <QuantidadeDePortas />
      <div className="fam-cx-acoes-lin">
        <button type="button" className="fam-bt" title={t('famf_portas_aqui_dica')}
          onClick={() => executarPeca(`Pôr ${nPortas} portas no espaço`, (f) => portasNoVao(f, vaoId, nPortas, montagem))}>
          {t('famf_n_portas_aqui', { n: nPortas })}
        </button>
      </div>
    </>
  );
}

/** Cota editável em mm: confirma no Enter ou ao sair; valor fora da faixa é preso pelo modelo. */
function CotaDaDivisao({ id, rotulo, valor, onConfirmar }: {
  id: string; rotulo: string; valor: number; onConfirmar: (mm: number) => void;
}): ReactElement {
  const arred = Math.round(valor * 10) / 10;
  const [texto, setTexto] = useState(String(arred));
  useEffect(() => setTexto(String(arred)), [arred]);
  const confirmar = (): void => {
    const n = Number(texto.replace(',', '.'));
    if (texto.trim() !== '' && Number.isFinite(n) && n !== arred) onConfirmar(n);
    else setTexto(String(arred));
  };
  return (
    <div className="fam-row" style={{ padding: 0 }}>
      <label htmlFor={id}>{rotulo}</label>
      <input id={id} type="number" step={10} className="fam-f mono" value={texto}
        onChange={(e) => setTexto(e.target.value)} onBlur={confirmar}
        onKeyDown={(e) => { if (e.key === 'Enter') confirmar(); }} />
    </div>
  );
}

export interface PropsEditorDivisao {
  vaoId: string;
  indice: number;
  itens: readonly DivisaoItem[];
  eixo: 'x' | 'z';
  /** Extensão do espaço no eixo da divisão (mm) e espessura da chapa (mm). */
  spanMm: number;
  espMm: number;
  /** Altura (mm) do início do vão acima do chão: a cota "do chão" é o espaço mais esta altura. */
  baseMm?: number;
}

/**
 * Uma prateleira ou divisória já criada: setas de ajuste (10 e 1 mm), cota editável do espaço antes da chapa e, em
 * "Avançado", o modo de posição (proporcional ou fixo) e o avanço/recuo frontal.
 */
export function EditorItemDivisao({ vaoId, indice, itens, eixo, spanMm, espMm, baseMm = 0 }: PropsEditorDivisao): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const [doChao, setDoChao] = useState(false);
  const item = itens[indice]!;
  const espaco = espacosAntesDasDivisoes(itens, spanMm, espMm)[indice]!;
  const medirChao = eixo === 'z' && doChao;
  const nome = eixo === 'z' ? t('famf_prateleira_n', { n: indice + 1 }) : t('famf_divisoria_n', { n: indice + 1 });
  const fixa = estadoCadeadoDaDivisao(familia, vaoId, item.id) === 'fixa';
  const mover = (delta: number): void => {
    executarPeca('Mover divisão', (f) => moverDivisao(f, vaoId, item.id, delta, spanMm, espMm));
  };
  const passos: Array<[number, string]> = [[-10, '−10'], [-1, '−1'], [1, '+1'], [10, '+10']];
  const rotuloSeta = (delta: number): string => {
    const n = Math.abs(delta);
    if (eixo === 'z') return delta > 0 ? t('famf_subir', { n }) : t('famf_descer', { n });
    return delta > 0 ? t('famf_mover_direita', { n }) : t('famf_mover_esquerda', { n });
  };
  const seta = (delta: number, texto: string): string => {
    const lado = eixo === 'z' ? (delta > 0 ? '▲' : '▼') : (delta > 0 ? '▶' : '◀');
    return `${lado} ${texto.slice(1)}`;
  };
  const recuo = item.recuoFrente ?? 0;
  const exibido = item.modo === 'proporcional' ? Math.round(item.valor * 100) : Math.round(item.valor);
  return (
    <div style={{ padding: '4px 8px', borderTop: '1px solid var(--line)', display: 'grid', gap: 4 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <strong style={{ fontSize: 11.5 }}>{nome}</strong>
        <button
          type="button"
          className={`fam-cadeado${fixa ? ' on' : ''}`}
          aria-pressed={fixa}
          title={fixa ? t('famf_cadeado_divisao_fixa') : t('famf_cadeado_divisao_acompanha')}
          aria-label={fixa ? t('famf_cadeado_divisao_fixa') : t('famf_cadeado_divisao_acompanha')}
          onClick={() => gravarCadeadoDaDivisao(vaoId, item.id, espaco, spanMm, espMm)}
        >
          <Icon name="lock" size={13} />
        </button>
      </div>
      {eixo === 'z' && (
        <div className="fam-row" style={{ padding: 0 }}>
          <span>{t('famf_medir_de')}</span>
          <div className="fam-cx-pills" style={{ padding: 0 }}>
            <button type="button" className={`fam-cx-pill${doChao ? '' : ' on'}`} aria-pressed={!doChao} onClick={() => setDoChao(false)}>{t('famf_medir_fundo')}</button>
            <button type="button" className={`fam-cx-pill${doChao ? ' on' : ''}`} aria-pressed={doChao} onClick={() => setDoChao(true)}>{t('famf_medir_chao')}</button>
          </div>
        </div>
      )}
      <CotaDaDivisao id={`cx-div-cota-${item.id}`} rotulo={medirChao ? t('famf_cota_chao') : eixo === 'z' ? t('famf_espaco_abaixo') : t('famf_espaco_esquerda')}
        valor={medirChao ? cotaDoChao(espaco, baseMm) : espaco}
        onConfirmar={(mm) => executarPeca('Mover divisão', (f) => definirEspacoDaDivisao(f, vaoId, item.id, medirChao ? espacoDeChao(mm, baseMm) : mm, spanMm, espMm))} />
      <div className="fam-cx-pills" style={{ padding: 0 }}>
        {passos.map(([delta, texto]) => (
          <button key={delta} type="button" className="fam-cx-pill" title={rotuloSeta(delta)} aria-label={rotuloSeta(delta)}
            onClick={() => mover(delta)}>{seta(delta, texto)}</button>
        ))}
      </div>
      <details>
        <summary style={{ cursor: 'pointer', fontSize: 11 }}>{t('famf_avancado')}</summary>
        <div style={{ display: 'grid', gap: 4, paddingTop: 4 }}>
          <div className="fam-row" style={{ padding: 0 }}>
            <label htmlFor={`cx-div-modo-${item.id}`}>{t('famf_modo_divisao')}</label>
            <select id={`cx-div-modo-${item.id}`} className="fam-f" value={item.modo}
              onChange={(e) => {
                const modo = e.target.value as ModoDivisao;
                const proporcaoAtual = item.modo === 'proporcional' ? item.valor : Math.min(0.99, Math.max(0.01, item.valor / Math.max(1, spanMm)));
                const valor = modo === 'proporcional' ? proporcaoAtual : Math.round(Math.max(1, spanMm * (modo === 'fixo_inicio' ? proporcaoAtual : 1 - proporcaoAtual)));
                executarPeca('Alterar modo da divisão', (f) => alterarDivisaoItem(f, vaoId, item.id, { modo, valor }));
              }}>
              {MODOS_DIVISAO.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
            </select>
          </div>
          <LinhaNumero id={`cx-div-${item.id}`} rotulo={item.modo === 'proporcional' ? t('famf_proporcao') : t('famf_distancia_mm')} valor={exibido}
            min={1} max={item.modo === 'proporcional' ? 99 : undefined} step={item.modo === 'proporcional' ? 1 : 5} semPadding
            onChange={(bruto) => {
              const valor = item.modo === 'proporcional' ? Math.min(0.99, Math.max(0.01, bruto / 100)) : bruto;
              executarPeca('Alterar valor da divisão', (f) => alterarDivisaoItem(f, vaoId, item.id, { valor }));
            }} />
          <LinhaNumero id={`cx-div-recuo-${item.id}`} rotulo={t('famf_avanco_recuo')} valor={recuo} min={-500} max={1000} step={5} semPadding
            onChange={(recuoFrente) => executarPeca('Alterar recuo frontal', (f) => alterarDivisaoItem(f, vaoId, item.id, { recuoFrente }))} />
        </div>
      </details>
    </div>
  );
}

/** Aviso de gaveta no sistema de frentes: só a frente, sem caixa e sem corrediça (correção completa na 0.2.8). */
export function AvisoGavetaFrentes({ quantidade }: { quantidade: number }): ReactElement | null {
  const { t } = useT();
  if (quantidade <= 0) return null;
  return <div className="fam-msg aviso" role="status">{t('famf_aviso_gaveta_frente', { n: quantidade })}</div>;
}
