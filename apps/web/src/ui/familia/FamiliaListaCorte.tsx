import {
  PRESETS_CHAPA,
  aproveitamentoDaChapa,
  fitasPorMaterial,
  planoChapasCsv,
  pontosDoContornoNoSvg,
  resumirLista,
  sobraDaChapa,
  svgDaChapa,
  svgDoPlanoCompleto,
  tamanhoDaFonte,
  textoQueCabe,
  type LinhaLista,
  type PlanoDaChapa,
} from '@hestia/engine';
import type { Catalogo } from '@hestia/model';
import { useMemo, useState, type ReactElement } from 'react';
import { entregarArquivo } from '../../editor/entregarArquivo.ts';
import { CampoNumero } from './FamiliaParametrosCampos.tsx';
import { tm } from '../moveisTextos.ts';
import { pecasForaDoPlano } from './familiaCorte.ts';
import { nomeDoArquivo, textoArea, textoMetros, textoMm, textoPercentual } from './familiaLista.ts';
import {
  comAjuste,
  comTamanho,
  criarMemoDePlanoChapas,
  erroDoCampo,
  linhasSemChapa,
  rotulosDoCsv,
  rotulosDoSvg,
  semAjuste,
  temAjuste,
  type AjustesPorChapa,
} from './familiaPlanoChapa.ts';
import './familiaCorte.css';
import './familiaPlanoChapa.css';
import { Alternar } from '../kit/index.ts';

/**
 * Aba "Plano de chapa": uma seção por tipo de chapa usada, com tamanho, refilo, serra e veio editáveis, o desenho de
 * cada chapa cortada (peças rotuladas) e a exportação em CSV e SVG. Cálculo no motor (`planoDeChapas`).
 */

interface PropsCorte {
  linhas: readonly LinhaLista[];
  catalogo: Catalogo;
  /** Base do nome dos arquivos exportados (limpa antes de usar). */
  nomeBase?: string;
  /**
   * Ajustes das chapas guardados por quem usa a aba (para sobreviverem à troca de aba). Sem eles a aba guarda os seus,
   * e perde ao ser desmontada.
   */
  ajustes?: AjustesPorChapa;
  aoMudarAjustes?: (ajustes: AjustesPorChapa) => void;
}

const ERRO_DA_CONFIG = {
  tamanho: 'famcorte_erro_tamanho',
  refilo: 'famcorte_erro_refilo',
  serra: 'famcorte_erro_serra',
  margem: 'famcorte_erro_margem',
} as const;

const NOME_DO_PRESET: Record<string, 'famcorte_preset_mdf' | 'famcorte_preset_compensado'> = {
  mdf: 'famcorte_preset_mdf',
  compensado: 'famcorte_preset_compensado',
};

const MEMO_PLANO = criarMemoDePlanoChapas();

type CampoNumerico = 'largura' | 'altura' | 'refilo' | 'kerf' | 'margem';

interface PropsConfig {
  item: PlanoDaChapa;
  ajustes: AjustesPorChapa;
  aoMudar: (proximo: (atual: AjustesPorChapa) => AjustesPorChapa) => void;
}

function ConfigDaChapa({ item, ajustes, aoMudar }: PropsConfig): ReactElement {
  const id = item.chapaId;
  const campo = (
    chave: CampoNumerico,
    rotulo: 'famcorte_largura' | 'famcorte_altura' | 'famcorte_refilo' | 'famcorte_serra' | 'famcorte_margem',
  ): ReactElement => (
    <label>
      {tm(rotulo)}
      <CampoNumero
        valor={chave === 'margem' ? (item.config.margem ?? 0) : item.config[chave]}
        ariaLabel={`${item.nome}: ${tm(rotulo)}`}
        classe="fam-lista-campo"
        aoGravar={(n) => {
          if (n === undefined) {
            aoMudar((atual) => comAjuste(atual, id, chave, undefined));
            return true;
          }
          const erro = erroDoCampo(chave, n);
          if (erro !== null) return tm(erro);
          aoMudar((atual) => comAjuste(atual, id, chave, n));
          return true;
        }}
      />
    </label>
  );
  return (
    <div className="fam-plano-config">
      {campo('largura', 'famcorte_largura')}
      {campo('altura', 'famcorte_altura')}
      {campo('refilo', 'famcorte_refilo')}
      {campo('kerf', 'famcorte_serra')}
      {campo('margem', 'famcorte_margem')}
      <span className="fam-plano-check" title={tm('famcorte_veio_dica')}>
        <Alternar checked={item.config.veio} onChange={(v) => aoMudar((atual) => comAjuste(atual, id, 'veio', v))}>{tm('famcorte_veio')}</Alternar>
      </span>
      {PRESETS_CHAPA.map((preset) => (
        <button
          key={preset.id}
          type="button"
          className="fam-bt"
          title={tm('famcorte_preset_dica')}
          onClick={() => aoMudar((atual) => comTamanho(atual, id, preset.largura, preset.altura))}
        >
          {tm(NOME_DO_PRESET[preset.id] ?? 'famcorte_preset_mdf')}
        </button>
      ))}
      <button
        type="button"
        className="fam-bt"
        title={tm('famcorte_restaurar_dica')}
        disabled={!temAjuste(ajustes, id)}
        onClick={() => aoMudar((atual) => semAjuste(atual, id))}
      >
        {tm('famcorte_restaurar')}
      </button>
    </div>
  );
}

function DesenhoDaChapa({ item, indice }: { item: PlanoDaChapa; indice: number }): ReactElement {
  const { largura, altura, refilo } = item.config;
  const cortada = item.plano.chapas[indice]!;
  return (
    <svg
      viewBox={`0 0 ${largura} ${altura}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={tm('mov_chapa_plano_aria', { n: indice + 1 })}
    >
      <rect className="fam-lista-chapa-bruta" x={0} y={0} width={largura} height={altura} />
      <rect className="fam-lista-chapa-util" x={refilo} y={refilo} width={largura - 2 * refilo} height={altura - 2 * refilo} />
      {cortada.posicoes.map((posicao) => {
        const peca = item.pecas[posicao.peca];
        const nomeCompleto = peca?.id ?? tm('mov_peca_n', { n: posicao.peca + 1 });
        const medida = `${textoMm(peca?.comprimento ?? posicao.w)} × ${textoMm(peca?.largura ?? posicao.h)}`;
        const fonte = tamanhoDaFonte(posicao.w, posicao.h);
        const y = altura - posicao.y - posicao.h;
        const nome = textoQueCabe(nomeCompleto, posicao.w - 8, fonte);
        const duasLinhas = nome !== '' && posicao.h >= fonte * 2.6;
        const cx = posicao.x + posicao.w / 2;
        const cy = y + posicao.h / 2;
        const contorno = pontosDoContornoNoSvg(posicao, altura);
        const livre = contorno !== '';
        return (
          <g key={posicao.peca} className="fam-lista-peca-g">
            <title>{`${nomeCompleto} — ${medida} mm${livre ? ` · ${tm('famcorte_contorno_livre')}` : ''}`}</title>
            <rect className={livre ? 'fam-lista-peca fam-lista-peca-caixa' : 'fam-lista-peca'} x={posicao.x} y={y} width={posicao.w} height={posicao.h} />
            {livre && <polygon className="fam-lista-peca-contorno" points={contorno} />}
            {nome !== '' && (
              <text className="fam-lista-peca-nome" fontSize={fonte} x={cx} y={duasLinhas ? cy - fonte * 0.15 : cy + fonte * 0.35} textAnchor="middle">{nome}</text>
            )}
            {duasLinhas && (
              <text className="fam-lista-peca-medida" fontSize={fonte} x={cx} y={cy + fonte * 1.05} textAnchor="middle">
                {textoQueCabe(`${medida}${posicao.girada ? ' ↻' : ''}`, posicao.w - 8, fonte)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function SecaoDaChapa({ item, ajustes, aoMudar, nomeBase }: PropsConfig & { nomeBase: string }): ReactElement {
  const fora = pecasForaDoPlano(item.pecas, item.plano.naoCouberam, item.config);
  const svgRotulos = rotulosDoSvg((k) => tm(k));
  const total = item.plano.chapas.length;
  return (
    <section className="fam-plano-bloco" aria-label={item.nome}>
      <div className="fam-plano-bloco-titulo">
        {item.nome} · {textoMm(item.config.largura)} × {textoMm(item.config.altura)} mm
      </div>
      <ConfigDaChapa item={item} ajustes={ajustes} aoMudar={aoMudar} />
      {item.erro !== null && <div className="fam-plano-erro" role="alert">{tm(ERRO_DA_CONFIG[item.erro])}</div>}

      {fora.length > 0 && item.erro === null && (
        <section className="fam-lista-nao-coube" role="alert" aria-label={tm('mov_corte_nao_couberam_aria')}>
          <div className="fam-lista-nao-coube-titulo">{tm('mov_corte_nao_couberam', { n: fora.length })}</div>
          <ul>
            {fora.map((peca, indice) => (
              <li key={`${peca.nome}-${indice}`}>
                <span className="fam-lista-nao-coube-nome">{peca.nome}</span>
                <span className="fam-lista-nao-coube-medida">{peca.medida}</span>
                <span className="fam-lista-nao-coube-motivo">{peca.motivo}</span>
                <span className="fam-lista-nao-coube-dica">{peca.dica}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="fam-lista-corte-resumo">
        <span>{tm('mov_aproveitamento')} <b>{textoPercentual(item.plano.aproveitamento)}</b></span>
        <span>{tm('famcorte_aprov_bruto')} <b>{textoPercentual(item.aproveitamentoBruto)}</b></span>
        <span>{tm('mov_orc_chapas')}: <b>{total}</b></span>
      </div>

      <div className="fam-lista-chapas">
        {item.plano.chapas.map((cortada, indice) => (
          <div className="fam-lista-chapa" key={indice}>
            <div className="fam-plano-chapa-acoes">
              <span className="fam-lista-chapa-topo">
                {tm('famcorte_chapa_titulo', { nome: item.nome, n: indice + 1, total })}
                {' · '}
                {tm('famcorte_chapa_resumo', {
                  aprov: textoPercentual(aproveitamentoDaChapa(cortada, item.config)),
                  pecas: cortada.posicoes.length,
                })}
                {' · '}
                {tm('famcorte_chapa_sobra', { area: textoArea(sobraDaChapa(cortada, item.config) / 1e6, 3) })}
              </span>
              <button
                type="button"
                className="fam-bt"
                onClick={() => {
                  void entregarArquivo({
                    nome: nomeDoArquivo(nomeBase, `${item.chapaId}-${String(indice + 1).padStart(2, '0')}`, 'svg'),
                    conteudo: svgDaChapa(item, indice, svgRotulos),
                  });
                }}
              >
                {tm('famcorte_baixar_svg')}
              </button>
            </div>
            <DesenhoDaChapa item={item} indice={indice} />
          </div>
        ))}
      </div>
    </section>
  );
}

export function FamiliaListaCorte({ linhas, catalogo, nomeBase = 'projeto', ajustes: ajustesDeFora, aoMudarAjustes }: PropsCorte): ReactElement {
  const [interno, setInterno] = useState<AjustesPorChapa>({});
  const ajustes = ajustesDeFora ?? interno;
  const mudar = (proximo: (atual: AjustesPorChapa) => AjustesPorChapa): void => {
    if (aoMudarAjustes === undefined) setInterno(proximo);
    else aoMudarAjustes(proximo(ajustes));
  };
  const plano = useMemo(() => MEMO_PLANO.obter(linhas, catalogo, ajustes), [linhas, catalogo, ajustes]);
  const semChapa = linhasSemChapa(linhas, catalogo);
  const fitas = useMemo(() => fitasPorMaterial(resumirLista(linhas).fitaMetros, catalogo), [linhas, catalogo]);

  if (plano.porChapa.length === 0) {
    return <p className="fam-hint">{tm('mov_corte_sem_chapa')}</p>;
  }

  const baixarPlanoCsv = (): void => {
    void entregarArquivo({ nome: nomeDoArquivo(nomeBase, 'plano-chapa', 'csv'), conteudo: planoChapasCsv(plano, rotulosDoCsv((k) => tm(k)).plano) });
  };
  const baixarPlanoSvg = (): void => {
    void entregarArquivo({ nome: nomeDoArquivo(nomeBase, 'plano-chapa', 'svg'), conteudo: svgDoPlanoCompleto(plano, rotulosDoSvg((k) => tm(k))) });
  };

  return (
    <div className="fam-lista-aba-conteudo">
      <div className="fam-plano-geral">
        <span>{tm('famcorte_total_chapas')}: <b>{plano.totalChapas}</b></span>
        <span>{tm('mov_aproveitamento')} <b>{textoPercentual(plano.aproveitamento)}</b></span>
        <span>{tm('famcorte_total_pecas')}: <b>{plano.pecasColocadas}</b></span>
        <span>{tm('famcorte_total_sobra', { area: textoArea(Math.max(0, plano.areaChapasM2 - plano.areaPecasM2), 3) })}</span>
        <span className="fam-lista-espaco" />
        <button type="button" className="fam-bt" disabled={plano.totalChapas === 0} onClick={baixarPlanoSvg}>{tm('famcorte_baixar_svg_todas')}</button>
        <button type="button" className="fam-bt" onClick={baixarPlanoCsv}>{tm('famcorte_baixar_plano_csv')}</button>
      </div>

      {semChapa > 0 && <p className="fam-hint">{tm('famcorte_sem_chapa', { n: semChapa })}</p>}
      {fitas.length > 0 && (
        <p className="fam-hint">
          {tm('mov_lista_fita_material')}: {fitas.map((item) => `${item.material} ${textoMetros(item.metros)}`).join(' · ')}
        </p>
      )}

      {plano.porChapa.map((item) => (
        <SecaoDaChapa key={item.chapaId} item={item} ajustes={ajustes} aoMudar={mudar} nomeBase={nomeBase} />
      ))}
    </div>
  );
}
