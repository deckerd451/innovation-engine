// Run from repo root with external Playwright and CHROMIUM_PATH.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const origin = "https://enrollment.test";
const fixture = name => fs.readFileSync("scripts/tests/fixtures/" + name + ".js", "utf8");

async function run(browser, kind) {
  const p = await browser.newPage({ serviceWorkers: "block" });
  p.setDefaultTimeout(7000);
  await p.route("**/*", r => {
    const u = new URL(r.request().url());
    if (u.origin !== origin) return r.abort();
    if (u.pathname.endsWith("/supabaseClient.js")) {
      return r.fulfill({ contentType: "application/javascript", body:
        "export const supabase=window.supabase; export default supabase;" });
    }
    const file = path.resolve("." + u.pathname);
    if (!file.startsWith(process.cwd() + "/") || !fs.existsSync(file) ||
        !fs.statSync(file).isFile()) return r.abort();
    return r.fulfill({ path: file });
  });
  await p.addInitScript({ content: fixture("fake-supabase") + `
    const session = { access_token:"fixture", user:{ id:"auth-me", email:"member@example.test" } };
    const kind = ${JSON.stringify(kind)};
    const seed = { community: kind === "fresh" ? [] : [{
      id:"legacy", user_id:"auth-me", name:"Legacy", skills:"Testing",
      bio:"</textarea><img id=unsafe>", profile_completed:true, onboarding_completed:false
    }] };
    window.supabase = window.createFakeSupabase(seed, { session });
    const rpc = supabase.rpc;
    supabase.rpc = (name,args) => name === "claim_community_profile_by_email"
      ? Promise.resolve({data:null,error:null}) : rpc(name,args);
    window.completed = false;
    window.addEventListener("profile-loaded", e => {
      const row = e.detail.profile;
      if (row.onboarding_completed && row.profile_completed && row.name.trim()) window.completed = true;
    });
  ` });
  await p.goto(origin + "/index.html", {waitUntil:"domcontentloaded"});
  await p.click("#open-enrollment");
  p.on("dialog", dialog => dialog.accept());
  await p.click("#onboarding-skip");
  assert.equal(await p.evaluate(() => window.completed), false);
  await p.click("#open-enrollment");
  const next = () => p.click("#onboarding-next");
  await next();
  assert.equal(await p.locator("#unsafe").count(), 0);
  assert.equal(await p.inputValue("#onboarding-name"), kind === "fresh" ? "" : "Legacy");
  await p.fill("#onboarding-name","Synthetic member");
  await next();
  await p.fill("#onboarding-skills","Testing, Design");
  await p.click("#onboarding-back");
  assert.equal(await p.inputValue("#onboarding-name"),"Synthetic member");
  await next();
  await next();
  await p.fill("#onboarding-interests","History");
  assert.equal(await p.evaluate(() => window.completed), false);
  await next();
  await p.waitForFunction(() => window.completed);
  assert.deepEqual(await p.evaluate(() => {
    const rows = window.supabase.__db.community;
    return [rows.length, rows[0].name, rows[0].skills, rows[0].interests,
      window.currentUserProfile.id === rows[0].id, window.currentAuthUser.id === rows[0].user_id];
  }), [1,"Synthetic member","Testing, Design",["History"],true,true]);
  await p.close();
  console.log("PASS same-session enrollment",kind);
}

(async () => {
  const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH });
  try { for (const kind of ["fresh","legacy"]) await run(browser,kind); }
  finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
