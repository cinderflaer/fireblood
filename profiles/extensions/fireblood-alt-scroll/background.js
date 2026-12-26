browser.runtime.onMessage.addListener(async (msg) => {
  if (!msg || (msg.dir !== 1 && msg.dir !== -1)) return;
  const tabs = await browser.tabs.query({ currentWindow: true, hidden: false });
  if (tabs.length < 2) return;
  const cur = tabs.findIndex((t) => t.active);
  if (cur < 0) return;
  const next = (cur + msg.dir + tabs.length) % tabs.length;
  await browser.tabs.update(tabs[next].id, { active: true });
});
