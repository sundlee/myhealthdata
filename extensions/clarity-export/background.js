// 아이콘을 누르면 Clarity를 새 탭으로 열고, 그 탭이 보고서에 도착하면 page.js를 실행한다.
// 로그인 주소(signup.dexcom.eu)에는 권한이 없다. 로그인과 보안 확인은 사용자가 직접 한다.
const ORIGIN = "https://clarity.dexcom.eu";

/**
 * 다운로드 폴더 안의 저장 폴더. 확장 프로그램은 다운로드 폴더 밖에 저장할 수 없다.
 * 그래서 이 이름의 폴더를 C:\iCloudDrive\Health Data Export로 연결해 둔다(README 참고).
 */
const FOLDER = "Health Data Export";

// Clarity에서 받은 CSV만 옮긴다. 다른 다운로드는 suggest를 부르지 않아 기본 위치에 저장된다.
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  const fromClarity = item.url.replace(/^blob:/, "").startsWith(`${ORIGIN}/`);
  if (fromClarity && /\.csv$/i.test(item.filename)) suggest({ filename: `${FOLDER}/${item.filename}`, conflictAction: "uniquify" });
});

// 로그인하는 동안 서비스 워커가 꺼질 수 있어 진행 상태를 storage.session에 둔다. 브라우저를 닫으면 지워진다.
chrome.action.onClicked.addListener(async () => {
  const tab = await chrome.tabs.create({ url: "about:blank" });
  await chrome.storage.session.set({ job: { tabId: tab.id, homeClicked: false } });
  await chrome.tabs.update(tab.id, { url: ORIGIN });
});

chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== "complete" || !tab.url) return;
  const url = new URL(tab.url);
  if (url.origin !== ORIGIN) return;
  const { job } = await chrome.storage.session.get("job");
  if (!job || job.tabId !== tabId) return;

  if (url.pathname.startsWith("/i/")) {
    await chrome.storage.session.remove("job");
    // 페이지의 달력 객체(flatpickr)를 쓰려면 MAIN에서 실행해야 한다.
    await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", files: ["page.js"] });
  } else if (url.pathname === "/" && !job.homeClicked) {
    // 한 번만 누른다. 로그인을 취소하고 돌아왔을 때 되풀이하지 않는다.
    await chrome.storage.session.set({ job: { ...job, homeClicked: true } });
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => document.querySelector('form[action^="/users/auth/"] [type="submit"]')?.click(),
    });
  }
});
