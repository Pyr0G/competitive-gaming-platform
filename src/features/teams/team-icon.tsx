import { useEffect, useRef } from "react";
import { teamIconSize, validTeamIcon } from "../../../shared/team-icon";

export function TeamIcon({
  pixels,
  tag,
}: {
  pixels: string | null;
  tag?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = ref.current?.getContext("2d");
    if (!pixels || !validTeamIcon(pixels) || !context) return;
    const rgba = Uint8ClampedArray.from(atob(pixels), (char) =>
      char.charCodeAt(0),
    );
    context.putImageData(new ImageData(rgba, teamIconSize, teamIconSize), 0, 0);
  }, [pixels]);
  return (
    <>
      {pixels && validTeamIcon(pixels) && (
        <canvas
          aria-hidden="true"
          ref={ref}
          className="team-icon"
          width={teamIconSize}
          height={teamIconSize}
        />
      )}
      {tag && <span className="team-tag">{tag}</span>}
    </>
  );
}
