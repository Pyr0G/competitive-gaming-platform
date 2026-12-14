export const accountPrivacyEn = {
  "privacySettings.title": "Account privacy",
  "privacySettings.info": "Both actions require your current password.",
  "privacySettings.policy": "Privacy policy and private requests",
  "privacySettings.export": "Download my data",
  "privacySettings.exportHelp":
    "Your JSON file includes your account details, gaming profile, linked game accounts, FACEIT link history, team memberships and messages you wrote. Conversation labels are anonymous. Other players’ messages and private moderation records are excluded.",
  "privacySettings.downloaded": "Your account download is ready.",
  "privacySettings.delete": "Delete my account",
  "privacySettings.confirm": "Permanently delete my account",
  "privacySettings.identity":
    "Deleting {username} is immediate and permanent. CGP signs you out on all devices, removes your profile and contact details, and disconnects FACEIT.",
  "privacySettings.chat":
    "Your messages become “Message deleted.” Other participants keep their own messages. Moderators can keep evidence from reported conversations until 90 days after final closure, or longer under a documented, time-limited hold.",
  "privacySettings.teams":
    "You leave your teams. If you captain a team, you can arrange a handover on its team page first. A solo team disbands. A team with remaining members keeps its roster and needs a moderator to complete any outstanding handover.",
  "privacySettings.beforeDelete":
    "Download any data you want to keep before confirming.",
  "privacySettings.deleted": "Your CGP account has been deleted.",
  "error.export_expired":
    "This download request has expired or was replaced. Enter your password to start a new download.",
} as const;

export const accountPrivacyPl: Record<keyof typeof accountPrivacyEn, string> = {
  "privacySettings.title": "Prywatność konta",
  "privacySettings.info": "Obie czynności wymagają podania obecnego hasła.",
  "privacySettings.policy": "Polityka prywatności i prywatne wnioski",
  "privacySettings.export": "Pobierz moje dane",
  "privacySettings.exportHelp":
    "Plik JSON zawiera dane konta, profil gracza, powiązane konta gier, historię powiązań z FACEIT, informacje o członkostwie w drużynach i wysłane przez Ciebie wiadomości. Rozmowy mają anonimowe oznaczenia. Wiadomości innych graczy i poufne dane moderacji są wyłączone z eksportu.",
  "privacySettings.downloaded": "Dane konta są gotowe do pobrania.",
  "privacySettings.delete": "Usuń moje konto",
  "privacySettings.confirm": "Trwale usuń moje konto",
  "privacySettings.identity":
    "Konto {username} zostanie natychmiast i trwale usunięte. CGP wyloguje Cię ze wszystkich urządzeń, usunie Twój profil i dane kontaktowe oraz odłączy FACEIT.",
  "privacySettings.chat":
    "W miejscu Twoich wiadomości pojawi się „Wiadomość usunięta”. Rozmówcy zachowają własne wiadomości. Moderatorzy mogą przechowywać dowody ze zgłoszonych rozmów przez 90 dni od ostatecznego zamknięcia sprawy. Przedłużenie tego okresu wymaga udokumentowania powodu i wyznaczenia nowego terminu.",
  "privacySettings.teams":
    "Opuścisz swoje drużyny. Jeśli jesteś kapitanem, możesz wcześniej uzgodnić przekazanie funkcji na stronie drużyny. Jednoosobowa drużyna zostanie rozwiązana. Jeśli inni członkowie pozostają, drużyna zachowa skład, a niedokończone przekazanie funkcji będzie wymagało pomocy moderatora.",
  "privacySettings.beforeDelete":
    "Przed potwierdzeniem pobierz dane, które chcesz zachować.",
  "privacySettings.deleted": "Twoje konto CGP zostało usunięte.",
  "error.export_expired":
    "Wniosek o pobranie danych wygasł lub został zastąpiony kolejnym. Wpisz hasło, aby ponownie pobrać dane.",
};
