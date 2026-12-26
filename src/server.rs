//! HTTP の経路と、読み込みと記録の順序。

use crate::assets;
use crate::causes::{Group, waiting};
use crate::command::Program;
use crate::history::{Diff, History};
use crate::status::{Failure, Mark, Raw, Status, StructureError, Unreadable};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::{BTreeMap, HashMap};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::SystemTime;
use tiny_http::{Header, Method, Request, Response, Server};

/// ある時点に読み込んだ、対象プロジェクトの内容。読めなければ、status は空になる。
struct Snapshot {
    loaded_at: String,
    status: Status,
    errors: Vec<StructureError>,
    failure: Option<Failure>,
}

impl Snapshot {
    fn read(markharness: &Program, project: &Path) -> Self {
        let (status, errors, failure) = match Status::read(markharness, project) {
            Ok(status) => (status, Vec::new(), None),
            Err(Unreadable::Structure(errors)) => (Status::default(), errors, None),
            Err(Unreadable::Failed(failure)) => (Status::default(), Vec::new(), Some(failure)),
        };
        let loaded_at = humantime::format_rfc3339_millis(SystemTime::now()).to_string();
        Self {
            loaded_at,
            status,
            errors,
            failure,
        }
    }
}

/// 画面に渡す snapshot の形。
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct View<'a> {
    project: String,
    loaded_at: &'a str,
    #[serde(flatten)]
    elements: &'a Raw,
    marks: BTreeMap<&'a str, Vec<Mark<'a>>>,
    view_keys: BTreeMap<&'a str, String>,
    waiting: Vec<Group<'a>>,
    errors: &'a [StructureError],
    failure: &'a Option<Failure>,
    /// 流している記録の件数。
    #[serde(skip_serializing_if = "Option::is_none")]
    recording: Option<usize>,
}

/// 記録を頼まれた要素。key は、利用者が見た内容の、印の鍵。
#[derive(Clone, Deserialize)]
struct Item {
    uid: String,
    key: String,
}

impl Item {
    fn is_well_formed(&self) -> bool {
        self.uid.len() == 26
            && self
                .uid
                .bytes()
                .all(|b| b.is_ascii_digit() || b.is_ascii_uppercase())
            && self.key.len() == 64
            && self
                .key
                .bytes()
                .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
    }
}

#[derive(Clone, Serialize)]
struct Recorded {
    uid: String,
    outcome: Outcome,
    #[serde(skip_serializing_if = "Option::is_none")]
    message: Option<String>,
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
enum Outcome {
    Recorded,
    /// 利用者が見たあとで、内容が変わった。
    Changed,
    /// 確認待ちでなくなっていた。
    Gone,
    Failed,
}

/// 記録を待っている要求。
struct Waiting {
    items: Vec<Item>,
    reply: mpsc::Sender<Reviewed>,
}

struct Reviewed {
    results: Vec<Recorded>,
    snapshot: Arc<Snapshot>,
}

pub struct App {
    project: PathBuf,
    markharness: Program,
    port: u16,
    history: Mutex<History>,
    current: Mutex<Option<Arc<Snapshot>>>,
    /// 読み込みと記録は、この鍵を持って、1つずつ行う。
    turn: Mutex<()>,
    waiting: Mutex<Vec<Waiting>>,
    recording: AtomicUsize,
}

impl App {
    pub fn new(project: PathBuf, markharness: Program, history: History, port: u16) -> Self {
        Self {
            project,
            markharness,
            port,
            history: Mutex::new(history),
            current: Mutex::new(None),
            turn: Mutex::new(()),
            waiting: Mutex::new(Vec::new()),
            recording: AtomicUsize::new(0),
        }
    }

    /// 最初の読み込みを始める。最初の要求は、この結果を待つ。
    pub fn load(&self) {
        self.snapshot();
    }

    fn cached(&self) -> Option<Arc<Snapshot>> {
        self.current.lock().unwrap().clone()
    }

    fn snapshot(&self) -> Arc<Snapshot> {
        self.cached().unwrap_or_else(|| {
            let _turn = self.turn.lock().unwrap();
            self.cached().unwrap_or_else(|| self.rebuild())
        })
    }

    fn reload(&self) -> Arc<Snapshot> {
        let _turn = self.turn.lock().unwrap();
        self.rebuild()
    }

    /// turn の鍵を持って呼ぶ。
    fn rebuild(&self) -> Arc<Snapshot> {
        let snapshot = Arc::new(Snapshot::read(&self.markharness, &self.project));
        *self.current.lock().unwrap() = Some(Arc::clone(&snapshot));
        snapshot
    }

    fn view<'a>(&self, s: &'a Snapshot, recording: Option<usize>) -> View<'a> {
        View {
            project: self.project.display().to_string(),
            loaded_at: &s.loaded_at,
            elements: &s.status.raw,
            marks: s.status.marks(),
            view_keys: s
                .status
                .elements
                .iter()
                .map(|e| (&*e.uid, e.view_key()))
                .collect(),
            waiting: waiting(&s.status),
            errors: &s.errors,
            failure: &s.failure,
            recording,
        }
    }

    /// 記録を頼み、終わるまで待つ。順番を待つ間に届いた要求は、次の1回にまとめる。
    fn review(&self, items: Vec<Item>) -> Option<Reviewed> {
        let (reply, result) = mpsc::channel();
        self.recording.fetch_add(items.len(), Ordering::SeqCst);
        self.waiting.lock().unwrap().push(Waiting { items, reply });
        {
            let _turn = self.turn.lock().unwrap();
            let batch = std::mem::take(&mut *self.waiting.lock().unwrap());
            if !batch.is_empty() {
                self.record_batch(batch);
            }
        }
        result.recv().ok()
    }

    fn record_batch(&self, batch: Vec<Waiting>) {
        let mut items: Vec<Item> = Vec::new();
        for i in batch.iter().flat_map(|w| &w.items) {
            match items.iter_mut().find(|x| x.uid == i.uid) {
                Some(same) => same.key.clone_from(&i.key),
                None => items.push(i.clone()),
            }
        }
        let results = self.record(&items);
        let snapshot = self.rebuild();
        self.recording
            .fetch_sub(batch.iter().map(|w| w.items.len()).sum(), Ordering::SeqCst);
        for w in batch {
            let mine = results
                .iter()
                .filter(|r| w.items.iter().any(|i| i.uid == r.uid))
                .cloned()
                .collect();
            // 要求した側が接続を切っていれば、受け取る人はいない。
            let _ = w.reply.send(Reviewed {
                results: mine,
                snapshot: Arc::clone(&snapshot),
            });
        }
    }

    fn record(&self, items: &[Item]) -> Vec<Recorded> {
        let status = match Status::read(&self.markharness, &self.project) {
            Ok(s) => s,
            Err(why) => {
                let message = match why {
                    Unreadable::Structure(_) => {
                        "構造エラーがあるため、記録しませんでした。".to_owned()
                    }
                    Unreadable::Failed(f) => f.message,
                };
                let failed = |i: &Item| Recorded {
                    uid: i.uid.clone(),
                    outcome: Outcome::Failed,
                    message: Some(message.clone()),
                };
                return items.iter().map(failed).collect();
            }
        };
        // 照合は要素ごと。印を付けたあとで内容が変わった要素だけを外し、残りは記録する。
        let refused: HashMap<&str, Outcome> = items
            .iter()
            .filter_map(|i| match status.element(&i.uid) {
                Some(e) if e.is_waiting() => {
                    (e.view_key() != i.key).then_some((&*i.uid, Outcome::Changed))
                }
                _ => Some((&*i.uid, Outcome::Gone)),
            })
            .collect();
        let ready: Vec<&str> = items
            .iter()
            .map(|i| &*i.uid)
            .filter(|u| !refused.contains_key(u))
            .collect();
        let all_recorded = !ready.is_empty() && self.run_review(&ready).is_ok();
        let result = |uid: &str| {
            let (outcome, message) = match refused.get(uid) {
                Some(outcome) => (*outcome, None),
                None if all_recorded => (Outcome::Recorded, None),
                // 1回で呼ぶと1件の失敗で何も記録されないので、1件ずつ呼び直して、失敗した要素だけを残す。
                None => match self.run_review(&[uid]) {
                    Ok(()) => (Outcome::Recorded, None),
                    Err(why) => (Outcome::Failed, Some(why)),
                },
            };
            Recorded {
                uid: uid.to_owned(),
                outcome,
                message,
            }
        };
        items.iter().map(|i| result(&i.uid)).collect()
    }

    fn run_review(&self, uids: &[&str]) -> Result<(), String> {
        let out = self
            .markharness
            .run(["review"].iter().chain(uids), &self.project);
        if out.code == Some(0) {
            return Ok(());
        }
        let why = if out.stderr.is_empty() {
            out.stdout
        } else {
            out.stderr
        };
        Err(why.trim().to_owned())
    }
}

pub fn serve(app: Arc<App>, listener: TcpListener) -> Result<(), String> {
    let server = Server::from_listener(listener, None).map_err(|e| e.to_string())?;
    loop {
        let request = server
            .recv()
            .map_err(|e| format!("待ち受けを続けられません: {e}"))?;
        let app = Arc::clone(&app);
        std::thread::spawn(move || {
            let mut request = request;
            let reply = answer(&app, &mut request);
            // 相手が接続を切っていれば、返す先はない。
            let _ = request.respond(reply);
        });
    }
}

type Reply = Response<std::io::Cursor<Vec<u8>>>;

fn reply(code: u16, content_type: &str, body: impl Into<Vec<u8>>) -> Reply {
    let header = |name: &str, value: &str| {
        Header::from_bytes(name, value).expect("ヘッダーは ASCII だけで書く")
    };
    Response::from_data(body)
        .with_status_code(code)
        .with_header(header("Content-Type", content_type))
        .with_header(header("Cache-Control", "no-store"))
}

fn reply_json(code: u16, body: &impl Serialize) -> Reply {
    match serde_json::to_vec(body) {
        Ok(bytes) => reply(code, "application/json; charset=utf-8", bytes),
        Err(e) => reply_error(500, &e.to_string()),
    }
}

fn reply_error(code: u16, why: &str) -> Reply {
    reply(
        code,
        "application/json; charset=utf-8",
        json!({ "error": why }).to_string(),
    )
}

fn answer(app: &App, request: &mut Request) -> Reply {
    // ほかの Web ページが、名前解決を書き換えて要求を送ることがある(DNS リバインディング)。Host で見分ける。
    let host = header(request, "Host").unwrap_or_default();
    if ![
        format!("127.0.0.1:{}", app.port),
        format!("localhost:{}", app.port),
    ]
    .contains(&host)
    {
        return reply_error(403, "bad host");
    }
    let path = request
        .url()
        .split('?')
        .next()
        .unwrap_or_default()
        .to_owned();
    if *request.method() == Method::Post {
        // ほかの Web ページは、独自ヘッダーを付けた要求を、許可なしには送れない。
        if header(request, "X-Markharness-Gui").as_deref() != Some("1") {
            return reply_error(403, "missing X-Markharness-Gui header");
        }
        return match &*path {
            "/api/reload" => reply_json(200, &app.view(&app.reload(), None)),
            "/api/review" => review(app, request),
            _ => reply_error(404, "not found"),
        };
    }
    if path == "/api/snapshot" {
        let snapshot = app.snapshot();
        return reply_json(
            200,
            &app.view(&snapshot, Some(app.recording.load(Ordering::SeqCst))),
        );
    }
    if let Some(uid) = path.strip_prefix("/api/diff/") {
        return diff(app, uid);
    }
    match assets::find(&path) {
        Some(asset) => reply(200, asset.content_type, asset.body),
        None => reply(404, "text/plain; charset=utf-8", "not found"),
    }
}

fn header(request: &Request, name: &'static str) -> Option<String> {
    request
        .headers()
        .iter()
        .find(|h| h.field.equiv(name))
        .map(|h| h.value.as_str().to_owned())
}

fn review(app: &App, request: &mut Request) -> Reply {
    #[derive(Deserialize)]
    struct Body {
        items: Vec<Item>,
    }
    let Ok(Body { items }) = serde_json::from_reader(request.as_reader()) else {
        return reply_error(400, "bad json");
    };
    if !(1..=1000).contains(&items.len()) || !items.iter().all(Item::is_well_formed) {
        return reply_error(400, "bad items");
    }
    match app.review(items) {
        Some(Reviewed { results, snapshot }) => reply_json(
            200,
            &json!({ "results": results, "snapshot": app.view(&snapshot, None) }),
        ),
        None => reply_error(500, "記録の途中で失敗しました"),
    }
}

fn diff(app: &App, uid: &str) -> Reply {
    #[derive(Serialize)]
    struct Body<'a> {
        key: String,
        #[serde(flatten)]
        diff: &'a Diff,
    }
    let snapshot = app.snapshot();
    let Some(el) = snapshot.status.element(uid) else {
        return reply_error(404, "not found");
    };
    match app.history.lock().unwrap().diff_of(&snapshot.status, el) {
        Ok(diff) => reply_json(
            200,
            &Body {
                key: el.view_key(),
                diff: &diff,
            },
        ),
        Err(why) => reply_error(500, &why),
    }
}
