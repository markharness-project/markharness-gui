//! ブラウザの起動。

use std::ffi::OsString;
use std::process::{Command, Stdio};

/// url をブラウザで開く。開けなければ、理由を標準エラーに出す。ブラウザの終了を待つので、別のスレッドで呼ぶ。
pub fn open(url: &str) {
    let mut command = match std::env::var_os("BROWSER") {
        Some(program) => crate::command::hidden(&program),
        None => default_browser(),
    };
    let program: OsString = command.get_program().to_owned();
    let why = match command
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .status()
    {
        Ok(status) if status.success() => return,
        Ok(status) => status.to_string(),
        Err(e) => e.to_string(),
    };
    eprintln!(
        "markharness-gui: cannot open the browser ({}: {why}). Open {url} yourself",
        program.display()
    );
}

fn default_browser() -> Command {
    if cfg!(windows) {
        let mut c = crate::command::hidden("rundll32".as_ref());
        c.arg("url.dll,FileProtocolHandler");
        c
    } else if cfg!(target_os = "macos") {
        crate::command::hidden("open".as_ref())
    } else {
        crate::command::hidden("xdg-open".as_ref())
    }
}
