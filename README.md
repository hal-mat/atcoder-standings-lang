# atcoder-standings-lang

AtCoder の順位表を見やすくする [Tampermonkey](https://www.tampermonkey.net/) 用のユーザースクリプトです。2 つは別々に入れられます。

| スクリプト | できること | インストール |
| --- | --- | --- |
| [atcoder-standings-lang](#atcoder-standings-lang-1) | ユーザー名の横によく使う言語を出します。このコンテストに提出のないユーザーには、代わりに最後に参加したコンテストの日付を出します | [Greasy Fork](https://greasyfork.org/ja/scripts/608791) / [GitHub](https://raw.githubusercontent.com/hal-mat/atcoder-standings-lang/master/src/atcoder-standings-lang.user.js) |
| [atcoder-standings-x-name](#atcoder-standings-x-name) | プロフィールに X（Twitter）の ID を載せているユーザーは、AtCoder のユーザー名の代わりに X の ID（`@…`）を出します | [Greasy Fork](https://greasyfork.org/ja/scripts/608792) / [GitHub](https://raw.githubusercontent.com/hal-mat/atcoder-standings-lang/master/src/atcoder-standings-x-name.user.js) |

atcoder-standings-lang は、[uesugi6111 さんのスクリプト](https://github.com/uesugi6111/atcoder-standings-lang)を [iilj さんがユーザースクリプトにしたもの](https://greasyfork.org/ja/scripts/415894)（Greasy Fork、2020.11.12.0）が動かなくなったので、今の [AtCoder Problems](https://kenkoooo.com/atcoder/) の API で動くように直した fork です。

## 導入

1. ブラウザーに [Tampermonkey](https://www.tampermonkey.net/) を入れます。
2. 上の表の「Greasy Fork」を開いて「スクリプトをインストール」を押すか、「GitHub」を開きます。Tampermonkey のインストール画面が出たら「インストール」を押します。
3. Greasy Fork の旧版の atcoder-standings-lang を入れている場合は、Tampermonkey のダッシュボードで旧版を無効にするか削除します。旧版とは名前空間が違うので両方が動き、旧版の `/undefined` も出たままになります。

Chrome / Edge では、拡張機能の詳細画面で「ユーザースクリプトを許可」をオンにします。ブラウザーのバージョンによって設定の場所が違うので、[Tampermonkey の案内](https://www.tampermonkey.net/faq.php#Q209)を確認してください。

新しい版が出ると、Tampermonkey が自動で確認して更新します。Greasy Fork から入れた場合は Greasy Fork から、GitHub から入れた場合は GitHub から更新されます。どちらも同じスクリプトですが、Greasy Fork への反映は少し遅れることがあります。

## atcoder-standings-lang

### 言語

- ユーザー名の右に、AC した問題数の多い言語を 3 つまで出します。2 番目以降は小さく出します（例: `Rust/Java`）。
- 2 番目以降の言語は、1 番目の言語の 1 割以上 AC しているときだけ出します。
- マウスを重ねると、言語ごとの AC 問題数を多い順に 20 言語まで出します。
- 数は AtCoder Problems の言語別 AC 数と同じく、その言語で AC した問題の数です。提出数ではありません。
- `C# 11.` `C# 13.` `C# 11.0 AOT` のようなバージョン違いは `C#` にまとめて数を足します。`C++ IOI-Style` も `C++` にまとめます。`Python` と `PyPy` は分けたままです。
- `Text`（出力だけを提出する問題で使う言語）は、名前の横には出さず一覧にだけ出します。

### このコンテストに提出のないユーザー

- この順位表で提出が 1 件もないユーザーには、言語の代わりに、最後に参加したコンテストの日付を出します（例: `最終参加 2026/11/28`）。参加登録だけして提出していない人と、「お気に入りのみ表示」で順位 `-` の行として足される、参加していないお気に入りが当てはまります。
- 日付は、AtCoder のコンテスト成績（アルゴとヒューリスティック）のうち、いちばん新しいコンテストの終了日です。Rated でない参加も含みます。
- マウスを重ねると、アルゴとヒューリスティックそれぞれで最後に参加したコンテストの名前と日付を出します。
- コンテストに参加したことがないユーザーには `参加歴なし` と出します。
- 開催中にそのユーザーが初めて提出すると、順位表の自動更新に合わせて言語の表示に切り替わります。

### 共通

- 取得中は `…`、取得できなかったときは `?` を出します。`?` は 1 分たつと取り直します。
- 英語表示（`?lang=en`）にも対応しています。

### AtCoder Problems と AtCoder への負荷

AtCoder Problems の API は「1 秒以上空けてアクセスする」決まりです（[API の説明](https://github.com/kenkoooo/AtCoderProblems/blob/master/doc/api.md)）。AtCoder のコンテスト成績も同じ間隔で取ります。

- 1 件ずつ取り、応答が返ってから 1.1 秒空けて次を取ります。AtCoder Problems は応答に 2 秒ほどかかるので、初めて開いた順位表の言語は 1 人あたり約 3 秒ずつ埋まっていきます。
- 提出のないユーザーは言語を取らず、AtCoder のコンテスト成績（`https://atcoder.jp/users/…/history/json`）をアルゴとヒューリスティックの 2 件取ります。
- 順位表を複数のタブで開いていても、タブ同士で順番を合わせて 1 件ずつ取ります。AtCoder へのリクエストは、atcoder-standings-x-name とも順番を合わせます。
- 画面に見えている行と、その上下 1 画面分の行だけ取ります。1000 件表示にしても、スクロールしていない行は取りません。
- タブが裏にあるあいだは取りません。
- 取った結果はブラウザー（atcoder.jp の localStorage）に保存し、どの順位表でも使い回します。言語は 7 日間（AC が 1 問もないユーザーは 1 日）、最後に参加したコンテストは 1 日使い回します。保存するのはそれぞれ最大 5000 人分です。

### 設定

スクリプト冒頭の定数で変えられます。

| 定数 | 既定値 | 内容 |
| --- | --- | --- |
| `MAX_LANGUAGES` | `3` | 名前の横に出す言語の数 |
| `MIN_RATIO` | `0.1` | 2 番目以降の言語を出す条件（1 番目の言語の AC 問題数に対する割合）。`0` にすると常に出します |
| `HIDDEN_LANGUAGES` | `['Text']` | 名前の横には出さない言語 |
| `SHOW_LAST_CONTEST` | `true` | 提出のないユーザーに、言語の代わりに最後に参加したコンテストの日付を出す。`false` にすると全員に言語を出します |
| `CACHE_TTL` | 7 日 | 取得した言語を使い回す期間 |
| `LAST_CONTEST_TTL` | 1 日 | 最後に参加したコンテストを使い回す期間 |

書き換えても、Tampermonkey が新しい版に更新すると元に戻ります。書き換えたまま使うときは、Tampermonkey のスクリプト設定で自動更新を切ってください。

### 旧版が動かなくなった理由

旧版は、AtCoder Problems の `https://kenkoooo.com/atcoder/resources/lang.json` を 1 回取って表示していました。

- `lang.json` は [API の説明](https://github.com/kenkoooo/AtCoderProblems/blob/master/doc/api.md)で非推奨（Deprecated）になっています。
- 項目名が `language` / `count` から `simplified_language` / `problem_count` に変わったため、旧版は名前の横に `undefined` を出します。
- 中身が各言語の AC 数上位 1000 人だけ（約 2.5 万人分）になりました。順位表のほとんどの人は載っておらず、載っている人も、上位 1000 人に入った言語しか分かりません。

この版は、ユーザーごとの API `https://kenkoooo.com/atcoder/atcoder-api/v3/user/language_rank?user=…` から取ります。

## atcoder-standings-x-name

### 表示

- AtCoder のプロフィールに「X(Twitter) ID」を載せているユーザーは、順位表の名前を `@ID` に置き換えます。名前の色と太さ、リンク先（AtCoder のプロフィール）はそのままです。
- マウスを重ねると、AtCoder のユーザー名を出します。
- 出すのは AtCoder に登録された X の ID（`@` から始まるユーザー名）です。X の表示名は X にログインしないと取れないので出しません。
- X の ID を載せていないユーザーと、まだ取得していないユーザーは、AtCoder のユーザー名のままです。
- `@ID` は CSS で出しているので、ページ内検索（Ctrl+F）やコピーでは拾えません。ユーザーを探すときは、順位表の「カスタマイズ」で AtCoder のユーザー名で絞り込んでください。
- リンクの文字や、リンク内で最初の `span` の文字は AtCoder のユーザー名のままにしています。そこからユーザーを読む ac-predictor などのスクリプトと一緒に使えます。

### AtCoder への負荷

- X の ID は AtCoder のプロフィールページにしか載っていないので、1 人につきプロフィールページを 1 回取ります。
- 1 件ずつ取り、応答が返ってから 1.1 秒空けて次を取ります。atcoder-standings-lang と一緒に入れていても、AtCoder へは 2 つ合わせて 1 件ずつ取ります。別のタブとも順番を合わせます。
- 画面に見えている行と、その上下 1 画面分の行だけ取ります。タブが裏にあるあいだは取りません。
- 取った結果はブラウザー（atcoder.jp の localStorage）に 7 日間保存し、どの順位表でも使い回します。保存するのは最大 5000 人分です。

### 設定

| 定数 | 既定値 | 内容 |
| --- | --- | --- |
| `CACHE_TTL` | 7 日 | 取得した X の ID を使い回す期間 |

## 由来

- [uesugi6111](https://github.com/uesugi6111/atcoder-standings-lang) さん: 元のスクリプト（開発者ツールのコンソールに貼りつけて使う版）
- [iilj](https://github.com/iilj/atcoder-standings-lang) さん: ユーザースクリプト化と、MutationObserver で順位表の書き換えに追従する改良（Greasy Fork の [atcoder-standings-lang](https://greasyfork.org/ja/scripts/415894)）
- [kenkoooo](https://github.com/kenkoooo/AtCoderProblems) さん: 言語ごとの AC 数を返す AtCoder Problems の API

## ライセンス

2 つのスクリプトとも [Apache License 2.0](LICENSE) です。atcoder-standings-lang は、ライセンスの記載がない元のスクリプトから書き直したもので、元のコードは `// ==UserScript==` などの定型の数行しか残っていません。
