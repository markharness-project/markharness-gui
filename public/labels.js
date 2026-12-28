// 画面の言語と、その文言。選んだ言語は、ブラウザの localStorage に、プロジェクトによらず1つだけ置く。
import { ja } from './ja.js';
import { en } from './en.js';

const TEXTS = { ja, en };
const KEY = 'markharness-gui:language';

const initial = () => {
  const chosen = localStorage.getItem(KEY);
  return Object.hasOwn(TEXTS, chosen) ? chosen : /^ja\b/i.test(navigator.language) ? 'ja' : 'en';
};

export let language;
// 今の言語の文言。言語を選ぶと入れ替わるので、描くたびに読む。
export let LABELS;
const use = (next) => { language = next; LABELS = TEXTS[next]; document.documentElement.lang = next; };
use(initial());

export function chooseLanguage(next) {
  localStorage.setItem(KEY, next);
  use(next);
}

// サーバーが返した失敗の文。種類（src/problem.rs）でなければ、そのままの文である。
export const problemText = (p) => (typeof p === 'string' ? p : LABELS.problems[p.kind](p));
