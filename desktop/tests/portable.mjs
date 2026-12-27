import assert from "node:assert/strict";
import accuracy from "../../rust/tests/accuracy-cases.json" with { type: "json" };
import { chromium } from "playwright-core";

const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const upload = async (data) => {
    await click("导入数据");
    await page.locator("input[type=file]").setInputFiles({
      name: "test.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(`date,distance_m,duration_s\n${data}`),
    });
  };
  await page.goto(
    new URL("../../dist/portable/index.html", import.meta.url).href,
  );
  await page.locator(".km").waitFor();
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
  }
  await click("配速");
  await page.locator(".dot").first().click();
  await page.getByText("跑步详情").waitFor();
  await page.keyboard.press("Escape");
  await upload("2026-01-01,3000,600\n2026-01-10,5000,900");
  await click("确认导入");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.reload();
  assert.match(await page.locator(".km").textContent(), /8\.00/);
  await upload("2026-01-10,5000,900");
  await page.getByText(/相同的 1 条/).waitFor();
  await click("确认导入");
  await click("编辑学期目标");
  await page.locator("input[name=from]").fill("2026-01-05");
  await page.locator("input[name=to]").fill("2026-01-10");
  await page.locator("input[name=km]").fill("10");
  await click("保存目标");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await page.locator(".ring strong").textContent(), "50%");
  for (const { row, error } of accuracy) {
    await click("导入数据");
    await page.locator("input[type=file]").setInputFiles({
      name: "records.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify([{ distance: 1005, costTime: 300 }, row]),
      ),
    });
    if (error) {
      const alert = await page.getByRole("alert").textContent();
      assert.ok(alert.includes("第 2 条") && alert.includes(error), alert);
    } else await page.locator(".review").waitFor();
    await page.keyboard.press("Escape");
    assert.match(await page.locator(".km").textContent(), /8\.00/);
  }
  await upload("bad,1,1");
  await page.getByRole("alert").waitFor();
  await page.keyboard.press("Escape");
  await click("运动记录");
  assert.equal(await page.locator(".record").count(), 2);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    click("导出 CSV"),
  ]);
  assert.equal(await download.failure(), null);
  await page.setViewportSize({ width: 320, height: 740 });
  await upload("2026-01-10,5000,900\n2026-01-10,5000,900\n,1000,300");
  await page.getByText(/1 条缺少日期/).waitFor();
  await page.getByText(/文件内有 1 条/).waitFor();
  assert.ok(
    await page
      .locator("dialog")
      .evaluate((el) => el.scrollWidth === el.clientWidth),
  );
  await page.getByText(/跳过 1 条 · 导入后共 4 条/).waitFor();
  await page.getByLabel("保留第 1 条").check();
  await click("替换");
  await page.getByText(/导入后共 3 条/).waitFor();
  await click("合并");
  await page.getByText(/导入后共 5 条/).waitFor();
  await click("全部跳过");
  await click("全部保留");
  await click("确认导入");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.reload();
  assert.match(await page.locator(".km").textContent(), /19\.00/);
  await upload(",1000,300");
  await page.getByText(/跳过 0 条 · 导入后共 6 条/).waitFor();
  await page.keyboard.press("Escape");
  await upload("2026-01-10,9999,3000");
  await click("替换");
  await click("确认导入");
  await page.getByText("还差 1 米").waitFor();
  assert.equal(await page.locator(".ring strong").textContent(), "99%");
  await upload("2026-01-10,1005,300");
  await click("替换");
  await click("确认导入");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.match(await page.locator(".km").textContent(), /1\.01/);
  await page.locator(".dot").first().click();
  await page.getByText("原始里程 1005 米").waitFor();
  await page.keyboard.press("Escape");
  await upload("2026-01-10,2000,719\n2026-01-09,14100,4200");
  await click("替换");
  await click("确认导入");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await click("配速");
  assert.match(await page.locator(".point b").textContent(), /6′00″/);
  await click("编辑学期目标");
  await page.locator("input[name=km]").fill("16.1");
  await click("保存目标");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await page.locator(".ring strong").textContent(), "100%");
  await page.getByText("已完成学期目标").waitFor();
  const large = Array.from(
    { length: 50000 },
    (_, i) => `${new Date(86400000 * i).toISOString().slice(0, 10)},1000,300`,
  ).join("\n");
  await upload(large);
  await click("替换");
  await click("确认导入");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.ok((await page.locator(".point").count()) <= 8);
  const dot = page.locator(".dot.on");
  await dot.focus();
  await page.keyboard.press("Home");
  assert.match(await dot.getAttribute("aria-label"), /1970-01-01/);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.getByRole("dialog").getByText("1970-01-02").waitFor();
  await page.keyboard.press("Escape");
  const bad = await page.evaluate(() => {
    const key = "stride.journal.1";
    const snapshot = JSON.parse(localStorage.getItem(key));
    snapshot.rows[0].date = "invalid";
    localStorage.setItem(key, JSON.stringify(snapshot));
    return localStorage.getItem(key);
  });
  await page.reload();
  await page.getByText(/未覆盖原记录/).waitFor();
  assert.equal(
    await page.evaluate(() => localStorage.getItem("stride.journal.1")),
    bad,
  );
  console.log("Portable UI checks passed");
} finally {
  await browser.close();
}
