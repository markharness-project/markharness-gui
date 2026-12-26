//! HTTP の受け口。1つの接続で、1つの要求だけに返し、接続を閉じる。

use std::io::{self, ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::Arc;

const MAX_HEAD: usize = 64 * 1024;
const MAX_BODY: usize = 1024 * 1024;
const MAX_HEADERS: usize = 100;

pub struct Request {
    pub method: String,
    pub path: String,
    headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Request {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(n, _)| n.eq_ignore_ascii_case(name))
            .map(|(_, v)| &**v)
    }
}

pub struct Reply {
    pub code: u16,
    pub content_type: &'static str,
    pub body: Vec<u8>,
}

/// 接続ごとにスレッドを1つ使う。ブラウザは、何も送らない接続を開いたままにするので、スレッドを使い回すと、ほかの要求が待たされる。
pub fn serve(
    listener: &TcpListener,
    answer: impl Fn(&Request) -> Reply + Send + Sync + 'static,
) -> io::Result<()> {
    let answer = Arc::new(answer);
    loop {
        let stream = match listener.accept() {
            Ok((stream, _)) => stream,
            // 相手が、受け付ける前に接続を切った。
            Err(e)
                if matches!(
                    e.kind(),
                    ErrorKind::ConnectionAborted | ErrorKind::ConnectionReset
                ) =>
            {
                continue;
            }
            Err(e) => return Err(e),
        };
        let answer = Arc::clone(&answer);
        std::thread::spawn(move || {
            // 相手が接続を切っていれば、返す先はない。
            let _ = handle(stream, &*answer);
        });
    }
}

fn handle(mut stream: TcpStream, answer: &impl Fn(&Request) -> Reply) -> io::Result<()> {
    let reply = match read(&mut stream) {
        Ok(request) => answer(&request),
        Err(e) if e.kind() == ErrorKind::InvalidData => Reply {
            code: 400,
            content_type: "text/plain; charset=utf-8",
            body: b"bad request".to_vec(),
        },
        Err(e) => return Err(e),
    };
    let head = format!(
        "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        reply.code,
        reason(reply.code),
        reply.content_type,
        reply.body.len()
    );
    stream.write_all(&[head.as_bytes(), &reply.body].concat())
}

fn reason(code: u16) -> &'static str {
    match code {
        200 => "OK",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        _ => "Internal Server Error",
    }
}

fn read(stream: &mut impl Read) -> io::Result<Request> {
    let mut bytes = Vec::new();
    let (mut request, head) = loop {
        if let Some(parsed) = parse_head(&bytes)? {
            break parsed;
        }
        if bytes.len() > MAX_HEAD {
            return Err(invalid());
        }
        receive(stream, &mut bytes)?;
    };
    // 長さの無い本文は読まない。
    if request.header("Transfer-Encoding").is_some() {
        return Err(invalid());
    }
    let length = match request.header("Content-Length") {
        Some(n) => n.parse().map_err(|_| invalid())?,
        None => 0,
    };
    if length > MAX_BODY {
        return Err(invalid());
    }
    while bytes.len() < head + length {
        receive(stream, &mut bytes)?;
    }
    request.body = bytes[head..head + length].to_vec();
    Ok(request)
}

fn receive(stream: &mut impl Read, bytes: &mut Vec<u8>) -> io::Result<()> {
    let mut chunk = [0; 8192];
    match stream.read(&mut chunk)? {
        0 => Err(ErrorKind::UnexpectedEof.into()),
        n => {
            bytes.extend_from_slice(&chunk[..n]);
            Ok(())
        }
    }
}

/// 要求の先頭部分と、その長さ。まだ全部届いていなければ None。
fn parse_head(bytes: &[u8]) -> io::Result<Option<(Request, usize)>> {
    let mut headers = [httparse::EMPTY_HEADER; MAX_HEADERS];
    let mut parsed = httparse::Request::new(&mut headers);
    let httparse::Status::Complete(length) = parsed.parse(bytes).map_err(|_| invalid())? else {
        return Ok(None);
    };
    let url = parsed.path.unwrap_or_default();
    let request = Request {
        method: parsed.method.unwrap_or_default().to_owned(),
        path: url.split('?').next().unwrap_or_default().to_owned(),
        headers: parsed
            .headers
            .iter()
            .map(|h| {
                (
                    h.name.to_owned(),
                    String::from_utf8_lossy(h.value).into_owned(),
                )
            })
            .collect(),
        body: Vec::new(),
    };
    Ok(Some((request, length)))
}

fn invalid() -> io::Error {
    ErrorKind::InvalidData.into()
}
