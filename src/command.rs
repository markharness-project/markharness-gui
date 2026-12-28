//! 子プロセス(markharness と git)の起動。

use std::ffi::{OsStr, OsString};
use std::io::{self, Read};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};

pub struct Output {
    /// 起動できなかったときと、シグナルで終わったときは None。起動できなかった理由は stderr に入れる。
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
}

impl Output {
    fn not_started(why: &str) -> Self {
        Self {
            code: None,
            stdout: String::new(),
            stderr: why.to_owned(),
        }
    }

    pub fn ok(self) -> Option<String> {
        (self.code == Some(0)).then_some(self.stdout)
    }
}

#[derive(Clone)]
pub struct Program(OsString);

impl Program {
    /// 区切りを含む名前は、今いるディレクトリからのパスとして読む。子プロセスは、別のディレクトリで動かすためである。
    pub fn new(name: OsString) -> io::Result<Self> {
        if Path::new(&name).components().count() > 1 {
            return Ok(Self(std::path::absolute(&name)?.into_os_string()));
        }
        Ok(Self(name))
    }

    pub fn git() -> Self {
        Self("git".into())
    }

    pub fn display(&self) -> impl std::fmt::Display {
        Path::new(&self.0).display()
    }

    pub fn run<S: AsRef<OsStr>>(&self, args: impl IntoIterator<Item = S>, cwd: &Path) -> Output {
        match self.spawn(args, cwd) {
            Ok(child) => finish(&Mutex::new(child)),
            Err(e) => Output::not_started(&e.to_string()),
        }
    }

    fn spawn<S: AsRef<OsStr>>(
        &self,
        args: impl IntoIterator<Item = S>,
        cwd: &Path,
    ) -> io::Result<Child> {
        hidden(&self.0)
            .args(args)
            .current_dir(cwd)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
    }
}

/// コンソールの窓を出さずに起動するコマンド。
pub fn hidden(program: &OsStr) -> Command {
    let mut c = Command::new(program);
    // Windows の Rust は、PATH を明示しないと、PATH より先に、この実行ファイルのディレクトリを探す。
    if let Some(path) = std::env::var_os("PATH") {
        c.env("PATH", path);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        c.creation_flags(CREATE_NO_WINDOW);
    }
    c
}

fn finish(child: &Mutex<Child>) -> Output {
    let (stdout, stderr) = {
        let mut c = child.lock().unwrap();
        (c.stdout.take(), c.stderr.take())
    };
    // 片方のパイプが埋まって子プロセスが止まらないように、両方を同時に読む。
    let (stdout, stderr) = std::thread::scope(|s| {
        let err = s.spawn(|| read(stderr));
        (read(stdout), err.join().unwrap())
    });
    let code = child.lock().unwrap().wait().ok().and_then(|s| s.code());
    Output {
        code,
        stdout,
        stderr,
    }
}

fn read(pipe: Option<impl Read>) -> String {
    let mut bytes = Vec::new();
    if let Some(mut p) = pipe {
        let _ = p.read_to_end(&mut bytes);
    }
    String::from_utf8_lossy(&bytes).into_owned()
}

/// 1つずつ動かす子プロセスの列。終了するときに、動いているものを止め、次を始めさせない。
/// 対象プロジェクトに書き込む呼び出しには使わない。
#[derive(Clone, Default)]
pub struct Stoppable(Arc<Mutex<Slot>>);

#[derive(Default)]
enum Slot {
    #[default]
    Idle,
    Running(Arc<Mutex<Child>>),
    Closed,
}

impl Stoppable {
    pub fn run<S: AsRef<OsStr>>(
        &self,
        program: &Program,
        args: impl IntoIterator<Item = S>,
        cwd: &Path,
    ) -> Output {
        let child = {
            let mut slot = self.0.lock().unwrap();
            if matches!(*slot, Slot::Closed) {
                return Output::not_started("markharness-gui is shutting down");
            }
            let child = match program.spawn(args, cwd) {
                Ok(c) => Arc::new(Mutex::new(c)),
                Err(e) => return Output::not_started(&e.to_string()),
            };
            *slot = Slot::Running(Arc::clone(&child));
            child
        };
        let out = finish(&child);
        let mut slot = self.0.lock().unwrap();
        if !matches!(*slot, Slot::Closed) {
            *slot = Slot::Idle;
        }
        out
    }

    pub fn close(&self) {
        let was = std::mem::replace(&mut *self.0.lock().unwrap(), Slot::Closed);
        if let Slot::Running(child) = was {
            let mut child = child.lock().unwrap();
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}
