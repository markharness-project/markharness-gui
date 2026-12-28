//! 画面のファイル。実行ファイルに埋め込むので、実行時にリポジトリは要らない。

const HTML: &str = "text/html; charset=utf-8";
const JS: &str = "text/javascript; charset=utf-8";
const CSS: &str = "text/css; charset=utf-8";

pub struct Asset {
    pub content_type: &'static str,
    pub body: &'static str,
}

macro_rules! assets {
    ($path:expr, $($name:literal: $type:expr),+ $(,)?) => {
        match $path {
            $(concat!("/", $name) => Some(Asset { content_type: $type, body: include_str!(concat!("../public/", $name)) }),)+
            _ => None,
        }
    };
}

pub fn find(path: &str) -> Option<Asset> {
    assets!(if path == "/" { "/index.html" } else { path },
        "index.html": HTML,
        "style.css": CSS,
        "app.js": JS,
        "en.js": JS,
        "graph.js": JS,
        "html.js": JS,
        "inline.js": JS,
        "ja.js": JS,
        "labels.js": JS,
        "marks.js": JS,
        "recording.js": JS,
        "review.js": JS,
        "viewed.js": JS,
        "views.js": JS,
    )
}
