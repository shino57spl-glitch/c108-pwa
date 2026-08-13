# 開発ブロッカーレポート

更新: 2026-08-08 21:00 JST  
状態: **解消済み（2026-08-08、Selenium headed Edgeで代替検証）**

## 解消結果

ユーザー承諾のもとPython用Selenium 4.46.0を導入し、Selenium Managerが既存Edgeに対応するDriverを自動管理した。headed Edgeは正常起動し、`tests/core-tests.html` の13件すべてと主要操作の結合テストに合格した。HTTPサーバーを停止してから再読込する試験でもService Workerから起動できた。

元のheadless Edge GPU問題は深追いせず、以下は発生時の記録として残す。

## 発生している問題

Microsoft Edgeのヘッドレス実行がアプリのDOMを返す前に終了し、JavaScript・画面操作・Service Workerの実ブラウザ自動検証を完了できない。

## 再現条件

- Python標準HTTPサーバーで `c108-pwa` を `127.0.0.1` に配信する。
- インストール済みEdgeを `--headless` または `--headless=new --dump-dom` で起動する。
- `tests/core-tests.html` または `index.html` を開く。

## 期待される挙動

Edgeがページを読み込み、テスト結果またはアプリDOMを標準出力へ返す。

## 実際の挙動

DOM出力は0文字。サンドボックス内ではGPUプロセスが繰り返し終了し、最終的に `GPU process isn't usable` でEdgeが終了した。サンドボックス外の再試行でも出力なしで終了した。

## 確認できた事実

- manifestは有効なJSONとして読み込める。
- Service Workerの事前キャッシュ対象10件はすべて実在する。
- Python標準HTTPサーバーは起動でき、試行後に終了済み。
- Node、Deno、Bun、QuickJS、Selenium、Playwright等の代替実行環境は未導入。
- アプリ本体、テストページ、README、サンプルCSV、本番前チェックは保存済み。
- 既存Excelや既存C108資料は変更していない。

## 試した対応と結果

1. 通常のEdge headless + 独立ユーザープロファイル: DOMなし。
2. 旧headless指定・GPU無効化・別プロファイル: GPUプロセス異常終了、DOMなし。
3. TEMP上のプロファイル・software rasterizer/GPU composition無効化: DOMなし。
4. サンドボックス外のheadless実行: 出力なしで終了。

## 最も可能性の高い原因

このWindows環境におけるEdge headlessのGPUまたはプロセス起動制約。ページ固有のJavaScript例外はDOM生成前に終了しているため確認できていない。

## 未確認事項

- JavaScriptテスト13件のブラウザ上での実行結果
- iPhone 16e Safariでの表示・タップ操作
- ホーム画面PWAの機内モード再起動
- iOSでのCSV/JSONファイル入出力

## 次に試す価値がある対応

1. ユーザーが通常のEdge/Safariで `tests/core-tests.html` を開き、結果を確認する。
2. 承諾を得てSelenium等のブラウザ自動化ライブラリと必要なEdge Driverを導入し、通常ブラウザを自動操作する。
3. 最終的には `PRE_FLIGHT_CHECK.md` に従いiPhone 16e実機で確認する。

## 現在安全に使える最新チェックポイント

`c108-pwa` の実装一式。静的構成検査までは通過しているが、実ブラウザ未検証のため本番投入可能とはまだ判定しない。
