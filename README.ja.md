<p align="center">
  <img src="./assets/ttc/logo-with-text.png" alt="Taski TeamCoder" width="360">
</p>

<p align="center"><a href="./README.md">English</a> | 日本語</p>

<p align="center"><strong>Task</strong> + <em>tasuki</em>（襷。駅伝でつなぐたすき）: 1つのエージェントが上限に達したら別のエージェントへ引き継ぎ、チームとして一緒に作るためのコーディングエージェント環境です。</p>

> **非公式の派生版です。** Taski TeamCoder（TTC）は、T3 Code のソースコード
> （MIT、`pingdotgg/t3code` からのフォーク）をもとにした非公式の派生プロジェクトです。
> T3 Tools, Inc. とは関係がなく、公認・保守もされていません。「T3 Code」およびその関連する商標は
> T3 Tools, Inc. に帰属します。詳しくは [TRADEMARK.md](./TRADEMARK.md) を参照してください。

> **個人用のプロジェクトです。** TTC は、基本的に作者自身が使うために作っています。現状のまま公開しており、サポート、リリース予定、あなたの環境での動作の保証はありません。Issue や Pull Request は歓迎しますが、返事ができないことがあります。

TTC は、手元のマシンでコーディングエージェントを動かし、1つの画面からたくさんのプロジェクトとエージェントを整理・指示できるようにします。すでにログイン済みの公式 CLI（Claude Code、Codex、Antigravity、OpenCode、その他の [ACP](./docs/user/providers-acp.md) エージェント）を操作するもので、トークンの転売はせず、エージェントのログイン用トークンを扱うこともありません。

## TTC で追加した機能

- **エージェント間の引き継ぎ。** 1つのエージェントが使用量の上限に近づくと、環境・プロジェクト・スレッドごとに決めた順序で、別のエージェントがスレッドを引き継ぎます。
- **連携グループ。** プロジェクトをグループにまとめ、子プロジェクトを1段まで入れ子にでき、グループごとに**オーケストレーター用プロジェクト**を作れます。オーケストレーターは、あなたの了承を得たうえで、グループ内のプロジェクトに指示（スレッドの開始、指示の送信、結果の読み取り）を出し、指示した作業が終わると通知を受け取ります。
- **整理用プロジェクト（「全体整理」）。** すべてのプロジェクトとスレッドの1行要約を保持し、全体の地図を描けます。Notion との連携を想定した作りで、Notion 公式の MCP サーバー経由で、整理役のエージェントが全体マップのページを作成・更新し、各セッションへのリンクを載せられます。Notion へのサインインは、あなた自身が行います。
- **プロジェクトとスレッドの配置。** サイドバーから、または整理用プロジェクトに頼んで、スレッドをプロジェクト間で、プロジェクトをグループ間や親の下へ移動できます。
- **Claude Code、Antigravity、OpenCode の会話のインポートとエクスポート。**
- **スマホや別のマシンからのリモート操作。** Tailscale など、自分のネットワーク経由で使えます。
- **分析なし。** TTC はテレメトリを送りません。[PRIVACY.md](./PRIVACY.md) を参照してください。

## 動かし方

現時点では、ソースから動かします。配布用のパッケージはありません。

Node.js、Git、そしてインストール済みでログイン済みのエージェント CLI（例: `claude auth login` や `codex login`）が少なくとも1つ必要です。

```bash
git clone https://github.com/RYMATKR/taski-teamcoder.git
cd taski-teamcoder
vp i
vp run dev
```

`vp` は [Vite+](https://viteplus.dev) です。ポートやデータの保存先などの詳細は、[開発手順書](./docs/operations/00_development.md#first-checkout)にあります。

Windows では、`scripts/taski-service.ps1` が Web クライアントをビルドし、サーバーを常駐するバックグラウンドタスクとして動かします。データは `~/.taski-teamcoder` に保存されます。

```powershell
./scripts/taski-service.ps1 build
./scripts/taski-service.ps1 install
./scripts/taski-service.ps1 status
```

## ドキュメント

- [インストールと初回起動](./docs/user/install.md)
- [スマホや別のマシンからのリモートアクセス](./docs/user/remote-access.md)
- [権限モード](./docs/user/permission-modes.md)
- [ソース管理](./docs/user/source-control.md)
- [外部のエージェントを MCP でつなぐ](./docs/user/outside-agents.md)
- [FAQ](./docs/user/faq.md)

ドキュメントの多くは T3 Code から引き継いだ英語のもので、元のダウンロード先、サービス、名前がそのまま書かれていることがあります。[すべてのドキュメント](./docs/README.md)に一覧があります。

## 他社エージェントの CLI の利用について

TTC は、各プロバイダーの公式 CLI を動かすだけです。利用時は各プロバイダー自身の規約に従ってください。使用量の上限を避けるために、サブスクリプションのログインを共有したり、使い回したりしないでください。

## コントリビューション

個人用のプロジェクトのため、返信やマージが遅れたり、行われなかったりすることがあります。小さくて焦点の絞られた修正が、最もマージされやすいです。大きな変更は、先に Issue を立ててください。実行すべきチェックは [CONTRIBUTING.md](./CONTRIBUTING.md)、コードの構成は[アーキテクチャ概要](./docs/internals/01_architecture.md)にあります。

## ライセンス

このリポジトリのソースコードは [MIT ライセンス](./LICENSE) で提供されます。元の作者の著作権表示は、条件どおりに残しています。

## 商標

MIT ライセンスは**ソースコードにのみ**適用されます。T3 Tools, Inc. の商標やブランドに関する権利（**T3 Code** という名前、ワードマーク、ロゴ、アプリアイコンを含む）は付与されません。TTC は独自の名前とロゴを使っており、T3 Code の公式版ではありません。詳しくは [TRADEMARK.md](./TRADEMARK.md) を参照してください。

**Taski TeamCoder** と **TTC** という名前、および [`assets/ttc/`](./assets/ttc/) のロゴファイルも、MIT ライセンスの**対象外**です。ソースコードのフォークと再配布は自由ですが、フォークや派生物は独自の名前とロゴを使い、TTC であるかのように見せてはいけません。TTC のロゴは AI 画像生成ツール（Gemini）で作ったもので、適用される法律が認める範囲を超えた排他的な権利は主張しません。
