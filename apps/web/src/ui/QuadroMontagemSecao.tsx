import { useMemo, useState, type DragEvent, type ReactElement } from 'react';
import {
  CATALOGO_MODULOS_QUADRO,
  TIPOS_MODULO_QUADRO_TODOS,
  dimensoesMontagemDoQuadro,
  materiaisDoQuadro,
  ocupacaoDosModulos,
  polosPadraoDoTipo,
  problemasDoInteriorQuadro,
  trilhosDoQuadro,
  validarMontagemQuadro,
  type Component,
  type ModuloQuadro,
  type Project,
  type ResultadoAutoMontagem,
  type TipoModuloQuadro,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { useT, type Dict } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Alternar, Aviso, Botao, CampoNumero, CampoTexto, Dica, LinhaCampo, Lista, Secao } from './kit/index.ts';
import {
  aplicarAutoMontagem,
  apagarModuloDoQuadro,
  atualizarModuloDoQuadro,
  duplicarModuloDoQuadro,
  inserirModuloDoCatalogo,
  inserirModuloNoPrimeiroLivre,
  moverModuloDoQuadro,
  preverAutoMontagem,
} from './quadroMontagemAcoes.ts';
import { QuadroMontagemVista, TIPO_DRAG_CATALOGO } from './QuadroMontagemVista.tsx';
import { QuadroTrilhosSecao } from './QuadroTrilhosSecao.tsx';
import { QuadroBarramentosSecao } from './QuadroBarramentosSecao.tsx';
import { QuadroLigacoesSecao } from './QuadroLigacoesSecao.tsx';
import {
  ligarPontosDoQuadro,
  moverBarramentoDoQuadro,
  moverModuloParaTrilhoDoQuadro,
  moverTrilhoDoQuadro,
} from './quadroInteriorAcoes.ts';

/*
 * Seção "Montagem" do quadro de distribuição: vista frontal 2D com catálogo de arrastar, edição do módulo com
 * desfazer, prévia/aplicação da auto-montagem, validações e lista de materiais. Só kit e textos dos sete idiomas.
 */

interface Props {
  projeto: Project;
  componente?: Component;
  mostrarInterior: boolean;
  onAlternarInterior: () => void;
}

const TIPOS: readonly TipoModuloQuadro[] = TIPOS_MODULO_QUADRO_TODOS;

export function QuadroMontagemSecao({ projeto: p, componente, mostrarInterior, onAlternarInterior }: Props): ReactElement {
  const { t } = useT();
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [previa, setPrevia] = useState<ResultadoAutoMontagem | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [origemPonto, setOrigemPonto] = useState<string | null>(null);
  const [destinoPonto, setDestinoPonto] = useState<string | null>(null);
  const unica = componente;
  const modulos = useMemo(() => unica?.modulos ?? [], [unica]);
  const circuitos = useMemo(() => Object.values(p.circuitosEletricos ?? {}).sort((a, b) => a.nome.localeCompare(b.nome)), [p]);
  const problemas = useMemo(() => {
    if (!unica) return [];
    const base = validarMontagemQuadro(p, unica);
    const extras = problemasDoInteriorQuadro(p, unica).map((x) => ({ codigo: x.codigo, severidade: x.severidade, mensagem: x.mensagem }));
    const vistos = new Set(base.map((x) => `${x.codigo}|${x.mensagem}`));
    return [...base, ...extras.filter((x) => !vistos.has(`${x.codigo}|${x.mensagem}`))];
  }, [p, unica]);
  const materiais = useMemo(() => materiaisDoQuadro(modulos), [modulos]);
  const selecionado = (selecionadoId ? modulos.find((m) => m.id === selecionadoId) : undefined) ?? modulos[0];

  const rotuloTipo = (m: TipoModuloQuadro): string => t(`qx_tipo_${m}` as keyof Dict);

  const mostrarErro = (msg: string): void => {
    setErro(msg);
    useUi.setState({ status: msg });
  };

  const soltarCatalogo = (catalogoId: string, trilho: number, slot: number): void => {
    if (!unica) return;
    const r = inserirModuloDoCatalogo(editor.store, unica.id, catalogoId, trilho, slot);
    if (!r.ok) mostrarErro(r.erro);
    else {
      setErro(null);
      setSelecionadoId(r.valor.id);
    }
  };

  const soltarModulo = (moduloId: string, trilho: number, slot: number): void => {
    if (!unica) return;
    const r = moverModuloDoQuadro(editor.store, unica.id, moduloId, trilho, slot);
    if (!r.ok) mostrarErro(r.mensagem);
    else setErro(null);
  };

  const inserirCatalogoPorClique = (catalogoId: string): void => {
    if (!unica) return;
    const r = inserirModuloNoPrimeiroLivre(editor.store, unica.id, catalogoId);
    if (!r.ok) mostrarErro(r.erro);
    else {
      setErro(null);
      setSelecionadoId(r.valor.id);
    }
  };

  const editarSelecionado = (patch: Partial<Omit<ModuloQuadro, 'id'>>): void => {
    if (!unica || !selecionado) return;
    const r = atualizarModuloDoQuadro(editor.store, unica.id, selecionado.id, patch);
    if (!r.ok) mostrarErro(r.mensagem);
    else setErro(null);
  };

  const duplicarSelecionado = (): void => {
    if (!unica || !selecionado) return;
    const r = duplicarModuloDoQuadro(editor.store, unica.id, selecionado.id);
    if (!r.ok) mostrarErro(r.erro);
    else {
      setErro(null);
      setSelecionadoId(r.valor.id);
    }
  };

  const apagarSelecionado = (): void => {
    if (!unica || !selecionado) return;
    const r = apagarModuloDoQuadro(editor.store, unica.id, selecionado.id);
    if (!r.ok) mostrarErro(r.mensagem);
    else {
      setErro(null);
      setSelecionadoId(null);
    }
  };

  const moverSelecionado = (delta: number): void => {
    if (!unica || !selecionado) return;
    const d = dimensoesMontagemDoQuadro(p, unica);
    const pos = ocupacaoDosModulos(modulos, d).get(selecionado.id);
    if (!pos) return;
    const r = moverModuloDoQuadro(editor.store, unica.id, selecionado.id, pos.trilho, Math.max(0, pos.slot + delta));
    if (!r.ok) mostrarErro(r.mensagem);
    else setErro(null);
  };

  const preverAuto = (): void => {
    if (!unica) return;
    try {
      setPrevia(preverAutoMontagem(editor.store, unica.id));
      setErro(null);
    } catch (e) {
      mostrarErro(e instanceof Error ? e.message : String(e));
    }
  };

  const aplicarAuto = (): void => {
    if (!unica) return;
    try {
      const r = aplicarAutoMontagem(editor.store, unica.id);
      setPrevia(r);
      setSelecionadoId(null);
      setErro(null);
    } catch (e) {
      mostrarErro(e instanceof Error ? e.message : String(e));
    }
  };

  const rotuloCatalogo = (id: string): string => t(`qx_cat_${id.replace(/-/g, '_')}` as keyof Dict);

  const conectarPontos = (origem: string, destino: string): void => {
    if (!unica) return;
    const r = ligarPontosDoQuadro(editor.store, unica.id, origem, destino);
    if (!r.ok) mostrarErro(r.erro);
    else {
      setErro(null);
      setOrigemPonto(null);
      setDestinoPonto(null);
      useUi.setState({ status: t('qtr_ok') });
    }
  };

  const clicarPonto = (pontoId: string): void => {
    if (!unica) return;
    if (origemPonto === null) {
      setOrigemPonto(pontoId);
      setDestinoPonto(null);
      return;
    }
    if (origemPonto === pontoId) {
      setOrigemPonto(null);
      setDestinoPonto(null);
      return;
    }
    setDestinoPonto(pontoId);
    conectarPontos(origemPonto, pontoId);
  };

  const moverComTeclado = (moduloId: string, dTrilho: number, dSlot: number): void => {
    if (!unica) return;
    const modulo = modulos.find((m) => m.id === moduloId);
    if (!modulo) return;
    const trilhos = trilhosDoQuadro(p, unica);
    const trilhoAtual = modulo.trilho ?? 1;
    if (dTrilho !== 0) {
      const destino = trilhoAtual + dTrilho;
      if (destino < 1 || destino > trilhos.length) return;
      const r = moverModuloParaTrilhoDoQuadro(editor.store, unica.id, moduloId, destino);
      if (!r.ok) mostrarErro(r.erro);
      else setErro(null);
      return;
    }
    if (dSlot !== 0) {
      const cap = trilhos[trilhoAtual - 1]?.comprimentoModulos ?? 1;
      const slot = Math.max(0, Math.min(cap - 1, (modulo.slot ?? 0) + dSlot));
      if (slot === (modulo.slot ?? 0)) return;
      const r = moverModuloDoQuadro(editor.store, unica.id, moduloId, trilhoAtual, slot);
      if (!r.ok) mostrarErro(r.mensagem);
      else setErro(null);
    }
  };

  const moverTrilho = (trilhoId: string, z: number): void => {
    if (!unica) return;
    const r = moverTrilhoDoQuadro(editor.store, unica.id, trilhoId, z);
    if (!r.ok) mostrarErro(r.erro);
    else setErro(null);
  };

  const moverBarramento = (barramentoId: string, patch: Parameters<typeof moverBarramentoDoQuadro>[3]): void => {
    if (!unica) return;
    const r = moverBarramentoDoQuadro(editor.store, unica.id, barramentoId, patch);
    if (!r.ok) mostrarErro(r.erro);
    else setErro(null);
  };

  return (
    <>
    <Secao titulo={t('qx_modo_montagem')} recolhivel aberta estadoId="quadro.modo-montagem">
      {!unica ? (
        <Dica>{t('qx_uma_instancia')}</Dica>
      ) : (
        <>
          <div className="qp-acoes">
            <Botao variante="secondary" ligado={mostrarInterior} onClick={onAlternarInterior}>
              {t('qx_mostrar_interior_3d')}
            </Botao>
          </div>
          <QuadroMontagemVista
            projeto={p}
            componente={unica}
            selecionadoId={selecionadoId}
            origemLigacao={origemPonto}
            onSelecionar={setSelecionadoId}
            onSoltarCatalogo={soltarCatalogo}
            onSoltarModulo={soltarModulo}
            onPontoClick={clicarPonto}
            onMoverTrilho={moverTrilho}
            onMoverBarramento={moverBarramento}
            onMoverModuloTeclado={moverComTeclado}
          />
          <Dica>{t('qx_arraste_dica')}</Dica>
          <div className="qp-catalogo" role="list" aria-label={t('qx_catalogo')}>
            {CATALOGO_MODULOS_QUADRO.map((item) => (
              <span
                key={item.id}
                className="qp-cat-item"
                role="listitem"
                draggable
                onDragStart={(e: DragEvent<HTMLSpanElement>) => {
                  e.dataTransfer?.setData(TIPO_DRAG_CATALOGO, item.id);
                  e.dataTransfer?.setData('text/plain', item.id);
                }}
              >
                <Botao variante="small" onClick={() => inserirCatalogoPorClique(item.id)}>{rotuloCatalogo(item.id)}</Botao>
              </span>
            ))}
          </div>
          {selecionado && (
            <div className="qp-edit" aria-label={t('qx_editar_modulo')}>
              <div className="qp-resumo">{t('qx_modulo_sel')} · {selecionado.id}</div>
              <LinhaCampo rotulo={t('qx_tipo')}>
                {(idCampo) => (
                  <Lista
                    id={idCampo}
                    value={selecionado.tipo}
                    opcoes={TIPOS.map((tipoOpcao) => ({ valor: tipoOpcao, rotulo: rotuloTipo(tipoOpcao) }))}
                    onChange={(v) => {
                      const escolhido = TIPOS.find((x) => x === v) ?? '1P';
                      editarSelecionado({ tipo: escolhido, polos: polosPadraoDoTipo(escolhido) });
                    }}
                  />
                )}
              </LinhaCampo>
              <LinhaCampo rotulo={t('qx_polos')}>
                {(idCampo) => <CampoNumero id={idCampo} value={selecionado.polos} decimals={0} min={1} max={4} onCommit={(v) => editarSelecionado({ polos: v })} />}
              </LinhaCampo>
              <LinhaCampo rotulo={t('qx_corrente')}>
                {(idCampo) => <CampoNumero id={idCampo} value={selecionado.corrente} decimals={1} min={0.5} max={2000} onCommit={(v) => editarSelecionado({ corrente: v })} />}
              </LinhaCampo>
              <LinhaCampo rotulo={t('qx_curva')}>
                {(idCampo) => (
                  <Lista
                    id={idCampo}
                    value={selecionado.curva ?? 'C'}
                    opcoes={[
                      { valor: 'B', rotulo: t('qx_curva_B') },
                      { valor: 'C', rotulo: t('qx_curva_C') },
                      { valor: 'D', rotulo: t('qx_curva_D') },
                    ]}
                    onChange={(v) => editarSelecionado({ curva: v === 'B' ? 'B' : v === 'D' ? 'D' : 'C' })}
                  />
                )}
              </LinhaCampo>
              <LinhaCampo rotulo={t('qx_fase')}>
                {(idCampo) => (
                  <Lista
                    id={idCampo}
                    value={selecionado.fase ?? ''}
                    opcoes={[
                      { valor: '', rotulo: '—' },
                      { valor: 'R', rotulo: 'R' },
                      { valor: 'S', rotulo: 'S' },
                      { valor: 'T', rotulo: 'T' },
                    ]}
                    onChange={(v) => {
                      if (v === 'R' || v === 'S' || v === 'T') editarSelecionado({ fase: v });
                      else editarSelecionado({ fase: undefined });
                    }}
                  />
                )}
              </LinhaCampo>
              <LinhaCampo rotulo={t('qx_alavanca')}>
                {(idCampo) => (
                  <Alternar id={idCampo} checked={selecionado.ligado !== false} ariaLabel={t('qx_alavanca')} onChange={(v) => editarSelecionado({ ligado: v })} />
                )}
              </LinhaCampo>
              <LinhaCampo rotulo={t('qx_etiqueta')}>
                {(idCampo) => <CampoTexto id={idCampo} value={selecionado.rotulo ?? ''} onCommit={(v) => editarSelecionado({ rotulo: v })} placeholder={t('qx_circuito_nenhum')} />}
              </LinhaCampo>
              <LinhaCampo rotulo={t('qx_circuito')}>
                {(idCampo) => (
                  <Lista
                    id={idCampo}
                    value={selecionado.circuitoId ?? ''}
                    opcoes={[
                      { valor: '', rotulo: t('qx_circuito_nenhum') },
                      ...circuitos.map((c) => ({ valor: c.id, rotulo: c.nome })),
                    ]}
                    onChange={(v) => editarSelecionado({ circuitoId: v === '' ? undefined : v })}
                  />
                )}
              </LinhaCampo>
              <div className="qp-item-acoes">
                <Botao variante="small" onClick={() => moverSelecionado(-1)}>{t('qx_esquerda')}</Botao>
                <Botao variante="small" onClick={() => moverSelecionado(1)}>{t('qx_direita')}</Botao>
                <Botao variante="small" onClick={duplicarSelecionado}>{t('qx_duplicar')}</Botao>
                <Botao variante="danger" onClick={apagarSelecionado}>{t('qx_apagar')}</Botao>
              </div>
            </div>
          )}
          <div className="qp-resumo">{t('qx_auto_montagem')}</div>
          <div className="qp-acoes">
            <Botao variante="secondary" onClick={preverAuto}>{t('qx_auto_prever')}</Botao>
            {previa && <Botao variante="primary" onClick={aplicarAuto}>{t('qx_auto_aplicar')}</Botao>}
          </div>
          {previa && (
            <div className="qp-previa">
              <div className="qp-resumo">{t('qx_auto_resumo', {
                circuitos: previa.resumo.circuitos, disjuntores: previa.resumo.disjuntores, drs: previa.resumo.drs,
                dps: previa.resumo.dps, geral: previa.resumo.geral, reservas: previa.resumo.reservas, livres: previa.resumo.posicoesLivres,
              })}</div>
              <div className="qp-resumo">{t('qx_auto_fases', { r: previa.resumo.faseR, s: previa.resumo.faseS, t: previa.resumo.faseT })}</div>
              {previa.modulos.length === 0 && <Dica>{t('qx_auto_sem_circuitos')}</Dica>}
              {previa.avisos.map((a, i) => <Aviso key={i} nivel="aviso">{a}</Aviso>)}
            </div>
          )}
          <div className="qp-resumo">{t('qx_validacao')}</div>
          {problemas.length === 0 ? (
            <Dica>{t('qx_sem_problemas')}</Dica>
          ) : (
            problemas.map((prob, i) => <Aviso key={`${prob.codigo}-${i}`} nivel={prob.severidade === 'erro' ? 'erro' : 'aviso'}>{prob.mensagem}</Aviso>)
          )}
          <div className="qp-resumo">{t('qx_materiais')}</div>
          {materiais.length === 0 ? (
            <Dica>{t('qx_material_vazio')}</Dica>
          ) : (
            <ul className="qp-lista">
              {materiais.map((l) => (
                <li className="qp-item qp-material-item" key={`${l.tipo}-${l.corrente}`}>
                  <span className="qp-item-nome">{t('qx_material_linha', { quantidade: l.quantidade, tipo: rotuloTipo(l.tipo), corrente: l.corrente })}</span>
                </li>
              ))}
            </ul>
          )}
          {erro && <Aviso nivel="erro">{t('qx_erro_modulo', { erro })}</Aviso>}
        </>
      )}
    </Secao>
    {unica && (
      <>
        <QuadroTrilhosSecao projeto={p} componente={unica} selecionadoId={selecionado?.id ?? null} onSelecionarModulo={setSelecionadoId} />
        <QuadroBarramentosSecao projeto={p} componente={unica} />
        <QuadroLigacoesSecao
          projeto={p}
          componente={unica}
          origemPonto={origemPonto}
          destinoPonto={destinoPonto}
          onCancelarSelecao={() => { setOrigemPonto(null); setDestinoPonto(null); }}
        />
      </>
    )}
    </>
  );
}
