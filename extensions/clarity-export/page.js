// Clarity 보고서 화면에서 START부터 오늘까지의 기록을 CSV로 내보낸다.
(async () => {
  if (window.__clarityExport) return;
  window.__clarityExport = true;

  /** 내보낼 첫날. 월은 0부터 센다(10 = 11월). */
  const START = new Date(2026, 10, 13);
  /** Clarity가 한 번에 받는 최대 기간. 시작일과 종료일을 포함한다. */
  const MAX_DAYS = 90;

  const BAR = ".date-range-picker__bar", POPUP = ".date-range-picker__popup-container";
  const DURATION = ".date-range-picker__time-duration", EXPORT = ".report-icon-bar__export-icon-button";
  const SUBMIT = 'export-dialog [name="submitExport"]', DIALOG = ".dialog-window--show";
  const CLOSE = `${DIALOG} .modal-dialog__upper-right-close-button`;

  const $ = (selector) => document.querySelector(selector);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const label = (d) => `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}.`;

  const banner = document.createElement("div");
  banner.id = "clarity-export-status";
  banner.setAttribute("role", "status");
  banner.style.cssText = "position:fixed;left:16px;bottom:16px;z-index:2147483647;max-width:360px;padding:12px 16px;" +
    "border-radius:8px;background:#222;color:#fff;font:14px/1.5 sans-serif;box-shadow:0 2px 12px rgba(0,0,0,.4)";
  document.body.append(banner);
  const say = (text) => { banner.textContent = text; };

  /** 조건이 holdMs 동안 계속 참일 때까지 기다린다. */
  async function until(what, ok, { holdMs = 0, timeoutMs = 60_000 } = {}) {
    let since = null;
    for (let waited = 0; waited <= timeoutMs; waited += 100) {
      if (!ok()) since = null;
      else {
        since ??= waited;
        if (waited - since >= holdMs) return;
      }
      await sleep(100);
    }
    throw new Error(`${what} 단계에서 화면이 응답하지 않습니다`);
  }

  function ranges(today) {
    const out = [];
    for (let from = START; from <= today; from = addDays(from, MAX_DAYS)) {
      const last = addDays(from, MAX_DAYS - 1);
      out.push([from, last < today ? last : today]);
    }
    return out;
  }

  async function exportRange(from, to) {
    // 서머타임이 있어도 날짜 수가 맞도록 반올림한다.
    const days = Math.round((to - from) / 86_400_000) + 1;
    if (!$(POPUP)) $(BAR).click();
    await until("날짜 범위 열기", () => $(`${POPUP} [name="end_date"]`)?._flatpickr);
    for (const [name, date] of [["start_date", from], ["end_date", to]]) {
      const picker = $(`${POPUP} [name="${name}"]`)._flatpickr;
      picker.setDate(date, true);
      picker.close();
    }
    await sleep(300);
    $(`${POPUP} button.ok`).click();
    // 확인을 누른 직후에는 이전 보고서가 잠깐 남아 있다. 새 보고서가 자리 잡을 때까지 기다린다.
    await until("날짜 범위 적용", () =>
      !$(POPUP) && $(EXPORT) && $(DURATION)?.textContent.replace(/\D/g, "") === String(days), { holdMs: 2000 });

    $(EXPORT).click();
    await until("내보내기 팝업 열기", () => $(SUBMIT));
    $(SUBMIT).click();
    await until("CSV 내보내기", () => $(DIALOG) && !$(SUBMIT));
    await sleep(2000);
    $(CLOSE)?.click();
    await until("팝업 닫기", () => !$(DIALOG));
  }

  try {
    say("보고서가 열리기를 기다립니다.");
    await until("보고서 열기", () => $(BAR) && $(EXPORT), { holdMs: 1000 });
    const now = new Date();
    const list = ranges(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
    for (const [i, [from, to]] of list.entries()) {
      say(`내보내는 중 (${i + 1}/${list.length}): ${label(from)} ~ ${label(to)}`);
      await exportRange(from, to);
    }
    say(`완료: CSV ${list.length}개를 내보냈습니다. Health Data Export 폴더를 확인하세요.`);
  } catch (e) {
    console.error(e);
    say(`중단: ${e.message}. 확장 프로그램 아이콘을 다시 누르세요.`);
  }
})();
