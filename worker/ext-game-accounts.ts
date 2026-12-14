import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  gameAccountProviders,
  riotRegions,
  type GameAccountProvider,
  type GameAccountResponse,
  type OwnGameAccountsResponse,
  type PlayerGameAccountsResponse,
} from "../shared/game-accounts";
import {
  csrfGuard,
  fail,
  readJson,
  requestKey,
  requireAuth,
  throttle,
  type AppEnv,
} from "./core";
import {
  lookupProfile,
  normalizeIdentifier,
  verifySteam,
} from "./game-account-providers";
import {
  findOwn,
  listOwn,
  listVerified,
  markVerified,
  removeAccount,
  saveAccount,
  syncAccount,
  toOwn,
  toPublic,
  verificationCode,
  verifiedByOther,
  writeState,
  type GameAccountRow,
} from "./game-account-store";
import { providerMode } from "./integrations";

const linkSchema = z
  .object({
    provider: z.enum(gameAccountProviders),
    identifier: z.string().min(2).max(120),
    region: z.enum(riotRegions).optional(),
  })
  .strict();

const providerParam = z.enum(gameAccountProviders);

export const gameAccountsRouter = new Hono<AppEnv>();

function owner(c: Context<AppEnv>) {
  return { id: c.get("account").id, session: c.get("session").token_hash };
}

function routeProvider(c: Context<AppEnv>): GameAccountProvider {
  const parsed = providerParam.safeParse(c.req.param("provider"));
  if (!parsed.success) fail(404, "NOT_FOUND");
  return parsed.data;
}

async function stored(
  c: Context<AppEnv>,
  provider: GameAccountProvider,
): Promise<GameAccountRow> {
  const row = await findOwn(c.env.DB, owner(c).id, provider);
  if (!row) fail(404, "NOT_FOUND");
  if (row.source !== providerMode(c.env, provider)) {
    if (row.source === "live") fail(503, "SERVICE_UNAVAILABLE");
    fail(409, "GAME_ACCOUNT_RELINK_REQUIRED");
  }
  return row;
}

async function writeFailed(
  c: Context<AppEnv>,
  row: GameAccountRow,
): Promise<never> {
  const state = await writeState(c.env.DB, row, owner(c).session);
  if (!state?.active) fail(401, "UNAUTHENTICATED");
  if (state.linked && row.provider === "faceit" && row.source === "live")
    fail(409, "GAME_ACCOUNT_FACEIT_LINK_REQUIRED");
  fail(409, "GAME_ACCOUNT_CHANGED");
}

async function respond(c: Context<AppEnv>, row: GameAccountRow) {
  const response: GameAccountResponse = { account: await toOwn(row) };
  return c.json(response);
}

function uniqueViolation(error: unknown) {
  return (
    error instanceof Error && /UNIQUE constraint failed/i.test(error.message)
  );
}

gameAccountsRouter.get("/account/game-accounts", requireAuth, async (c) => {
  const { id } = owner(c);
  await throttle(c, `game-accounts:own:${id}`, 120, 60);
  const result = await listOwn(c.env.DB, id);
  const response: OwnGameAccountsResponse = {
    accounts: await Promise.all(result.results.map(toOwn)),
    modes: {
      faceit: providerMode(c.env, "faceit"),
      steam: providerMode(c.env, "steam"),
      riot: providerMode(c.env, "riot"),
    },
  };
  return c.json(response);
});

gameAccountsRouter.post(
  "/account/game-accounts",
  requireAuth,
  csrfGuard,
  async (c) => {
    const { id, session } = owner(c);
    await throttle(c, `game-accounts:link:${id}`, 20, 3600);
    const body = await readJson(c, linkSchema);
    const identifier = normalizeIdentifier(body.provider, body.identifier);
    if (!identifier) fail(400, "INVALID_INPUT");
    const region = body.provider === "riot" ? (body.region ?? "europe") : null;
    const result = await lookupProfile(c.env, {
      provider: body.provider,
      identifier,
      region,
    });
    if (result.source !== providerMode(c.env, body.provider))
      fail(404, "GAME_ACCOUNT_NOT_FOUND");
    if (
      await verifiedByOther(
        c.env.DB,
        id,
        body.provider,
        result.data.externalId,
        result.source,
      )
    )
      fail(409, "GAME_ACCOUNT_TAKEN");
    try {
      const row = await saveAccount(c.env.DB, {
        userId: id,
        sessionHash: session,
        provider: body.provider,
        lookup: identifier,
        region,
        profile: result.data,
        source: result.source,
        fetchedAt: result.fetchedAt,
      });
      if (!row) fail(401, "UNAUTHENTICATED");
      const response: GameAccountResponse = { account: await toOwn(row) };
      return c.json(response, 201);
    } catch (error) {
      if (uniqueViolation(error)) fail(409, "GAME_ACCOUNT_TAKEN");
      throw error;
    }
  },
);

gameAccountsRouter.post(
  "/account/game-accounts/:provider/verify",
  requireAuth,
  csrfGuard,
  async (c) => {
    const { id, session } = owner(c);
    const provider = routeProvider(c);
    await throttle(c, `game-accounts:verify:${id}`, 20, 600);
    const row = await stored(c, provider);
    if (row.verification === "verified") return respond(c, row);
    if (row.source === "live") {
      if (provider === "riot")
        fail(409, "GAME_ACCOUNT_VERIFICATION_UNAVAILABLE");
      if (provider === "steam")
        await verifySteam(
          c.env,
          row.lookup,
          row.external_id,
          await verificationCode(row.id),
        );
    }
    if (
      await verifiedByOther(c.env.DB, id, provider, row.external_id, row.source)
    )
      fail(409, "GAME_ACCOUNT_TAKEN");
    try {
      const updated = await markVerified(c.env.DB, row, session);
      if (!updated) return writeFailed(c, row);
      return respond(c, updated);
    } catch (error) {
      if (uniqueViolation(error)) fail(409, "GAME_ACCOUNT_TAKEN");
      throw error;
    }
  },
);

gameAccountsRouter.post(
  "/account/game-accounts/:provider/sync",
  requireAuth,
  csrfGuard,
  async (c) => {
    const { id, session } = owner(c);
    const provider = routeProvider(c);
    await throttle(c, `game-accounts:sync:${id}`, 30, 3600);
    const row = await stored(c, provider);
    const result = await lookupProfile(
      c.env,
      { provider, identifier: row.lookup, region: row.region },
      true,
    );
    if (result.source !== row.source) fail(503, "SERVICE_UNAVAILABLE");
    if (result.data.externalId !== row.external_id)
      fail(409, "GAME_ACCOUNT_CHANGED");
    const updated = await syncAccount(
      c.env.DB,
      row,
      session,
      result.data,
      result.fetchedAt,
    );
    if (!updated) return writeFailed(c, row);
    return respond(c, updated);
  },
);

gameAccountsRouter.delete(
  "/account/game-accounts/:provider",
  requireAuth,
  csrfGuard,
  async (c) => {
    const { id, session } = owner(c);
    const provider = routeProvider(c);
    await throttle(c, `game-accounts:unlink:${id}`, 30, 3600);
    const result = await removeAccount(c.env.DB, id, session, provider);
    if (result.meta.changes !== 1) fail(404, "NOT_FOUND");
    return c.json({});
  },
);

gameAccountsRouter.get("/players/:id/game-accounts", async (c) => {
  const parsed = z.uuid().safeParse(c.req.param("id"));
  if (!parsed.success) fail(404, "NOT_FOUND");
  await throttle(
    c,
    `game-accounts:public:${c.get("account")?.id ?? requestKey(c)}`,
    120,
    60,
  );
  const result = await listVerified(c.env.DB, parsed.data);
  const response: PlayerGameAccountsResponse = {
    accounts: result.results.map(toPublic),
  };
  return c.json(response);
});
