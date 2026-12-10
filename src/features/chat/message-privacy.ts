import type { Message } from "../../../shared/contracts";

export function erasedWithPeer(message: Message, viewerId: string) {
  return (
    message.senderId !== viewerId || message.clientId.startsWith("review:")
  );
}
