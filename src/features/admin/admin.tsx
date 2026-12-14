import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, Search } from "lucide-react";
import { AdminDisputesTab } from "../extensions/checkin";
import { CommandCenter, type AdminTab } from "./CommandCenter";
import { PostEditorFields, PostPreview } from "./PostEditor";
import { postTagKeys } from "../news/slides";
import type {
  AdminAction,
  AdminUser,
  Post,
  PostCover,
  PostTag,
  Report,
  TeamSummary,
  TeamsResponse,
} from "../../../shared/contracts";
import {
  reviewMessageMaxLength,
  reviewMessageMinLength,
  validReviewMessage,
} from "../../../shared/review-message";
import { TeamIcon } from "../teams/team-icon";
import {
  getDurationHours,
  SanctionDuration,
  SanctionExpiry,
} from "../moderation/Sanction";
import { gameLabels } from "../showcase/format";
import { json, RequestError } from "../../lib/api";
import {
  POST_BANNER_URL_MAX_LENGTH,
  postBannerUrl,
} from "../../../shared/post-banner";
import { retainedPlayerName, useLocale } from "../../i18n";
import { useSession } from "../../app/contexts";
import {
  Avatar,
  Dialog,
  Alert,
  useAction,
  Loading,
  PageHeading,
} from "../../components/ui";

interface AdminPageResponse {
  users?: AdminUser[];
  reports?: Report[];
  posts?: Post[];
  actions?: AdminAction[];
  nextCursor: string | null;
}

const actionLabels = {
  ban: "admin.action.user_banned",
  unban: "admin.action.user_unbanned",
  resolve_report: "admin.action.report_resolved",
  review_notice: "admin.action.review_notice",
  approve_team: "admin.action.team_approved",
  reject_team: "admin.action.team_rejected",
} as const;

export function AdminPage() {
  const { t, date } = useLocale();
  const { request, account, localDev } = useSession();
  const [tab, setTab] = useState<AdminTab>("users");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [pendingTeams, setPendingTeams] = useState<TeamSummary[]>([]);
  const [actions, setActions] = useState<AdminAction[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [moderation, setModeration] = useState<{
    user?: AdminUser;
    report?: Report;
  } | null>(null);
  const [postEditor, setPostEditor] = useState<{
    id?: string;
    title: string;
    body: string;
    bannerUrl: string;
    originalBannerUrl?: string;
    previewBannerUrl?: string;
    tag: PostTag;
    cover: PostCover;
  } | null>(null);
  const [postDeleteId, setPostDeleteId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [reviewUser, setReviewUser] = useState<AdminUser | null>(null);
  const [reviewMeeting, setReviewMeeting] = useState("");
  const [reviewMessage, setReviewMessage] = useState("");
  const reviewMessageValid = validReviewMessage(reviewMessage);
  const reviewAttempt = useRef<{
    requestId: string;
    meetingAt: string;
    message: string;
  } | null>(null);
  const action = useAction();
  const moreAction = useAction();
  const pageEpoch = useRef(0);
  const bannerInput = postEditor?.bannerUrl.trim();
  const bannerUrl = postBannerUrl(bannerInput);
  const invalidBanner = Boolean(bannerInput && !bannerUrl);
  function resetPage() {
    pageEpoch.current++;
    setLoading(true);
    setError("");
    action.setError("");
    moreAction.setError("");
    setPostDeleteId(null);
    setUsers([]);
    setReports([]);
    setPosts([]);
    setPendingTeams([]);
    setActions([]);
    setCursor(null);
  }
  function openTab(value: AdminTab) {
    if (tab === value) return;
    resetPage();
    setTab(value);
  }
  function refreshPage() {
    resetPage();
    setRevision((value) => value + 1);
  }
  const endpoint =
    tab === "users"
      ? `/admin/users?q=${encodeURIComponent(query)}`
      : tab === "reports"
        ? `/admin/reports?status=${status}`
        : tab === "posts"
          ? "/admin/posts"
          : tab === "teams"
            ? "/admin/teams/pending"
            : "/admin/actions";
  useEffect(() => {
    if (tab === "disputes") return;
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        request<AdminPageResponse & TeamsResponse>(endpoint, {
          signal: controller.signal,
        })
          .then((result) => {
            if (controller.signal.aborted) return;
            setUsers(result.users || []);
            setReports(result.reports || []);
            setPosts(result.posts || []);
            setPendingTeams(result.teams || []);
            setActions(result.actions || []);
            setCursor(result.nextCursor ?? null);
          })
          .catch((failure) => {
            if (!controller.signal.aborted)
              setError(
                failure instanceof RequestError ? failure.code : "generic",
              );
          })
          .finally(() => {
            if (!controller.signal.aborted) setLoading(false);
          });
      },
      query && tab === "users" ? 250 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [endpoint, query, revision, request, tab]);
  async function more() {
    if (!cursor) return;
    const currentEpoch = pageEpoch.current;
    const separator = endpoint.includes("?") ? "&" : "?";
    const result = await request<AdminPageResponse & TeamsResponse>(
      `${endpoint}${separator}cursor=${encodeURIComponent(cursor)}`,
    );
    if (currentEpoch !== pageEpoch.current) return;
    setUsers((current) => [...current, ...(result.users || [])]);
    setReports((current) => [...current, ...(result.reports || [])]);
    setPosts((current) => [...current, ...(result.posts || [])]);
    setPendingTeams((current) => [...current, ...(result.teams || [])]);
    setActions((current) => [...current, ...(result.actions || [])]);
    setCursor(result.nextCursor);
  }
  function openPostEditor(post?: Post) {
    action.setError("");
    setPostDeleteId(null);
    setPostEditor(
      post
        ? {
            id: post.id,
            title: post.title,
            body: post.body,
            bannerUrl: post.bannerUrl ?? "",
            originalBannerUrl: post.bannerUrl ?? "",
            tag: post.tag,
            cover: post.cover,
          }
        : {
            title: "",
            body: "",
            bannerUrl: "",
            tag: "update",
            cover: "hex",
          },
    );
  }
  function changeBanner(value: string) {
    if (postEditor)
      setPostEditor({
        ...postEditor,
        bannerUrl: value,
        previewBannerUrl: undefined,
      });
  }
  function submitPost(event: FormEvent) {
    event.preventDefault();
    if (!postEditor || invalidBanner) return;
    void action.run(async () => {
      const payload = {
        title: postEditor.title,
        body: postEditor.body,
        tag: postEditor.tag,
        cover: postEditor.cover,
        bannerUrl:
          (bannerUrl ?? "") === postEditor.originalBannerUrl
            ? undefined
            : (bannerUrl ?? ""),
      };
      if (postEditor.id)
        await request(`/admin/posts/${postEditor.id}`, json("PATCH", payload));
      else await request("/admin/posts", json("POST", payload));
      setPostEditor(null);
      refreshPage();
    }, "admin.postSaved");
  }
  function submitModeration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const durationHours = getDurationHours(event.currentTarget);
    void action.run(async () => {
      if (moderation?.user) {
        const { id, bannedAt, bannedUntil } = moderation.user;
        const payload = bannedAt
          ? {
              reason,
              expectedBannedAt: bannedAt,
              expectedBannedUntil: bannedUntil,
            }
          : { reason, durationHours };
        try {
          await request(
            `/admin/users/${id}/${bannedAt ? "unban" : "ban"}`,
            json("POST", payload),
          );
        } catch (failure) {
          if (failure instanceof RequestError && failure.status === 409) {
            refreshPage();
            throw new RequestError("ban_changed", 409);
          }
          throw failure;
        }
      } else if (moderation?.report)
        await request(
          `/admin/reports/${moderation.report.id}/resolve`,
          json("POST", { reason }),
        );
      setModeration(null);
      setReason("");
      refreshPage();
    });
  }
  async function decideTeam(team: TeamSummary, decision: "approve" | "reject") {
    const { name, tag, game, iconPixels, captainId } = team;
    try {
      await request(
        `/admin/teams/${team.id}/${decision}`,
        json("POST", { name, tag, game, iconPixels, captainId }),
      );
    } catch (failure) {
      if (failure instanceof RequestError && failure.status === 409) {
        refreshPage();
        throw new RequestError("team_submission_changed", 409);
      }
      throw failure;
    }
    refreshPage();
  }
  return (
    <div className="page-container admin-page">
      <PageHeading eyebrow="admin.label" title="admin.title" />
      {localDev && (
        <div className="demo-banner">
          <div>
            <strong>{t("admin.demoSeed")}</strong>
            <p className="muted">{t("admin.demoSeedHelp")}</p>
          </div>
          <button
            className="button button-small"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                await request("/admin/demo-seed", json("POST", {}));
                refreshPage();
              }, "admin.demoSeedDone")
            }
          >
            {t("admin.demoSeed")}
          </button>
        </div>
      )}
      <CommandCenter revision={revision} open={openTab} />
      <div className="tabs admin-tabs">
        {(
          ["users", "reports", "posts", "teams", "audit", "disputes"] as const
        ).map((value) => (
          <button
            className={tab === value ? "active" : ""}
            onClick={() => openTab(value)}
            key={value}
          >
            {t(`admin.${value}`)}
          </button>
        ))}
      </div>
      {tab === "disputes" ? (
        <section className="panel admin-disputes">
          <AdminDisputesTab />
        </section>
      ) : (
        <section className="panel admin-panel">
          <div className="admin-toolbar">
            {tab === "users" ? (
              <label className="input-with-icon">
                <Search size={18} />
                <input
                  placeholder={t("admin.search")}
                  aria-label={t("admin.search")}
                  maxLength={64}
                  value={query}
                  onChange={(event) => {
                    resetPage();
                    setQuery(event.target.value);
                  }}
                />
              </label>
            ) : tab === "reports" ? (
              <label className="inline-label">
                {t("admin.status")}
                <select
                  value={status}
                  onChange={(event) => {
                    resetPage();
                    setStatus(event.target.value as "open" | "resolved");
                  }}
                >
                  <option value="open">{t("admin.open")}</option>
                  <option value="resolved">{t("admin.resolved")}</option>
                </select>
              </label>
            ) : tab === "posts" ? (
              <button
                className="button button-small"
                onClick={() => openPostEditor()}
                disabled={action.busy}
              >
                {t("admin.newPost")}
              </button>
            ) : tab === "teams" ? (
              <h2>{t("admin.pendingTeams")}</h2>
            ) : (
              <h2>{t("admin.audit")}</h2>
            )}
            <button
              className="button button-secondary button-small"
              onClick={refreshPage}
              disabled={action.busy}
            >
              {t("common.refresh")}
            </button>
          </div>
          {loading ? (
            <Loading />
          ) : error ? (
            <Alert code={error} />
          ) : tab === "users" ? (
            users.length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{t("admin.users")}</th>
                      <th>{t("admin.status")}</th>
                      <th>{t("admin.role")}</th>
                      <th>{t("admin.joined")}</th>
                      <th>{t("common.actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((user) => (
                      <tr key={user.id}>
                        <td>
                          <span className="table-user">
                            <Avatar name={user.username} />
                            <strong>
                              {user.bannedAt ? (
                                user.username
                              ) : (
                                <Link to={`/players/${user.id}`}>
                                  {user.username}
                                </Link>
                              )}
                            </strong>
                          </span>
                        </td>
                        <td>
                          <span
                            className={`status-pill ${user.bannedAt ? "status-banned" : ""}`}
                          >
                            {t(user.bannedAt ? "admin.banned" : "admin.active")}
                          </span>
                          {user.bannedAt && (
                            <SanctionExpiry expiresAt={user.bannedUntil} />
                          )}
                        </td>
                        <td>
                          {t(user.isAdmin ? "admin.admin" : "admin.member")}
                        </td>
                        <td>{date(user.createdAt)}</td>
                        <td>
                          {!user.isAdmin && user.id !== account!.id && (
                            <div className="button-row">
                              <button
                                className="button button-secondary button-small"
                                onClick={() => {
                                  action.setError("");
                                  setModeration({ user });
                                  setReason("");
                                }}
                              >
                                {t(user.bannedAt ? "admin.unban" : "admin.ban")}
                              </button>
                              {!user.bannedAt && (
                                <button
                                  className="button button-secondary button-small"
                                  onClick={() => {
                                    reviewAttempt.current = null;
                                    setReviewUser(user);
                                    setReviewMeeting("");
                                    setReviewMessage("");
                                  }}
                                >
                                  {t("admin.reviewPlayer")}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="empty-table">{t("admin.noUsers")}</p>
            )
          ) : tab === "posts" ? (
            posts.length ? (
              <div className="report-list">
                {posts.map((post) => {
                  const bannerSrc = postBannerUrl(post.bannerUrl);
                  return (
                    <article className="report-card" key={post.id}>
                      <header>
                        <div>
                          <span className="post-tag-chip">
                            {t(postTagKeys[post.tag])}
                          </span>
                          <strong>{post.title}</strong>
                          <small>
                            {retainedPlayerName(post.authorUsername, t)} ·{" "}
                            {date(post.createdAt)}
                            {post.updatedAt !== post.createdAt
                              ? ` · ${t("admin.postEdited", { date: date(post.updatedAt) })}`
                              : ""}
                          </small>
                        </div>
                      </header>
                      {bannerSrc && (
                        <img className="post-banner" src={bannerSrc} alt="" />
                      )}
                      <p className="user-content">{post.body}</p>
                      <div className="button-row">
                        <button
                          className="button button-secondary button-small"
                          onClick={() => openPostEditor(post)}
                          disabled={action.busy}
                        >
                          {t("admin.editPost")}
                        </button>
                        <button
                          className="button button-secondary button-small"
                          onClick={() => {
                            setPostDeleteId(post.id);
                            void action.run(async () => {
                              await request(
                                `/admin/posts/${post.id}`,
                                json("DELETE"),
                              );
                              refreshPage();
                            }, "admin.postDeleted");
                          }}
                          disabled={action.busy}
                        >
                          {t("admin.deletePost")}
                        </button>
                      </div>
                      <Alert
                        code={postDeleteId === post.id ? action.error : ""}
                      />
                    </article>
                  );
                })}
              </div>
            ) : (
              <p className="empty-table">{t("admin.noPosts")}</p>
            )
          ) : tab === "teams" ? (
            pendingTeams.length ? (
              <div className="entity-list">
                {pendingTeams.map((team) => (
                  <article className="entity-card" key={team.id}>
                    <TeamIcon pixels={team.iconPixels} tag={team.tag} />
                    <div>
                      <strong>{team.name}</strong>
                      <small>
                        {team.game && `${gameLabels[team.game]} · `}
                        {team.captainUsername
                          ? t("teams.captain", { name: team.captainUsername })
                          : t("teams.captainUnavailable")}{" "}
                        · {date(team.createdAt)}
                      </small>
                      <div className="button-row">
                        <button
                          className="button button-small"
                          disabled={action.busy}
                          onClick={() =>
                            void action.run(
                              () => decideTeam(team, "approve"),
                              "admin.teamApproved",
                            )
                          }
                        >
                          {t("admin.approveTeam")}
                        </button>
                        <button
                          className="button button-secondary button-small"
                          disabled={action.busy}
                          onClick={() =>
                            void action.run(
                              () => decideTeam(team, "reject"),
                              "admin.teamRejected",
                            )
                          }
                        >
                          {t("admin.rejectTeam")}
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="empty-table">{t("admin.noPendingTeams")}</p>
            )
          ) : tab === "reports" ? (
            reports.length ? (
              <div className="report-list">
                {reports.map((report) => (
                  <article className="report-card" key={report.id}>
                    <header>
                      <div>
                        <strong>
                          {retainedPlayerName(report.reportedUsername, t)}
                        </strong>
                        <small>
                          {t("admin.reportedBy", {
                            name: retainedPlayerName(
                              report.reporterUsername,
                              t,
                            ),
                          })}
                        </small>
                      </div>
                      <time dateTime={report.createdAt}>
                        {date(report.createdAt, {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </time>
                    </header>
                    <p className="user-content">{report.reason}</p>
                    <details className="report-evidence">
                      <summary>
                        {t("admin.evidence")}
                        <ChevronDown size={16} />
                      </summary>
                      {report.evidence.map((message) => (
                        <blockquote key={message.id}>
                          <strong>{message.username}</strong>
                          <p className="user-content">{message.body}</p>
                          <time dateTime={message.createdAt}>
                            {date(message.createdAt, {
                              dateStyle: "short",
                              timeStyle: "short",
                            })}
                          </time>
                        </blockquote>
                      ))}
                    </details>
                    {report.status === "open" ? (
                      <button
                        className="button button-secondary button-small"
                        onClick={() => {
                          action.setError("");
                          setModeration({ report });
                          setReason("");
                        }}
                      >
                        {t("admin.resolve")}
                      </button>
                    ) : (
                      <div className="report-resolution">
                        <span className="status-pill">
                          {t("admin.resolved")}
                        </span>
                        <p className="user-content">{report.resolution}</p>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <p className="empty-table">{t("admin.noReports")}</p>
            )
          ) : actions.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t("admin.action")}</th>
                    <th>{t("admin.actor")}</th>
                    <th>{t("admin.target")}</th>
                    <th>{t("admin.reason")}</th>
                    <th>{t("admin.date")}</th>
                  </tr>
                </thead>
                <tbody>
                  {actions.map((item) => (
                    <tr key={item.id}>
                      <td>
                        {t(actionLabels[item.action])}
                        {item.action === "ban" && (
                          <SanctionExpiry expiresAt={item.expiresAt} />
                        )}
                      </td>
                      <td>{retainedPlayerName(item.actorUsername, t)}</td>
                      <td>
                        {item.team?.exists ? (
                          <Link to={`/teams/${item.team.id}`}>
                            {item.team.name} [{item.team.tag}]
                          </Link>
                        ) : item.team ? (
                          `${item.team.name} [${item.team.tag}]`
                        ) : item.targetUsername === null ? (
                          t("common.none")
                        ) : (
                          retainedPlayerName(item.targetUsername, t)
                        )}
                      </td>
                      <td className="user-content">
                        {item.reason ?? t("common.none")}
                      </td>
                      <td>
                        {date(item.createdAt, {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="empty-table">{t("admin.noAudit")}</p>
          )}
          {cursor && (
            <button
              className="button button-secondary load-more"
              disabled={moreAction.busy}
              onClick={() => void moreAction.run(more)}
            >
              {t("common.more")}
            </button>
          )}
          <Alert code={moreAction.error} />
          {tab === "teams" && <Alert code={action.error} />}
          <Alert success code={action.success} />
        </section>
      )}
      {postEditor && (
        <Dialog
          title={t(postEditor.id ? "admin.editPost" : "admin.newPost")}
          close={() => {
            if (!action.busy) setPostEditor(null);
          }}
          className="post-editor-dialog"
        >
          <form className="form-stack" onSubmit={submitPost}>
            <label>
              {t("admin.postTitle")}
              <input
                required
                maxLength={120}
                value={postEditor.title}
                onChange={(event) =>
                  setPostEditor({ ...postEditor, title: event.target.value })
                }
              />
            </label>
            <label>
              {t("admin.postBody")}
              <textarea
                rows={6}
                required
                maxLength={4000}
                value={postEditor.body}
                onChange={(event) =>
                  setPostEditor({ ...postEditor, body: event.target.value })
                }
              />
            </label>
            <PostEditorFields
              tag={postEditor.tag}
              cover={postEditor.cover}
              change={(next) => setPostEditor({ ...postEditor, ...next })}
            />
            <label>
              {t("admin.postBanner")}
              <input
                type="url"
                inputMode="url"
                maxLength={POST_BANNER_URL_MAX_LENGTH}
                placeholder="https://"
                aria-invalid={invalidBanner}
                value={postEditor.bannerUrl}
                onChange={(event) => changeBanner(event.target.value)}
              />
              <small>{t("admin.postBannerHelp")}</small>
            </label>
            {bannerInput ? (
              <div className="post-banner-preview">
                <p className="muted">
                  {t(
                    bannerUrl
                      ? "admin.postBannerReady"
                      : "admin.postBannerInvalid",
                  )}
                </p>
                <div className="button-row">
                  {bannerUrl && (
                    <button
                      type="button"
                      className="button button-secondary button-small"
                      disabled={Boolean(postEditor.previewBannerUrl)}
                      onClick={() =>
                        setPostEditor({
                          ...postEditor,
                          previewBannerUrl: bannerUrl,
                        })
                      }
                    >
                      {t("admin.postBannerPreview")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    onClick={() => changeBanner("")}
                  >
                    {t("admin.postBannerClear")}
                  </button>
                </div>
              </div>
            ) : null}
            <PostPreview
              title={postEditor.title}
              body={postEditor.body}
              tag={postEditor.tag}
              cover={postEditor.cover}
              bannerUrl={postEditor.previewBannerUrl ?? null}
            />
            <Alert code={action.error} />
            <div className="button-row">
              <button
                type="button"
                className="button button-secondary"
                disabled={action.busy}
                onClick={() => setPostEditor(null)}
              >
                {t("common.cancel")}
              </button>
              <button
                className="button"
                disabled={action.busy || invalidBanner}
              >
                {t(action.busy ? "common.saving" : "common.save")}
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {moderation && (
        <Dialog
          title={
            moderation.user
              ? t(
                  moderation.user.bannedAt
                    ? "admin.confirmUnban"
                    : "admin.confirmBan",
                  { name: moderation.user.username },
                )
              : t("admin.resolve")
          }
          close={() => {
            if (!action.busy) setModeration(null);
          }}
          className="moderation-dialog"
        >
          <p className="muted">
            {t(
              moderation.user
                ? moderation.user.bannedAt
                  ? "admin.unbanHelp"
                  : "admin.banHelp"
                : "admin.resolveHelp",
            )}
          </p>
          <form className="form-stack" onSubmit={submitModeration}>
            {moderation.user &&
              (moderation.user.bannedAt ? (
                <SanctionExpiry expiresAt={moderation.user.bannedUntil} />
              ) : (
                <SanctionDuration />
              ))}
            <label>
              {t(moderation.report ? "admin.resolveNote" : "admin.reason")}
              <textarea
                rows={4}
                required
                minLength={3}
                maxLength={1000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <Alert code={action.error} />
            <div className="button-row">
              <button
                type="button"
                className="button button-secondary"
                disabled={action.busy}
                onClick={() => setModeration(null)}
              >
                {t("common.cancel")}
              </button>
              <button
                className="button"
                disabled={action.busy || action.error === "ban_changed"}
              >
                {t(
                  moderation.user
                    ? moderation.user.bannedAt
                      ? "admin.unban"
                      : "admin.ban"
                    : "admin.resolve",
                )}
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {reviewUser && (
        <Dialog
          title={t("admin.reviewPlayer")}
          close={() => {
            if (!action.busy) setReviewUser(null);
          }}
        >
          <form
            className="form-stack"
            onSubmit={(event) => {
              event.preventDefault();
              if (!reviewMessageValid) return;
              void action.run(async () => {
                const meetingAt = new Date(`${reviewMeeting}Z`).toISOString();
                let attempt = reviewAttempt.current;
                if (
                  !attempt ||
                  attempt.meetingAt !== meetingAt ||
                  attempt.message !== reviewMessage
                ) {
                  attempt = {
                    requestId: crypto.randomUUID(),
                    meetingAt,
                    message: reviewMessage,
                  };
                  reviewAttempt.current = attempt;
                }
                await request(
                  `/admin/users/${reviewUser.id}/review`,
                  json("POST", attempt),
                );
                setReviewUser(null);
                refreshPage();
              }, "admin.reviewSent");
            }}
          >
            <p className="muted">{reviewUser.username}</p>
            <label>
              {t("admin.reviewMeeting")}
              <input
                type="datetime-local"
                required
                value={reviewMeeting}
                onChange={(event) => setReviewMeeting(event.target.value)}
              />
            </label>
            <label>
              {t("admin.reviewMessage")}
              <textarea
                rows={4}
                required
                aria-describedby="review-message-help"
                aria-invalid={Boolean(reviewMessage) && !reviewMessageValid}
                value={reviewMessage}
                onChange={(event) => setReviewMessage(event.target.value)}
              />
            </label>
            <small id="review-message-help">
              {t("admin.reviewMessageHelp", {
                min: reviewMessageMinLength,
                max: reviewMessageMaxLength,
              })}
            </small>
            <Alert code={action.error} />
            <div className="button-row">
              <button
                type="button"
                className="button button-secondary"
                disabled={action.busy}
                onClick={() => setReviewUser(null)}
              >
                {t("common.cancel")}
              </button>
              <button
                className="button"
                disabled={action.busy || !reviewMessageValid}
              >
                {t(action.busy ? "common.saving" : "admin.reviewPlayer")}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
