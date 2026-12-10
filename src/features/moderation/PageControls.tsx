import { useLocale } from "../../i18n";

interface PageControlsProps {
  error: string;
  nextCursor: string | null;
  loading: boolean;
  retry: () => void;
  loadMore: () => void;
}

export function PageControls({
  error,
  nextCursor,
  loading,
  retry,
  loadMore,
}: PageControlsProps) {
  const { t } = useLocale();
  if (!error && !nextCursor) return null;
  return (
    <button
      className="button button-secondary load-more"
      disabled={loading}
      onClick={error ? retry : loadMore}
    >
      {t(error ? "common.retry" : "common.more")}
    </button>
  );
}
