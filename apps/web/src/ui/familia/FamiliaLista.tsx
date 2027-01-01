import {
  DENSIDADE_ESPUMA_PADRAO_KG_M3,
  LARGURA_ROLO_PADRAO_M,
  SOBRA_FITA_CURVA_PADRAO_MM,
  criarCacheProducao,
  listaDePecas,
  listaProducao,
  listaProducaoCsv,
  resumirLista,
} from '@hestia/engine';
import { dxfDasPecas } from '@hestia/io';
import { useMemo, useRef, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Alternar, CampoNumero } from '../kit/index.ts';
import { Janela } from './FamiliaJanela.tsx';
import { FamiliaListaCorte } from './FamiliaListaCorte.tsx';
import { FamiliaListaCortePainel } from './FamiliaListaCortePainel.tsx';
import { FamiliaListaCusto } from './FamiliaListaCusto.tsx';
import { FamiliaListaEtiquetas } from './FamiliaListaEtiquetas.tsx';
import { FamiliaListaTabela } from './FamiliaListaTabela.tsx';
import { corposDaLista } from './corposDaLista.ts';
import { nomeDoArquivo, pecasEfetivas, textoDimensoesEnv } from './familiaLista.ts';
import { useMateriaisFamilia } from './familiaMateriais3d.ts';
import type { AjustesPorChapa } from './familiaPlanoChapa.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';
import { tm } from '../moveisTextos.ts';
import './familiaLista.css';

/**
 * Lista de peças do editor (diálogo largo): tabela, plano de corte, custo e etiquetas, com CSV e DXF.
 * As peças efetivas incluem as cavilhas automáticas quando a opção está ligada. Corpo que só detalha uma peça no 3D não
 * entra de novo (`corposDaLista`).
 */

type AbaLista = 'lista' | 'listacorte' | 'corte' | 'custo' | 'etiquetas';

const ABAS: ReadonlyArray<{ id: AbaLista; rotulo: () => string }> = [
  { id: 'lista', rotulo: () => 'Lista' },
  { id: 'listacorte', rotulo: () => tm('famcorte_aba_lista') },
  { id: 'corte', rotulo: () => tm('famcorte_aba_plano') },
  { id: 'custo', rotulo: () => 'Custo' },
  { id: 'etiquetas', rotulo: () => 'Etiquetas' },
];

function baixarArquivo(nome: string, conteudo: string, tipo: string): void {
  const blob = new Blob([conteudo], { type: tipo });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function FamiliaLista(): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const tipoId = useFamilia((s) => s.tipoId);
  const catalogo = useFamilia((s) => s.catalogo);
  const cavilhas = useFamilia((s) => s.cavilhas);
  const set = useFamilia((s) => s.set);
  const resolucao = useResolucao();
  const materiais = useMateriaisFamilia().lista;
  const [aba, setAba] = useState<AbaLista>('lista');
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [ajustesChapa, setAjustesChapa] = useState<AjustesPorChapa>({});
  const [sobraFitaMm, setSobraFitaMm] = useState(SOBRA_FITA_CURVA_PADRAO_MM);
  const [margemTecidoPct, setMargemTecidoPct] = useState(15);
  const [larguraRoloM, setLarguraRoloM] = useState(LARGURA_ROLO_PADRAO_M);
  const [densidadeEspuma, setDensidadeEspuma] = useState(DENSIDADE_ESPUMA_PADRAO_KG_M3);
  const [espessuraEspuma, setEspessuraEspuma] = useState<number | null>(null);
  const cacheProducao = useRef(criarCacheProducao());

  const tipo = familia.tipos.find((t) => t.id === tipoId);
  const efetivas = useMemo(() => pecasEfetivas(resolucao.pecas, cavilhas), [resolucao.pecas, cavilhas]);
  const corpos = useMemo(() => corposDaLista(familia, resolucao.pecas, resolucao.corpos ?? []), [familia, resolucao.pecas, resolucao.corpos]);
  const linhas = useMemo(() => listaDePecas(efetivas, corpos), [efetivas, corpos]);
  const resumo = useMemo(() => resumirLista(linhas), [linhas]);
  const producao = useMemo(() => listaProducao(efetivas, corpos, resolucao.ferragens, {
    catalogo,
    sobraFitaMm,
    margemTecido: margemTecidoPct / 100,
    larguraRoloM,
    densidadeEspumaKgM3: densidadeEspuma,
    ...(espessuraEspuma !== null && espessuraEspuma > 0 ? { espessuraEspumaMm: espessuraEspuma } : {}),
  }, cacheProducao.current), [efetivas, corpos, resolucao.ferragens, catalogo, sobraFitaMm, margemTecidoPct, larguraRoloM, densidadeEspuma, espessuraEspuma]);
  const tipoDoArquivo = tipoId ?? familia.tipoPadrao ?? 'tipo';
  const nomeDoCorte = `${familia.id}-${tipoDoArquivo}`;

  const copiarCsv = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(listaProducaoCsv(producao));
      setMensagem(tm('mov_orc_csv_copiado'));
    } catch {
      setMensagem(tm('mov_orc_copia_falhou'));
    }
  };

  const baixarCsv = (): void => {
    baixarArquivo(nomeDoArquivo(familia.id, tipoDoArquivo, 'csv'), listaProducaoCsv(producao), 'text/csv;charset=utf-8');
  };

  const baixarDxf = (): void => {
    baixarArquivo(nomeDoArquivo(familia.id, tipoDoArquivo, 'dxf'), dxfDasPecas(efetivas), 'application/dxf');
  };

  return (
    <Janela
      titulo={`Lista de peças · ${tipo?.nome ?? familia.nome} · ${textoDimensoesEnv(resolucao.env)} mm`}
      larga
      rodape={<span className="fam-hint">{resumo.totalPecas} peças em {linhas.length} linhas</span>}
    >
      <div className="fam-lista">
        <div className="fam-lista-abas" role="tablist" aria-label={t('fam_ui_secoes_lista')}>
          {ABAS.map((opcao) => (
            <button
              key={opcao.id}
              type="button"
              role="tab"
              id={`fam-lista-aba-${opcao.id}`}
              aria-selected={aba === opcao.id}
              aria-controls={`fam-lista-painel-${opcao.id}`}
              className={aba === opcao.id ? 'on' : ''}
              onClick={() => setAba(opcao.id)}
            >
              {opcao.rotulo()}
            </button>
          ))}
        </div>

        <div className="fam-lista-opcoes">
          <Alternar checked={cavilhas} onChange={(v) => set({ cavilhas: v })}>Cavilhas automáticas</Alternar>
          <span className="fam-lista-msg" role="status">{mensagem}</span>
          <span className="fam-lista-espaco" />
          <button type="button" className="fam-bt" onClick={() => { void copiarCsv(); }}>Copiar CSV</button>
          <button type="button" className="fam-bt" onClick={baixarCsv}>Baixar CSV</button>
          <button type="button" className="fam-bt" onClick={baixarDxf}>Baixar DXF</button>
        </div>

        <div className="fam-lista-opcoes fam-lista-producao-opcoes">
          <label>
            {tm('mov_prod_sobra_fita')}
            <CampoNumero value={sobraFitaMm} decimals={1} min={0} width={64} onCommit={(n) => setSobraFitaMm(Number.isFinite(n) ? Math.max(0, n) : 0)} />
          </label>
          <label>
            {tm('mov_prod_margem_tecido')}
            <CampoNumero value={margemTecidoPct} decimals={1} min={0} width={64} onCommit={(n) => setMargemTecidoPct(Number.isFinite(n) ? Math.max(0, n) : 0)} />
          </label>
          <label>
            {tm('mov_prod_largura_rolo')}
            <CampoNumero value={larguraRoloM} decimals={2} min={0.001} width={64} onCommit={(n) => setLarguraRoloM(Number.isFinite(n) && n > 0 ? n : LARGURA_ROLO_PADRAO_M)} />
          </label>
          <label>
            {tm('mov_prod_densidade_espuma')}
            <CampoNumero value={densidadeEspuma} decimals={1} min={0} width={64} onCommit={(n) => setDensidadeEspuma(Number.isFinite(n) ? Math.max(0, n) : 0)} />
          </label>
          <label>
            {tm('mov_prod_espessura_espuma')}
            <CampoNumero value={espessuraEspuma} placeholder="—" decimals={1} min={0} width={64} onCommit={(n) => setEspessuraEspuma(n > 0 ? n : null)} onClear={() => setEspessuraEspuma(null)} />
          </label>
        </div>

        <div
          className="fam-lista-painel"
          role="tabpanel"
          id={`fam-lista-painel-${aba}`}
          aria-labelledby={`fam-lista-aba-${aba}`}
        >
          {aba === 'lista' && (
            <FamiliaListaTabela linhas={linhas} resumo={resumo} ferragens={resolucao.ferragens} catalogo={catalogo} materiais={materiais} producao={producao} />
          )}
          {aba === 'listacorte' && (
            <FamiliaListaCortePainel linhas={linhas} catalogo={catalogo} nomeBase={nomeDoCorte} aoVerPlano={() => setAba('corte')} materiais={materiais} />
          )}
          {aba === 'corte' && <FamiliaListaCorte linhas={linhas} catalogo={catalogo} nomeBase={nomeDoCorte} ajustes={ajustesChapa} aoMudarAjustes={setAjustesChapa} />}
          {aba === 'custo' && <FamiliaListaCusto resumo={resumo} catalogo={catalogo} ferragens={resolucao.ferragens} />}
          {aba === 'etiquetas' && <FamiliaListaEtiquetas linhas={linhas} catalogo={catalogo} materiais={materiais} />}
        </div>
      </div>
    </Janela>
  );
}
