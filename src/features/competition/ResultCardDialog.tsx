import { useEffect, useState } from "react";
import { Copy, Download } from "lucide-react";
import { Alert, Dialog, Loading } from "../../components/ui";
import { useLocale } from "../../i18n";
import {
  canvasBlob,
  renderResultCard,
  resultCardHeight,
  resultCardWidth,
  type ResultCardData,
} from "./result-card";

type Card = { blob: Blob; url: string };

export function ResultCardDialog({
  data,
  close,
}: {
  data: ResultCardData;
  close: () => void;
}) {
  const { t } = useLocale();
  const [card, setCard] = useState<Card | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  useEffect(() => {
    let active = true;
    const canvas = document.createElement("canvas");
    renderResultCard(canvas, data)
      .then(() => canvasBlob(canvas))
      .then((blob) => {
        if (active) setCard({ blob, url: canvas.toDataURL("image/png") });
      })
      .catch(() => {
        if (active) setError("result_card_failed");
      });
    return () => {
      active = false;
    };
  }, [data]);
  async function copyImage() {
    if (!card) return;
    setCopied("");
    setError("");
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": card.blob }),
      ]);
      setCopied("resultCard.copied");
    } catch {
      setError("result_card_clipboard");
    }
  }
  return (
    <Dialog
      title={t("resultCard.title")}
      close={close}
      className="result-card-dialog"
    >
      <div className="form-stack">
        <div className="result-card-preview">
          {card ? (
            <img
              src={card.url}
              width={resultCardWidth}
              height={resultCardHeight}
              alt={t("resultCard.alt", {
                a: data.teamA.name,
                b: data.teamB.name,
                score: `${data.teamA.score}:${data.teamB.score}`,
              })}
            />
          ) : (
            !error && <Loading />
          )}
        </div>
        <p className="muted">{t("resultCard.help")}</p>
        <Alert code={error} />
        <Alert code={copied} success />
        <div className="button-row">
          <a
            className={`button${card ? "" : " is-disabled"}`}
            href={card?.url}
            download={`cgp-match-${data.id.replace(/[^a-z0-9-]+/gi, "-")}.png`}
            aria-disabled={!card}
            onClick={(event) => {
              if (!card) event.preventDefault();
            }}
          >
            <Download size={16} aria-hidden="true" />
            {t("resultCard.download")}
          </a>
          <button
            className="button button-secondary"
            disabled={!card}
            onClick={() => void copyImage()}
          >
            <Copy size={16} aria-hidden="true" />
            {t("resultCard.copyImage")}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
