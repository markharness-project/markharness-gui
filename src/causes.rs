//! 確認待ちの原因と並び順。

use crate::status::{Content, Element, State, Status};
use serde::{Serialize, Serializer};
use std::fmt;

/// 確認待ちの原因の種類。宣言の順が、確認待ちの一覧の並び順になる。
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
enum Kind {
    Statement,
    FeatureContent,
    FeatureDescription,
    Case,
    Feature,
    AuthoredBy,
    Verification,
    Targets,
    Content,
    New,
}

impl Kind {
    fn label(self) -> &'static str {
        match self {
            Self::Statement => "要求の本文",
            Self::FeatureContent => "機能の内容",
            Self::FeatureDescription => "機能の説明",
            Self::Case => "手順と期待結果",
            Self::Feature => "所属する機能",
            Self::AuthoredBy => "書き手",
            Self::Verification => "検証手段",
            Self::Targets => "検証先",
            Self::Content => "検証先の内容",
            Self::New => "新規",
        }
    }
}

/// 差分で比べる項目。
#[derive(Clone, PartialEq, Eq, Hash)]
pub enum Key {
    /// 満たす要求の本文。中身は、要求の UID。
    Statement(String),
    /// 検証先のファイルの中身。中身は、パス。
    File(String),
    Description,
    FeatureDescription,
    Satisfies,
    AuthoredBy,
    Steps,
    Results,
    Feature,
    Mode,
    Targets,
}

impl fmt::Display for Key {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str(match self {
            Self::Statement(uid) => return write!(f, "statement:{uid}"),
            Self::File(path) => return write!(f, "file:{path}"),
            Self::Description => "description",
            Self::FeatureDescription => "feature_description",
            Self::Satisfies => "satisfies",
            Self::AuthoredBy => "authored_by",
            Self::Steps => "steps",
            Self::Results => "results",
            Self::Feature => "feature",
            Self::Mode => "mode",
            Self::Targets => "targets",
        })
    }
}

impl Serialize for Key {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.collect_str(self)
    }
}

#[derive(Serialize)]
pub struct Cause {
    id: Kind,
    label: &'static str,
    keys: Vec<Key>,
}

/// 判定状態の1つを、原因の種類と、差分で比べる項目に直す。確認待ちの原因でなければ None。
fn cause_of(s: &State, el: &Element) -> Option<(Kind, Vec<Key>)> {
    let is_feature = matches!(el.content, Content::Feature { .. });
    Some(match (&*s.state, s.reason.as_deref()) {
        ("suspect", _) => match &s.requirement {
            Some(uid) => (Kind::Statement, vec![Key::Statement(uid.clone())]),
            None => (Kind::FeatureDescription, vec![Key::FeatureDescription]),
        },
        ("unreviewed", _) if is_feature && el.reviewed.is_some() => (
            Kind::FeatureContent,
            vec![Key::Description, Key::Satisfies, Key::AuthoredBy],
        ),
        ("unreviewed", _) if is_feature => (Kind::New, vec![Key::Description, Key::Satisfies]),
        ("unreviewed", Some(reason)) => match reason {
            "not_reviewed" => (Kind::New, vec![Key::Steps, Key::Results]),
            "case_revision" => (Kind::Case, vec![Key::Steps, Key::Results]),
            "feature" => (Kind::Feature, vec![Key::Feature]),
            "authored_by" => (Kind::AuthoredBy, vec![Key::AuthoredBy]),
            "verification" => (Kind::Verification, vec![Key::Mode]),
            "targets" => (Kind::Targets, vec![Key::Targets]),
            "content" => (Kind::Content, vec![Key::File(s.path.clone()?)]),
            _ => return None,
        },
        _ => return None,
    })
}

/// 要素の原因を、種類の順に重複なく並べる。
pub fn causes_of(el: &Element) -> Vec<Cause> {
    let mut found: Vec<_> = el.states.iter().filter_map(|s| cause_of(s, el)).collect();
    found.sort_by_key(|(kind, _)| *kind);
    let mut out: Vec<Cause> = Vec::new();
    for (id, keys) in found {
        if out.last().is_none_or(|c| c.id != id) {
            out.push(Cause {
                id,
                label: id.label(),
                keys: Vec::new(),
            });
        }
        let cause = out.last_mut().unwrap();
        for k in keys {
            if !cause.keys.contains(&k) {
                cause.keys.push(k);
            }
        }
    }
    out
}

/// 差分で比べる項目を、原因の順に重複なく並べる。
pub fn keys_of(el: &Element) -> Vec<Key> {
    let mut out = Vec::new();
    for k in causes_of(el).into_iter().flat_map(|c| c.keys) {
        if !out.contains(&k) {
            out.push(k);
        }
    }
    out
}

/// 確認待ちの要素。
#[derive(Serialize)]
pub struct Item<'a> {
    uid: &'a str,
    causes: Vec<Cause>,
    /// review が必ず失敗するので、Viewed を付けさせない理由。付けられるなら None。
    blocked: Option<&'static str>,
    #[serde(skip)]
    order: Order<'a>,
}

/// 並び順。原因の種類、表示ID の順に比べる。知らない原因しか無ければ、先頭に並べる。
type Order<'a> = (Option<Kind>, &'a str);

/// 確認待ちの、機能ごとのまとまり。
#[derive(Serialize)]
pub struct Group<'a> {
    feature: &'a str,
    /// 機能そのもの。確認待ちでなければ None。
    item: Option<Item<'a>>,
    children: Vec<Item<'a>>,
}

/// 確認待ちを、画面に並べる順に、機能ごとにまとめる。機能は、その機能と中の Scenario のうち最も前の原因の順に並べる。
pub fn waiting(status: &Status) -> Vec<Group<'_>> {
    let mut groups = Vec::new();
    for f in &status.elements {
        if !matches!(f.content, Content::Feature { .. }) {
            continue;
        }
        let item = f.is_waiting().then(|| item(status, f));
        let mut children: Vec<_> = status
            .elements
            .iter()
            .filter(|s| {
                matches!(&s.content, Content::Scenario { feature, .. } if *feature == f.uid)
                    && s.is_waiting()
            })
            .map(|s| self::item(status, s))
            .collect();
        children.sort_by_key(|i| i.order);
        if let Some(first) = item.iter().chain(&children).map(|i| i.order.0).min() {
            groups.push((
                (first, &*f.id),
                Group {
                    feature: &f.uid,
                    item,
                    children,
                },
            ));
        }
    }
    groups.sort_by_key(|(order, _): &(Order, _)| *order);
    groups.into_iter().map(|(_, g)| g).collect()
}

fn item<'a>(status: &Status, el: &'a Element) -> Item<'a> {
    let causes = causes_of(el);
    let order = (causes.first().map(|c| c.id), &*el.id);
    Item {
        uid: &el.uid,
        causes,
        blocked: blocked_reason(status, el),
        order,
    }
}

fn blocked_reason(status: &Status, el: &Element) -> Option<&'static str> {
    if el.states.iter().any(|s| s.state == "binding_stale") {
        return Some("検証先のファイルかキーワードが見つからないため、記録できません。");
    }
    let missing = |s: &State| {
        s.requirement
            .as_deref()
            .is_none_or(|uid| status.requirement(uid).is_none())
    };
    if el
        .states
        .iter()
        .any(|s| s.state == "dangling" && missing(s))
    {
        return Some("満たす要求が存在しないため、記録できません。");
    }
    None
}
