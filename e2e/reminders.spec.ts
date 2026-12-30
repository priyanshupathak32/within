import { account, expect, heading, send, test } from "./helpers";

test.use({ serviceWorkers: "allow" });
test.skip(({ browserName }) => browserName !== "chromium", "Only Chromium lets a test grant notifications and deliver one");

test("turning reminders on, choosing when, a notice arriving, and signing out", async ({ page, context }) => {
  await account(page);
  // There is no push service here, so the browser's part of signing up is played by the page.
  await page.addInitScript(() => {
    const at = "https://fcm.googleapis.com/fcm/send/test-" + Math.random();
    const make = () => ({ endpoint: at, toJSON: () => ({ keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } }), unsubscribe: async () => { localStorage.removeItem("fake-push"); return true; } });
    PushManager.prototype.getSubscription = async () => (localStorage.getItem("fake-push") ? make() : null) as any;
    PushManager.prototype.subscribe = async (o: any) => {
      if (o.applicationServerKey.length !== 65) throw new Error("not a key");
      localStorage.setItem("fake-push", "1");
      return make() as any;
    };
  });
  await context.grantPermissions(["notifications"]);
  await page.goto("/app/settings");
  await page.getByRole("button", { name: "Turn on reminders" }).click();
  await expect(page.getByText("Reminders are on for this device.")).toBeVisible();
  await page.getByLabel("When").selectOption({ label: "3 days before" });
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("When")).toHaveValue("3");
  expect((await send(page, "GET", "/me/reminders")).days).toBe(3);

  const cdp = await context.newCDPSession(page);
  const id = new Promise<string>((ok) => cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => e.registrations[0] && ok(e.registrations[0].registrationId)));
  await cdp.send("ServiceWorker.enable");
  await cdp.send("ServiceWorker.deliverPushMessage", { origin: "http://localhost:3200", registrationId: await id, data: JSON.stringify({ title: "Rent is due tomorrow", body: "₹20,000", url: "/app/loans" }) });
  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => [n.title, n.body, n.data]));
  await expect.poll(shown).toEqual([["Rent is due tomorrow", "₹20,000", "/app/loans"]]);

  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByText("Reminders are off for this device.")).toBeVisible();
  await page.getByRole("button", { name: "Turn on reminders" }).click();
  await expect(page.getByLabel("When")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL("/");
  expect(await page.evaluate(() => [localStorage.getItem("reminders"), localStorage.getItem("fake-push")])).toEqual([null, null]);
});

test("a device that has blocked notifications is told what to do", async ({ page }) => {
  await account(page);
  await page.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "denied" }));
  await page.goto("/app/settings");
  await expect(heading(page, "Reminders")).toBeVisible();
  await expect(page.getByText("Notifications from Within are blocked on this device.")).toBeVisible();
});
