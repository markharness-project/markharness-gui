//! `markharness status --json` の読み取り。出力の形は、markharness の spec/Formatting.md にある。

use crate::command::Program;
use crate::problem::Problem;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::Path;

/// 読める出力の版。markharness は、読む側に、知らない版の出力を拒否するよう求めている。
const FORMAT_VERSION: u64 = 0;

/// 読み取った要素。raw は、画面にそのまま渡す出力。
#[derive(Default)]
pub struct Status {
    pub raw: Raw,
    pub requirements: Vec<Requirement>,
    /// Feature と Scenario。Feature が先に並ぶ。
    pub elements: Vec<Element>,
}

#[derive(Default, Deserialize, Serialize)]
pub struct Raw {
    requirements: Vec<Value>,
    features: Vec<Value>,
    scenarios: Vec<Value>,
}

#[derive(Deserialize)]
pub struct Requirement {
    pub uid: String,
    pub id: String,
    pub path: String,
    pub statement: String,
    /// StrictDoc から取り込んだ要求だけが持つ。
    pub source: Option<Value>,
    states: Vec<State>,
}

/// Feature か Scenario。確認の対象になる要素である。
#[derive(Deserialize)]
pub struct Element {
    pub uid: String,
    pub id: String,
    pub path: String,
    pub authored_by: String,
    /// 確認したときの値。確認したことがなければ null。
    pub reviewed: Option<Value>,
    pub current: Value,
    pub states: Vec<State>,
    #[serde(flatten)]
    pub content: Content,
}

#[derive(Deserialize)]
#[serde(untagged)]
pub enum Content {
    Scenario {
        feature: String,
        expanded_steps: Vec<Step>,
        results: Vec<String>,
        binding: Option<Binding>,
    },
    Feature {
        description: String,
        satisfies: Vec<String>,
    },
}

#[derive(Deserialize)]
pub struct Step {
    pub text: String,
}

#[derive(Deserialize)]
pub struct Binding {
    pub path: String,
    pub mode: String,
    /// 手動の検証では null。
    pub targets: Option<Vec<Target>>,
}

#[derive(Deserialize)]
pub struct Target {
    pub path: String,
    pub keyword: String,
}

/// 判定状態の1つ。state と reason によって、持つ項目が違う。
#[derive(Deserialize, Serialize)]
pub struct State {
    pub state: String,
    pub reason: Option<String>,
    pub requirement: Option<String>,
    scenario: Option<String>,
    pub path: Option<String>,
    keyword: Option<String>,
    reviewed: Option<String>,
    now: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
pub struct StructureError {
    pub path: String,
    pub message: String,
}

pub enum Unreadable {
    /// 対象プロジェクトの構造エラー。1件以上ある。
    Structure(Vec<StructureError>),
    Failed(Problem),
}

impl Status {
    /// 終了コード 0 は要素、1 は構造エラー、それ以外は失敗(標準出力は空で、理由は標準エラー)。
    pub fn read(markharness: &Program, root: &Path) -> Result<Self, Unreadable> {
        Self::parse(markharness.run(ARGS, root))
    }

    pub fn parse(out: crate::command::Output) -> Result<Self, Unreadable> {
        let json = match out.code {
            Some(0 | 1) => serde_json::from_str::<Value>(&out.stdout).ok(),
            _ => None,
        };
        let Some(json) = json else {
            let why = if out.stderr.is_empty() {
                out.stdout
            } else {
                out.stderr
            };
            return Err(Unreadable::Failed(Problem::StatusFailed {
                code: out.code,
                why,
            }));
        };
        let version = json.get("format_version");
        if version.and_then(Value::as_u64) != Some(FORMAT_VERSION) {
            return Err(Unreadable::Failed(Problem::UnknownFormat {
                version: version.map(Value::to_string),
                supported: FORMAT_VERSION,
            }));
        }
        Self::from_json(json)
            .map_err(|e| Unreadable::Failed(Problem::StatusUnreadable { why: e.to_string() }))?
    }

    fn from_json(json: Value) -> serde_json::Result<Result<Self, Unreadable>> {
        #[derive(Deserialize)]
        struct Errors {
            #[serde(default)]
            errors: Vec<StructureError>,
        }
        let Errors { errors } = Errors::deserialize(&json)?;
        if !errors.is_empty() {
            return Ok(Err(Unreadable::Structure(errors)));
        }
        let raw = Raw::deserialize(json)?;
        let requirements = raw
            .requirements
            .iter()
            .map(Requirement::deserialize)
            .collect::<Result<_, _>>()?;
        let elements = raw
            .features
            .iter()
            .chain(&raw.scenarios)
            .map(Element::deserialize)
            .collect::<Result<_, _>>()?;
        Ok(Ok(Self {
            raw,
            requirements,
            elements,
        }))
    }

    pub fn element(&self, uid: &str) -> Option<&Element> {
        self.elements.iter().find(|e| e.uid == uid)
    }

    pub fn requirement(&self, uid: &str) -> Option<&Requirement> {
        self.requirements.iter().find(|r| r.uid == uid)
    }

    /// UID に当たる表示ID。
    pub fn id(&self, uid: &str) -> Option<&str> {
        self.requirement(uid)
            .map(|r| &*r.id)
            .or_else(|| self.element(uid).map(|e| &*e.id))
    }

    /// UID ごとの札。同じ状態の原因が複数あれば、1つの札にまとめる。
    pub fn marks(&self) -> BTreeMap<&str, Vec<Mark<'_>>> {
        let requirements = self.requirements.iter().map(|r| (&*r.uid, &r.states));
        let elements = self.elements.iter().map(|e| (&*e.uid, &e.states));
        requirements
            .chain(elements)
            .map(|(uid, states)| (uid, Self::marks_of(states)))
            .collect()
    }

    fn marks_of(states: &[State]) -> Vec<Mark<'_>> {
        let mut marks: Vec<Mark> = Vec::new();
        for s in states {
            match marks.iter_mut().find(|m| m.name == s.state) {
                None => marks.push(Mark {
                    name: &s.state,
                    states: vec![s],
                }),
                Some(m) => m.states.push(s),
            }
        }
        marks
    }
}

pub const ARGS: [&str; 2] = ["status", "--json"];

#[derive(Serialize)]
pub struct Mark<'a> {
    name: &'a str,
    states: Vec<&'a State>,
}

impl Element {
    /// 印の鍵。確認したときの値と今の値の組で決まるので、判定に使う内容のどれかが変われば、鍵も変わる。
    /// Viewed の印と、記録する直前の照合に使う。
    pub fn view_key(&self) -> String {
        // serde_json は、項目を名前の順に書く。
        let pair = json!({ "reviewed": self.reviewed, "current": self.current });
        Sha256::digest(pair.to_string())
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect()
    }

    pub fn is_waiting(&self) -> bool {
        self.states
            .iter()
            .any(|s| s.state == "unreviewed" || s.state == "suspect")
    }
}
