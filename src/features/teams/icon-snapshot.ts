import { teamIconSize } from "../../../shared/team-icon";
import { postBannerUrl } from "../../../shared/post-banner";
import { RequestError } from "../../lib/api";

export async function snapshotTeamIcon(
  file: File | null,
  url: string,
  signal: AbortSignal,
): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = teamIconSize;
  const context = canvas.getContext("2d");
  try {
    if (!context) throw new Error();
    if (file) {
      if (
        !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
        file.size > 2 * 1024 * 1024
      )
        throw new Error();
      const image = await createImageBitmap(file, {
        resizeWidth: teamIconSize,
        resizeHeight: teamIconSize,
      });
      try {
        signal.throwIfAborted();
        context.drawImage(image, 0, 0);
      } finally {
        image.close();
      }
    } else {
      const source = postBannerUrl(url);
      if (!source) throw new Error();
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.referrerPolicy = "no-referrer";
      const cancel = () => image.removeAttribute("src");
      signal.addEventListener("abort", cancel, { once: true });
      try {
        image.src = source;
        await image.decode();
        signal.throwIfAborted();
        context.drawImage(image, 0, 0, teamIconSize, teamIconSize);
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    }
    const pixels = context.getImageData(0, 0, teamIconSize, teamIconSize).data;
    return btoa(String.fromCharCode(...pixels));
  } catch {
    signal.throwIfAborted();
    throw new RequestError("team_icon");
  }
}
