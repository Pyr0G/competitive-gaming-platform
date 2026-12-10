import { useEffect, useState } from "react";
import { useSession } from "../../app/contexts";
import { RequestError } from "../../lib/api";

type NewsRequest<T> =
  | { status: "loading" }
  | { status: "ready"; data: T }
  | { status: "error"; error: RequestError };

export function useNewsRequest<T>(path: string) {
  const { request } = useSession();
  const [state, setState] = useState<NewsRequest<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    request<T>(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setState({ status: "ready", data });
      })
      .catch((failure) => {
        if (!controller.signal.aborted)
          setState({
            status: "error",
            error:
              failure instanceof RequestError
                ? failure
                : new RequestError("generic"),
          });
      });
    return () => controller.abort();
  }, [path, request, attempt]);
  function retry() {
    setState({ status: "loading" });
    setAttempt((value) => value + 1);
  }
  return { state, retry };
}
