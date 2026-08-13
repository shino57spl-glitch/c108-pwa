"""C108 PWAの必要最小限のheaded Edge結合テスト。"""

from __future__ import annotations

import json
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from selenium import webdriver
from selenium.common.exceptions import TimeoutException
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import WebDriverWait


APP_DIR = Path(__file__).resolve().parents[1]
ARTIFACT_DIR = APP_DIR / "test-results"
WAIT_SECONDS = 15


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, _format: str, *_args: object) -> None:
        return


class QuietServer(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, _request: object, _client_address: object) -> None:
        return


def state(driver: webdriver.Edge) -> dict:
    value = driver.execute_script("return localStorage.getItem('c108-route-recorder-v1');")
    if not value:
        raise AssertionError("localStorageに状態が保存されていません")
    return json.loads(value)


def item(saved: dict, item_id: str) -> dict:
    return next(entry for entry in saved["route"] if entry["id"] == item_id)


def wait_for_download(path: Path, suffix: str, timeout: float = 10) -> Path:
    deadline = time.time() + timeout
    while time.time() < deadline:
        candidates = [
            entry for entry in path.iterdir()
            if entry.is_file() and entry.suffix.lower() == suffix.lower()
        ]
        if candidates:
            return max(candidates, key=lambda entry: entry.stat().st_mtime)
        time.sleep(0.2)
    raise AssertionError(f"ダウンロードが完了しませんでした: {path}")


def run() -> None:
    ARTIFACT_DIR.mkdir(exist_ok=True)
    for pattern in ("c108_*", "*.tmp", "*.crdownload", "iphone-main.png"):
        for old in ARTIFACT_DIR.glob(pattern):
            old.unlink()

    handler = lambda *args, **kwargs: QuietHandler(*args, directory=str(APP_DIR), **kwargs)
    server = QuietServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    server_running = True
    base_url = f"http://127.0.0.1:{server.server_port}"

    options = webdriver.EdgeOptions()
    options.add_argument("--no-first-run")
    options.add_argument("--disable-extensions")
    options.add_argument("--disable-gpu")
    options.add_argument("--window-position=20,20")
    options.add_argument("--window-size=390,844")
    options.add_experimental_option(
        "prefs",
        {
            "download.default_directory": str(ARTIFACT_DIR),
            "download.prompt_for_download": False,
            "download.directory_upgrade": True,
            "safebrowsing.enabled": True,
        },
    )

    driver = None
    offline = False
    passed: list[str] = []
    try:
        driver = webdriver.Edge(options=options)
        wait = WebDriverWait(driver, WAIT_SECONDS)

        driver.get(f"{base_url}/tests/core-tests.html")
        result = wait.until(EC.presence_of_element_located((By.CSS_SELECTOR, "#result[data-status='pass']")))
        if "23 passed, 0 failed" not in result.text:
            raise AssertionError(result.text)
        passed.append("core-tests.html: 23 passed")

        driver.get(f"{base_url}/index.html")
        driver.execute_script("localStorage.clear(); location.reload();")
        wait.until(EC.text_to_be_present_in_element((By.ID, "current-section"), "入場"))
        driver.save_screenshot(str(ARTIFACT_DIR / "iphone-main.png"))
        passed.append("初回表示")

        driver.find_element(By.CSS_SELECTOR, "button[data-view='data']").click()
        csv_input = wait.until(EC.presence_of_element_located((By.ID, "csv-input")))
        csv_input.send_keys(str(APP_DIR / "sample_route.csv"))
        wait.until(EC.alert_is_present())
        driver.switch_to.alert.accept()
        wait.until(EC.text_to_be_present_in_element((By.ID, "notice"), "5件のルート"))
        loaded_route = state(driver)["route"]
        first_id, second_id, third_id = (loaded_route[index]["id"] for index in range(3))
        passed.append("CSV入力")

        driver.find_element(By.CSS_SELECTOR, "button[data-view='main']").click()
        wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, "button[data-action='start']"))).click()
        if not state(driver)["startedAt"]:
            raise AssertionError("巡回開始時刻が保存されていません")

        wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, f"button[data-item-action='arrive'][data-id='{first_id}']"))).click()
        wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, f"button[data-item-action='collect'][data-id='{first_id}']"))).click()
        wait.until(EC.text_to_be_present_in_element((By.ID, "current-section"), "サンプルサークルA"))
        passed.append("行動の開始・完了")

        driver.find_element(By.ID, "add-unplanned").click()
        wait.until(EC.text_to_be_present_in_element((By.ID, "current-section"), "予定外 #1"))
        unplanned_id = state(driver)["activeItemId"]
        driver.find_element(By.CSS_SELECTOR, f"button[data-item-action='collect'][data-id='{unplanned_id}']").click()
        wait.until(EC.text_to_be_present_in_element((By.ID, "current-section"), "サンプルサークルA"))
        driver.find_element(By.CSS_SELECTOR, "button[data-view='route']").click()
        wait.until(EC.presence_of_all_elements_located((By.CSS_SELECTOR, ".route-card")))
        route_names = [element.text for element in driver.find_elements(By.CSS_SELECTOR, ".route-card .route-summary strong")]
        if route_names[:3] != ["入場", "予定外 #1", "サンプルサークルA"]:
            raise AssertionError(f"予定外の表示位置が不正です: {route_names}")
        driver.find_element(By.CSS_SELECTOR, "button[data-view='main']").click()
        passed.append("予定外割込・通常予定へ自動復帰・全ルート表示順")

        driver.find_element(By.CSS_SELECTOR, f"button[data-item-action='arrive'][data-id='{second_id}']").click()
        queue = wait.until(EC.presence_of_element_located((By.CSS_SELECTOR, f"input[data-queue-id='{second_id}']")))
        queue.send_keys("48")
        queue.send_keys(Keys.TAB)
        wait.until(lambda current_driver: item(state(current_driver), second_id)["queueCount"] == "48")
        wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, f"button[data-item-action='collect'][data-id='{second_id}']"))).click()
        if not item(state(driver), second_id)["collectedAt"]:
            raise AssertionError("回収時刻が保存されていません")
        passed.append("到着・列人数・回収")

        driver.find_element(By.ID, "undo").click()
        wait.until(lambda current_driver: item(state(current_driver), second_id)["collectedAt"] is None)
        driver.find_element(By.CSS_SELECTOR, f"button[data-item-action='collect'][data-id='{second_id}']").click()
        passed.append("直前操作の取消")

        wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, f"button[data-item-action='skip'][data-id='{third_id}']"))).click()
        driver.find_element(By.CSS_SELECTOR, "button[data-view='route']").click()
        driver.find_element(By.CSS_SELECTOR, "button[data-filter='skipped']").click()
        card = wait.until(EC.presence_of_element_located((By.CSS_SELECTOR, ".route-card.status-skipped")))
        card.find_element(By.TAG_NAME, "summary").click()
        wait.until(EC.element_to_be_clickable((By.CSS_SELECTOR, f"button[data-item-action='cycle-skip'][data-id='{third_id}']"))).click()
        wait.until(lambda current_driver: item(state(current_driver), third_id)["skipReason"] == "後回し")
        driver.find_element(By.CSS_SELECTOR, f"button[data-item-action='cycle-skip'][data-id='{third_id}']").click()
        wait.until(lambda current_driver: item(state(current_driver), third_id)["skipReason"] == "完売")
        passed.append("未到着スキップ・理由変更")

        fourth_id, fifth_id = loaded_route[3]["id"], loaded_route[4]["id"]
        driver.find_element(By.CSS_SELECTOR, "button[data-filter='all']").click()
        fourth_card = wait.until(EC.presence_of_element_located((By.CSS_SELECTOR, f".route-card[data-item-id='{fourth_id}']")))
        driver.execute_script("arguments[0].scrollIntoView({block: 'center'});", fourth_card)
        fourth_card.find_element(By.TAG_NAME, "summary").click()
        arrive_button = wait.until(EC.presence_of_element_located((By.CSS_SELECTOR, f"button[data-item-action='arrive'][data-id='{fourth_id}']")))
        driver.execute_script("arguments[0].scrollIntoView({block: 'center'});", arrive_button)
        arrive_button.click()
        collect_button = wait.until(EC.presence_of_element_located((By.CSS_SELECTOR, f"button[data-item-action='collect'][data-id='{fourth_id}']")))
        driver.execute_script("arguments[0].scrollIntoView({block: 'center'});", collect_button)
        collect_button.click()
        driver.find_element(By.CSS_SELECTOR, "button[data-view='main']").click()
        wait.until(lambda current_driver: state(current_driver)["activeItemId"] is None)
        current_text = driver.find_element(By.ID, "current-section").text
        if "サンプルサークルC" not in current_text or item(state(driver), first_id)["collectedAt"] is None:
            raise AssertionError(f"全ルート再開後の後続表示が不正です: {current_text}")
        if item(state(driver), fifth_id)["arrivedAt"] is not None:
            raise AssertionError("後続予定が勝手に処理されました")
        passed.append("全ルート途中再開・後続へ自動遷移")

        before_reload = state(driver)
        driver.refresh()
        wait.until(EC.presence_of_element_located((By.ID, "current-section")))
        after_reload = state(driver)
        if item(after_reload, unplanned_id)["collectedAt"] != item(before_reload, unplanned_id)["collectedAt"]:
            raise AssertionError("再読込後の状態が一致しません")
        passed.append("再読込・永続保存")

        sw = driver.execute_async_script(
            """
            const done = arguments[0];
            if (!('serviceWorker' in navigator)) { done({error: 'unsupported'}); return; }
            navigator.serviceWorker.ready.then(reg => done({active: !!reg.active})).catch(err => done({error: String(err)}));
            """
        )
        if not sw.get("active"):
            raise AssertionError(f"Service Workerが有効ではありません: {sw}")
        driver.refresh()
        wait.until(lambda current_driver: current_driver.execute_script("return !!navigator.serviceWorker.controller"))
        cached = driver.execute_async_script(
            "caches.keys().then(keys => Promise.all(keys.map(k => caches.open(k).then(c => c.keys())))).then(all => arguments[0](all.flat().length)).catch(e => arguments[0](-1));"
        )
        if cached < 10:
            raise AssertionError(f"事前キャッシュ数が不足しています: {cached}")

        server.shutdown()
        server.server_close()
        thread.join(timeout=2)
        server_running = False
        driver.execute_cdp_cmd("Network.enable", {})
        driver.execute_cdp_cmd(
            "Network.emulateNetworkConditions",
            {"offline": True, "latency": 0, "downloadThroughput": 0, "uploadThroughput": 0},
        )
        offline = True
        driver.refresh()
        wait.until(EC.presence_of_element_located((By.ID, "current-section")))
        passed.append("Service Worker・オフライン再読込")
        driver.execute_cdp_cmd(
            "Network.emulateNetworkConditions",
            {"offline": False, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1},
        )
        offline = False

        driver.find_element(By.CSS_SELECTOR, "button[data-view='data']").click()
        driver.find_element(By.ID, "export-csv").click()
        csv_file = wait_for_download(ARTIFACT_DIR, ".csv")
        if csv_file.suffix.lower() != ".csv" or csv_file.stat().st_size < 100:
            raise AssertionError(f"CSV出力が不正です: {csv_file}")
        driver.find_element(By.ID, "export-json").click()
        deadline = time.time() + 10
        json_file = None
        while time.time() < deadline:
            files = list(ARTIFACT_DIR.glob("c108_backup_*.json"))
            if files and files[0].stat().st_size > 100:
                json_file = files[0]
                break
            time.sleep(0.2)
        if json_file is None:
            raise AssertionError("JSON出力が完了しませんでした")
        exported = json.loads(json_file.read_text(encoding="utf-8"))
        if not exported.get("route") or exported.get("unplannedCounter") != 1:
            raise AssertionError("JSON出力内容が不正です")
        passed.append("CSV・JSON出力")

        print(f"SELENIUM RESULT PASS: {len(passed)} groups")
        for name in passed:
            print(f"PASS {name}")
    except TimeoutException as error:
        raise AssertionError(f"画面待機がタイムアウトしました: {error}") from error
    finally:
        if driver is not None:
            if offline:
                try:
                    driver.execute_cdp_cmd(
                        "Network.emulateNetworkConditions",
                        {"offline": False, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1},
                    )
                except Exception:
                    pass
            driver.quit()
        if server_running:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)


if __name__ == "__main__":
    run()
