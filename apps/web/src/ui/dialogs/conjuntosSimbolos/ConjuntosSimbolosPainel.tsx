import { useMemo, useRef, useState, type ReactElement } from 'react';
import {
  CONJUNTO_PADRAO_ID, comDesenho, comPrimitivo, comPrimitivoNovo, conjuntoPorId, conjuntoSimbolosAtivo, conjuntosDoProjeto,
  criarConjuntoSimbolos, desenhoDoConjunto, exportarConjuntoSimbolos, importarConjuntoSimbolos, newId,
  primitivoPadrao, semPrimitivo, type ConjuntoSimbolos, type DesenhoSimbolo, type EscalaSimboloConjunto, type PrimitivoDesenhoSimbolo,
} from '@hestia/model';
import { copiarDesenhoDaFamilia } from '@hestia/engine';
import { editor, useProject } from '../../../editor/controller.ts';
import { useT } from '../../../editor/i18n.ts';
import { Alternar, Aviso, Botao, CampoNumero, CampoTexto, Dica, Lista, Secao, Vazio } from '../../kit/index.ts';
import {
  alternarVistaDoDesenho, chavesDeDesenhoDaFamilia, comAncoraDoDesenho, comPontoDoPreenchimento, copiarConjunto, familiasDoProjeto, idDeCopia,
  listaComConjunto, listaSemConjunto, nomeDeCopia, varianteDaChave,
} from './edicaoConjunto.ts';
import './conjuntosSimbolos.css';

/** Select com o vazio = "usar o do projeto"; as opções do projeto e do programa entram depois. */
const opcoesDeConjunto = (programa: string, lista: readonly ConjuntoSimbolos[]): Array<{ valor: string; rotulo: string }> => [
  { valor: CONJUNTO_PADRAO_ID, rotulo: programa },
  ...lista.map((c) => ({ valor: c.id, rotulo: c.nome })),
];

/** Número curto do editor (mm e graus), sem unidade de projeto: o desenho do símbolo é sempre em milímetros. */
function Numero({ rotulo, valor, onChange, desabilitado }: { rotulo: string; valor: number; onChange: (v: number) => void; desabilitado?: boolean }): ReactElement {
  return (
    <label className="cs-campo">
      <span className="cs-rotulo">{rotulo}</span>
      <CampoNumero value={valor} decimals={3} onCommit={onChange} disabled={desabilitado} />
    </label>
  );
}

function Texto({ rotulo, valor, onChange, desabilitado }: { rotulo: string; valor: string; onChange: (v: string) => void; desabilitado?: boolean }): ReactElement {
  return (
    <label className="cs-campo">
      <span className="cs-rotulo">{rotulo}</span>
      <CampoTexto value={valor} onCommit={onChange} disabled={desabilitado} />
    </label>
  );
}

/** Um primitivo: linha (4 números), arco (centro, raio e ângulos), texto ou preenchimento (pontos). */
function EditorPrimitivo({ primitivo, indice, onChange, onExcluir, t, desabilitado }: {
  primitivo: PrimitivoDesenhoSimbolo;
  indice: number;
  onChange: (p: PrimitivoDesenhoSimbolo) => void;
  onExcluir: () => void;
  t: ReturnType<typeof useT>['t'];
  desabilitado?: boolean;
}): ReactElement {
  const [x0, y0] = primitivo.tipo === 'texto' ? primitivo.posicao : primitivo.tipo === 'arco' ? primitivo.centro : primitivo.tipo === 'linha' ? primitivo.de : [0, 0];
  const chaveTitulo = primitivo.tipo === 'linha' ? 'sim_adicionar_linha' : primitivo.tipo === 'arco' ? 'sim_adicionar_arco' : primitivo.tipo === 'texto' ? 'sim_adicionar_texto' : 'sim_adicionar_preenchimento';
  return (
    <div className="cs-primitivo">
      <div className="cs-primitivo-titulo">
        <strong>{t(chaveTitulo)} {indice + 1}</strong>
        <Botao variante="small" onClick={onExcluir} disabled={desabilitado}>{t('sim_excluir_primitivo')}</Botao>
      </div>
      {primitivo.tipo === 'linha' && (
        <div className="cs-grade">
          <Numero rotulo={`${t('sim_de')} X`} valor={x0} onChange={(v) => onChange({ ...primitivo, de: [v, primitivo.de[1]] })} desabilitado={desabilitado} />
          <Numero rotulo={`${t('sim_de')} Y`} valor={y0} onChange={(v) => onChange({ ...primitivo, de: [primitivo.de[0], v] })} desabilitado={desabilitado} />
          <Numero rotulo={`${t('sim_ate')} X`} valor={primitivo.ate[0]} onChange={(v) => onChange({ ...primitivo, ate: [v, primitivo.ate[1]] })} desabilitado={desabilitado} />
          <Numero rotulo={`${t('sim_ate')} Y`} valor={primitivo.ate[1]} onChange={(v) => onChange({ ...primitivo, ate: [primitivo.ate[0], v] })} desabilitado={desabilitado} />
        </div>
      )}
      {primitivo.tipo === 'arco' && (
        <div className="cs-grade">
          <Numero rotulo={`${t('sim_centro')} X`} valor={x0} onChange={(v) => onChange({ ...primitivo, centro: [v, primitivo.centro[1]] })} desabilitado={desabilitado} />
          <Numero rotulo={`${t('sim_centro')} Y`} valor={y0} onChange={(v) => onChange({ ...primitivo, centro: [primitivo.centro[0], v] })} desabilitado={desabilitado} />
          <Numero rotulo={t('sim_raio')} valor={primitivo.raio} onChange={(v) => onChange({ ...primitivo, raio: Math.max(0.001, v) })} desabilitado={desabilitado} />
          <Numero rotulo={t('sim_de_graus')} valor={primitivo.deGraus} onChange={(v) => onChange({ ...primitivo, deGraus: v })} desabilitado={desabilitado} />
          <Numero rotulo={t('sim_ate_graus')} valor={primitivo.ateGraus} onChange={(v) => onChange({ ...primitivo, ateGraus: v })} desabilitado={desabilitado} />
        </div>
      )}
      {primitivo.tipo === 'texto' && (
        <div className="cs-grade">
          <Numero rotulo={`${t('sim_posicao')} X`} valor={x0} onChange={(v) => onChange({ ...primitivo, posicao: [v, primitivo.posicao[1]] })} desabilitado={desabilitado} />
          <Numero rotulo={`${t('sim_posicao')} Y`} valor={y0} onChange={(v) => onChange({ ...primitivo, posicao: [primitivo.posicao[0], v] })} desabilitado={desabilitado} />
          <Texto rotulo={t('sim_texto')} valor={primitivo.texto} onChange={(v) => onChange({ ...primitivo, texto: v })} desabilitado={desabilitado} />
          <Numero rotulo={t('sim_altura')} valor={primitivo.altura} onChange={(v) => onChange({ ...primitivo, altura: Math.max(0.01, v) })} desabilitado={desabilitado} />
        </div>
      )}
      {primitivo.tipo === 'preenchimento' && (
        <div className="cs-grade">
          {primitivo.pontos.map((ponto, i) => (
            <div key={i} className="cs-grade">
              <strong className="cs-rotulo">{t('sim_ponto', { n: i + 1 })}</strong>
              <Numero rotulo="X" valor={ponto[0]} desabilitado={desabilitado} onChange={(v) => onChange(comPontoDoPreenchimento(primitivo, i, [v, ponto[1]]))} />
              <Numero rotulo="Y" valor={ponto[1]} desabilitado={desabilitado} onChange={(v) => onChange(comPontoDoPreenchimento(primitivo, i, [ponto[0], v]))} />
              {primitivo.pontos.length > 3 && (
                <Botao variante="small" disabled={desabilitado} onClick={() => onChange({ tipo: 'preenchimento', pontos: primitivo.pontos.filter((_, j) => j !== i) })}>
                  {t('sim_remover_ponto')}
                </Botao>
              )}
            </div>
          ))}
          <Botao variante="small" disabled={desabilitado} onClick={() => onChange({ tipo: 'preenchimento', pontos: [...primitivo.pontos, [0, 0] as [number, number]] })}>
            {t('sim_adicionar_ponto')}
          </Botao>
        </div>
      )}
    </div>
  );
}

/**
 * Painel "Conjuntos de símbolos" da 0.2.9 (ideia da comparação, sem código de terceiros): conjunto do escritório com desenho
 * próprio por família, fallback ao padrão do programa, escolha por projeto e por vista, escala de papel/modelo, editor de
 * linhas/arcos/textos e arquivo de exportar/importar. Cada mudança é UM comando (um passo de desfazer).
 */
export function ConjuntosSimbolosPainel(): ReactElement {
  const project = useProject();
  const { t } = useT();
  const lista = useMemo(() => conjuntosDoProjeto(project), [project]);
  const ativo = conjuntoSimbolosAtivo(project);
  const [selecionadoId, setSelecionadoId] = useState<string>(() => project.settings.conjuntoSimbolosId ?? CONJUNTO_PADRAO_ID);
  const selecionado = conjuntoPorId(project, selecionadoId) ?? ativo;
  const familias = useMemo(() => familiasDoProjeto(project), [project]);
  const [familiaEstado, setFamiliaEstado] = useState<string | null>(null);
  const familiaId = familiaEstado !== null && familias.some((f) => f.id === familiaEstado) ? familiaEstado : (familias[0]?.id ?? null);
  const chaves = useMemo(() => (familiaId === null ? [] : chavesDeDesenhoDaFamilia(selecionado, familiaId)), [selecionado, familiaId]);
  const [chaveEstado, setChaveEstado] = useState<string | null>(null);
  const chave = chaveEstado !== null && chaves.includes(chaveEstado) ? chaveEstado : (chaves[0] ?? familiaId ?? '');
  const desenho = chave === '' ? undefined : desenhoDoConjunto(selecionado, chave);
  const editavel = selecionado.origem === 'escritorio';
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);

  const gravarLista = (nova: ConjuntoSimbolos[], selecionar?: string): void => {
    try {
      editor.store.exec({ type: 'setConjuntosSimbolos', conjuntos: nova }, 'Conjuntos de símbolos');
      if (selecionar !== undefined) setSelecionadoId(selecionar);
      setAviso(null);
    } catch {
      setAviso(t('sim_erro_importar'));
    }
  };

  const gravarDesenho = (d: DesenhoSimbolo | undefined): void => {
    if (selecionado.origem !== 'escritorio' || chave === '') return;
    gravarLista(listaComConjunto(lista, comDesenho(selecionado, chave, d)));
  };

  const ajustarSelecionado = (patch: Partial<ConjuntoSimbolos>): void => {
    if (selecionado.origem !== 'escritorio') return;
    gravarLista(listaComConjunto(lista, { ...selecionado, ...patch }));
  };

  const novoConjunto = (): void => {
    const id = newId('cs');
    const conjunto = criarConjuntoSimbolos(id, t('sim_novo'));
    gravarLista([...lista, conjunto], id);
  };

  const duplicar = (): void => {
    const id = idDeCopia(lista, selecionado.id);
    const nomes = lista.map((c) => c.nome);
    gravarLista([...lista, copiarConjunto(selecionado, id, nomeDeCopia(selecionado.nome, nomes))], id);
  };

  const excluir = (): void => {
    if (selecionado.origem !== 'escritorio') return;
    gravarLista(listaSemConjunto(lista, selecionado.id), CONJUNTO_PADRAO_ID);
    setConfirmar(false);
  };

  const exportar = (): void => {
    const blob = new Blob([exportarConjuntoSimbolos(selecionado)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${selecionado.nome.replace(/[^\p{L}\p{N}_-]+/gu, '-')}.conjunto-simbolos.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const importar = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    const texto = await file.text();
    const lido = importarConjuntoSimbolos(texto);
    if (!lido.ok) {
      setAviso(t('sim_erro_importar'));
      return;
    }
    const id = idDeCopia(lista, lido.conjunto.id);
    const conjunto = { ...lido.conjunto, id };
    gravarLista([...lista, conjunto], id);
    setAviso(t('sim_importado', { nome: conjunto.nome }));
  };

  const opcoesProjeto = [{ valor: CONJUNTO_PADRAO_ID, rotulo: t('sim_padrao') }, ...lista.map((c) => ({ valor: c.id, rotulo: c.nome }))];
  const valorProjeto = project.settings.conjuntoSimbolosId ?? CONJUNTO_PADRAO_ID;
  const trocarProjeto = (valor: string): void => {
    try {
      editor.store.exec({ type: 'setSettings', patch: { conjuntoSimbolosId: valor === CONJUNTO_PADRAO_ID ? undefined : valor } }, 'Conjunto de símbolos do projeto');
    } catch {
      // Sem permissão de gravação, o valor volta ao do projeto no próximo render.
    }
  };

  const trocarVista = (tipo: 'planta' | 'corte', id: string, valor: string): void => {
    const conjuntoSimbolosId = valor === '' || valor === CONJUNTO_PADRAO_ID ? undefined : valor;
    try {
      if (tipo === 'planta') editor.store.exec({ type: 'updatePlanView', id, patch: { conjuntoSimbolosId } }, 'Conjunto de símbolos da vista');
      else editor.store.exec({ type: 'updateView', id, patch: { conjuntoSimbolosId } }, 'Conjunto de símbolos da vista');
    } catch {
      // idem: a vista volta ao valor gravado.
    }
  };

  const campoEscala = (valor: string): void => ajustarSelecionado({ escala: (valor === 'papel' ? 'papel' : 'modelo') as EscalaSimboloConjunto });
  const rotuloDaChave = (k: string): string => {
    const variante = varianteDaChave(k);
    if (variante === undefined) return t('sim_variante_base');
    if (variante === 'baixa') return t('sim_variante_baixa');
    if (variante === 'media') return t('sim_variante_media');
    if (variante === 'alta') return t('sim_variante_alta');
    return desenhoDoConjunto(selecionado, k)?.nome ?? variante;
  };

  return (
    <div className="cs-painel">
      <Secao titulo={t('sim_titulo')}>
        <Dica>{t('sim_sub')}</Dica>
        <div className="cs-linha">
          <span className="cs-rotulo">{t('sim_conjunto_projeto')}</span>
          <Lista value={valorProjeto} opcoes={opcoesProjeto} onChange={trocarProjeto} ariaLabel={t('sim_conjunto_projeto')} />
        </div>
        <div className="cs-acoes">
          <Botao onClick={novoConjunto}>{t('sim_novo')}</Botao>
          <Botao onClick={duplicar}>{t('sim_duplicar')}</Botao>
          <Botao onClick={exportar}>{t('sim_exportar')}</Botao>
          <Botao onClick={() => arquivo.current?.click()}>{t('sim_importar')}</Botao>
          <input ref={arquivo} type="file" accept=".json,application/json" hidden onChange={(e) => { void importar(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        {aviso !== null && <Dica>{aviso}</Dica>}
        {selecionado.origem === 'escritorio' ? (
          <>
            <div className="cs-linha">
              <span className="cs-rotulo">{t('sim_nome')}</span>
              <CampoTexto value={selecionado.nome} onCommit={(v) => ajustarSelecionado({ nome: v })} />
            </div>
            <div className="cs-linha">
              <span className="cs-rotulo">{t('sim_fallback')}</span>
              <Lista
                value={selecionado.fallbackId ?? CONJUNTO_PADRAO_ID}
                opcoes={[{ valor: CONJUNTO_PADRAO_ID, rotulo: t('sim_padrao') }, ...lista.filter((c) => c.id !== selecionado.id).map((c) => ({ valor: c.id, rotulo: c.nome }))]}
                onChange={(v) => ajustarSelecionado({ fallbackId: v === CONJUNTO_PADRAO_ID ? undefined : v })}
                ariaLabel={t('sim_fallback')}
              />
            </div>
            <div className="cs-linha">
              <span className="cs-rotulo">{t('sim_escala')}</span>
              <Lista
                value={selecionado.escala}
                opcoes={[{ valor: 'modelo', rotulo: t('sim_escala_modelo') }, { valor: 'papel', rotulo: t('sim_escala_papel') }]}
                onChange={campoEscala}
                ariaLabel={t('sim_escala')}
              />
            </div>
            <Dica>{t('sim_escala_dica')}</Dica>
            <div className="cs-acoes">
              {confirmar ? (
                <>
                  <span>{t('sim_confirmar_excluir', { nome: selecionado.nome })}</span>
                  <Botao variante="danger" onClick={excluir}>{t('sim_excluir')}</Botao>
                  <Botao onClick={() => setConfirmar(false)}>{t('sim_fechar')}</Botao>
                </>
              ) : (
                <Botao variante="danger" onClick={() => setConfirmar(true)}>{t('sim_excluir')}</Botao>
              )}
            </div>
          </>
        ) : (
          <Vazio>{t('sim_nenhum_conjunto')}</Vazio>
        )}
      </Secao>

      <Secao titulo={t('sim_familias')}>
        {!editavel && <Aviso nivel="info">{t('sim_duplicar_para_editar')}</Aviso>}
        {familias.length === 0 ? <Vazio>{t('sim_sem_familia')}</Vazio> : (
          <>
            <Lista
              value={familiaId ?? ''}
              opcoes={familias.map((f) => ({ valor: f.id, rotulo: `${f.nome}${chavesDeDesenhoDaFamilia(selecionado, f.id).length > 0 ? ` — ${t('sim_desenho_curto')}` : ` — ${t('sim_sem_desenho_curto')}`}` }))}
              onChange={setFamiliaEstado}
              ariaLabel={t('sim_familias')}
            />
            {familiaId !== null && (
              <>
                {chaves.length > 1 && (
                  <div className="cs-linha">
                    <span className="cs-rotulo">{t('sim_variante')}</span>
                    <Lista
                      value={chave}
                      opcoes={chaves.map((k) => ({ valor: k, rotulo: rotuloDaChave(k) }))}
                      onChange={setChaveEstado}
                      ariaLabel={t('sim_variante')}
                    />
                  </div>
                )}
                <div className="cs-acoes">
                  <Botao disabled={!editavel} onClick={() => { const familia = project.componentFamilies?.[familiaId]; const copia = familia ? copiarDesenhoDaFamilia(familia) : null; if (copia) gravarDesenho(copia); }}>{t('sim_copiar_familia')}</Botao>
                  <Botao onClick={() => gravarDesenho(undefined)} disabled={!editavel || desenho === undefined}>{t('sim_remover_desenho')}</Botao>
                </div>
                {desenho !== undefined ? (
                  <>
                    <div className="cs-linha">
                      <Alternar id="cs-substitui" checked={desenho.substituiGeometria === true} disabled={!editavel} onChange={(v) => gravarDesenho({ ...desenho, substituiGeometria: v ? true : undefined })}>
                        {t('sim_substitui')}
                      </Alternar>
                    </div>
                    <div className="cs-linha">
                      <span className="cs-rotulo">{t('sim_ancora')}</span>
                      <Lista
                        value={desenho.ancora ?? ''}
                        disabled={!editavel}
                        opcoes={[
                          { valor: '', rotulo: t('sim_ancora_origem') },
                          { valor: 'fundo-centro', rotulo: t('sim_ancora_fundo_centro') },
                          { valor: 'centro', rotulo: t('sim_ancora_centro') },
                        ]}
                        onChange={(v) => gravarDesenho(comAncoraDoDesenho(desenho, v === '' ? undefined : (v as 'fundo-centro' | 'centro')))}
                        ariaLabel={t('sim_ancora')}
                      />
                    </div>
                    <div className="cs-linha">
                      <span className="cs-rotulo">{t('sim_vistas')}</span>
                      {(['planta', 'corte', 'elevacao'] as const).map((vista) => (
                        <Alternar key={vista} id={`cs-vista-${vista}`} checked={desenho.vistas.includes(vista)} disabled={!editavel} onChange={(v) => gravarDesenho(alternarVistaDoDesenho(desenho, vista, v))}>
                          {vista === 'planta' ? t('sim_planta_adicional') : t('sim_corte')}
                        </Alternar>
                      ))}
                    </div>
                    <div className="cs-linha">
                      <span className="cs-rotulo">{t('sim_primitivos')}</span>
                    </div>
                    {desenho.primitivos.map((p, i) => (
                      <EditorPrimitivo
                        key={`${p.tipo}-${i}`}
                        primitivo={p}
                        indice={i}
                        t={t}
                        desabilitado={!editavel}
                        onChange={(novo) => gravarDesenho(comPrimitivo(desenho, i, novo))}
                        onExcluir={() => gravarDesenho(semPrimitivo(desenho, i))}
                      />
                    ))}
                    <div className="cs-acoes">
                      {(['linha', 'arco', 'texto', 'preenchimento'] as const).map((tipo) => (
                        <Botao key={tipo} variante="small" disabled={!editavel} onClick={() => gravarDesenho(comPrimitivoNovo(desenho, primitivoPadrao(tipo)))}>
                          {t(tipo === 'linha' ? 'sim_adicionar_linha' : tipo === 'arco' ? 'sim_adicionar_arco' : tipo === 'texto' ? 'sim_adicionar_texto' : 'sim_adicionar_preenchimento')}
                        </Botao>
                      ))}
                    </div>
                  </>
                ) : (
                  <Aviso nivel="info">{t('sim_sem_desenho')}</Aviso>
                )}
              </>
            )}
          </>
        )}
      </Secao>

      <Secao titulo={t('sim_conjunto_vista')}>
        {project.planViews?.length === 0 && project.views.length === 0 ? <Vazio>{t('sim_nenhum_conjunto')}</Vazio> : null}
        {project.planViews?.map((v) => (
          <div key={v.id} className="cs-linha">
            <span className="cs-rotulo">{`${t('sim_planta_adicional')}: ${v.name}`}</span>
            <Lista
              value={v.conjuntoSimbolosId ?? ''}
              opcoes={[{ valor: '', rotulo: t('sim_usar_projeto') }, ...opcoesDeConjunto(t('sim_padrao'), lista)]}
              onChange={(valor) => trocarVista('planta', v.id, valor)}
              ariaLabel={t('sim_conjunto_vista')}
            />
          </div>
        ))}
        {project.views.map((v) => (
          <div key={v.id} className="cs-linha">
            <span className="cs-rotulo">{`${t('sim_corte')}: ${v.name}`}</span>
            <Lista
              value={v.conjuntoSimbolosId ?? ''}
              opcoes={[{ valor: '', rotulo: t('sim_usar_projeto') }, ...opcoesDeConjunto(t('sim_padrao'), lista)]}
              onChange={(valor) => trocarVista('corte', v.id, valor)}
              ariaLabel={t('sim_conjunto_vista')}
            />
          </div>
        ))}
      </Secao>
      <Dica>{t('sim_aviso')}</Dica>
    </div>
  );
}
