export const teamIconSize = 32;
const encodedLength = 4 * Math.ceil((teamIconSize * teamIconSize * 4) / 3);

export function validTeamIcon(value: string): boolean {
  return (
    value.length === encodedLength && /^[A-Za-z0-9+/]+[AQgw]==$/.test(value)
  );
}
