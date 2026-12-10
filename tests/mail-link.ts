export function mailLink(body: string) {
  const match = body.match(/https?:\/\/[^\s<>"]+#token=[0-9a-f]{64}/);
  if (!match) throw new Error("Expected an account link in the local mailbox");
  return new URL(match[0]);
}
