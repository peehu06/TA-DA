#[cfg(debug_assertions)]
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let data_dir = tada_stage11e2_prototype::default_data_dir();
    let state = tada_stage11e2_prototype::AppState::open_synthetic(&data_dir)?;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:4193").await?;
    eprintln!("Synthetic-only API listening on http://127.0.0.1:4193");
    eprintln!("Synthetic data directory: {}", data_dir.display());
    axum::serve(listener, tada_stage11e2_prototype::router(state)).await?;
    Ok(())
}

#[cfg(not(debug_assertions))]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    Err("The synthetic Stage 11E.2 harness is disabled in release builds.".into())
}
