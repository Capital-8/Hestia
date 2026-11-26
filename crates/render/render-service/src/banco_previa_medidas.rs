//! Medidas puras do banco de prova da prévia (ficha W38).
//!
//! O `banco_previa` só faz E/S e relógio; toda a conta — estabilização, latência dos marcadores,
//! tendência (fila), fps e tremor do céu — vive aqui, com entrada sintética nos testes e valores
//! literais. Nada de tempo, aleatoriedade ou `HashMap` iterado: a mesma série dá a mesma medida.

/// Um quadro recebido pela bancada: instante (ms, no relógio da fase) e luminância média (0…1).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct QuadroMedido {
    pub t_ms: f64,
    pub lum: f32,
}

/// Estatísticas de uma fase (todas as taxas vêm dos intervalos entre quadros recebidos).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ResumoFase {
    pub quadros: usize,
    /// Mediana do fps instantâneo (`1000 / intervalo`).
    pub fps_p50: f64,
    /// Percentil 5 do fps instantâneo (o pior trecho, sem contar um único quadro isolado).
    pub fps_p5: f64,
    /// Maior intervalo entre quadros consecutivos, em ms.
    pub maior_intervalo_ms: f64,
}

/// Percentil por posto (nearest-rank): `p` em 0…1; `p50` de 4 valores usa o 2º menor.
fn percentil(valores: &mut [f64], p: f64) -> f64 {
    if valores.is_empty() {
        return 0.0;
    }
    valores.sort_by(f64::total_cmp);
    let posto = (p.clamp(0.0, 1.0) * valores.len() as f64).ceil().max(1.0) as usize;
    valores[posto.min(valores.len()) - 1]
}

/// Mediana de uma série (não consome a entrada).
#[must_use]
pub fn mediana(valores: &[f64]) -> f64 {
    let mut copia = valores.to_vec();
    percentil(&mut copia, 0.5)
}

/// Fps p50/p5 e maior intervalo de uma fase. Com menos de dois quadros não há intervalo.
#[must_use]
pub fn resumo_fase(quadros: &[QuadroMedido]) -> ResumoFase {
    let mut intervalos: Vec<f64> = quadros.windows(2).map(|par| par[1].t_ms - par[0].t_ms).filter(|dt| *dt > 0.0).collect();
    let maior_intervalo_ms = intervalos.iter().copied().fold(0.0_f64, f64::max);
    let mut fps: Vec<f64> = intervalos.drain(..).map(|dt| 1_000.0 / dt).collect();
    let fps_p50 = percentil(&mut fps.clone(), 0.5);
    let fps_p5 = percentil(&mut fps, 0.05);
    ResumoFase {
        quadros: quadros.len(),
        fps_p50,
        fps_p5,
        maior_intervalo_ms,
    }
}

/// Primeiro instante em que a imagem estabiliza: `estaveis` diferenças consecutivas entre quadros
/// abaixo de `limiar` (a ficha usa `1/255` por 10 quadros). Devolve o `t_ms` do quadro que fecha a
/// sequência; `None` se ela nunca fecha.
#[must_use]
pub fn estabilizacao_ms(quadros: &[QuadroMedido], limiar: f32, estaveis: usize) -> Option<f64> {
    if estaveis == 0 || quadros.len() < estaveis + 1 {
        return None;
    }
    let mut seguidos = 0;
    for i in 1..quadros.len() {
        let diferenca = (quadros[i].lum - quadros[i - 1].lum).abs();
        if diferenca < limiar {
            seguidos += 1;
            if seguidos == estaveis {
                return Some(quadros[i].t_ms);
            }
        } else {
            seguidos = 0;
        }
    }
    None
}

/// Uma pose de marcador: quando foi enviada e a luminância do céu antes dela.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PosadaZenite {
    pub t_envio_ms: f64,
    pub lum_antes: f32,
}

/// Latência de cada marcador: do envio até o primeiro quadro, dentro de `janela_ms`, com o céu
/// (salto de `salto` sobre a luminância de antes). Marcador sem quadro com céu não entra na amostra.
#[must_use]
pub fn latencias_ms(posadas: &[PosadaZenite], quadros: &[QuadroMedido], salto: f32, janela_ms: f64) -> Vec<f64> {
    let mut latencias = Vec::new();
    for posada in posadas {
        let alvo = posada.lum_antes + salto;
        if let Some(quadro) = quadros
            .iter()
            // O zênite pode ser MAIS ESCURO que a vista de antes (céu azul profundo × horizonte claro):
            // conta a mudança nos dois sentidos, senão o salto só seria visto na volta (+400 ms).
            .find(|quadro| {
                quadro.t_ms >= posada.t_envio_ms
                    && quadro.t_ms <= posada.t_envio_ms + janela_ms
                    && (quadro.lum - posada.lum_antes).abs() >= alvo - posada.lum_antes
            })
        {
            latencias.push(quadro.t_ms - posada.t_envio_ms);
        }
    }
    latencias
}

/// Tendência de uma série (fila que cresce): mediana do primeiro terço × mediana do último.
/// `None` com menos de três amostras (não há dois terços distintos).
#[must_use]
pub fn tendencia(amostras: &[f64]) -> Option<(f64, f64)> {
    if amostras.len() < 3 {
        return None;
    }
    let terco = amostras.len() / 3;
    Some((mediana(&amostras[..terco]), mediana(&amostras[amostras.len() - terco..])))
}

/// Tremor do céu: maior salto entre quadros consecutivos (0…1) e quantos quadros repetem a
/// imagem anterior (luminância idêntica, sem redesenho).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TremorCeu {
    pub maior_salto: f32,
    pub quadros_repetidos: usize,
}

#[must_use]
pub fn tremor_ceu(luminancias: &[f32]) -> TremorCeu {
    let maior_salto = luminancias.windows(2).map(|par| (par[1] - par[0]).abs()).fold(0.0_f32, f32::max);
    let quadros_repetidos = luminancias.windows(2).filter(|par| par[0] == par[1]).count();
    TremorCeu {
        maior_salto,
        quadros_repetidos,
    }
}

/// Luminância média (canais R, G e B) do terço superior da imagem, onde fica o céu.
#[must_use]
pub fn luminancia_ceu(pixels: &[u8], width: u32, height: u32) -> f32 {
    let pixels_do_ceu = (width as usize).saturating_mul(height as usize / 3);
    luminancia_media(&pixels[..pixels_do_ceu.saturating_mul(4).min(pixels.len())])
}

/// Luminância média (canais R, G e B) de uma faixa RGBA8; 0…1.
#[must_use]
pub fn luminancia_media(pixels: &[u8]) -> f32 {
    let mut soma = 0.0_f32;
    let mut canais = 0_usize;
    for pixel in pixels.chunks_exact(4) {
        soma += (f32::from(pixel[0]) + f32::from(pixel[1]) + f32::from(pixel[2])) / 3.0;
        canais += 1;
    }
    if canais == 0 {
        0.0
    } else {
        soma / canais as f32 / 255.0
    }
}

/// Geometria do quadro de fallback `ws` a partir do payload: a prévia é 16:9 e só muda de escala
/// (1,0 / 0,75 / 0,5 / 0,25 da base 1920×1080).
#[must_use]
pub fn geometria_do_payload(payload: usize) -> Option<(u32, u32)> {
    const LARGURAS: [u32; 5] = [1_920, 1_440, 960, 480, 240];
    LARGURAS.into_iter().find_map(|largura| {
        let altura = largura * 9 / 16;
        (largura as usize * altura as usize * 4 == payload).then_some((largura, altura))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn quadro(t_ms: f64, lum: f32) -> QuadroMedido {
        QuadroMedido { t_ms, lum }
    }

    #[test]
    fn resumo_fase_usa_intervalos_literais() {
        // t = 0, 10, 30, 70, 150 → intervalos 10, 20, 40, 80 ms → fps 100, 50, 25, 12,5.
        let quadros = [quadro(0.0, 0.0), quadro(10.0, 0.0), quadro(30.0, 0.0), quadro(70.0, 0.0), quadro(150.0, 0.0)];
        let r = resumo_fase(&quadros);
        assert_eq!(r.quadros, 5);
        assert!((r.fps_p50 - 25.0).abs() < 1e-9, "{}", r.fps_p50);
        assert!((r.fps_p5 - 12.5).abs() < 1e-9, "{}", r.fps_p5);
        assert!((r.maior_intervalo_ms - 80.0).abs() < 1e-9, "{}", r.maior_intervalo_ms);
        // Um quadro só não tem intervalo: fps 0 e maior intervalo 0.
        let sozinho = resumo_fase(&[quadro(5.0, 0.2)]);
        assert_eq!((sozinho.fps_p50, sozinho.fps_p5, sozinho.maior_intervalo_ms), (0.0, 0.0, 0.0));
    }

    #[test]
    fn estabilizacao_exige_dez_diferencas_abaixo_de_um_255() {
        let limiar = 1.0 / 255.0;
        // 0,5 → 0,6 (salto) e depois 10 passos de 0,001 (< 1/255): estabiliza no quadro de t = 120.
        let mut quadros = vec![quadro(0.0, 0.5), quadro(40.0, 0.6)];
        for passo in 1..=10 {
            quadros.push(quadro(40.0 + 8.0 * passo as f64, 0.6 + 0.001 * passo as f32));
        }
        assert_eq!(estabilizacao_ms(&quadros, limiar, 10), Some(120.0));
        // Com 9 quadros estáveis ainda não fecha; com o limiar apertado a sequência quebra.
        assert_eq!(estabilizacao_ms(&quadros[..11], limiar, 10), None);
        assert_eq!(estabilizacao_ms(&quadros, 0.0005, 10), None);
    }

    #[test]
    fn latencia_e_do_envio_ao_primeiro_quadro_com_ceu() {
        let quadros = [
            quadro(50.0, 0.20),
            quadro(90.0, 0.21),
            quadro(110.0, 0.30),
            quadro(130.0, 0.40),
            quadro(170.0, 0.40),
        ];
        let posadas = [
            PosadaZenite {
                t_envio_ms: 100.0,
                lum_antes: 0.20,
            },
            PosadaZenite {
                t_envio_ms: 150.0,
                lum_antes: 0.20,
            },
            // Sem salto de 0,05 depois de 200 ms: o marcador não entra na amostra.
            PosadaZenite {
                t_envio_ms: 200.0,
                lum_antes: 0.20,
            },
        ];
        assert_eq!(latencias_ms(&posadas, &quadros, 0.05, 1_000.0), vec![10.0, 20.0]);
        // Um salto de 0,15 a partir de 0,20 só casa com o quadro de 0,40 (t = 130 → 30 ms).
        assert_eq!(latencias_ms(&posadas[..1], &quadros, 0.15, 1_000.0), vec![30.0]);
        // Fora da janela do marcador o salto não conta: o primeiro salto chega em 110, além de 0 + 50 ms.
        let cedo = [PosadaZenite {
            t_envio_ms: 0.0,
            lum_antes: 0.20,
        }];
        assert!(latencias_ms(&cedo, &quadros, 0.05, 50.0).is_empty());
    }

    #[test]
    fn tendencia_compara_primeiro_e_ultimo_terco() {
        // 9 amostras: terço = 3; medianas 12 e 54 ms.
        let amostras = [10.0, 12.0, 14.0, 20.0, 22.0, 24.0, 50.0, 54.0, 58.0];
        assert_eq!(tendencia(&amostras), Some((12.0, 54.0)));
        // 12 amostras: terço = 4; mediana usa o 2º menor de cada ponta.
        let amostras = [10.0, 10.0, 10.0, 10.0, 20.0, 20.0, 20.0, 20.0, 40.0, 40.0, 40.0, 40.0];
        assert_eq!(tendencia(&amostras), Some((10.0, 40.0)));
        assert_eq!(tendencia(&[10.0, 20.0]), None);
    }

    #[test]
    fn tremor_conta_maior_salto_e_quadros_repetidos() {
        // 0,25 → 0,25 (repete) → 0,5 → 0,5 → 0,5 (repete 2×) → 1,0: salto máximo 0,5 e 3 repetições.
        let t = tremor_ceu(&[0.25, 0.25, 0.5, 0.5, 0.5, 1.0]);
        assert!((t.maior_salto - 0.5).abs() < 1e-9);
        assert_eq!(t.quadros_repetidos, 3);
    }

    #[test]
    fn luminancia_do_ceu_e_do_quadro_inteiro() {
        // 2 × 3: o primeiro pixel é vermelho (255, 0, 0) → 85/255; o resto é preto.
        let pixels = [255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255];
        assert!((luminancia_ceu(&pixels, 2, 3) - 85.0 / 2.0 / 255.0).abs() < 1e-6);
        assert!((luminancia_media(&pixels) - 85.0 / 6.0 / 255.0).abs() < 1e-6);
        assert_eq!(luminancia_media(&[]), 0.0);
    }

    #[test]
    fn geometria_do_payload_reconhece_as_escalas_da_previa() {
        assert_eq!(geometria_do_payload(1_920 * 1_080 * 4), Some((1_920, 1_080)));
        assert_eq!(geometria_do_payload(960 * 540 * 4), Some((960, 540)));
        assert_eq!(geometria_do_payload(1_440 * 810 * 4), Some((1_440, 810)));
        assert_eq!(geometria_do_payload(123), None);
    }
}
