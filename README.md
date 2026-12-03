# atcoder-standings-lang

AtCoder の順位表で、ユーザー名の横によく使う言語を表示する [Tampermonkey](https://www.tampermonkey.net/) 用のユーザースクリプトです。

[uesugi6111 さんのスクリプト](https://github.com/uesugi6111/atcoder-standings-lang)を [iilj さんがユーザースクリプトにしたもの](https://greasyfork.org/ja/scripts/415894)（Greasy Fork、2020.11.12.0）が動かなくなったので、今の [AtCoder Problems](https://kenkoooo.com/atcoder/) の API で動くように直した fork です。

## 導入

1. ブラウザーに [Tampermonkey](https://www.tampermonkey.net/) を入れます。
2. [atcoder-standings-lang.user.js](https://raw.githubusercontent.com/hal-mat/atcoder-standings-lang/master/src/atcoder-standings-lang.user.js) を開き、Tampermonkey の画面で「インストール」を押します。
3. Greasy Fork の旧版を入れている場合は、Tampermonkey のダッシュボードで旧版を無効にするか削除します。旧版とは名前空間が違うので両方が動き、旧版の `/undefined` も出たままになります。

Chrome / Edge では、拡張機能の詳細画面で「ユーザースクリプトを許可」をオンにします。ブラウザーのバージョンによって設定の場所が違うので、[Tampermonkey の案内](https://www.tampermonkey.net/faq.php#Q209)を確認してください。

## 表示

- ユーザー名の右に、AC した問題数の多い言語を 3 つまで出します。2 番目以降は小さく出します（例: `Rust/Java`）。
- 2 番目以降の言語は、1 番目の言語の 1 割以上 AC しているときだけ出します。
- マウスを重ねると、言語ごとの AC 問題数を多い順に 20 言語まで出します。
- 数は AtCoder Problems の言語別 AC 数と同じく、その言語で AC した問題の数です。提出数ではありません。
- `C# 11.` `C# 13.` `C# 11.0 AOT` のようなバージョン違いは `C#` にまとめて数を足します。`C++ IOI-Style` も `C++` にまとめます。`Python` と `PyPy` は分けたままです。
- `Text`（出力だけを提出する問題で使う言語）は、名前の横には出さず一覧にだけ出します。
- 取得中は `…`、取得できなかったときは `?` を出します。`?` は 1 分たつと取り直します。
- 英語表示（`?lang=en`）にも対応しています。

## AtCoder Problems への負荷

AtCoder Problems の API は「1 秒以上空けてアクセスする」決まりです（[API の説明](https://github.com/kenkoooo/AtCoderProblems/blob/master/doc/api.md)）。

- 1 人分ずつ取り、応答が返ってから 1.1 秒空けて次を取ります。応答に 2 秒ほどかかるので、初めて開いた順位表は 1 人あたり約 3 秒ずつ埋まっていきます。
- 順位表を複数のタブで開いていても、タブ同士で順番を合わせて 1 件ずつ取ります。
- 画面に見えている行と、その上下 1 画面分の行だけ取ります。1000 件表示にしても、スクロールしていない行は取りません。
- タブが裏にあるあいだは取りません。
- 取った結果はブラウザー（atcoder.jp の localStorage）に 7 日間保存し、どの順位表でも使い回します。AC が 1 問もないユーザーは 1 日で取り直します。保存するのは最大 5000 人分です。

## 設定

スクリプト冒頭の定数で変えられます。

| 定数 | 既定値 | 内容 |
| --- | --- | --- |
| `MAX_LANGUAGES` | `3` | 名前の横に出す言語の数 |
| `MIN_RATIO` | `0.1` | 2 番目以降の言語を出す条件（1 番目の言語の AC 問題数に対する割合）。`0` にすると常に出します |
| `HIDDEN_LANGUAGES` | `['Text']` | 名前の横には出さない言語 |
| `CACHE_TTL` | 7 日 | 取得した言語を使い回す期間 |

書き換えても、Tampermonkey が新しい版に更新すると元に戻ります。書き換えたまま使うときは、Tampermonkey のスクリプト設定で自動更新を切ってください。

## 旧版が動かなくなった理由

旧版は、AtCoder Problems の `https://kenkoooo.com/atcoder/resources/lang.json` を 1 回取って表示していました。

- `lang.json` は [API の説明](https://github.com/kenkoooo/AtCoderProblems/blob/master/doc/api.md)で非推奨（Deprecated）になっています。
- 項目名が `language` / `count` から `simplified_language` / `problem_count` に変わったため、旧版は名前の横に `undefined` を出します。
- 中身が各言語の AC 数上位 1000 人だけ（約 2.5 万人分）になりました。順位表のほとんどの人は載っておらず、載っている人も、上位 1000 人に入った言語しか分かりません。

この版は、ユーザーごとの API `https://kenkoooo.com/atcoder/atcoder-api/v3/user/language_rank?user=…` から取ります。

## 由来

- [uesugi6111](https://github.com/uesugi6111/atcoder-standings-lang) さん: 元のスクリプト（開発者ツールのコンソールに貼りつけて使う版）
- [iilj](https://github.com/iilj/atcoder-standings-lang) さん: ユーザースクリプト化と、MutationObserver で順位表の書き換えに追従する改良（Greasy Fork の [atcoder-standings-lang](https://greasyfork.org/ja/scripts/415894)）
- [kenkoooo](https://github.com/kenkoooo/AtCoderProblems) さん: 言語ごとの AC 数を返す AtCoder Problems の API

## ライセンス

元のリポジトリにライセンスの記載がないため、この fork でもライセンスは付けていません。
