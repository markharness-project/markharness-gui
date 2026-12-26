mod assets;
mod browser;
mod causes;
mod command;
mod history;
mod http;
mod server;
mod status;

use clap::Parser;
use command::Program;
use history::History;
use server::App;
use std::ffi::OsString;
use std::io::{ErrorKind, Write};
use std::net::{Ipv4Addr, TcpListener};
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// markharness のテスト知識をブラウザで閲覧し、確認を記録する
#[derive(Parser)]
#[command(version)]
struct Args {
    /// 開くプロジェクトのルート。省くと、今いるディレクトリを開く
    #[arg(
        long,
        value_name = "パス",
        default_value = ".",
        hide_default_value = true
    )]
    project: PathBuf,
    /// 待ち受けるポート。0 なら、OS が選ぶ空きポートを使う
    // 28008 は、小文字 "mh" の ASCII コード(0x6D68)を10進数にした値。
    #[arg(long, value_name = "番号", default_value_t = 28008)]
    port: u16,
    /// ブラウザを開かず、URL の表示だけをする
    #[arg(long)]
    no_open: bool,
}

fn main() {
    let args = Args::parse();
    if let Err(why) = run(args) {
        eprintln!("markharness-gui: {why}");
        std::process::exit(2);
    }
}

fn run(args: Args) -> Result<(), String> {
    let project = project_root(&args.project)?;
    let markharness = markharness()?;
    let listener = listen(args.port)?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();

    let history = History::create(project.clone(), markharness.clone())
        .map_err(|e| format!("一時ディレクトリを作れません: {e}"))?;
    let cleanup = history.cleanup();
    let on_stop = cleanup.clone();
    ctrlc::set_handler(move || {
        on_stop();
        std::process::exit(130);
    })
    .map_err(|e| format!("Ctrl+C を受け取れません: {e}"))?;

    let app = Arc::new(App::new(project, markharness, history, port));
    // 最初の読み込みは待たない。StrictDoc を使うプロジェクトでは、十数秒かかるためである。
    let first = Arc::clone(&app);
    std::thread::spawn(move || first.load());

    let url = format!("http://127.0.0.1:{port}/");
    // 標準出力が閉じていても、サーバーは動かし続ける。
    let _ = writeln!(std::io::stdout(), "{url}");
    if !args.no_open {
        std::thread::spawn(move || browser::open(&url));
    }
    let ended = server::serve(app, &listener);
    cleanup();
    ended
}

fn project_root(path: &Path) -> Result<PathBuf, String> {
    // 末尾の区切りを落とす。画面は、このパスを鍵にして Viewed の印を保存する。
    let root: PathBuf = std::path::absolute(path)
        .map_err(|e| format!("{}: {e}", path.display()))?
        .components()
        .collect();
    if root.join(".markharness").is_dir() {
        return Ok(root);
    }
    Err(format!(
        "{} に .markharness/ がありません。プロジェクトのルートで実行するか、--project <パス> で指定してください",
        root.display()
    ))
}

fn markharness() -> Result<Program, String> {
    let name = std::env::var_os("MARKHARNESS_BIN").unwrap_or_else(|| OsString::from("markharness"));
    let program = Program::new(name).map_err(|e| e.to_string())?;
    let out = program.run(["--version"], Path::new("."));
    if out.code == Some(0) {
        return Ok(program);
    }
    let why = match out.code {
        Some(code) => format!("終了コード {code}: {}", out.stderr.trim()),
        None => out.stderr.trim().to_owned(),
    };
    Err(format!(
        "markharness を起動できません（{} --version: {why}）。PATH に置くか、環境変数 MARKHARNESS_BIN で実行ファイルを指定してください",
        program.display()
    ))
}

fn listen(port: u16) -> Result<TcpListener, String> {
    TcpListener::bind((Ipv4Addr::LOCALHOST, port)).map_err(|e| {
        let why = match e.kind() {
            ErrorKind::AddrInUse => "使用中です".to_owned(),
            _ => format!("使えません（{e}）"),
        };
        format!("ポート {port} は{why}。--port <番号> で別のポートを指定してください")
    })
}
