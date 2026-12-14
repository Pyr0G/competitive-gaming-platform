import {
  postCovers,
  postTags,
  type PostCover,
  type PostTag,
} from "../../../shared/contracts";
import { ArtBackdrop } from "../../components/art/ArtBackdrop";
import { useLocale } from "../../i18n";
import { NewsCover, newsTone } from "../news/NewsCover";
import { postTagKeys, postThemes } from "../news/slides";

export function PostEditorFields({
  tag,
  cover,
  change,
}: {
  tag: PostTag;
  cover: PostCover;
  change: (next: { tag?: PostTag; cover?: PostCover }) => void;
}) {
  const { t } = useLocale();
  return (
    <>
      <fieldset className="post-tag-picker">
        <legend>{t("admin.postTag")}</legend>
        {postTags.map((item) => (
          <label
            key={item}
            className={`post-tag-option tone-${newsTone(postThemes[item])}${tag === item ? " is-selected" : ""}`}
          >
            <input
              type="radio"
              name="post-tag"
              checked={tag === item}
              onChange={() => change({ tag: item })}
            />
            {t(postTagKeys[item])}
          </label>
        ))}
      </fieldset>
      <fieldset className="post-cover-picker">
        <legend>{t("admin.postCover")}</legend>
        {postCovers.map((item) => (
          <label
            key={item}
            className={`post-cover-option${cover === item ? " is-selected" : ""}`}
          >
            <input
              type="radio"
              name="post-cover"
              checked={cover === item}
              onChange={() => change({ cover: item })}
            />
            <span className="post-cover-thumb">
              <ArtBackdrop variant={item} tone={newsTone(postThemes[tag])} />
            </span>
            <small>{t(`admin.cover.${item}`)}</small>
          </label>
        ))}
      </fieldset>
    </>
  );
}

export function PostPreview({
  title,
  body,
  tag,
  cover,
  bannerUrl,
}: {
  title: string;
  body: string;
  tag: PostTag;
  cover: PostCover;
  bannerUrl: string | null;
}) {
  const { t, date } = useLocale();
  const theme = postThemes[tag];
  const excerpt = body.length > 190 ? `${body.slice(0, 187)}…` : body;
  return (
    <section className="post-preview" aria-label={t("admin.postPreview")}>
      <span className="post-preview-label">{t("admin.postPreview")}</span>
      <div className={`post-preview-card tone-${newsTone(theme)}`}>
        <NewsCover theme={theme} cover={cover} bannerUrl={bannerUrl} />
        <div className="news-main-shade" />
        <div className="post-preview-copy">
          <div className="news-main-top">
            <span className="news-tag">{t(postTagKeys[tag])}</span>
            <small>{date(new Date().toISOString())}</small>
          </div>
          <strong>{title || t("admin.postPreviewTitle")}</strong>
          <p>{excerpt || t("admin.postPreviewBody")}</p>
        </div>
      </div>
    </section>
  );
}
