import { test, expect, type Page, type Route } from "@playwright/test";

const FUTBOLISTA_UUID = "11111111-1111-4111-8111-111111111111";

async function assertNoHorizontalOverflow(page: Page, tolerancePx = 2) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth + tolerancePx);
}

async function dismissCoachSummaryIfOpen(page: Page) {
  const dialog = page.getByRole("dialog");
  try {
    await dialog.waitFor({ state: "visible", timeout: 2000 });
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden", timeout: 3000 });
  } catch {
    // Summary dialog already dismissed or not shown
  }
}

test.describe("CoachPRO / BONOBO Visual & Functional Smoke Suite", () => {
  test("Login renders without overflow at 320px/390px/1440px and toggles EN/ES", async ({
    browser,
  }) => {
    for (const vp of [
      { width: 320, height: 667 },
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      const context = await browser.newContext({ viewport: vp });
      const page = await context.newPage();
      await page.goto("/");
      await expect(page.getByRole("heading", { name: /Sign in to BONOBO/i })).toBeVisible();
      await assertNoHorizontalOverflow(page);

      await page.getByRole("button", { name: "ES", exact: true }).click();
      await expect(page.getByRole("heading", { name: /Inicia sesión en BONOBO/i })).toBeVisible();

      await page.getByRole("button", { name: "EN", exact: true }).click();
      await expect(page.getByRole("heading", { name: /Sign in to BONOBO/i })).toBeVisible();
      await context.close();
    }
  });

  test("Mobile 390x844: Unread badge -> deep-link -> read receipt & UUID check-in survive reload + comma decimal NumericField", async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();

    const todayIso = new Date().toISOString().slice(0, 10);
    let serverMessages = [
      {
        id: "msg-coach-uuid-1",
        conversationId: `conv-${FUTBOLISTA_UUID}`,
        senderId: "usr-coach-1",
        senderName: "Emilio Pazos",
        senderRole: "coach",
        recipientId: "usr-athlete-1",
        content: "Warm up well before squats today!",
        timestamp: `${todayIso} 09:00`,
        isRead: false,
      },
    ];
    let serverCheckIns: Array<Record<string, unknown>> = [];
    let patchReadCount = 0;

    await page.route("**/api/bootstrap", async (route: Route) => {
      const upstream = await route.fetch();
      const json = await upstream.json();
      if (json?.data?.state) {
        const currentUid = json.data.state.users?.[0]?.id || "usr-athlete-1";
        serverMessages = serverMessages.map((m) => ({
          ...m,
          recipientId: m.senderRole === "coach" ? currentUid : m.recipientId,
        }));
        if (Array.isArray(json.data.state.athletes) && json.data.state.athletes.length > 0) {
          json.data.state.athletes[0].id = FUTBOLISTA_UUID;
        }
        json.data.state.messages = serverMessages;
        json.data.state.checkIns = serverCheckIns;
      }
      await route.fulfill({
        status: upstream.status(),
        contentType: "application/json",
        body: JSON.stringify(json),
      });
    });

    await page.route("**/api/messages", async (route: Route) => {
      const method = route.request().method();
      if (method === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: { messages: serverMessages } }),
        });
        return;
      }
      if (method === "PATCH") {
        patchReadCount += 1;
        serverMessages = serverMessages.map((m) =>
          m.senderRole === "coach" ? { ...m, isRead: true } : m
        );
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: { updatedCount: 1 } }),
        });
        return;
      }
      await route.continue();
    });

    await page.route("**/api/check-ins", async (route: Route) => {
      if (route.request().method() === "POST") {
        const payload = route.request().postDataJSON() || {};
        const saved = {
          id: `chk-${Date.now()}`,
          athleteId: FUTBOLISTA_UUID,
          date: `${todayIso}T10:00:00.000Z`,
          readinessScore: payload.readinessScore ?? 8,
          sorenessScore: payload.sorenessScore ?? 2,
          fatigueLevel: payload.fatigueLevel ?? "low",
          sleepHours: payload.sleepHours ?? 7.5,
          hasInjury: Boolean(payload.hasInjury),
        };
        serverCheckIns = [saved];
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: saved }),
        });
        return;
      }
      await route.continue();
    });

    // Sign in as Athlete Pablo Pazos
    await page.goto("/");
    await page.locator("#email").fill("p.pablopazos@gmail.com");
    await page.locator("#password").fill("password123");
    await page.getByRole("button", { name: /Sign in to Athlete Space/i }).click();

    const coachBottomTab = page.getByRole("tab", { name: /Coach tab/i });
    await expect(coachBottomTab).toBeVisible();
    await expect(coachBottomTab).toContainText("1");
    await assertNoHorizontalOverflow(page);

    // Bell shows unread coach message & waiting daily check-in before actions
    const bellBtn = page.getByRole("button", { name: /Workout reminders/i });
    await bellBtn.click();
    await expect(page.getByText(/1 unread message from Emilio Pazos/i)).toBeVisible();
    await expect(page.getByText(/Daily check-in still waiting/i)).toBeVisible();
    await page.keyboard.press("Escape");

    // Tapping Coach[1] smart deep-links directly into Coach Chat and marks read
    await coachBottomTab.click();
    const coachChatSubtab = page.getByRole("tab", { name: /Coach Chat/i });
    await expect(coachChatSubtab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("Warm up well before squats today!")).toBeVisible();

    const chatInput = page.locator('input[name="chatMessage"]');
    await expect(chatInput).toBeVisible();
    const box = await chatInput.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(844);

    await expect(coachBottomTab).not.toContainText("1");
    expect(patchReadCount).toBeGreaterThanOrEqual(1);

    // Reload and confirm read receipt persists (Coach badge stays cleared)
    await page.reload();
    await expect(coachBottomTab).toBeVisible();
    await expect(coachBottomTab).not.toContainText("1");

    // Navigate to Coach -> Recovery, log check-in, reload, and confirm Bell clears waiting check-in
    await coachBottomTab.click();
    await page.getByRole("tab", { name: /Recovery/i }).click();
    await assertNoHorizontalOverflow(page);
    await page.getByRole("button", { name: /Submit Check-In/i }).click();
    await expect(page.getByText(/Synced with Emilio Pazos/i)).toBeVisible();

    await page.reload();
    await bellBtn.click();
    await expect(page.getByText(/Daily check-in still waiting/i)).toHaveCount(0);
    await expect(page.getByText(/1 unread message from Emilio Pazos/i)).toHaveCount(0);
    await page.keyboard.press("Escape");

    // NumericField comma-decimal check inside Quick Logger on 390x844
    await page.getByRole("tab", { name: /Path tab/i }).click();
    await page.getByRole("button", { name: /Log Another Exercise/i }).click();
    await page.getByRole("group", { name: /Prescribed movements/i }).locator("button").first().click();

    const weightField = page.getByRole("textbox", { name: /Weight in kg/i });
    await expect(weightField).toBeVisible();
    await weightField.click();
    await weightField.fill("72,5");
    await expect(weightField).toHaveValue("72.5");

    await context.close();
  });

  test("Desktop 1440x900 Coach: Unread thread sorted first with preview + scroll-to-latest pill", async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    const todayIso = new Date().toISOString().slice(0, 10);
    const coachId = "usr-coach-1";
    const heavyHistoryMessages = Array.from({ length: 18 }, (_, i) => ({
      id: `hist-${i}`,
      conversationId: "conv-ath-2",
      senderId: i % 2 === 0 ? coachId : "ath-2",
      senderName: i % 2 === 0 ? "Emilio Pazos" : "Miguel Gandara",
      senderRole: i % 2 === 0 ? "coach" : "athlete",
      recipientId: i % 2 === 0 ? "ath-2" : coachId,
      content: `Historical check-in note #${i + 1} for progression tracking.`,
      timestamp: `${todayIso} 08:${String(i).padStart(2, "0")}`,
      isRead: true,
    }));

    const coachMessages = [
      ...heavyHistoryMessages,
      {
        id: "unread-ath-5",
        conversationId: "conv-ath-5",
        senderId: "ath-5",
        senderName: "Miguel López",
        senderRole: "athlete",
        recipientId: coachId,
        content: "Shoulder feels tight after warmups",
        timestamp: `${todayIso} 10:15`,
        isRead: false,
      },
    ];

    await page.route("**/api/bootstrap", async (route: Route) => {
      const upstream = await route.fetch();
      const json = await upstream.json();
      if (json?.data?.state) {
        json.data.state.messages = coachMessages;
      }
      await route.fulfill({
        status: upstream.status(),
        contentType: "application/json",
        body: JSON.stringify(json),
      });
    });

    await page.route("**/api/messages", async (route: Route) => {
      if (route.request().method() === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: { messages: coachMessages } }),
        });
        return;
      }
      if (route.request().method() === "PATCH") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: { updatedCount: 1 } }),
        });
        return;
      }
      await route.continue();
    });

    await page.goto("/");
    await page.getByRole("radio", { name: /Coach/i }).click();
    await page.locator("#email").fill("pazosseoaneemilio@gmail.com");
    await page.locator("#password").fill("password123");
    await page.getByRole("button", { name: /Sign in to Coach Console/i }).click();

    await dismissCoachSummaryIfOpen(page);
    const msgTab = page.getByRole("tab", { name: /Athlete Messages/i });
    await expect(msgTab).toBeVisible();
    await expect(msgTab).toContainText("1");
    await msgTab.click();

    await assertNoHorizontalOverflow(page);

    // Unread thread (Miguel López) is sorted to the top with live message preview
    const threadList = page.getByRole("tablist", { name: "Athlete threads" });
    const firstThread = threadList.getByRole("tab").first();
    await expect(firstThread).toContainText("Miguel López");
    await expect(firstThread).toContainText("Shoulder feels tight after warmups");

    // Select Miguel Gandara (18 messages), scroll up, and verify scroll-to-latest pill appears & works
    await threadList.getByRole("tab", { name: /Miguel Gandara/i }).click();
    const messagesLog = page.getByLabel(/Conversation messages/i);
    await expect(
      messagesLog.getByText("Historical check-in note #18 for progression tracking.")
    ).toBeVisible();

    await messagesLog.evaluate((container) => {
      container.scrollTop = 0;
      container.dispatchEvent(new Event("scroll", { bubbles: true }));
    });

    const jumpBtn = page.getByRole("button", { name: /Scroll to latest messages/i });
    await expect(jumpBtn).toBeVisible();
    await jumpBtn.click();
    await expect(jumpBtn).toHaveCount(0);

    await context.close();
  });

  test("Verin FC Sunday RPE: Verin FC athlete submits on Sunday, RcTraining hidden, Coach audits & copies WhatsApp", async ({
    browser,
  }) => {
    // 1) Verin FC Athlete on Sunday (390x844)
    const verinCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const verinPage = await verinCtx.newPage();

    let savedSubmission: Record<string, unknown> | null = null;
    await verinPage.route("**/api/sunday-rpe", async (route: Route) => {
      if (route.request().method() === "GET") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: {
              eligible: true,
              clubName: "Verin FC",
              isSunday: true,
              todayIso: "2026-12-20",
              activeSundayDate: "2026-12-20",
              minutesUntilCutoff: 120,
              submission: savedSubmission,
              pendingFines: [],
            },
          }),
        });
        return;
      }
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON() || {};
        savedSubmission = {
          id: "srpe-e2e-1",
          athleteId: "usr-athlete-1",
          athleteName: "Pablo Pazos",
          squad: "Verin FC",
          sundayDate: "2026-12-20",
          rpeScore: body.rpeScore ?? 8,
          sessionType: body.sessionType ?? "match",
          notes: body.notes,
          submittedAt: "2026-12-20T21:59:00.000Z",
        };
        await route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ success: true, data: { submission: savedSubmission } }),
        });
        return;
      }
      await route.continue();
    });

    await verinPage.goto("/");
    await verinPage.locator("#email").fill("p.pablopazos@gmail.com");
    await verinPage.locator("#password").fill("password123");
    await verinPage.getByRole("button", { name: /Sign in to Athlete Space/i }).click();

    await expect(
      verinPage.getByRole("heading", { name: /Submit Sunday RPE — Avoid Club Tax/i })
    ).toBeVisible();
    await verinPage.getByRole("group", { name: "Sunday RPE score" }).getByRole("button", { name: "8", exact: true }).click();
    await verinPage.getByRole("button", { name: /Submit Sunday RPE/i }).click();
    await expect(verinPage.getByText(/Sunday RPE Submitted ✓ — Tax Avoided/i)).toBeVisible();

    await verinPage.reload();
    await expect(verinPage.getByText(/Sunday RPE Submitted ✓ — Tax Avoided/i)).toBeVisible();
    await verinCtx.close();

    // 2) RcTraining Athlete sees zero Sunday RPE gate
    const rcCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const rcPage = await rcCtx.newPage();
    await rcPage.goto("/");
    await rcPage.locator("#email").fill("pablosalgadoalvar@gmail.com");
    await rcPage.locator("#password").fill("password123");
    await rcPage.getByRole("button", { name: /Sign in to Athlete Space/i }).click();
    await expect(rcPage.getByRole("tab", { name: /Path tab/i })).toBeVisible();
    await expect(rcPage.getByTestId("verin-sunday-rpe-region")).toHaveCount(0);
    await rcCtx.close();

    // 3) Coach Dashboard Verin FC Sunday Compliance + Audit + WhatsApp Copy (1440x900)
    const coachCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const coachPage = await coachCtx.newPage();
    await coachPage.goto("/");
    await coachPage.getByRole("radio", { name: /Coach/i }).click();
    await coachPage.locator("#email").fill("pazosseoaneemilio@gmail.com");
    await coachPage.locator("#password").fill("password123");
    await coachPage.getByRole("button", { name: /Sign in to Coach Console/i }).click();

    await dismissCoachSummaryIfOpen(coachPage);
    const complianceSection = coachPage.getByRole("region", {
      name: /Verin FC Sunday RPE Compliance/i,
    });
    await expect(complianceSection).toBeVisible();
    await expect(complianceSection).toContainText(/completed the list/i);
    await expect(complianceSection).toContainText(/These players didn't complete/i);
    await expect(complianceSection).not.toContainText("Pablo Salgado");

    await complianceSection.getByRole("button", { name: /Run Cutoff Audit/i }).click();
    await expect(complianceSection.getByText("Tax Pending").first()).toBeVisible();
    await complianceSection.getByRole("button", { name: "Mark Paid" }).first().click();
    await expect(complianceSection.getByText("Paid ✓").first()).toBeVisible();

    await complianceSection.getByRole("button", { name: /Copy for WhatsApp/i }).click();
    await expect(complianceSection.getByText(/Copied for WhatsApp ✓/i)).toBeVisible();
    const clipboardText = await coachPage.evaluate(() => navigator.clipboard.readText());
    expect(clipboardText).toContain("completed the list");
    expect(clipboardText).toContain("These players didn't complete");
    expect(clipboardText).not.toContain("Pablo Salgado");

    await coachCtx.close();
  });
});
