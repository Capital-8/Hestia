import { memo, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  BIBLIOTECA_BASE,
  BIBLIOTECA_MEP,
  GERADORES_CORTINA,
  GERADORES_MOVEIS,
  familiaDaBiblioteca,
  type Familia,
  type Project,
} from '@hestia/model';
import type { GrupoReconhecimento } from '@hestia/io';
import { editor, useProject } from '../../editor/controller.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import {
  alvoInicialDaLinha,
  aplicarConferencia,
  agruparConferencia,
  abaInicial,
  fecharConferenciaIfc,
  type AlvoConferencia,
  type CategoriaConferencia,
  type LinhaConferencia,
  useConferenciaIfc,
} from '../../editor/ifcConferencia.ts';
import { localizarNaPlanta } from '../../editor/ifcConferenciaAcoes.ts';
import {
  esquecerTodasEscolhas,
  lembrarEscolhas,
  lerEscolhasLembradas,
  type EscolhasLembradas,
} from '../../editor/ifcConferenciaPreferencias.ts';
import { faixaVisivel } from '../../editor/sheetInsertSources.ts';
import { Abas, Aviso, Botao, Janela, ListaSuspensa, Rodape, Vazio, vars, type OpcaoSeletor } from '../kit/index.ts';
import { miniaturaDaFamilia, type MiniaturaFamilia, type RetanguloMiniatura } from '../familia/familiaMiniatura.ts';
import { ehFamiliaMep, silhuetaMep, silhuetaMepEmCache, type SilhuetaMep } from '../miniaturaMep.ts';
import { MINIATURA_LG } from '../miniaturas.ts';
import './familiasImportadas.css';

/** Altura fixa da linha no CSS (`.ifec-linha`) para a lista virtualizada de 500+ grupos rolar sem montar tudo. */
const ALTURA_LINHA = 88;
const ALTURA_LISTA_PADRAO = 380;
const FOLGA_LINHAS = 4;
const VALOR_OBJETO = 'generico';
const TAMANHO_MINI = { largura: 46, altura: 34 };

/** Nome comum da classe IFC no idioma da interface; a classe original fica só na dica (title). */
const CLASSE_COMUM: Readonly<Record<string, keyof Dict>> = {
  IFCJUNCTIONBOX: 'ifec_classe_caixa',
  IFCOUTLET: 'ifec_classe_tomada',
  IFCSWITCHINGDEVICE: 'ifec_classe_interruptor',
  IFCLIGHTFIXTURE: 'ifec_classe_luminaria',
  IFCCABLECARRIERSEGMENT: 'ifec_classe_eletroduto',
  IFCCABLECARRIERFITTING: 'ifec_classe_conexao',
  IFCPIPEFITTING: 'ifec_classe_conexao',
  IFCFLOWFITTING: 'ifec_classe_conexao',
  IFCDUCTFITTING: 'ifec_classe_conexao',
  IFCELECTRICDISTRIBUTIONBOARD: 'ifec_classe_quadro',
  IFCSENSOR: 'ifec_classe_sensor',
  IFCELECTRICAPPLIANCE: 'ifec_classe_aparelho',
  IFCPROTECTIVEDEVICE: 'ifec_classe_protecao',
  IFCPIPESEGMENT: 'ifec_classe_tubulacao',
  IFCFLOWSEGMENT: 'ifec_classe_tubulacao',
  IFCCABLESEGMENT: 'ifec_classe_cabo',
  IFCDUCTSEGMENT: 'ifec_classe_duto',
};

const chaveComumDaClasse = (classe: string): keyof Dict =>
  CLASSE_COMUM[String(classe ?? '').trim().toUpperCase()] ?? 'ifec_classe_elemento';

const listaDeFamilias = (p: Project): Familia[] => {
  const vistos = new Set<string>();
  const out: Familia[] = [];
  for (const f of [...Object.values(p.componentFamilies ?? {}), ...BIBLIOTECA_BASE, ...BIBLIOTECA_MEP, ...GERADORES_MOVEIS, ...GERADORES_CORTINA]) {
    if (vistos.has(f.id)) continue;
    vistos.add(f.id);
    out.push(f);
  }
  return out;
};

const familiaDe = (p: Project, familyId: string | null): Familia | null => {
  if (!familyId) return null;
  return p.componentFamilies?.[familyId] ?? familiaDaBiblioteca(familyId) ?? null;
};

function corDaMiniatura(r: RetanguloMiniatura): string {
  if (r.vazio) return 'var(--fam-fundo)';
  if (r.papel === 'porta' || r.papel === 'frente_gaveta') return 'var(--fam-porta)';
  if (r.papel === 'tampo') return 'var(--fam-tampo)';
  if (r.papel === 'fundo' || r.papel === 'generica') return 'var(--fam-fundo)';
  return 'var(--fam-corpo)';
}

type DesenhoMiniatura =
  | { tipo: 'silhueta'; silhueta: SilhuetaMep }
  | { tipo: 'retangulos'; miniatura: MiniaturaFamilia };

/** Cache por família: a miniatura (silhueta MEP ou elevação de peças) não é refeita ao rolar a lista. */
const cacheDesenhos = new WeakMap<Familia, DesenhoMiniatura>();

function desenhoDaFamilia(familia: Familia): DesenhoMiniatura {
  const mep = ehFamiliaMep(familia);
  const anterior = cacheDesenhos.get(familia);
  if (anterior && (!mep || (anterior.tipo === 'silhueta' && silhuetaMepEmCache(familia, MINIATURA_LG.largura, MINIATURA_LG.altura)))) return anterior;
  const silhueta = mep ? silhuetaMep(familia, MINIATURA_LG.largura, MINIATURA_LG.altura) : null;
  const desenho: DesenhoMiniatura = silhueta
    ? { tipo: 'silhueta', silhueta }
    : { tipo: 'retangulos', miniatura: miniaturaDaFamilia(familia, MINIATURA_LG.largura, MINIATURA_LG.altura) };
  cacheDesenhos.set(familia, desenho);
  return desenho;
}

const Miniatura = memo(function Miniatura({ familia }: { familia: Familia | null }): ReactElement {
  if (!familia) {
    return <span className="ifec-mini ifec-mini-vazia" aria-hidden="true">—</span>;
  }
  const desenho = desenhoDaFamilia(familia);
  if (desenho.tipo === 'silhueta') {
    const { silhueta } = desenho;
    return (
      <span className="ifec-mini" aria-hidden="true">
        <svg viewBox={`0 0 ${silhueta.largura} ${silhueta.altura}`} width={TAMANHO_MINI.largura} height={TAMANHO_MINI.altura} focusable="false">
          {silhueta.triangulos.map((t, i) => (
            <path key={i} d={t.d} fill={t.cor} stroke={t.cor} strokeWidth={0.35} strokeLinejoin="round" />
          ))}
          <path d={silhueta.arestas} fill="none" stroke="var(--line-strong)" strokeWidth={0.6} strokeLinecap="round" />
        </svg>
      </span>
    );
  }
  const mini = desenho.miniatura;
  return (
    <span className="ifec-mini" aria-hidden="true">
      <svg viewBox={`0 0 ${mini.largura} ${mini.altura}`} width={TAMANHO_MINI.largura} height={TAMANHO_MINI.altura} focusable="false">
        {mini.retangulos.map((r, i) => (
          <rect
            key={`${r.papel}-${i}`}
            x={r.x}
            y={r.y}
            width={r.w}
            height={r.h}
            fill={corDaMiniatura(r)}
            fillOpacity={r.vazio ? 0.28 : 0.92}
            stroke="var(--line-strong)"
            strokeWidth={0.5}
          />
        ))}
      </svg>
    </span>
  );
});

type Status = { key: keyof Dict; args?: Record<string, string | number> };

function LinhaGrupo({
  linha,
  alvo,
  familia,
  lembrada,
  opcoesFamilias,
  opcoesComObjeto,
  onTrocar,
  onObjeto,
  onLocalizar,
  primeiraEscolha,
  t,
}: {
  linha: LinhaConferencia;
  alvo: AlvoConferencia;
  familia: Familia | null;
  lembrada: boolean;
  opcoesFamilias: readonly OpcaoSeletor[];
  opcoesComObjeto: readonly OpcaoSeletor[];
  onTrocar: (valor: string) => void;
  onObjeto: () => void;
  onLocalizar: () => void;
  primeiraEscolha: boolean;
  t: (key: keyof Dict, args?: Record<string, string | number>) => string;
}): ReactElement {
  const valor = alvo === 'generico' ? VALOR_OBJETO : alvo.familyId;
  const opcoes = linha.temGenericos ? opcoesComObjeto : opcoesFamilias;
  const tipo = alvo !== 'generico' && familia
    ? familia.tipos.find((tp) => tp.id === alvo.typeId)?.nome ?? ''
    : '';
  return (
    <li className="ifec-linha" data-chave={linha.chave}>
      <Miniatura familia={familia} />
      <div className="ifec-info">
        <b title={linha.texto}>{linha.texto.trim() || t('ifec_sem_descricao')}</b>
        <span className="ifec-meta" title={linha.classe}>
          {t('ifec_qtd', { n: linha.quantidade })} · {t(chaveComumDaClasse(linha.classe))}
          {lembrada ? <span className="ifec-lembrada">{t('ifec_lembrada')}</span> : null}
        </span>
      </div>
      <div className="ifec-familia">
        <ListaSuspensa
          value={valor}
          opcoes={opcoes}
          ariaLabel={t('ifec_trocar_familia')}
          dataAutofocus={primeiraEscolha}
          onChange={onTrocar}
        />
        {tipo ? <span className="ifec-familia-tipo">{tipo}</span> : null}
      </div>
      <div className="ifec-acoes">
        <Botao
          variante="small"
          ligado={alvo === 'generico'}
          disabled={!linha.temGenericos}
          onClick={onObjeto}
        >
          {t('ifec_manter_objeto')}
        </Botao>
        <Botao variante="small" onClick={onLocalizar}>{t('ifec_localizar')}</Botao>
      </div>
    </li>
  );
}

function ConteudoConferencia({ grupos }: { grupos: readonly GrupoReconhecimento[] }): ReactElement {
  const { t } = useT();
  const project = useProject();
  const info = useMemo(() => agruparConferencia(project, grupos), [project, grupos]);
  const [lembradas, setLembradas] = useState<EscolhasLembradas>(() => lerEscolhasLembradas());
  const [trocas, setTrocas] = useState<Record<string, AlvoConferencia>>({});
  const [aba, setAba] = useState<CategoriaConferencia>(() => abaInicial(info));
  const [status, setStatus] = useState<Status | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [rolagem, setRolagem] = useState(0);
  const [altura, setAltura] = useState(ALTURA_LISTA_PADRAO);
  const listaRef = useRef<HTMLUListElement | null>(null);

  const alvos = useMemo(() => {
    const out: Record<string, AlvoConferencia> = {};
    for (const linha of info.linhas) out[linha.chave] = trocas[linha.chave] ?? alvoInicialDaLinha(linha, project, lembradas);
    return out;
  }, [info, trocas, project, lembradas]);

  const familias = useMemo(() => listaDeFamilias(project), [project]);
  const opcoesFamilias = useMemo<OpcaoSeletor[]>(() => familias.map((f) => ({ valor: f.id, rotulo: f.nome })), [familias]);
  const opcoesComObjeto = useMemo<OpcaoSeletor[]>(
    () => [{ valor: VALOR_OBJETO, rotulo: t('ifec_objeto_generico') }, ...opcoesFamilias],
    [opcoesFamilias, t],
  );

  const linhas = info.porCategoria[aba];
  const temLinhas = linhas.length > 0;
  useEffect(() => {
    const el = listaRef.current;
    if (!el || !temLinhas) return undefined;
    const medir = (): void => {
      if (el.clientHeight > 0) setAltura(el.clientHeight);
    };
    medir();
    const aoRolar = (): void => setRolagem(el.scrollTop);
    el.addEventListener('scroll', aoRolar, { passive: true });
    let observador: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observador = new ResizeObserver(medir);
      observador.observe(el);
    }
    return () => {
      el.removeEventListener('scroll', aoRolar);
      observador?.disconnect();
    };
  }, [aba, temLinhas]);

  const rolagemEfetiva = Math.min(Math.max(0, rolagem), Math.max(0, linhas.length * ALTURA_LINHA - altura));
  const { primeira, ultima } = faixaVisivel(linhas.length, ALTURA_LINHA, rolagemEfetiva, altura, FOLGA_LINHAS);
  const visiveis = linhas.slice(primeira, ultima + 1);
  const topoPx = Math.max(0, primeira * ALTURA_LINHA);
  const fimPx = Math.max(0, (linhas.length - 1 - ultima) * ALTURA_LINHA);

  const trocarAba = (id: string): void => {
    setAba(id as CategoriaConferencia);
    setRolagem(0);
    if (listaRef.current) listaRef.current.scrollTop = 0;
  };

  const trocar = (linha: LinhaConferencia, valor: string): void => {
    if (valor === VALOR_OBJETO) {
      setTrocas((atuais) => ({ ...atuais, [linha.chave]: 'generico' }));
      return;
    }
    const familia = familiaDe(project, valor);
    const typeId = familia?.tipoPadrao ?? familia?.tipos[0]?.id ?? null;
    setTrocas((atuais) => ({ ...atuais, [linha.chave]: { familyId: valor, typeId } }));
  };

  const aplicar = (): void => {
    setErro(null);
    const r = aplicarConferencia(editor.store, info.linhas, alvos, t('ifec_undo_aplicar'));
    if (!r.ok) {
      setErro(r.erro ?? '');
      return;
    }
    if (r.elementos > 0) useUi.setState({ status: { key: 'ifec_status_aplicado', args: { n: r.elementos } } });
    fecharConferenciaIfc();
  };

  const lembrar = (): void => {
    const mapa: Record<string, AlvoConferencia> = {};
    for (const linha of info.linhas) mapa[linha.chave] = alvos[linha.chave]!;
    const salvas = lembrarEscolhas(info.linhas, mapa);
    setLembradas(salvas);
    setStatus({ key: 'ifec_lembradas_status', args: { n: info.linhas.length } });
  };

  const esquecer = (): void => {
    setLembradas(esquecerTodasEscolhas());
    setStatus({ key: 'ifec_esquecidas_status' });
  };

  const retomar = (linha: LinhaConferencia): void => {
    localizarNaPlanta(linha.elementoIds);
  };

  return (
    <Janela
      id="ifc-familias-importadas"
      titulo={t('ifec_titulo')}
      tamanho="G"
      onFechar={fecharConferenciaIfc}
      onSubmit={aplicar}
      rodape={
        <Rodape
          esquerda={
            <>
              <Botao onClick={lembrar}>{t('ifec_lembrar')}</Botao>
              <Botao onClick={esquecer} disabled={Object.keys(lembradas).length === 0}>{t('ifec_esquecer')}</Botao>
            </>
          }
          extras={<Botao onClick={fecharConferenciaIfc}>{t('ifec_agora_nao')}</Botao>}
          onOk={aplicar}
          rotuloOk={t('kit_aplicar')}
          okDesabilitado={info.linhas.length === 0}
        />
      }
    >
      <div className="ifec-resumo" role="status" aria-live="polite">
        <span className="ifec-pill reconhecidos">{t('ifec_resumo_reconhecidos', { n: info.resumo.reconhecidos })}</span>
        <span className="ifec-sep" aria-hidden="true">·</span>
        <span className="ifec-pill duvida">{t('ifec_resumo_duvida', { n: info.resumo.duvida })}</span>
        <span className="ifec-sep" aria-hidden="true">·</span>
        <span className="ifec-pill sem">{t('ifec_resumo_sem', { n: info.resumo.semFamilia })}</span>
      </div>

      {status ? <Aviso nivel="info">{t(status.key, status.args)}</Aviso> : null}
      {erro ? <Aviso nivel="erro">{t('ifec_erro_aplicar', { msg: erro })}</Aviso> : null}

      <Abas
        ariaLabel={t('ifec_titulo')}
        ativa={aba}
        onChange={trocarAba}
        abas={[
          { id: 'duvida', rotulo: t('ifec_aba_duvida') },
          { id: 'reconhecidos', rotulo: t('ifec_aba_reconhecidos') },
          { id: 'semFamilia', rotulo: t('ifec_aba_sem') },
        ]}
      >
        {!temLinhas ? (
          <Vazio>{t('ifec_vazio')}</Vazio>
        ) : (
          <>
            <ul ref={listaRef} className="ifec-lista" data-total={linhas.length}>
              {primeira > 0 ? <li className="ifec-vspacer" aria-hidden="true" style={vars({ '--h': topoPx })} /> : null}
              {visiveis.map((linha) => {
                const alvo = alvos[linha.chave]!;
                const familia = alvo === 'generico' ? null : familiaDe(project, alvo.familyId);
                return (
                  <LinhaGrupo
                    key={linha.chave}
                    linha={linha}
                    alvo={alvo}
                    familia={familia}
                    lembrada={Object.prototype.hasOwnProperty.call(lembradas, linha.chave)}
                    opcoesFamilias={opcoesFamilias}
                    opcoesComObjeto={opcoesComObjeto}
                    onTrocar={(valor) => trocar(linha, valor)}
                    onObjeto={() => setTrocas((atuais) => ({ ...atuais, [linha.chave]: 'generico' }))}
                    onLocalizar={() => retomar(linha)}
                    primeiraEscolha={linha.chave === linhas[0]?.chave}
                    t={t}
                  />
                );
              })}
              {ultima < linhas.length - 1 ? <li className="ifec-vspacer" aria-hidden="true" style={vars({ '--h': fimPx })} /> : null}
            </ul>
          </>
        )}
      </Abas>
    </Janela>
  );
}

/**
 * Janela "Famílias do arquivo importado": aberta automaticamente após um IFC com itens reconhecidos/em dúvida e
 * reabrível pelo menu enquanto o projeto estiver aberto. Fechada, ela não assina o projeto (nada de custo no desenho).
 */
export function FamiliasImportadasDialog(): ReactElement | null {
  const aberta = useConferenciaIfc((s) => s.aberta);
  const grupos = useConferenciaIfc((s) => s.grupos);
  if (!aberta || grupos.length === 0) return null;
  return <ConteudoConferencia grupos={grupos} />;
}
