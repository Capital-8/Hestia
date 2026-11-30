import {
  alterarEstruturaCaixaria,
  alturaPermitidaDoPe,
  cargaTotalKg,
  configDePes,
  passosParaQuantidadeDePes,
  definirTampoCaixaria,
  definirTamponamentosCaixaria,
  type Caixaria,
  type EstiloPorta,
  type EstruturaCaixa,
  type FundoCaixa,
  type LadoSapata,
  type ModoDivisao,
  type MontagemFrente,
  type RodapeCaixa,
  type TampoCaixa,
  type TamponamentoCaixa,
} from '@hestia/model';
import { useEffect, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { avisoAlturaPes, comprimentoDaSapata, contagemDePes, itensDePesDoCatalogo, resumoDoPe } from './familiaBasePes.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';

export const ESTRUTURAS: Array<[EstruturaCaixa, string]> = [
  ['base_topo', 'Base e topo'],
  ['laterais_passantes', 'Laterais passantes'],
  ['sem_topo', 'Sem topo (travessas)'],
  ['aberta', 'Aberta'],
];
export const RODAPES: Array<[RodapeCaixa['tipo'], string]> = [
  ['nenhum', 'Nenhum'], ['recuado', 'Recuado'], ['pes', 'Pés'], ['sapata', 'Sapata (peça única de MDF)'], ['roldana', 'Pé com roldana (rodízio)'],
];
/** Altura (mm) gravada ao escolher o rodapé com altura 0 (ou sem altura): padrões de cada tipo. */
const ALTURA_INICIAL_RODAPE: Record<RodapeCaixa['tipo'], number> = { nenhum: 0, recuado: 100, pes: 120, sapata: 100, roldana: 75 };
const SENTIDOS_SAPATA: Array<[NonNullable<RodapeCaixa['sapataSentido']>, string]> = [['largura', 'Largura'], ['profundidade', 'Profundidade']];
const LADOS_SAPATA_UI: Array<[LadoSapata, string]> = [['frente', 'Frente'], ['fundo', 'Fundo'], ['esquerda', 'Esquerda'], ['direita', 'Direita']];
export const FUNDOS: Array<[FundoCaixa['tipo'], string]> = [['encaixado', 'Encaixado'], ['pregado', 'Pregado'], ['espesso', 'Espesso'], ['nenhum', 'Nenhum']];
export const ESTILOS_PORTA: Array<[EstiloPorta, string]> = [['giro_1', '1 folha'], ['giro_2', '2 folhas'], ['giro_n', 'N folhas lado a lado'], ['basculante', 'Basculante'], ['correr', 'Correr']];
/** Estilos de porta com rótulos do dicionário (porta, não folha; N portas lado a lado). */
export function estilosPortaT(t: (k: 'famf_porta_1' | 'famf_porta_2' | 'famf_porta_n_folhas' | 'famf_basculante' | 'famf_correr') => string): Array<[EstiloPorta, string]> {
  return [['giro_1', t('famf_porta_1')], ['giro_2', t('famf_porta_2')], ['giro_n', t('famf_porta_n_folhas')], ['basculante', t('famf_basculante')], ['correr', t('famf_correr')]];
}
export const MONTAGENS_FRENTE: Array<[MontagemFrente, string]> = [['sobreposta', 'Sobreposta'], ['embutida', 'Embutida']];
export const MODOS_DIVISAO: Array<[ModoDivisao, string]> = [['proporcional', '%'], ['fixo_inicio', 'Início (mm)'], ['fixo_fim', 'Fim (mm)']];
const TAMPO_PADRAO: TampoCaixa = { espessura: 25, avancoFrente: 20, avancoEsq: 0, avancoDir: 0, avancoFundo: 0 };

/** Campo de um número dos pés: edita um rascunho e confirma no blur ou no Enter; a recusa do modelo fica abaixo do campo. */
function CampoPes({ id, rotulo, valor, montar, aviso }: {
  id: string; rotulo: string; valor: number; montar: (n: number) => Partial<RodapeCaixa>; aviso?: string | null;
}): ReactElement {
  const [rascunho, setRascunho] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const confirmar = (): void => {
    if (rascunho === null) return;
    const n = Number(rascunho);
    if (rascunho.trim() === '' || !Number.isFinite(n)) { setErro('informe um número'); return; }
    if (n === valor) { setRascunho(null); setErro(null); return; }
    const motivo = useFamilia.getState().executar('Base do módulo', (f) => alterarEstruturaCaixaria(f, { rodape: montar(n) }));
    if (motivo === null) { setRascunho(null); setErro(null); } else setErro(motivo);
  };
  return (
    <>
      <div className="fam-row">
        <label htmlFor={id}>{rotulo}</label>
        <input
          id={id}
          type="number"
          className="fam-f mono"
          aria-invalid={erro !== null || undefined}
          value={rascunho ?? String(valor)}
          onChange={(e) => setRascunho(e.target.value)}
          onBlur={confirmar}
          onKeyDown={(e) => { if (e.key === 'Enter') confirmar(); }}
        />
      </div>
      {aviso && <div className="fam-msg aviso" role="status">{aviso}</div>}
      {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
    </>
  );
}

/** Seletor do modelo de pé do catálogo (`pesModelo`), com faixa, carga e aviso de medidas ilustrativas do item escolhido. */
function SeletorModeloPe({ rodape, tipo, quantidade }: { rodape: RodapeCaixa; tipo: 'pes' | 'roldana'; quantidade: number }): ReactElement {
  const catalogo = useFamilia((s) => s.catalogo);
  const itens = itensDePesDoCatalogo(catalogo, tipo);
  const atual = rodape.pesModelo;
  const item = atual === undefined ? undefined : itens.find((it) => it.id === atual);
  const opcoes: Array<[string, string]> = [
    ['', 'Padrão'],
    ...itens.map((it): [string, string] => [it.id, `${it.nome}${it.ilustrativo ? ' (medidas ilustrativas)' : ''}`]),
  ];
  if (atual !== undefined && item === undefined) opcoes.push([atual, atual]);
  const escolher = (id: string): void => {
    const escolhido = itens.find((it) => it.id === id);
    executarPeca('Alterar modelo do pé', (f) => {
      if (escolhido === undefined) return alterarEstruturaCaixaria(f, { rodape: { pesModelo: undefined } });
      const alturaAtual = f.caixaria?.rodape.altura ?? 0;
      return alterarEstruturaCaixaria(f, { rodape: { pesModelo: escolhido.id, altura: alturaPermitidaDoPe(escolhido, alturaAtual) } });
    });
  };
  const resumo = item === undefined ? null : resumoDoPe(item, quantidade);
  const carga = item === undefined ? null : cargaTotalKg(item, quantidade);
  return (
    <>
      <LinhaSelect id="cx-pes-modelo" rotulo="Modelo do pé (catálogo)" valor={atual ?? ''} opcoes={opcoes} onChange={escolher} />
      {resumo !== null && <div className="fam-hint">{resumo}</div>}
      {carga !== null && <div className="fam-hint">Carga total estimada: {carga} kg</div>}
      {item?.ilustrativo && <div className="fam-msg aviso" role="status">medidas ilustrativas: confirme com o fornecedor</div>}
    </>
  );
}

/** Campos da base com rodape `pes` ou `roldana`: modelo do catálogo, altura, afastamento, passos e lado do pé, com os valores efetivos (padrão quando o campo falta). */
function BlocoPes({ rodape, avancado }: { rodape: RodapeCaixa; avancado: boolean }): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const cfg = configDePes(rodape);
  const tipo = rodape.tipo === 'roldana' ? 'roldana' : 'pes';
  const quantidade = contagemDePes(familia);
  return (
    <>
      <SeletorModeloPe rodape={rodape} tipo={tipo} quantidade={quantidade} />
      <CampoPes id="cx-pes-altura" rotulo="Altura dos pés (mm)" valor={rodape.altura}
        aviso={tipo === 'pes' ? avisoAlturaPes(rodape.altura) : null} montar={(altura) => ({ altura })} />
      <QuantidadeDePes quantidade={quantidade} />
      {avancado && (
        <>
          <CampoPes id="cx-pes-afast" rotulo="Afastamento das bordas (mm)" valor={cfg.afastamento}
            montar={(pesAfastamento) => ({ pesAfastamento })} />
          <CampoPes id="cx-pes-passo-l" rotulo={t('famf_pes_dist_larg')} valor={cfg.passoLargura}
            montar={(pesPassoLargura) => ({ pesPassoLargura })} />
          <CampoPes id="cx-pes-passo-p" rotulo={t('famf_pes_dist_prof')} valor={cfg.passoProfundidade}
            montar={(pesPassoProfundidade) => ({ pesPassoProfundidade })} />
          <CampoPes id="cx-pes-lado" rotulo="Lado do pé (mm)" valor={cfg.lado}
            montar={(pesLado) => ({ pesLado })} />
        </>
      )}
      <div className="fam-hint">Pés: {quantidade}</div>
    </>
  );
}

/** "Quantidade de pés" (4, 6, 8...): grava a distância máxima entre pés que dá essa quantidade neste tamanho de móvel. */
function QuantidadeDePes({ quantidade }: { quantidade: number }): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const [erro, setErro] = useState<string | null>(null);
  const [texto, setTexto] = useState(String(quantidade));
  useEffect(() => setTexto(String(quantidade)), [quantidade]);
  const aplicar = (n: number): void => {
    const L = Number(familia.parametros.find((p) => p.id === 'L')?.padrao);
    const P = Number(familia.parametros.find((p) => p.id === 'P')?.padrao);
    const passos = Number.isInteger(n) ? passosParaQuantidadeDePes(L, P, n) : null;
    if (passos === null) { setErro(t('famf_pes_impossivel', { n: Number.isFinite(n) ? n : 0 })); setTexto(String(quantidade)); return; }
    setErro(null);
    const motivo = executarPeca('Quantidade de pés', (f) => alterarEstruturaCaixaria(f, { rodape: { pesPassoLargura: passos.passoLargura, pesPassoProfundidade: passos.passoProfundidade } }));
    if (motivo !== null) setErro(motivo);
  };
  return (
    <>
      <div className="fam-row">
        <label htmlFor="cx-pes-quantidade">{t('famf_pes_quantidade')}</label>
        <div className="fam-cx-pills" style={{ padding: 0 }}>
          {[4, 6, 8].map((n) => (
            <button key={n} type="button" className={`fam-cx-pill${quantidade === n ? ' on' : ''}`} onClick={() => aplicar(n)}>{n}</button>
          ))}
          <input id="cx-pes-quantidade" type="number" min={4} max={32} step={2} className="fam-f mono" style={{ width: 56 }} value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onBlur={() => { const n = Number(texto); if (texto.trim() !== '' && n !== quantidade) aplicar(n); else setTexto(String(quantidade)); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        </div>
      </div>
      <div className="fam-hint">{t('famf_pes_quantidade_dica')}</div>
      {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
    </>
  );
}

/**
 * Campos da base com rodape `sapata`: lados com sapata (caixas de marcar, uma peça por lado), altura e recuo. Sapata antiga
 * (sem `sapataLados`) mantém o select de sentido e o comprimento pela medida padrão até marcar um lado.
 */
function BlocoSapata({ rodape, avancado }: { rodape: RodapeCaixa; avancado: boolean }): ReactElement {
  const familia = useFamilia((s) => s.historico.atual);
  const comprimento = comprimentoDaSapata(familia);
  const lados = rodape.sapataLados;
  const alternarLado = (lado: LadoSapata, marcado: boolean): void => {
    const atuais = lados ?? [];
    const novos = LADOS_SAPATA_UI.map(([l]) => l).filter((l) => (l === lado ? marcado : atuais.includes(l)));
    executarPeca('Alterar sapata', (f) => alterarEstruturaCaixaria(f, { rodape: { sapataLados: novos } }));
  };
  return (
    <>
      {LADOS_SAPATA_UI.map(([lado, rotulo]) => (
        <LinhaCheck key={lado} id={`cx-sapata-${lado}`} rotulo={rotulo} texto="Com sapata" checked={lados?.includes(lado) ?? false}
          onChange={(marcado) => alternarLado(lado, marcado)} />
      ))}
      {lados === undefined && (
        <>
          <LinhaSelect id="cx-sapata-sentido" rotulo="Sentido da sapata" valor={rodape.sapataSentido ?? 'largura'} opcoes={SENTIDOS_SAPATA}
            onChange={(sapataSentido) => executarPeca('Alterar sentido da sapata', (f) => alterarEstruturaCaixaria(f, { rodape: { sapataSentido } }))} />
          <div className="fam-hint">Sapata antiga: marque os lados acima para trocar pelo modo por lados.</div>
        </>
      )}
      <CampoPes id="cx-sapata-altura" rotulo="Altura da sapata (mm)" valor={rodape.altura} montar={(altura) => ({ altura })} />
      {avancado && <CampoPes id="cx-sapata-rec" rotulo="Recuo da sapata (mm)" valor={rodape.recuo} montar={(recuo) => ({ recuo })} />}
      {lados === undefined && comprimento !== null && <div className="fam-hint">Comprimento da sapata: {comprimento} mm</div>}
    </>
  );
}

function lerNum(bruto: string, minimo = 1): number | null {
  if (bruto.trim() === '') return null;
  const n = Number(bruto);
  return Number.isFinite(n) && n >= minimo ? n : null;
}

export function LinhaSelect<T extends string>({ id, rotulo, valor, opcoes, onChange }: {
  id: string; rotulo: string; valor: T; opcoes: Array<[T, string]>; onChange: (v: T) => void;
}): ReactElement {
  return (
    <div className="fam-row">
      <label htmlFor={id}>{rotulo}</label>
      <select id={id} className="fam-f" value={valor} onChange={(e) => onChange(e.target.value as T)}>
        {opcoes.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
      </select>
    </div>
  );
}

export function LinhaNumero({ id, rotulo, valor, min = 0, max, step = 1, semPadding = false, onChange }: {
  id: string; rotulo: string; valor: number; min?: number; max?: number; step?: number; semPadding?: boolean; onChange: (n: number) => void;
}): ReactElement {
  return (
    <div className="fam-row" style={semPadding ? { padding: 0 } : undefined}>
      <label htmlFor={id}>{rotulo}</label>
      <input
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        className="fam-f mono"
        value={valor}
        onChange={(e) => {
          const n = lerNum(e.target.value, min);
          if (n !== null && (max === undefined || n <= max)) onChange(n);
        }}
      />
    </div>
  );
}

export function LinhaCheck({ id, rotulo, texto, checked, onChange }: {
  id: string; rotulo: string; texto: string; checked: boolean; onChange: (v: boolean) => void;
}): ReactElement {
  return (
    <div className="fam-row">
      <label htmlFor={id}>{rotulo}</label>
      <label className="fam-cx-check">
        <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>{texto}</span>
      </label>
    </div>
  );
}

/** Laterais, base e topo: a estrutura da caixa. */
export function SecaoEstrutura({ cx }: { cx: Caixaria }): ReactElement {
  const { t } = useT();
  return (
    <LinhaSelect id="cx-estrutura" rotulo={t('famc_sec_estrutura')} valor={cx.estrutura} opcoes={ESTRUTURAS}
      onChange={(estrutura) => executarPeca('Alterar estrutura', (f) => alterarEstruturaCaixaria(f, { estrutura }))} />
  );
}

/** Rodapé e pés. No Básico: o tipo, o modelo, a altura e a quantidade de pés; o Avançado abre afastamentos e passos. */
export function SecaoRodape({ cx, avancado }: { cx: Caixaria; avancado: boolean }): ReactElement {
  return (
    <div id="fam-base-painel" tabIndex={-1}>
      <LinhaSelect id="cx-rodape-tipo" rotulo="Rodapé" valor={cx.rodape.tipo} opcoes={RODAPES}
        onChange={(tipo) => executarPeca('Alterar rodapé', (f) => alterarEstruturaCaixaria(f, {
          rodape: {
            tipo,
            altura: tipo === 'nenhum' ? cx.rodape.altura : (cx.rodape.altura > 0 ? cx.rodape.altura : ALTURA_INICIAL_RODAPE[tipo]),
            recuo: tipo === 'recuado' ? (cx.rodape.recuo > 0 ? cx.rodape.recuo : 50) : cx.rodape.recuo,
            pesModelo: undefined, // o modelo de pé é de um tipo só (pés ou roldana): ao trocar o rodapé, volta ao Padrão
          },
        }))} />
      {(cx.rodape.tipo === 'pes' || cx.rodape.tipo === 'roldana') && <BlocoPes rodape={cx.rodape} avancado={avancado} />}
      {cx.rodape.tipo === 'sapata' && <BlocoSapata rodape={cx.rodape} avancado={avancado} />}
      {cx.rodape.tipo === 'recuado' && (
        <>
          <LinhaNumero id="cx-rodape-alt" rotulo="Altura rodapé (mm)" valor={cx.rodape.altura} min={10} step={5}
            onChange={(altura) => executarPeca('Alterar altura do rodapé', (f) => alterarEstruturaCaixaria(f, { rodape: { altura } }))} />
          <LinhaNumero id="cx-rodape-rec" rotulo="Recuo rodapé (mm)" valor={cx.rodape.recuo} min={0} step={5}
            onChange={(recuo) => executarPeca('Alterar recuo do rodapé', (f) => alterarEstruturaCaixaria(f, { rodape: { recuo } }))} />
        </>
      )}
    </div>
  );
}

/** Fundo da caixa. O tipo basta no Básico; espessura e recuo são do Avançado. */
export function SecaoFundo({ cx, avancado }: { cx: Caixaria; avancado: boolean }): ReactElement {
  return (
    <>
      <LinhaSelect id="cx-fundo-tipo" rotulo="Fundo" valor={cx.fundo.tipo} opcoes={FUNDOS}
        onChange={(tipo) => executarPeca('Alterar fundo', (f) => alterarEstruturaCaixaria(f, {
          fundo: { tipo, espessura: tipo === 'nenhum' ? cx.fundo.espessura : (tipo === 'espesso' ? Math.max(15, cx.fundo.espessura || 18) : (cx.fundo.espessura > 0 ? cx.fundo.espessura : 6)) },
        }))} />
      {avancado && cx.fundo.tipo !== 'nenhum' && (
        <LinhaNumero id="cx-fundo-esp" rotulo="Espessura fundo (mm)" valor={cx.fundo.espessura} min={2} step={1}
          onChange={(espessura) => executarPeca('Alterar espessura do fundo', (f) => alterarEstruturaCaixaria(f, { fundo: { espessura } }))} />
      )}
      {avancado && cx.fundo.tipo === 'encaixado' && (
        <LinhaNumero id="cx-fundo-rec" rotulo="Recuo fundo (mm)" valor={cx.fundo.recuo} min={0} step={1}
          onChange={(recuo) => executarPeca('Alterar recuo do fundo', (f) => alterarEstruturaCaixaria(f, { fundo: { recuo } }))} />
      )}
    </>
  );
}

/** Tampo. No Básico: com ou sem tampo, borda engrossada e recorte (pia ou cooktop); medidas do tampo e do recorte no Avançado. */
export function SecaoTampo({ cx, avancado }: { cx: Caixaria; avancado: boolean }): ReactElement {
  const tampo = cx.tampo;
  const editarTampo = (rotulo: string, fn: (t: TampoCaixa) => TampoCaixa): void => {
    executarPeca(rotulo, (f) => (f.caixaria?.tampo ? definirTampoCaixaria(f, fn(f.caixaria.tampo)) : null));
  };
  return (
    <>
      <LinhaCheck id="cx-tampo-ativo" rotulo="Tampo" texto={tampo ? 'Ativo' : 'Sem tampo'} checked={Boolean(tampo)}
        onChange={(ativar) => executarPeca(ativar ? 'Ativar tampo' : 'Remover tampo', (f) => definirTampoCaixaria(f, ativar ? TAMPO_PADRAO : null))} />
      {tampo && (
        <>
          {avancado && (
            <>
              <LinhaNumero id="cx-tampo-esp" rotulo="Espessura tampo (mm)" valor={tampo.espessura} min={10} step={1}
                onChange={(espessura) => editarTampo('Alterar espessura do tampo', (t) => ({ ...t, espessura }))} />
              <LinhaNumero id="cx-tampo-av" rotulo="Avanço frente (mm)" valor={tampo.avancoFrente} min={-500} step={5}
                onChange={(avancoFrente) => editarTampo('Alterar avanço do tampo', (t) => ({ ...t, avancoFrente }))} />
            </>
          )}
          <LinhaCheck id="cx-tampo-eng" rotulo="Engrossado" texto="Borda engrossada" checked={Boolean(tampo.engrossado)}
            onChange={(engrossado) => editarTampo('Alterar engrossamento', (t) => ({ ...t, engrossado }))} />
          <LinhaCheck id="cx-tampo-rec" rotulo="Recorte pia/cooktop" texto={tampo.recorte ? 'Com recorte' : 'Sem recorte'} checked={Boolean(tampo.recorte)}
            onChange={(ligar) => editarTampo('Alternar recorte', (t) => {
              const p = { ...t };
              if (ligar) p.recorte = { largura: 500, profundidade: 400 }; else delete p.recorte;
              return p;
            })} />
          {avancado && tampo.recorte && (
            <>
              <LinhaNumero id="cx-rec-larg" rotulo="Largura recorte (mm)" valor={tampo.recorte.largura} min={50} step={10}
                onChange={(largura) => editarTampo('Alterar largura do recorte', (t) => ({ ...t, recorte: { ...t.recorte!, largura } }))} />
              <LinhaNumero id="cx-rec-prof" rotulo="Prof. recorte (mm)" valor={tampo.recorte.profundidade} min={50} step={10}
                onChange={(profundidade) => editarTampo('Alterar profundidade do recorte', (t) => ({ ...t, recorte: { ...t.recorte!, profundidade } }))} />
            </>
          )}
        </>
      )}
    </>
  );
}

/** Laterais de acabamento (tamponamento) por face: a mesma coisa que a ferramenta da camada Acabamento. */
export function SecaoLateraisAcabamento({ cx }: { cx: Caixaria }): ReactElement {
  const tamp = cx.tamponamentos ?? {};
  const alternarTamp = (face: keyof Pick<TamponamentoCaixa, 'esquerda' | 'direita' | 'topo' | 'base'>): void => {
    executarPeca('Alterar tamponamento', (f) => {
      const atual = f.caixaria?.tamponamentos ?? {};
      const proximo: TamponamentoCaixa = { ...atual, [face]: !atual[face] };
      const algum = Boolean(proximo.esquerda || proximo.direita || proximo.topo || proximo.base);
      return definirTamponamentosCaixaria(f, algum ? proximo : null);
    });
  };
  return (
    <div className="fam-cx-checks">
      {([['esquerda', 'Esquerda'], ['direita', 'Direita'], ['topo', 'Topo'], ['base', 'Base']] as const).map(([k, r]) => (
        <label key={k} className="fam-cx-check">
          <input type="checkbox" checked={Boolean(tamp[k])} onChange={() => alternarTamp(k)} /><span>{r}</span>
        </label>
      ))}
    </div>
  );
}

/** A casca inteira numa só coluna (como era antes das camadas); o painel contextual usa as seções separadas. */
export function SecaoCaixariaBase({ cx }: { cx: Caixaria }): ReactElement {
  const { t } = useT();
  return (
    <>
      <div className="fam-cx-sub">Caixaria base</div>
      <SecaoEstrutura cx={cx} />
      <SecaoRodape cx={cx} avancado />
      <SecaoFundo cx={cx} avancado />
      <SecaoTampo cx={cx} avancado />
      <div className="fam-cx-sub">{t('famf_acabamentos')}</div>
      <SecaoLateraisAcabamento cx={cx} />
    </>
  );
}
