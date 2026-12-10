const notices = {
  en: (name: string, meeting: string) =>
    `CGP review notice for ${name}. Meeting (UTC): ${meeting}.`,
  pl: (name: string, meeting: string) =>
    `Powiadomienie CGP o weryfikacji gracza ${name}. Termin spotkania (UTC): ${meeting}.`,
};

export function reviewNotice(
  recipient: { username: string; language: "en" | "pl"; locale: string },
  meetingAt: string,
  message: string,
): string {
  const meeting = new Intl.DateTimeFormat(recipient.locale, {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(meetingAt));
  return `${notices[recipient.language](recipient.username, meeting)} ${message}`;
}
