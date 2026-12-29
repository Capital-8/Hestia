//! Comandos Tauri do chat nativo de IA (0.2.9 · E1).
//!
//! Substitui o processo bridge Node no app instalado: lê/grava a chave no cofre de senhas
//! (`ia_cofre.rs`), detecta o provedor, lista modelos (`GET /models`) e executa o streaming SSE
//! de `POST /chat/completions` diretamente via `reqwest` emitindo eventos `"ia:stream"`.
//! A chave da IA nunca entra no webview, nos eventos nem nas mensagens de erro.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, Url};

use crate::ia_cofre::{
    apagar_cofre_async, base_canonica, chave_para_envio, gravar_cofre_async, gravar_config_em,
    ler_cofre_async, ler_config_em, mesma_base, pasta_config_app, redigir, validar_base,
    validar_chave, validar_modelo, ConfigPublica, SegredoProvedor,
};

const TIMEOUT_CHAVE: Duration = Duration::from_secs(8);
const TIMEOUT_MODELOS: Duration = Duration::from_secs(15);
const TIMEOUT_CHAMADA_JSON: Duration = Duration::from_secs(60);
const TIMEOUT_STREAM_CONNECT: Duration = Duration::from_secs(30);
const CHAT_MODELS_MAX: usize = 500;
const STREAM_EVENT: &str = "ia:stream";

#[derive(Debug, Clone, Copy)]
pub struct ProvedorConhecido {
    pub id: &'static str,
    pub label: &'static str,
    pub base: &'static str,
    pub verifica_por_key: bool,
    pub prefixo: Option<&'static str>,
}

pub const PROVEDORES_CONHECIDOS: &[ProvedorConhecido] = &[
    ProvedorConhecido {
        id: "opencode-go",
        label: "OpenCode Go",
        base: "https://opencode.ai/zen/go/v1",
        verifica_por_key: false,
        prefixo: None,
    },
    ProvedorConhecido {
        id: "opencode-zen",
        label: "OpenCode Zen",
        base: "https://opencode.ai/zen/v1",
        verifica_por_key: false,
        prefixo: None,
    },
    ProvedorConhecido {
        id: "openrouter",
        label: "OpenRouter",
        base: "https://openrouter.ai/api/v1",
        verifica_por_key: true,
        prefixo: Some("sk-or-"),
    },
    ProvedorConhecido {
        id: "openai",
        label: "OpenAI",
        base: "https://api.openai.com/v1",
        verifica_por_key: false,
        prefixo: None,
    },
    ProvedorConhecido {
        id: "deepseek",
        label: "DeepSeek",
        base: "https://api.deepseek.com/v1",
        verifica_por_key: false,
        prefixo: None,
    },
    ProvedorConhecido {
        id: "groq",
        label: "Groq",
        base: "https://api.groq.com/openai/v1",
        verifica_por_key: false,
        prefixo: Some("gsk_"),
    },
    ProvedorConhecido {
        id: "mistral",
        label: "Mistral",
        base: "https://api.mistral.ai/v1",
        verifica_por_key: false,
        prefixo: None,
    },
    ProvedorConhecido {
        id: "gemini",
        label: "Gemini",
        base: "https://generativelanguage.googleapis.com/v1beta/openai",
        verifica_por_key: false,
        prefixo: Some("AIza"),
    },
];

#[must_use]
pub fn provedor_da_base(base: &str) -> Option<ProvedorConhecido> {
    let alvo = base_canonica(base);
    PROVEDORES_CONHECIDOS
        .iter()
        .copied()
        .find(|p| base_canonica(p.base) == alvo)
}

#[must_use]
pub fn ordem_de_tentativa(chave: &str) -> Vec<ProvedorConhecido> {
    let mut ordem: Vec<ProvedorConhecido> = PROVEDORES_CONHECIDOS
        .iter()
        .copied()
        .filter(|p| p.prefixo.is_some_and(|pref| chave.starts_with(pref)))
        .collect();
    for p in PROVEDORES_CONHECIDOS {
        if !ordem.iter().any(|item| item.id == p.id) {
            ordem.push(*p);
        }
    }
    ordem
}

#[must_use]
pub fn eh_opencode_go(base: &str) -> bool {
    let Ok(u) = Url::parse(base.trim()) else {
        return false;
    };
    u.host_str() == Some("opencode.ai") && u.path().starts_with("/zen/go")
}

fn sessao_opencode() -> &'static str {
    static SESSAO: OnceLock<String> = OnceLock::new();
    SESSAO.get_or_init(|| {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(1);
        let pid = u128::from(std::process::id());
        let a = nanos ^ (pid << 64) ^ 0x9e37_79b9_7f4a_7c15_u128;
        let b = nanos.rotate_left(37) ^ pid.wrapping_mul(0xbf58_476d_1ce4_e5b9);
        format!("{a:016x}{b:016x}").chars().take(32).collect()
    })
}

fn http_client() -> Result<Client, String> {
    static CLIENT: OnceLock<Result<Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            Client::builder()
                .connect_timeout(TIMEOUT_STREAM_CONNECT)
                .build()
                .map_err(|e| format!("falha ao inicializar cliente HTTP: {e}"))
        })
        .clone()
}

struct StreamAtivo {
    geracao: u64,
    handle: tauri::async_runtime::JoinHandle<()>,
}

#[derive(Default)]
struct EstadoRuntime {
    detectada: Option<SegredoProvedor>,
    streams: HashMap<String, StreamAtivo>,
}

fn runtime() -> &'static Mutex<EstadoRuntime> {
    static ESTADO: OnceLock<Mutex<EstadoRuntime>> = OnceLock::new();
    ESTADO.get_or_init(|| Mutex::new(EstadoRuntime::default()))
}

static PROXIMA_GERACAO: AtomicU64 = AtomicU64::new(1);

fn cancelar_todos_streams() {
    let mut guard = runtime()
        .lock()
        .unwrap_or_else(|envenenado| envenenado.into_inner());
    for (_, ativo) in guard.streams.drain() {
        ativo.handle.abort();
    }
}

pub fn encerrar_no_exit() {
    cancelar_todos_streams();
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IaInfoDto {
    pub configured: bool,
    pub model: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub host: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base_url: Option<String>,
    pub key_on_bridge: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IaModelosReq {
    pub base_url: Option<String>,
    pub api_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct IaModeloDto {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub owned_by: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IaModelosRes {
    pub models: Vec<IaModeloDto>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IaConfigReq {
    pub base_url: String,
    pub model: String,
    pub api_key: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IaStreamReq {
    pub stream_id: String,
    pub body: Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
enum IaStreamEvento {
    Line {
        #[serde(rename = "streamId")]
        stream_id: String,
        line: String,
    },
    Done {
        #[serde(rename = "streamId")]
        stream_id: String,
    },
    #[serde(rename = "http_error")]
    HttpError {
        #[serde(rename = "streamId")]
        stream_id: String,
        status: u16,
        message: String,
    },
    Error {
        #[serde(rename = "streamId")]
        stream_id: String,
        message: String,
    },
}

fn montar_info(cfg: &ConfigPublica, segredo: Option<&SegredoProvedor>) -> IaInfoDto {
    let base_efetiva = if !cfg.base_url.trim().is_empty() {
        cfg.base_url.trim().to_owned()
    } else {
        segredo.map(|s| s.key_base.clone()).unwrap_or_default()
    };
    let host = if base_efetiva.is_empty() {
        None
    } else {
        validar_base(&base_efetiva).ok().and_then(|(_, h)| h)
    };
    let key_on_bridge = if base_efetiva.is_empty() {
        false
    } else {
        segredo.is_some_and(|s| !s.api_key.trim().is_empty() && mesma_base(&s.key_base, &base_efetiva))
    };
    let provider = cfg
        .provider
        .clone()
        .or_else(|| provedor_da_base(&base_efetiva).map(|p| p.label.to_owned()));
    IaInfoDto {
        configured: !cfg.base_url.trim().is_empty() && !cfg.model.trim().is_empty(),
        model: cfg.model.clone(),
        host,
        base_url: (!base_efetiva.is_empty()).then_some(base_efetiva),
        key_on_bridge,
        provider,
    }
}

/// Normaliza `{ data: [...] }` ou `{ models: [...] }`, deduplica, ordena por `id` e limita.
pub fn normalizar_modelos(json: &Value) -> Result<Vec<IaModeloDto>, String> {
    let itens = json
        .as_object()
        .and_then(|obj| obj.get("data").or_else(|| obj.get("models")))
        .and_then(Value::as_array)
        .ok_or_else(|| {
            "resposta do provedor sem lista de modelos (esperava \"data\" ou \"models\")".to_owned()
        })?;

    let mut por_id: HashMap<String, IaModeloDto> = HashMap::new();
    for item in itens {
        let Some(obj) = item.as_object() else {
            continue;
        };
        let bruto = obj
            .get("id")
            .or_else(|| obj.get("name"))
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        if bruto.is_empty() {
            continue;
        }
        let dono = obj
            .get("owned_by")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        if let Some(existente) = por_id.get(bruto) {
            if existente.owned_by.is_some() {
                continue;
            }
        }
        por_id.insert(
            bruto.to_owned(),
            IaModeloDto {
                id: bruto.to_owned(),
                owned_by: dono,
            },
        );
    }
    let mut lista: Vec<IaModeloDto> = por_id.into_values().collect();
    lista.sort_by(|a, b| a.id.cmp(&b.id));
    lista.truncate(CHAT_MODELS_MAX);
    Ok(lista)
}

#[must_use]
pub fn extrair_erro_http(status: u16, corpo: &str, chave: &str) -> String {
    let bruto = serde_json::from_str::<Value>(corpo)
        .ok()
        .and_then(|v| {
            v.get("error")
                .and_then(|e| e.get("message"))
                .and_then(Value::as_str)
                .map(str::to_owned)
        })
        .unwrap_or_else(|| {
            let trimmed = corpo.trim();
            if trimmed.is_empty() {
                format!("HTTP {status}")
            } else {
                trimmed.to_owned()
            }
        });
    redigir(&bruto, chave)
}

async fn chave_valida_openrouter(client: &Client, base: &str, chave: &str) -> bool {
    let url = format!("{}/key", base.trim_end_matches('/'));
    let resp = client
        .get(url)
        .timeout(TIMEOUT_CHAVE)
        .header("accept", "application/json")
        .bearer_auth(chave)
        .send()
        .await;
    matches!(resp, Ok(r) if r.status().is_success())
}

/// Frase para quando o pedido nem chega ao provedor (sem internet, DNS, proxy, endereço errado).
/// Só cita o host: nada do erro original entra na mensagem.
#[must_use]
pub fn mensagem_rede(base: &str, esgotou: bool) -> String {
    let destino = Url::parse(base.trim())
        .ok()
        .and_then(|u| u.host_str().map(str::to_owned))
        .unwrap_or_else(|| "endereço informado".to_owned());
    if esgotou {
        format!("o provedor ({destino}) não respondeu a tempo. Confira a internet e tente de novo.")
    } else {
        format!(
            "sem conexão com o provedor ({destino}). Confira a internet (ou o endereço personalizado) e tente de novo."
        )
    }
}

/// Falha ao pedir a lista de modelos: nada respondeu (rede) ou o provedor respondeu recusando.
enum FalhaLista {
    Rede(String),
    Provedor(String),
}

impl From<FalhaLista> for String {
    fn from(falha: FalhaLista) -> Self {
        match falha {
            FalhaLista::Rede(m) | FalhaLista::Provedor(m) => m,
        }
    }
}

async fn listar_modelos_na_base(
    client: &Client,
    base: &str,
    chave: &str,
) -> Result<Vec<IaModeloDto>, FalhaLista> {
    let url = format!("{}/models", base.trim_end_matches('/'));
    let mut req = client
        .get(url)
        .timeout(TIMEOUT_MODELOS)
        .header("accept", "application/json");
    if !chave.is_empty() {
        req = req.bearer_auth(chave);
    }
    let resp = req
        .send()
        .await
        .map_err(|erro| FalhaLista::Rede(mensagem_rede(base, erro.is_timeout())))?;
    let status = resp.status();
    let texto = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        let detalhe = extrair_erro_http(status.as_u16(), &texto, chave);
        return Err(FalhaLista::Provedor(format!(
            "o provedor recusou a lista de modelos (HTTP {}): {detalhe}",
            status.as_u16()
        )));
    }
    let json: Value = serde_json::from_str(&texto).map_err(|_| {
        FalhaLista::Provedor(
            "resposta inválida do provedor: JSON malformado na lista de modelos".to_owned(),
        )
    })?;
    normalizar_modelos(&json).map_err(FalhaLista::Provedor)
}

async fn detectar_provedor(client: &Client, chave: &str) -> Result<IaModelosRes, String> {
    if chave.trim().is_empty() {
        return Err("cole a chave da IA para detectar o provedor".to_owned());
    }
    // Sem nenhuma resposta, o problema é a rede, não a chave.
    let mut algum_respondeu = false;
    for candidato in ordem_de_tentativa(chave) {
        if candidato.verifica_por_key && !chave_valida_openrouter(client, candidato.base, chave).await
        {
            continue;
        }
        let lista = listar_modelos_na_base(client, candidato.base, chave).await;
        algum_respondeu |= !matches!(lista, Err(FalhaLista::Rede(_)));
        if let Ok(models) = lista {
            if models.is_empty() {
                continue;
            }
            let mut guard = runtime()
                .lock()
                .unwrap_or_else(|envenenado| envenenado.into_inner());
            guard.detectada = Some(SegredoProvedor {
                api_key: chave.to_owned(),
                key_base: candidato.base.to_owned(),
            });
            return Ok(IaModelosRes {
                models,
                base_url: Some(candidato.base.to_owned()),
                provider: Some(candidato.label.to_owned()),
            });
        }
    }
    if !algum_respondeu {
        return Err(
            "sem conexão com os provedores de IA. Confira a internet e tente de novo.".to_owned(),
        );
    }
    Err(
        "não reconheci essa chave em nenhum provedor conhecido (OpenCode, OpenRouter, OpenAI, \
         DeepSeek, Groq, Mistral, Gemini). Confira a chave ou use \"avançado: endereço personalizado\"."
            .to_owned(),
    )
}

#[tauri::command]
pub async fn ia_info(app: AppHandle) -> Result<IaInfoDto, String> {
    let cfg = pasta_config_app(&app)
        .map(|dir| ler_config_em(&dir))
        .unwrap_or_default();
    let segredo = ler_cofre_async().await.ok().flatten();
    Ok(montar_info(&cfg, segredo.as_ref()))
}

#[tauri::command]
pub async fn ia_listar_modelos(req: IaModelosReq) -> Result<IaModelosRes, String> {
    let client = http_client()?;
    let base_pedida = match req.base_url {
        Some(ref b) => Some(validar_base(b)?.0),
        None => None,
    };
    let chave_pedida = match req.api_key {
        Some(ref k) => Some(validar_chave(k)?),
        None => None,
    };

    if let Some(base) = base_pedida {
        let chave = match chave_pedida {
            Some(k) => k,
            None => {
                let segredo = ler_cofre_async().await.ok().flatten();
                chave_para_envio(segredo.as_ref(), &base).unwrap_or_default()
            }
        };
        let models = listar_modelos_na_base(&client, &base, &chave).await?;
        let provider = provedor_da_base(&base).map(|p| p.label.to_owned());
        return Ok(IaModelosRes {
            models,
            base_url: Some(base),
            provider,
        });
    }

    if let Some(chave) = chave_pedida {
        return detectar_provedor(&client, &chave).await;
    }

    let segredo = ler_cofre_async().await?;
    let Some(segredo) = segredo.filter(|s| !s.api_key.trim().is_empty()) else {
        return Err("nenhuma chave salva no cofre do sistema; cole a chave para listar".to_owned());
    };
    let models = listar_modelos_na_base(&client, &segredo.key_base, &segredo.api_key).await?;
    let provider = provedor_da_base(&segredo.key_base).map(|p| p.label.to_owned());
    Ok(IaModelosRes {
        models,
        base_url: Some(segredo.key_base),
        provider,
    })
}

#[tauri::command]
pub async fn ia_salvar_config(app: AppHandle, req: IaConfigReq) -> Result<IaInfoDto, String> {
    let (base, _) = validar_base(&req.base_url)?;
    let model = validar_modelo(&req.model)?;
    let chave_req = match req.api_key {
        Some(ref k) => Some(validar_chave(k)?),
        None => None,
    };

    let detectada = {
        let mut guard = runtime()
            .lock()
            .unwrap_or_else(|envenenado| envenenado.into_inner());
        guard.detectada.take()
    };

    let segredo_final = match chave_req {
        Some(k) if k.is_empty() => {
            apagar_cofre_async().await?;
            None
        }
        Some(k) => {
            let novo = SegredoProvedor {
                api_key: k,
                key_base: base.clone(),
            };
            gravar_cofre_async(novo.clone()).await?;
            Some(novo)
        }
        None => match detectada {
            Some(det) if mesma_base(&det.key_base, &base) => {
                let novo = SegredoProvedor {
                    api_key: det.api_key,
                    key_base: base.clone(),
                };
                gravar_cofre_async(novo.clone()).await?;
                Some(novo)
            }
            _ => ler_cofre_async().await.ok().flatten(),
        },
    };

    let provider = provedor_da_base(&base).map(|p| p.label.to_owned());
    let cfg = ConfigPublica {
        base_url: base,
        model,
        provider,
    };
    let dir = pasta_config_app(&app)?;
    gravar_config_em(&dir, &cfg)?;
    cancelar_todos_streams();
    Ok(montar_info(&cfg, segredo_final.as_ref()))
}

#[tauri::command]
pub async fn ia_esquecer_chave(app: AppHandle) -> Result<IaInfoDto, String> {
    {
        let mut guard = runtime()
            .lock()
            .unwrap_or_else(|envenenado| envenenado.into_inner());
        guard.detectada = None;
    }
    apagar_cofre_async().await?;
    cancelar_todos_streams();
    let cfg = pasta_config_app(&app)
        .map(|dir| ler_config_em(&dir))
        .unwrap_or_default();
    Ok(montar_info(&cfg, None))
}

fn emitir_stream(app: &AppHandle, evento: IaStreamEvento) {
    let _ = app.emit(STREAM_EVENT, evento);
}

fn limpar_stream_se_mesma_geracao(stream_id: &str, geracao: u64) {
    let mut guard = runtime()
        .lock()
        .unwrap_or_else(|envenenado| envenenado.into_inner());
    if guard
        .streams
        .get(stream_id)
        .is_some_and(|s| s.geracao == geracao)
    {
        guard.streams.remove(stream_id);
    }
}

async fn executar_stream(
    app: AppHandle,
    stream_id: String,
    geracao: u64,
    base: String,
    chave: Option<String>,
    body: Value,
) {
    let chave_str = chave.as_deref().unwrap_or("");
    let client = match http_client() {
        Ok(c) => c,
        Err(e) => {
            emitir_stream(
                &app,
                IaStreamEvento::Error {
                    stream_id: stream_id.clone(),
                    message: e,
                },
            );
            limpar_stream_se_mesma_geracao(&stream_id, geracao);
            return;
        }
    };

    let url = format!("{}/chat/completions", base.trim_end_matches('/'));
    let mut req = client
        .post(url)
        .header("content-type", "application/json")
        .header("accept", "text/event-stream");
    if let Some(ref k) = chave {
        req = req.bearer_auth(k);
    }
    if eh_opencode_go(&base) {
        req = req.header("x-opencode-session", sessao_opencode());
    }

    let mut resp = match req.json(&body).send().await {
        Ok(r) => r,
        Err(erro) => {
            emitir_stream(
                &app,
                IaStreamEvento::Error {
                    stream_id: stream_id.clone(),
                    message: mensagem_rede(&base, erro.is_timeout()),
                },
            );
            limpar_stream_se_mesma_geracao(&stream_id, geracao);
            return;
        }
    };

    let status = resp.status();
    if !status.is_success() {
        let texto = resp.text().await.unwrap_or_default();
        let detalhe = extrair_erro_http(status.as_u16(), &texto, chave_str);
        emitir_stream(
            &app,
            IaStreamEvento::HttpError {
                stream_id: stream_id.clone(),
                status: status.as_u16(),
                message: detalhe,
            },
        );
        limpar_stream_se_mesma_geracao(&stream_id, geracao);
        return;
    }

    let mut buffer: Vec<u8> = Vec::new();
    loop {
        match resp.chunk().await {
            Ok(Some(chunk)) => {
                buffer.extend_from_slice(&chunk);
                while let Some(pos) = buffer.iter().position(|&b| b == b'\n') {
                    let linha_bytes: Vec<u8> = buffer.drain(..=pos).collect();
                    let mut linha = String::from_utf8_lossy(&linha_bytes[..linha_bytes.len() - 1])
                        .into_owned();
                    if linha.ends_with('\r') {
                        linha.pop();
                    }
                    emitir_stream(
                        &app,
                        IaStreamEvento::Line {
                            stream_id: stream_id.clone(),
                            line: linha,
                        },
                    );
                }
            }
            Ok(None) => break,
            Err(_) => {
                emitir_stream(
                    &app,
                    IaStreamEvento::Error {
                        stream_id: stream_id.clone(),
                        message: "a conexão com o provedor caiu no meio da resposta. Tente de novo."
                            .to_owned(),
                    },
                );
                limpar_stream_se_mesma_geracao(&stream_id, geracao);
                return;
            }
        }
    }
    if !buffer.is_empty() {
        let resto = String::from_utf8_lossy(&buffer).trim().to_owned();
        if !resto.is_empty() {
            emitir_stream(
                &app,
                IaStreamEvento::Line {
                    stream_id: stream_id.clone(),
                    line: resto,
                },
            );
        }
    }
    emitir_stream(
        &app,
        IaStreamEvento::Done {
            stream_id: stream_id.clone(),
        },
    );
    limpar_stream_se_mesma_geracao(&stream_id, geracao);
}

#[tauri::command]
pub async fn ia_chamada_json(app: AppHandle, body: Value) -> Result<Value, String> {
    let dir = pasta_config_app(&app)?;
    let cfg = ler_config_em(&dir);
    let (base, _) = validar_base(&cfg.base_url).map_err(|_| {
        "provedor não configurado; abra a configuração para informar a chave e o modelo".to_owned()
    })?;
    let segredo = ler_cofre_async().await.ok().flatten();
    let chave = chave_para_envio(segredo.as_ref(), &base);
    let chave_str = chave.as_deref().unwrap_or("");
    let client = http_client()?;
    let url = format!("{}/chat/completions", base.trim_end_matches('/'));
    let mut req = client
        .post(url)
        .timeout(TIMEOUT_CHAMADA_JSON)
        .header("content-type", "application/json")
        .header("accept", "application/json");
    if let Some(ref k) = chave {
        req = req.bearer_auth(k);
    }
    if eh_opencode_go(&base) {
        req = req.header("x-opencode-session", sessao_opencode());
    }
    let resp = req
        .json(&body)
        .send()
        .await
        .map_err(|erro| mensagem_rede(&base, erro.is_timeout()))?;
    let status = resp.status();
    let texto = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        let detalhe = extrair_erro_http(status.as_u16(), &texto, chave_str);
        return Err(format!(
            "o provedor recusou (HTTP {}): {detalhe}",
            status.as_u16()
        ));
    }
    serde_json::from_str::<Value>(&texto)
        .map_err(|_| "resposta inválida do provedor: JSON malformado".to_owned())
}

#[tauri::command]
pub async fn ia_stream_iniciar(app: AppHandle, req: IaStreamReq) -> Result<(), String> {
    let stream_id = req.stream_id.trim().to_owned();
    if stream_id.is_empty() || stream_id.len() > 128 {
        return Err("\"streamId\" deve ter 1..128 caracteres".to_owned());
    }
    let dir = pasta_config_app(&app)?;
    let cfg = ler_config_em(&dir);
    let (base, _) = validar_base(&cfg.base_url).map_err(|_| {
        "provedor não configurado; abra a configuração para informar a chave e o modelo".to_owned()
    })?;
    let segredo = ler_cofre_async().await.ok().flatten();
    let chave = chave_para_envio(segredo.as_ref(), &base);
    let geracao = PROXIMA_GERACAO.fetch_add(1, Ordering::Relaxed);

    let anterior = {
        let mut guard = runtime()
            .lock()
            .unwrap_or_else(|envenenado| envenenado.into_inner());
        guard.streams.remove(&stream_id)
    };
    if let Some(ativo) = anterior {
        ativo.handle.abort();
    }

    let app_clone = app.clone();
    let sid_clone = stream_id.clone();
    let handle = tauri::async_runtime::spawn(async move {
        executar_stream(app_clone, sid_clone, geracao, base, chave, req.body).await;
    });

    let mut guard = runtime()
        .lock()
        .unwrap_or_else(|envenenado| envenenado.into_inner());
    guard
        .streams
        .insert(stream_id, StreamAtivo { geracao, handle });
    Ok(())
}

#[tauri::command]
pub async fn ia_stream_cancelar(stream_id: String) -> Result<(), String> {
    let ativo = {
        let mut guard = runtime()
            .lock()
            .unwrap_or_else(|envenenado| envenenado.into_inner());
        guard.streams.remove(stream_id.trim())
    };
    if let Some(a) = ativo {
        a.handle.abort();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn ordem_de_tentativa_prioriza_prefixo_da_chave() {
        let or = ordem_de_tentativa("sk-or-v1-abc");
        assert_eq!(or[0].id, "openrouter");
        assert_eq!(or.len(), PROVEDORES_CONHECIDOS.len());

        let gem = ordem_de_tentativa("AIzaSyDummy");
        assert_eq!(gem[0].id, "gemini");

        let groq = ordem_de_tentativa("gsk_abc123");
        assert_eq!(groq[0].id, "groq");

        let outro = ordem_de_tentativa("sk-generica");
        assert_eq!(outro[0].id, "opencode-go");
    }

    #[test]
    fn normalizar_modelos_suporta_data_e_models_e_ordena_sem_duplicar() {
        let payload = json!({
            "data": [
                { "id": "z-model" },
                { "id": "a-model", "owned_by": "openai" },
                { "id": "a-model" },
                { "id": "   " }
            ]
        });
        let lista = normalizar_modelos(&payload).unwrap();
        assert_eq!(
            lista,
            vec![
                IaModeloDto {
                    id: "a-model".to_owned(),
                    owned_by: Some("openai".to_owned()),
                },
                IaModeloDto {
                    id: "z-model".to_owned(),
                    owned_by: None,
                },
            ]
        );

        let alt = json!({ "models": [{ "name": "llama3" }] });
        let lista_alt = normalizar_modelos(&alt).unwrap();
        assert_eq!(lista_alt[0].id, "llama3");
    }

    #[test]
    fn opencode_go_e_provedor_da_base() {
        assert!(eh_opencode_go("https://opencode.ai/zen/go/v1"));
        assert!(!eh_opencode_go("https://opencode.ai/zen/v1"));
        assert!(!eh_opencode_go("https://api.openai.com/v1"));
        assert_eq!(
            provedor_da_base("https://openrouter.ai/api/v1/").map(|p| p.id),
            Some("openrouter")
        );
    }

    #[test]
    fn mensagem_de_rede_cita_so_o_host() {
        let msg = mensagem_rede("https://opencode.ai/zen/go/v1", false);
        assert!(msg.starts_with("sem conexão com o provedor (opencode.ai)"));
        assert!(!msg.contains("/zen/go"));
        assert!(mensagem_rede("https://api.openai.com/v1", true).contains("não respondeu a tempo"));
    }

    #[test]
    fn extrair_erro_http_redige_chave() {
        let corpo = r#"{"error":{"message":"Incorrect API key provided: sk-secret-xyz"}}"#;
        let msg = extrair_erro_http(401, corpo, "sk-secret-xyz");
        assert!(!msg.contains("sk-secret-xyz"));
        assert!(msg.contains("[chave removida]"));
    }
}
