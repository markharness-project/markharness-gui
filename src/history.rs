//! 確認待ちの要素ごとに、確認したときの内容と今の内容の差分を作る。
//!
//! 直近のコミットとは比べない。確認のあとで2回以上変わった要素で、見ていない変更まで記録させてしまうためである。
//!
//! 1. reviewed の fingerprint を yml に書き込んだコミット R を、git log -S で探す(YAML は読まない)。
//!    改名しても変わらない UID を手がかりに、改名前のパスも探す。改名しただけのコミットは R にしない。
//! 2. R と、そのあと比べる値のファイルを変えたコミットの親を、古い順に候補にする。
//! 3. 候補を一時ディレクトリの複製に取り出して status --json を呼び、項目ごとに、current の fingerprint が
//!    今の reviewed と同じ版を、その項目の基準にする。一致の判定は markharness がしたもので、GUI は計算しない。

use crate::causes::{Key, keys_of};
use crate::command::{Program, Stoppable};
use crate::problem::Problem;
use crate::status::{self, Binding, Content, Element, Status, Unreadable};
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeSet, HashMap};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

const MAX_CANDIDATES: usize = 6;

#[derive(Serialize)]
pub struct Diff {
    uid: String,
    base: Base,
    /// 読めなかった版。base が unreadable のときだけ入る。
    unreadable: Vec<UnreadableVersion>,
    fields: Vec<Field>,
}

/// 確認したときの内容が見つかったか。見つからなければ、その理由。
#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Base {
    New,
    Found,
    Uncommitted,
    NotInHistory,
    Unreadable,
}

#[derive(Serialize)]
struct Field {
    key: Key,
    at: Option<String>,
    /// 比べた結果。基準の版が分からなければ None で、代わりに text に今の内容を入れる。
    hunks: Option<Vec<Hunk>>,
    text: Option<String>,
}

#[derive(Serialize)]
struct Hunk {
    header: String,
    lines: Vec<Line>,
}

#[derive(Serialize)]
struct Line {
    t: char,
    a: Option<u32>,
    b: Option<u32>,
    text: String,
}

#[derive(Clone, Serialize)]
struct UnreadableVersion {
    at: String,
    #[serde(flatten)]
    why: Problem,
}

type Version = Arc<Result<Status, Problem>>;

/// 項目の基準にする版。
struct Origin {
    rev: String,
    status: Version,
}

#[derive(Default)]
struct Bases {
    origins: HashMap<Key, Origin>,
    unreadable: Vec<UnreadableVersion>,
}

pub struct History {
    project: PathBuf,
    markharness: Program,
    git: Program,
    temp: PathBuf,
    children: Stoppable,
    /// 版ごとの status --json。版の中身は変わらないので、一度呼べば GUI が止まるまで使い回す。
    versions: HashMap<String, Version>,
    /// 要素の UID と印の鍵ごとの差分。内容が変われば鍵も変わる。
    diffs: HashMap<(String, String), Arc<Diff>>,
}

impl History {
    pub fn create(project: PathBuf, markharness: Program) -> std::io::Result<Self> {
        let temp = tempfile::Builder::new()
            .prefix("mhgui-history-")
            .tempdir()?
            .keep();
        Ok(Self {
            project,
            markharness,
            git: Program::git(),
            temp,
            children: Stoppable::default(),
            versions: HashMap::new(),
            diffs: HashMap::new(),
        })
    }

    /// 動いている子プロセスを止め、一時ディレクトリを消す処理。GUI が終わるときに、別のスレッドから呼ぶ。
    pub fn cleanup(&self) -> impl Fn() + Send + Clone + 'static {
        let (temp, children) = (self.temp.clone(), self.children.clone());
        move || {
            children.close();
            // 止めた子プロセスが起動したプロセスは、少しの間、ファイルを使い続けることがある。
            for _ in 0..50 {
                match std::fs::remove_dir_all(&temp) {
                    Err(e) if e.kind() != std::io::ErrorKind::NotFound => {}
                    _ => return,
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            eprintln!(
                "markharness-gui: could not remove the temporary directory: {}",
                temp.display()
            );
        }
    }

    pub fn diff_of(&mut self, now: &Status, el: &Element) -> Result<Arc<Diff>, String> {
        let k = (el.uid.clone(), el.view_key());
        if let Some(d) = self.diffs.get(&k) {
            return Ok(Arc::clone(d));
        }
        let diff = Arc::new(self.compute(now, el)?);
        self.diffs.insert(k, Arc::clone(&diff));
        Ok(diff)
    }

    fn compute(&mut self, now: &Status, el: &Element) -> Result<Diff, String> {
        let keys = keys_of(el);
        let (base, bases) = match &el.reviewed {
            None => (Base::New, Bases::default()),
            Some(reviewed) => self.find_bases(now, el, reviewed, &keys)?,
        };
        let mut fields = Vec::new();
        for key in keys {
            let after = self.value_of(now, el, &key, None);
            let origin = bases.origins.get(&key);
            let before = match origin {
                _ if base == Base::New => Some(String::new()),
                Some(o) => o.status.as_ref().as_ref().ok().and_then(|then| {
                    Some(self.value_of(then, then.element(&el.uid)?, &key, Some(&o.rev)))
                }),
                None => None,
            };
            if before.as_ref() == Some(&after) {
                continue;
            }
            let at = origin.map(|o| short(&o.rev));
            fields.push(match before {
                Some(before) => Field {
                    key,
                    at,
                    hunks: Some(self.hunks_of(&before, &after)?),
                    text: None,
                },
                None => Field {
                    key,
                    at,
                    hunks: None,
                    text: Some(after),
                },
            });
        }
        Ok(Diff {
            uid: el.uid.clone(),
            base,
            unreadable: bases.unreadable,
            fields,
        })
    }

    /// 項目ごとの基準の版を探す。
    fn find_bases(
        &mut self,
        now: &Status,
        el: &Element,
        reviewed: &Value,
        keys: &[Key],
    ) -> Result<(Base, Bases), String> {
        let mut fingerprints = BTreeSet::new();
        collect_fingerprints(reviewed, &mut fingerprints);
        let paths = self.paths_ever(&[&el.uid], &[&el.path]);
        let committed = self.text_at("HEAD", &el.uid, &paths);
        if !fingerprints.iter().all(|f| committed.contains(f)) {
            return Ok((Base::Uncommitted, Bases::default()));
        }
        let mut found = BTreeSet::new();
        let mut texts = HashMap::new();
        for f in fingerprints {
            match self.recorded_in(&f, &el.uid, &paths, &mut texts) {
                None => return Ok((Base::NotInHistory, Bases::default())),
                Some(c) => found.insert(c),
            };
        }
        let mut bases = Bases::default();
        for rev in self.candidates(now, el, &found)? {
            if keys.iter().all(|k| bases.origins.contains_key(k)) {
                break;
            }
            let version = self.status_at(&rev);
            let then = match &*version {
                Ok(then) => then,
                Err(why) => {
                    bases.unreadable.push(UnreadableVersion {
                        at: short(&rev),
                        why: why.clone(),
                    });
                    continue;
                }
            };
            let Some(was) = then.element(&el.uid) else {
                continue;
            };
            for k in keys {
                if !bases.origins.contains_key(k) && same_as_reviewed(&was.current, reviewed, k) {
                    bases.origins.insert(
                        k.clone(),
                        Origin {
                            rev: rev.clone(),
                            status: Arc::clone(&version),
                        },
                    );
                }
            }
        }
        // 一致する版が無く、読めなかった候補があれば、確認したときの内容はその版にあったかもしれない。
        let base = if keys.iter().all(|k| bases.origins.contains_key(k)) {
            bases.unreadable.clear();
            Base::Found
        } else if bases.unreadable.is_empty() {
            Base::NotInHistory
        } else {
            Base::Unreadable
        };
        Ok((base, bases))
    }

    /// 要素や要求のファイルが、これまでに置かれたパス。今のパスを含む。
    /// git の改名の検出は、内容が大きく変わると改名と見なさないので使わない。
    fn paths_ever(&self, uids: &[&str], now: &[&str]) -> BTreeSet<String> {
        let declared = self.git([
            "log",
            "--no-renames",
            "--format=",
            "--name-only",
            "-z",
            "--pickaxe-regex",
            &format!("-S^uid:.*({})", uids.join("|")),
            "--",
            ".markharness/features",
            ".markharness/requirements",
        ]);
        let declared = declared.unwrap_or_default();
        let past = declared.split('\0').filter(|p| !p.is_empty());
        now.iter().copied().chain(past).map(str::to_owned).collect()
    }

    /// その版での要素の yml。パスは改名で変わり、同じパスに別の要素が入ることもあるので、UID で確かめる。
    fn text_at(&self, rev: &str, uid: &str, paths: &BTreeSet<String>) -> String {
        paths
            .iter()
            .filter_map(|p| self.git(["show", &format!("{rev}:{p}")]))
            .find(|text| {
                text.lines()
                    .any(|l| l.starts_with("uid:") && l.contains(uid))
            })
            .unwrap_or_default()
    }

    /// 要素の yml に fingerprint を書き込んだ、最後のコミット。
    /// 1回の確認が複数の fingerprint を同じコミットに書くので、版ごとの yml を texts で使い回す。
    fn recorded_in(
        &self,
        fingerprint: &str,
        uid: &str,
        paths: &BTreeSet<String>,
        texts: &mut HashMap<String, String>,
    ) -> Option<String> {
        let search = format!("-S{fingerprint}");
        let args = ["log", "--no-renames", "--format=%H", &search, "--"];
        let commits = self.git(args.into_iter().chain(paths.iter().map(|p| &**p)))?;
        let mut count = |rev: String| {
            let text = texts
                .entry(rev)
                .or_insert_with_key(|rev| self.text_at(rev, uid, paths));
            text.matches(fingerprint).count()
        };
        commits
            .lines()
            .find(|c| count((*c).to_owned()) != count(format!("{c}^")))
            .map(str::to_owned)
    }

    /// 基準の候補の版を、古い順に並べる。found は、reviewed の fingerprint を書き込んだコミット。
    fn candidates(
        &self,
        now: &Status,
        el: &Element,
        found: &BTreeSet<String>,
    ) -> Result<Vec<String>, String> {
        let sorted = self.git(
            ["rev-list", "--no-walk=sorted"]
                .into_iter()
                .chain(found.iter().map(|c| &**c)),
        );
        let review = sorted
            .as_deref()
            .and_then(|s| s.lines().next())
            .ok_or("git rev-list could not find the commit that recorded the review")?
            .to_owned();
        let range = format!("{review}..HEAD");
        let mut args = vec![
            "rev-list",
            "--topo-order",
            "--reverse",
            "--ancestry-path",
            "--full-history",
            &range,
            "--",
        ];
        let (uids, paths) = relevant_files(now, el);
        let paths = self.paths_ever(&uids, &paths);
        args.extend(paths.iter().map(|p| &**p));
        let touched = self.git(args).unwrap_or_default();
        let mut candidates = vec![review.clone()];
        for commit in touched.lines() {
            if candidates.len() >= MAX_CANDIDATES {
                break;
            }
            let parents = self
                .git(["rev-list", "--parents", "-1", commit])
                .unwrap_or_default();
            let next = parents.split_whitespace().skip(1).find(|p| {
                !candidates.iter().any(|c| c == p)
                    && self
                        .git(["merge-base", "--is-ancestor", &review, p])
                        .is_some()
            });
            candidates.extend(next.map(str::to_owned));
        }
        Ok(candidates)
    }

    /// 版の status --json。古い版の .markharness/ を今の markharness が拒むと、構造エラーになる。
    fn status_at(&mut self, rev: &str) -> Version {
        if let Some(v) = self.versions.get(rev) {
            return Arc::clone(v);
        }
        let v = Arc::new(self.read_version(rev));
        self.versions.insert(rev.to_owned(), Arc::clone(&v));
        v
    }

    fn read_version(&self, rev: &str) -> Result<Status, Problem> {
        let clone = self.temp.join("clone");
        if !clone.exists() {
            let args = ["clone", "-q", "--shared", "--no-checkout"].map(std::ffi::OsStr::new);
            let args = args
                .into_iter()
                .chain([self.project.as_os_str(), clone.as_os_str()]);
            let done = self.children.run(&self.git, args, &self.temp).ok();
            done.ok_or(Problem::GitFailed {
                command: "git clone",
            })?;
        }
        let done = self
            .children
            .run(&self.git, ["checkout", "-q", "--force", rev], &clone)
            .ok();
        done.ok_or(Problem::GitFailed {
            command: "git checkout",
        })?;
        Status::parse(self.children.run(&self.markharness, status::ARGS, &clone)).map_err(|e| {
            match e {
                Unreadable::Failed(problem) => problem,
                Unreadable::Structure(errors) => Problem::structure(&errors),
            }
        })
    }

    /// 項目の値を、差分に出す文にする。要素の内容は status --json から取り、検証先の中身だけをファイルから読む。
    /// rev が None なら、作業ツリーの版。
    fn value_of(&self, status: &Status, el: &Element, key: &Key, rev: Option<&str>) -> String {
        let id = |uid: &str| status.id(uid).unwrap_or(uid).to_owned();
        match (key, &el.content) {
            (Key::Statement(uid), _) => status
                .requirement(uid)
                .map(|r| r.statement.clone())
                .unwrap_or_default(),
            (Key::File(path), _) => match rev {
                Some(rev) => self
                    .git(["show", &format!("{rev}:{path}")])
                    .unwrap_or_default(),
                None => std::fs::read(self.project.join(path))
                    .map(|b| String::from_utf8_lossy(&b).into_owned())
                    .unwrap_or_default(),
            },
            (Key::AuthoredBy, _) => lines([&el.authored_by]),
            (Key::Description, Content::Feature { description, .. }) => description.clone(),
            (Key::Satisfies, Content::Feature { satisfies, .. }) => {
                lines(satisfies.iter().map(|u| id(u)))
            }
            (Key::FeatureDescription, Content::Scenario { feature, .. }) => {
                match status.element(feature).map(|f| &f.content) {
                    Some(Content::Feature { description, .. }) => description.clone(),
                    _ => String::new(),
                }
            }
            (Key::Steps, Content::Scenario { expanded_steps, .. }) => {
                lines(expanded_steps.iter().map(|s| &s.text))
            }
            (Key::Results, Content::Scenario { results, .. }) => lines(results),
            (Key::Feature, Content::Scenario { feature, .. }) => lines([id(feature)]),
            (Key::Mode, Content::Scenario { binding, .. }) => {
                lines([binding.as_ref().map_or("undeclared", |b| &b.mode)])
            }
            (Key::Targets, Content::Scenario { binding, .. }) => {
                let targets = binding.iter().flat_map(|b| &b.targets).flatten();
                lines(targets.map(|t| format!("{}#{}", t.path, t.keyword)))
            }
            // 機能だけの項目を Scenario に、またはその逆に求めることはない。原因の表(causes.rs)が、要素の種類で分ける。
            (Key::Description | Key::Satisfies, Content::Scenario { .. })
            | (
                Key::FeatureDescription
                | Key::Steps
                | Key::Results
                | Key::Feature
                | Key::Mode
                | Key::Targets,
                Content::Feature { .. },
            ) => String::new(),
        }
    }

    fn hunks_of(&self, before: &str, after: &str) -> Result<Vec<Hunk>, String> {
        let (a, b) = (self.temp.join("before"), self.temp.join("after"));
        std::fs::write(&a, before)
            .and_then(|()| std::fs::write(&b, after))
            .map_err(|e| format!("cannot write a temporary file: {e}"))?;
        let args = [
            "diff",
            "--no-index",
            "--no-color",
            "--no-ext-diff",
            "-U3",
            "before",
            "after",
        ];
        let out = self.children.run(&self.git, args, &self.temp);
        // 終了コード 1 は、違いがあることを示す。
        match out.code {
            Some(0 | 1) => Ok(parse_hunks(&out.stdout)),
            _ => Err(format!("git diff failed: {}", out.stderr.trim())),
        }
    }

    /// 対象プロジェクトで git を呼ぶ。読み取りだけに使う。失敗したら None。
    fn git<'a>(&self, args: impl IntoIterator<Item = &'a str>) -> Option<String> {
        self.children.run(&self.git, args, &self.project).ok()
    }
}

fn short(rev: &str) -> String {
    rev.chars().take(7).collect()
}

fn lines<S: AsRef<str>>(xs: impl IntoIterator<Item = S>) -> String {
    xs.into_iter()
        .map(|x| format!("{}\n", x.as_ref()))
        .collect()
}

fn collect_fingerprints(v: &Value, out: &mut BTreeSet<String>) {
    match v {
        Value::String(s)
            if s.len() == 64 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) =>
        {
            out.insert(s.clone());
        }
        Value::Array(xs) => xs.iter().for_each(|x| collect_fingerprints(x, out)),
        Value::Object(m) => m.values().for_each(|x| collect_fingerprints(x, out)),
        _ => {}
    }
}

/// 項目が、その版で、確認したときと同じか。current と reviewed は、同じ名前の項目に、同じ計算の fingerprint を持つ。
fn same_as_reviewed(current: &Value, reviewed: &Value, key: &Key) -> bool {
    let same = |pointer: &str| current.pointer(pointer) == reviewed.pointer(pointer);
    match key {
        Key::Statement(uid) => same(&format!("/requirements/{uid}")),
        Key::File(path) => {
            let fingerprint = |v: &Value| {
                let targets = v.pointer("/binding/targets")?.as_array()?;
                targets
                    .iter()
                    .find(|t| t["path"] == **path)?
                    .get("fingerprint")?
                    .as_str()
                    .map(str::to_owned)
            };
            let was = fingerprint(reviewed);
            was.is_some() && fingerprint(current) == was
        }
        Key::Description => same("/description"),
        Key::FeatureDescription => same("/feature_description"),
        Key::Satisfies => {
            let uids = |v: &Value| -> BTreeSet<String> {
                v["requirements"]
                    .as_object()
                    .map(|m| m.keys().cloned().collect())
                    .unwrap_or_default()
            };
            uids(current) == uids(reviewed)
        }
        Key::AuthoredBy => same("/authored_by"),
        Key::Steps | Key::Results => same("/case_revision"),
        Key::Feature => same("/feature_uid"),
        Key::Mode => mode(current) == mode(reviewed),
        Key::Targets => targets(current) == targets(reviewed),
    }
}

fn mode(v: &Value) -> Option<&str> {
    v.pointer("/binding/mode")?.as_str()
}

fn targets(v: &Value) -> Vec<(&Value, &Value)> {
    let targets = v.pointer("/binding/targets").and_then(Value::as_array);
    targets
        .into_iter()
        .flatten()
        .map(|t| (&t["path"], &t["keyword"]))
        .collect()
}

/// 要素の比べる値を持つファイル。改名をたどる要素と要求の UID と、今のパス。
fn relevant_files<'a>(now: &'a Status, el: &'a Element) -> (Vec<&'a str>, Vec<&'a str>) {
    let (feature, binding): (Option<&Element>, Option<&Binding>) = match &el.content {
        Content::Feature { .. } => (Some(el), None),
        Content::Scenario {
            feature, binding, ..
        } => (now.element(feature), binding.as_ref()),
    };
    let mut uids = vec![&*el.uid];
    let mut paths = vec![&*el.path];
    uids.extend(feature.map(|f| &*f.uid));
    paths.extend(feature.map(|f| &*f.path));
    if let Some(b) = binding {
        paths.push(&b.path);
        paths.extend(b.targets.iter().flatten().map(|t| &*t.path));
    }
    if let Some(Content::Feature { satisfies, .. }) = feature.map(|f| &f.content) {
        let requirements: Vec<_> = now
            .requirements
            .iter()
            .filter(|r| satisfies.contains(&r.uid))
            .collect();
        uids.extend(requirements.iter().map(|r| &*r.uid));
        paths.extend(requirements.iter().map(|r| &*r.path));
        if requirements.iter().any(|r| r.source.is_some()) {
            paths.push(":(glob)**/*.sdoc");
        }
    }
    (uids, paths)
}

fn parse_hunks(diff: &str) -> Vec<Hunk> {
    let mut hunks: Vec<Hunk> = Vec::new();
    let (mut a, mut b) = (0, 0);
    for line in diff.split('\n') {
        if let Some((from_a, from_b)) = hunk_start(line) {
            (a, b) = (from_a, from_b);
            hunks.push(Hunk {
                header: line.to_owned(),
                lines: Vec::new(),
            });
            continue;
        }
        let Some(hunk) = hunks.last_mut() else {
            continue;
        };
        let Some(t @ (' ' | '-' | '+')) = line.chars().next() else {
            continue;
        };
        let numbers = (t != '+', t != '-');
        hunk.lines.push(Line {
            t,
            a: numbers.0.then_some(a),
            b: numbers.1.then_some(b),
            text: line[1..].to_owned(),
        });
        a += u32::from(numbers.0);
        b += u32::from(numbers.1);
    }
    hunks
}

/// `@@ -1,3 +1,4 @@` から、変更前と変更後の最初の行番号を取る。
fn hunk_start(line: &str) -> Option<(u32, u32)> {
    let (ranges, _) = line.strip_prefix("@@ -")?.split_once(" @@")?;
    let (a, b) = ranges.split_once(" +")?;
    let first = |range: &str| range.split(',').next()?.parse().ok();
    Some((first(a)?, first(b)?))
}
