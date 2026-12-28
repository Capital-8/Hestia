//! Prévia nativa do render dentro da janela do app (0.2.8, frente F1).
//!
//! A interface reserva um retângulo (`RenderStage`) e manda o `viewport.rect` pelo comando
//! [`render_viewport_rect`]. No Linux X11, com a feature `render-nativo` **e** `HESTIA_RENDER_NATIVO=1`,
//! uma janela X filha do toplevel do Tauri recebe a superfície wgpu do render; o processo do app
//! hospeda o render (`render_service::embutido`), a interface segue falando o protocolo 1.2 por
//! WebSocket de loopback (cena, câmera, settings, jobs, **sem pixels**) e recebe do render os
//! eventos `render:state` e `render:stats`; o mouse sobre a imagem chega pelo evento
//! `render:input` (ver `docs`/relatório F1). Sem a feature, em outra plataforma ou com a variável
//! desligada, tudo isto é no-op e o app segue com o sidecar.
//!
//! Este arquivo concentra o que é **puro** (converter retângulo CSS em físico, oclusores em região,
//! evento de mouse em JSON) para testar em CPU; o código de janela fica em `x11.rs`.

// Sem a feature (ou fora do Linux) os auxiliares puros só são usados pelos testes.
#![cfg_attr(
    not(all(feature = "render-nativo", target_os = "linux")),
    allow(dead_code)
)]

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

mod miniatura;
pub use miniatura::{limitar_miniatura, MiniaturaVista};
#[cfg(all(feature = "render-nativo", target_os = "linux"))]
pub use miniatura::{montar_miniatura, OrdemCanais};

#[cfg(all(feature = "render-nativo", target_os = "linux"))]
mod ativo;
#[cfg(all(feature = "render-nativo", target_os = "linux"))]
mod banco;
#[cfg(all(feature = "render-nativo", target_os = "linux"))]
mod x11;

#[cfg(not(all(feature = "render-nativo", target_os = "linux")))]
#[path = "stub.rs"]
mod ativo;

pub use ativo::{
    definir_foco_janela, encerrar, esta_ativo, iniciar_em_processo, parar_host, porta_embutida,
};

/// Bancada manual (`HESTIA_NATIVO_BANCO`): só existe com a feature `render-nativo` no Linux.
pub fn banco_se_pedido(app: tauri::AppHandle) {
    #[cfg(all(feature = "render-nativo", target_os = "linux"))]
    banco::se_pedido(app);
    #[cfg(not(all(feature = "render-nativo", target_os = "linux")))]
    let _ = app;
}

/// Variável que liga a prévia nativa (precisa da feature `render-nativo` compilada).
pub const ENV_LIGAR: &str = "HESTIA_RENDER_NATIVO";

/// Retângulo de um elemento web que fica POR CIMA da imagem (menu, popover, painel flutuante).
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct Oclusor {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

fn um() -> f64 {
    1.0
}

fn verdadeiro() -> bool {
    true
}

/// `viewport.rect` do contrato v2: pixels CSS relativos à janela (webview), `scale` =
/// `devicePixelRatio`, `visible = false` esconde a superfície.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct RectCss {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[serde(default = "um")]
    pub scale: f64,
    #[serde(default = "verdadeiro")]
    pub visible: bool,
    #[serde(default)]
    pub occluders: Vec<Oclusor>,
}

/// Retângulo em pixels físicos, relativo à janela pai.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RectFisico {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// Escala válida: finita e positiva; senão 1.
#[must_use]
pub fn escala_valida(scale: f64) -> f64 {
    if scale.is_finite() && scale > 0.0 {
        scale
    } else {
        1.0
    }
}

/// CSS -> físico, dentro da janela pai `(largura, altura)`: arredonda, nunca negativo, nunca maior
/// que o pai e com no mínimo 1×1 (a swapchain não aceita tamanho zero). `None` se algum número não
/// for finito (retângulo lixo vindo da interface).
#[must_use]
pub fn rect_fisico(rect: &RectCss, pai: (u32, u32)) -> Option<RectFisico> {
    if ![rect.x, rect.y, rect.width, rect.height]
        .iter()
        .all(|v| v.is_finite())
    {
        return None;
    }
    let s = escala_valida(rect.scale);
    let (pw, ph) = (pai.0.max(1), pai.1.max(1));
    let x = ((rect.x * s).round().max(0.0) as u32).min(pw - 1);
    let y = ((rect.y * s).round().max(0.0) as u32).min(ph - 1);
    let width = ((rect.width * s).round().max(1.0) as u32).clamp(1, pw - x);
    let height = ((rect.height * s).round().max(1.0) as u32).clamp(1, ph - y);
    Some(RectFisico {
        x: x as i32,
        y: y as i32,
        width,
        height,
    })
}

/// `a` menos `b`, retângulos `(x0, y0, x1, y1)`: até 4 retângulos que cobrem `a \ b`.
#[must_use]
pub fn subtrair(a: (i32, i32, i32, i32), b: (i32, i32, i32, i32)) -> Vec<(i32, i32, i32, i32)> {
    let (ix0, iy0, ix1, iy1) = (a.0.max(b.0), a.1.max(b.1), a.2.min(b.2), a.3.min(b.3));
    if ix0 >= ix1 || iy0 >= iy1 {
        return vec![a];
    }
    let mut out = Vec::new();
    if a.1 < iy0 {
        out.push((a.0, a.1, a.2, iy0));
    }
    if iy1 < a.3 {
        out.push((a.0, iy1, a.2, a.3));
    }
    if a.0 < ix0 {
        out.push((a.0, iy0, ix0, iy1));
    }
    if ix1 < a.2 {
        out.push((ix1, iy0, a.2, iy1));
    }
    out
}

/// Região visível da janela filha: ela inteira menos os oclusores, em coordenadas da própria
/// janela filha `(x, y, largura, altura)`. `None` quando nenhum oclusor toca a janela (sem forma:
/// a janela inteira). Lista vazia = tudo coberto.
#[must_use]
pub fn regiao_visivel(fisico: &RectFisico, rect: &RectCss) -> Option<Vec<(i16, i16, u16, u16)>> {
    let s = escala_valida(rect.scale);
    let janela = (0, 0, fisico.width as i32, fisico.height as i32);
    let mut partes = vec![janela];
    let mut tocou = false;
    for o in &rect.occluders {
        if ![o.x, o.y, o.width, o.height].iter().all(|v| v.is_finite()) {
            continue;
        }
        let b = (
            (o.x * s).round() as i32 - fisico.x,
            (o.y * s).round() as i32 - fisico.y,
            ((o.x + o.width) * s).round() as i32 - fisico.x,
            ((o.y + o.height) * s).round() as i32 - fisico.y,
        );
        if b.2 <= 0 || b.3 <= 0 || b.0 >= janela.2 || b.1 >= janela.3 || b.2 <= b.0 || b.3 <= b.1 {
            continue;
        }
        tocou = true;
        partes = partes.into_iter().flat_map(|p| subtrair(p, b)).collect();
    }
    if !tocou {
        return None;
    }
    Some(
        partes
            .into_iter()
            .map(|p| {
                (
                    p.0.clamp(0, i32::from(i16::MAX)) as i16,
                    p.1.clamp(0, i32::from(i16::MAX)) as i16,
                    (p.2 - p.0).clamp(0, i32::from(u16::MAX)) as u16,
                    (p.3 - p.1).clamp(0, i32::from(u16::MAX)) as u16,
                )
            })
            .collect(),
    )
}

// Bits de `XEvent.state` (X11) usados na conversão do mouse.
pub const X_SHIFT: u32 = 1 << 0;
pub const X_CONTROL: u32 = 1 << 2;
pub const X_ALT: u32 = 1 << 3;
pub const X_META: u32 = 1 << 6;
pub const X_BOTAO1: u32 = 1 << 8;
pub const X_BOTAO2: u32 = 1 << 9;
pub const X_BOTAO3: u32 = 1 << 10;

/// Tipo de evento de mouse repassado à interface.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TipoMouse {
    Down,
    Up,
    Move,
    Wheel,
    Enter,
    Leave,
}

impl TipoMouse {
    #[must_use]
    pub const fn nome(self) -> &'static str {
        match self {
            Self::Down => "down",
            Self::Up => "up",
            Self::Move => "move",
            Self::Wheel => "wheel",
            Self::Enter => "enter",
            Self::Leave => "leave",
        }
    }
}

/// Botão X11 (1 esquerdo, 2 meio, 3 direito) -> `MouseEvent.button` do DOM (0 esquerdo, 1 meio, 2 direito).
#[must_use]
pub const fn botao_dom(botao_x: u32) -> Option<u32> {
    match botao_x {
        1 => Some(0),
        2 => Some(1),
        3 => Some(2),
        _ => None,
    }
}

/// Botões segurados (`state` do X) -> `MouseEvent.buttons` do DOM (1 esquerdo, 2 direito, 4 meio).
#[must_use]
pub const fn botoes_dom(estado: u32) -> u32 {
    (if estado & X_BOTAO1 != 0 { 1 } else { 0 })
        | (if estado & X_BOTAO3 != 0 { 2 } else { 0 })
        | (if estado & X_BOTAO2 != 0 { 4 } else { 0 })
}

/// Roda do X (botões 4 cima, 5 baixo, 6 esquerda, 7 direita) -> `(deltaX, deltaY)` em pixels CSS
/// no mesmo sinal do `WheelEvent` do DOM (rolar para baixo = `deltaY` positivo), 100 px por clique.
#[must_use]
pub const fn roda_dom(botao_x: u32) -> Option<(f64, f64)> {
    match botao_x {
        4 => Some((0.0, -100.0)),
        5 => Some((0.0, 100.0)),
        6 => Some((-100.0, 0.0)),
        7 => Some((100.0, 0.0)),
        _ => None,
    }
}

/// Evento de mouse como JSON para o evento `render:input`: coordenadas em px CSS **relativas à
/// área da imagem** (já divididas pela escala), no formato dos eventos de ponteiro do DOM, para a
/// câmera da interface (`camera/*`) consumir como consome hoje.
#[must_use]
pub fn evento_mouse(
    tipo: TipoMouse,
    x_fisico: i32,
    y_fisico: i32,
    botao_x: u32,
    estado: u32,
    escala: f64,
    t_ms: u64,
) -> Value {
    let s = escala_valida(escala);
    let (delta_x, delta_y) = if tipo == TipoMouse::Wheel {
        roda_dom(botao_x).unwrap_or((0.0, 0.0))
    } else {
        (0.0, 0.0)
    };
    json!({
        "kind": tipo.nome(),
        "x": f64::from(x_fisico) / s,
        "y": f64::from(y_fisico) / s,
        "button": botao_dom(botao_x),
        "buttons": botoes_dom(estado),
        "shift": estado & X_SHIFT != 0,
        "ctrl": estado & X_CONTROL != 0,
        "alt": estado & X_ALT != 0,
        "meta": estado & X_META != 0,
        "deltaX": delta_x,
        "deltaY": delta_y,
        "t": t_ms,
    })
}

/// O mouse da janela filha não leva o foco de teclado ao webview (a janela X filha não é um widget do
/// GTK): ao apertar um botão sobre a imagem o app devolve o foco ao webview, senão WASD/atalhos
/// ficariam mudos até o próximo clique fora da imagem (r14/FP-10).
#[must_use]
pub const fn deve_focar_webview(tipo: TipoMouse) -> bool {
    matches!(tipo, TipoMouse::Down)
}

/// Posição do ponteiro sobre a imagem, em px CSS relativos à área (o formato de `render:input`).
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct PontoArea {
    pub x: f64,
    pub y: f64,
}

/// Ponteiro (px físicos relativos à janela filha, de `XQueryPointer`) -> ponto da área em CSS.
/// `None` quando a superfície está escondida, o ponteiro caiu fora da janela filha ou sob um
/// oclusor web (menu/painel por cima da imagem): nesses casos "soltar sobre a imagem" não vale.
#[must_use]
pub fn ponto_na_area(
    rect: &RectCss,
    tamanho_fisico: (u32, u32),
    x_fisico: i32,
    y_fisico: i32,
) -> Option<PontoArea> {
    if !rect.visible
        || x_fisico < 0
        || y_fisico < 0
        || i64::from(x_fisico) >= i64::from(tamanho_fisico.0)
        || i64::from(y_fisico) >= i64::from(tamanho_fisico.1)
    {
        return None;
    }
    let s = escala_valida(rect.scale);
    let (x, y) = (f64::from(x_fisico) / s, f64::from(y_fisico) / s);
    // Coordenada na janela do app (mesma origem dos oclusores).
    let (jx, jy) = (rect.x + x, rect.y + y);
    let coberto = rect.occluders.iter().any(|o| {
        [o.x, o.y, o.width, o.height].iter().all(|v| v.is_finite())
            && jx >= o.x
            && jx < o.x + o.width
            && jy >= o.y
            && jy < o.y + o.height
    });
    if coberto {
        None
    } else {
        Some(PontoArea { x, y })
    }
}

/// Liga a prévia nativa? Exige a feature compilada e `HESTIA_RENDER_NATIVO` em `1`/`true`.
#[must_use]
pub fn ligada_por_ambiente(valor: Option<&str>) -> bool {
    cfg!(all(feature = "render-nativo", target_os = "linux"))
        && matches!(valor.map(str::trim), Some("1" | "true" | "TRUE" | "yes"))
}

/// A feature `render-nativo` foi compilada neste build (e a plataforma suporta o apresentador).
#[must_use]
pub const fn compilado() -> bool {
    cfg!(all(feature = "render-nativo", target_os = "linux"))
}

/// Estado para a interface decidir o desenho (`render_nativo_status`).
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusNativo {
    /// A feature `render-nativo` foi compilada neste build e a plataforma suporta o apresentador.
    pub compilado: bool,
    /// `HESTIA_RENDER_NATIVO` pede a prévia nativa.
    pub pedido: bool,
    /// O apresentador está de pé agora (janela filha criada, host embutido rodando).
    pub ativo: bool,
    pub plataforma: &'static str,
}

/// `viewport.rect` da interface. Sempre aceita (a interface chama sem saber se o nativo está
/// ligado); devolve `true` se um apresentador nativo consumiu o retângulo. O último retângulo fica
/// guardado: o apresentador que subir depois já nasce no lugar certo.
#[tauri::command]
pub fn render_viewport_rect(rect: RectCss) -> Result<bool, String> {
    if ![rect.x, rect.y, rect.width, rect.height]
        .iter()
        .all(|v| v.is_finite())
    {
        return Err("viewport.rect com número não finito".to_owned());
    }
    Ok(ativo::aplicar_rect(rect))
}

/// Canal nativo direto de câmera (Bloco A): grava a pose mais recente direto no slot
/// compartilhado do host embutido, sem passar pelo WebSocket. Devolve `false` se o apresentador
/// nativo não estiver ativo (Windows, macOS ou fallback WS), sinalizando à interface usar WS.
#[tauri::command]
pub fn render_camera_nativa(camera: Value, rev: u32) -> Result<bool, String> {
    if rev == 0 {
        return Ok(false);
    }
    ativo::publicar_camera(rev, camera)
}

/// Geração em lote de malhas de parede reta em Rust (Bloco 2): devolve apenas metadados
/// (`id`, `hash`, contagens) sem trafegar arrays de floats pelo JavaScript. Sem o apresentador
/// nativo, devolve `ativo: false` para fallback automático no TS.
#[tauri::command]
pub fn render_gerar_parede_rust(paredes: Vec<Value>) -> Result<Value, String> {
    ativo::gerar_paredes_rust(paredes)
}

/// O que este build/ambiente faz com a prévia nativa.
#[tauri::command]
pub fn render_nativo_status() -> StatusNativo {
    StatusNativo {
        compilado: compilado(),
        pedido: ligada_por_ambiente(std::env::var(ENV_LIGAR).ok().as_deref()),
        ativo: esta_ativo(),
        plataforma: std::env::consts::OS,
    }
}

/// Onde está o ponteiro agora, sobre a imagem (r14/FP-12). O arrastar HTML5 do painel não atravessa a
/// janela filha: a interface pergunta aqui no `dragend` e, se o ponteiro está sobre a imagem, trata
/// como "soltar material ali". `None` fora da imagem, sob um menu web, escondida ou sem prévia nativa.
#[tauri::command]
pub async fn render_ponteiro_na_area() -> Result<Option<PontoArea>, String> {
    tauri::async_runtime::spawn_blocking(ativo::ponteiro_na_area)
        .await
        .map_err(|e| format!("consulta do ponteiro: {e}"))
}

/// Miniatura da vista nativa para a miniatura de cena (r14/FP-11): lê o que a janela filha mostra,
/// reamostra para `largura × altura` (padrão 160×90, no máximo 512) e devolve RGBA8 em base64.
/// `None` quando não há imagem a ler (sem prévia nativa, janela escondida/fora da tela, quadro ainda
/// preto): a interface segue sem miniatura, como antes.
#[tauri::command]
pub async fn render_miniatura_vista(
    largura: Option<u32>,
    altura: Option<u32>,
) -> Result<Option<MiniaturaVista>, String> {
    let alvo = limitar_miniatura(largura, altura);
    tauri::async_runtime::spawn_blocking(move || ativo::capturar_vista(alvo))
        .await
        .map_err(|e| format!("captura da vista: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: f64, y: f64, w: f64, h: f64, scale: f64) -> RectCss {
        RectCss {
            x,
            y,
            width: w,
            height: h,
            scale,
            visible: true,
            occluders: Vec::new(),
        }
    }

    #[test]
    fn css_vira_fisico_com_a_escala() {
        // Caso conferido em captura no spike: 246,40 354x362 com escala 2 -> 492,80 708x724.
        let f = rect_fisico(&rect(246.0, 40.0, 354.0, 362.0, 2.0), (2_800, 1_800)).unwrap();
        assert_eq!(
            f,
            RectFisico {
                x: 492,
                y: 80,
                width: 708,
                height: 724
            }
        );
        // Escala 1,5 (fracionária): arredonda.
        let f = rect_fisico(&rect(10.5, 20.25, 100.0, 50.0, 1.5), (2_000, 1_000)).unwrap();
        assert_eq!(
            f,
            RectFisico {
                x: 16,
                y: 30,
                width: 150,
                height: 75
            }
        );
    }

    #[test]
    fn fisico_respeita_a_janela_pai_e_o_minimo() {
        // Passa da borda direita/baixo: recorta.
        let f = rect_fisico(&rect(900.0, 500.0, 400.0, 400.0, 1.0), (1_000, 600)).unwrap();
        assert_eq!((f.x, f.y, f.width, f.height), (900, 500, 100, 100));
        // Negativo vira 0; tamanho zero/negativo vira 1.
        let f = rect_fisico(&rect(-5.0, -5.0, 0.0, -3.0, 1.0), (1_000, 600)).unwrap();
        assert_eq!((f.x, f.y, f.width, f.height), (0, 0, 1, 1));
        // Fora da janela: encosta na última coluna/linha com 1x1.
        let f = rect_fisico(&rect(5_000.0, 5_000.0, 10.0, 10.0, 1.0), (1_000, 600)).unwrap();
        assert_eq!((f.x, f.y, f.width, f.height), (999, 599, 1, 1));
    }

    #[test]
    fn escala_invalida_vira_um_e_numero_lixo_e_recusado() {
        assert_eq!(escala_valida(0.0), 1.0);
        assert_eq!(escala_valida(-2.0), 1.0);
        assert_eq!(escala_valida(f64::NAN), 1.0);
        assert_eq!(escala_valida(2.0), 2.0);
        assert!(rect_fisico(&rect(f64::NAN, 0.0, 10.0, 10.0, 1.0), (100, 100)).is_none());
        assert!(rect_fisico(&rect(0.0, 0.0, f64::INFINITY, 10.0, 1.0), (100, 100)).is_none());
        let f = rect_fisico(&rect(10.0, 10.0, 20.0, 20.0, 0.0), (100, 100)).unwrap();
        assert_eq!((f.x, f.width), (10, 20));
    }

    #[test]
    fn subtrair_cobre_exatamente_a_diferenca() {
        let area = |r: (i32, i32, i32, i32)| i64::from(r.2 - r.0) * i64::from(r.3 - r.1);
        let a = (0, 0, 100, 100);
        // Furo no meio: 4 pedaços, área = 10000 - 400.
        let partes = subtrair(a, (40, 40, 60, 60));
        assert_eq!(partes.len(), 4);
        assert_eq!(partes.iter().map(|p| area(*p)).sum::<i64>(), 10_000 - 400);
        // Sem interseção: o próprio retângulo.
        assert_eq!(subtrair(a, (200, 200, 300, 300)), vec![a]);
        // Cobre tudo: nada sobra.
        assert!(subtrair(a, (-10, -10, 110, 110)).is_empty());
        // Corta uma borda: 1 pedaço.
        assert_eq!(subtrair(a, (50, -5, 150, 105)), vec![(0, 0, 50, 100)]);
    }

    #[test]
    fn oclusores_viram_regiao_visivel_em_coordenadas_da_janela_filha() {
        let mut r = rect(100.0, 50.0, 200.0, 100.0, 2.0);
        let f = rect_fisico(&r, (2_000, 1_000)).unwrap();
        assert_eq!(
            f,
            RectFisico {
                x: 200,
                y: 100,
                width: 400,
                height: 200
            }
        );
        // Sem oclusores: sem forma.
        assert_eq!(regiao_visivel(&f, &r), None);
        // Painel flutuante que cobre a metade direita (CSS 200..300 x 50..150).
        r.occluders = vec![Oclusor {
            x: 200.0,
            y: 50.0,
            width: 100.0,
            height: 100.0,
        }];
        let regiao = regiao_visivel(&f, &r).unwrap();
        assert_eq!(regiao, vec![(0, 0, 200, 200)]);
        // Oclusor fora da imagem não conta.
        r.occluders = vec![Oclusor {
            x: 1_000.0,
            y: 1_000.0,
            width: 10.0,
            height: 10.0,
        }];
        assert_eq!(regiao_visivel(&f, &r), None);
        // Tudo coberto: região vazia (nada de imagem à mostra).
        r.occluders = vec![Oclusor {
            x: 0.0,
            y: 0.0,
            width: 5_000.0,
            height: 5_000.0,
        }];
        assert_eq!(regiao_visivel(&f, &r), Some(Vec::new()));
        // Dois oclusores sobrepostos não duplicam área.
        r.occluders = vec![
            Oclusor {
                x: 100.0,
                y: 50.0,
                width: 60.0,
                height: 100.0,
            },
            Oclusor {
                x: 120.0,
                y: 50.0,
                width: 60.0,
                height: 100.0,
            },
        ];
        let area: i64 = regiao_visivel(&f, &r)
            .unwrap()
            .iter()
            .map(|p| i64::from(p.2) * i64::from(p.3))
            .sum();
        // Visível = janela 400x200 menos (cobertura de 100..180 CSS = 160 px físicos) = 240x200.
        assert_eq!(area, 240 * 200);
    }

    #[test]
    fn json_do_contrato_v2_aceita_oclusores_e_padroes() {
        let completo: RectCss = serde_json::from_value(json!({
            "x": 10, "y": 20, "width": 300, "height": 200, "scale": 2, "visible": false,
            "occluders": [{ "x": 1, "y": 2, "width": 3, "height": 4 }]
        }))
        .unwrap();
        assert!(!completo.visible);
        assert_eq!(completo.occluders.len(), 1);
        let minimo: RectCss =
            serde_json::from_value(json!({ "x": 0, "y": 0, "width": 10, "height": 10 })).unwrap();
        assert_eq!(minimo.scale, 1.0);
        assert!(minimo.visible);
        assert!(minimo.occluders.is_empty());
    }

    #[test]
    fn mouse_do_x_vira_evento_de_ponteiro_em_css() {
        // Clique esquerdo com Ctrl, em 200,100 px físicos com escala 2.
        let e = evento_mouse(TipoMouse::Down, 200, 100, 1, X_CONTROL | X_BOTAO1, 2.0, 42);
        assert_eq!(e["kind"], "down");
        assert_eq!(e["x"], 100.0);
        assert_eq!(e["y"], 50.0);
        assert_eq!(e["button"], 0);
        assert_eq!(e["buttons"], 1);
        assert_eq!(e["ctrl"], true);
        assert_eq!(e["shift"], false);
        // Botão do meio e direito.
        assert_eq!(
            evento_mouse(TipoMouse::Down, 0, 0, 2, 0, 1.0, 0)["button"],
            1
        );
        assert_eq!(
            evento_mouse(TipoMouse::Down, 0, 0, 3, 0, 1.0, 0)["button"],
            2
        );
        // Movimento com botões 1 e 3 e meio segurados.
        assert_eq!(
            evento_mouse(
                TipoMouse::Move,
                0,
                0,
                0,
                X_BOTAO1 | X_BOTAO2 | X_BOTAO3,
                1.0,
                0
            )["buttons"],
            7
        );
        // Roda: botão 4 = para cima = deltaY negativo; 5 = para baixo.
        let cima = evento_mouse(TipoMouse::Wheel, 10, 10, 4, 0, 1.0, 0);
        assert_eq!(cima["deltaY"], -100.0);
        assert!(cima["button"].is_null());
        assert_eq!(
            evento_mouse(TipoMouse::Wheel, 10, 10, 5, 0, 1.0, 0)["deltaY"],
            100.0
        );
        assert_eq!(
            evento_mouse(TipoMouse::Wheel, 10, 10, 7, 0, 1.0, 0)["deltaX"],
            100.0
        );
        // Movimento comum não carrega delta.
        assert_eq!(
            evento_mouse(TipoMouse::Move, 1, 1, 0, 0, 1.0, 0)["deltaY"],
            0.0
        );
        assert_eq!(TipoMouse::Enter.nome(), "enter");
    }

    #[test]
    fn ligar_exige_a_variavel_e_o_build() {
        assert!(!ligada_por_ambiente(None));
        assert!(!ligada_por_ambiente(Some("0")));
        assert!(!ligada_por_ambiente(Some("")));
        // Com a variável certa só liga se a feature foi compilada para Linux.
        assert_eq!(
            ligada_por_ambiente(Some("1")),
            cfg!(all(feature = "render-nativo", target_os = "linux"))
        );
    }

    #[test]
    fn so_o_botao_apertado_devolve_o_foco_ao_webview() {
        assert!(deve_focar_webview(TipoMouse::Down));
        for t in [
            TipoMouse::Up,
            TipoMouse::Move,
            TipoMouse::Wheel,
            TipoMouse::Enter,
            TipoMouse::Leave,
        ] {
            assert!(!deve_focar_webview(t), "{t:?}");
        }
    }

    #[test]
    fn ponteiro_vira_ponto_da_area_em_css_e_respeita_limites_e_oclusores() {
        let mut r = rect(100.0, 50.0, 400.0, 300.0, 2.0);
        // 800x600 físicos; 200,100 físico = 100,50 CSS.
        assert_eq!(
            ponto_na_area(&r, (800, 600), 200, 100),
            Some(PontoArea { x: 100.0, y: 50.0 })
        );
        // Fora da janela filha (negativo ou além do tamanho).
        assert_eq!(ponto_na_area(&r, (800, 600), -1, 10), None);
        assert_eq!(ponto_na_area(&r, (800, 600), 800, 10), None);
        assert_eq!(ponto_na_area(&r, (800, 600), 10, 600), None);
        // Oclusor (janela do app): cobre x 150..250, y 80..180; o ponto (100+100, 50+50) = 200,100 cai nele.
        r.occluders.push(Oclusor {
            x: 150.0,
            y: 80.0,
            width: 100.0,
            height: 100.0,
        });
        assert_eq!(ponto_na_area(&r, (800, 600), 200, 100), None);
        // Fora do oclusor continua valendo.
        assert!(ponto_na_area(&r, (800, 600), 20, 20).is_some());
        // Escondida: nunca.
        r.visible = false;
        assert_eq!(ponto_na_area(&r, (800, 600), 20, 20), None);
    }

    #[test]
    fn sem_previa_nativa_os_dois_comandos_respondem_nada_sem_panico() {
        // Em build sem a feature (ou fora do X11) o apresentador é o stub.
        if !esta_ativo() {
            assert_eq!(ativo::ponteiro_na_area(), None);
            assert_eq!(ativo::capturar_vista((160, 90)), Ok(None));
        }
    }
}
