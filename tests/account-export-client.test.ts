import { afterEach, expect, it, vi } from "vitest";
import { accountArchive } from "../src/lib/account-export";
import { fetchApi } from "../src/lib/api";

const cursor = {
  token: "1".repeat(64),
  linksAfter: 0,
  membershipsAfter: 0,
  messagesAfter: 100,
};

function page(body: string, more = false) {
  return Response.json({
    version: 1,
    account: { username: "SyntheticPlayer" },
    ...(more
      ? { gameAccounts: [{ provider: "steam", displayName: "Entry" }] }
      : {}),
    faceitLinks: [],
    teamMemberships: [],
    messages: [{ conversation: "one", body }],
    ...(more ? { continuation: cursor } : {}),
  });
}

function throttled(seconds: string) {
  return Response.json(
    { error: { code: "RATE_LIMITED" } },
    {
      status: 429,
      headers: { "Retry-After": seconds },
    },
  );
}

function responses(...sequence: Response[]) {
  const calls =
    vi.fn<(url: string, options: RequestInit) => Promise<Response>>();
  for (const response of sequence) calls.mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", calls);
  return calls;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("resumes a rate-limited archive from the same cursor without repeating the password or earlier rows", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const calls = responses(page("First", true), throttled("3"), page("Last"));
  const file = accountArchive(
    fetchApi,
    "example",
    new AbortController().signal,
  );
  await vi.advanceTimersByTimeAsync(2999);
  expect(calls).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  const archive = JSON.parse(await (await file).text());
  expect(archive.gameAccounts).toEqual([
    { provider: "steam", displayName: "Entry" },
  ]);
  expect(archive.messages).toEqual([
    { conversation: "one", body: "First" },
    { conversation: "one", body: "Last" },
  ]);
  expect(
    calls.mock.calls.map(([, options]) => JSON.parse(String(options.body))),
  ).toEqual([{ currentPassword: "example" }, cursor, cursor]);
  expect(archive).not.toHaveProperty("continuation");
});

it("cancels the backoff without retrying when the request signal ends", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const calls = responses(page("First", true), throttled("60"));
  const controller = new AbortController();
  const file = accountArchive(fetchApi, "example", controller.signal);
  await vi.advanceTimersByTimeAsync(10);
  expect(calls).toHaveBeenCalledTimes(2);
  const aborted = expect(file).rejects.toMatchObject({ name: "AbortError" });
  controller.abort();
  await aborted;
  await vi.advanceTimersByTimeAsync(60000);
  expect(calls).toHaveBeenCalledTimes(2);
});

it("ends before an expired grant and never retries a password submission", async () => {
  const calls = responses(
    page("First", true),
    throttled("3600"),
    throttled("1"),
  );
  const download = () =>
    accountArchive(fetchApi, "example", new AbortController().signal);
  await expect(download()).rejects.toMatchObject({ code: "RATE_LIMITED" });
  await expect(download()).rejects.toMatchObject({ code: "RATE_LIMITED" });
  expect(calls).toHaveBeenCalledTimes(3);
});
