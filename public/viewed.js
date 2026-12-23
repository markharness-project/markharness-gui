// Viewed の印。ブラウザの localStorage に、プロジェクトのパスごとに置く（docs/experiments.md の 4.6）。
// 印は要素の鍵（reviewed と current の組）に結び付ける。読むたびに localStorage から読み直すので、別のタブとも揃う。
export function viewedStore(project) {
  const name = `markharness-gui:viewed:${project}`;
  const read = () => { try { return { marks: {}, changed: [], ...JSON.parse(localStorage.getItem(name) ?? '{}') }; } catch { return { marks: {}, changed: [] }; } };
  const write = (s) => localStorage.setItem(name, JSON.stringify(s));
  const edit = (fn) => { const s = read(); fn(s); write(s); };
  return {
    has: (uid) => uid in read().marks,
    keyOf: (uid) => read().marks[uid],
    changed: (uid) => read().changed.includes(uid),
    uids: () => Object.keys(read().marks),
    mark: (uid, key) => edit((s) => { s.marks[uid] = key; s.changed = s.changed.filter((u) => u !== uid); }),
    unmark: (uid) => edit((s) => { delete s.marks[uid]; }),
    markChanged: (uid) => edit((s) => { delete s.marks[uid]; if (!s.changed.includes(uid)) s.changed.push(uid); }),
    // 読み込んだ内容に合わせる。鍵が違う印は外して「見たあとで変わった」として覚え、
    // 確認待ちでなくなった要素の印は外す。外した印の数を返す。
    reconcile(keys) {
      let gone = 0;
      edit((s) => {
        for (const [uid, key] of Object.entries(s.marks)) {
          if (!keys.has(uid)) { delete s.marks[uid]; gone++; }
          else if (keys.get(uid) !== key) { delete s.marks[uid]; if (!s.changed.includes(uid)) s.changed.push(uid); }
        }
        s.changed = s.changed.filter((u) => keys.has(u));
      });
      return gone;
    },
  };
}
