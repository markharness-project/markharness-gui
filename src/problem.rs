//! 画面に出す、うまくいかなかったことの種類。文は、画面が選んだ言語で作る(public/ja.js と public/en.js)。

use crate::status::StructureError;
use serde::Serialize;

/// why と message は、markharness か OS が返した文で、訳さずに出す。
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Problem {
    /// `markharness status --json` の失敗。起動できなかったときは、code が None になる。
    StatusFailed {
        code: Option<i32>,
        why: String,
    },
    StatusUnreadable {
        why: String,
    },
    /// 対応していない版の出力。版が無ければ、version が None になる。
    UnknownFormat {
        version: Option<String>,
        supported: u64,
    },
    /// 対象プロジェクトの構造エラー。path と message は、その1件目。
    StructureErrors {
        errors: usize,
        path: String,
        message: String,
    },
    GitFailed {
        command: &'static str,
    },
    RecordingAborted,
}

impl Problem {
    /// errors は1件以上ある。
    pub fn structure(errors: &[StructureError]) -> Self {
        Self::StructureErrors {
            errors: errors.len(),
            path: errors[0].path.clone(),
            message: errors[0].message.clone(),
        }
    }
}
