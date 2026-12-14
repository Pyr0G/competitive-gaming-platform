export const privacyContactEn = {
  "privacy.policy": "Privacy policy",
  "privacy.accountTitle": "Accounts and public profiles",
  "privacy.account":
    "CGP stores your email address, password hash and preferences in Cloudflare D1 to manage your account. CGP uses a session cookie to keep you signed in, limits requests to prevent abuse and uses Resend to deliver account emails. Your browser also remembers settings such as your language.",
  "privacy.profile":
    "Anyone can see your player ID, username, bio, join date, gaming profile, visible team memberships and tournament history. Linking game accounts is optional. CGP saves provider identifiers to check ownership and update statistics. Verified names and available statistics appear on your player card.",
  "privacy.chatTitle": "Chat and moderation",
  "privacy.chat":
    "Only participants can open a conversation. CGP stores messages as readable text, with read positions and blocks. If a player reports a message, administrators can review the reason, that message and up to five preceding messages. CGP records moderation decisions to handle disputes.",
  "privacy.steam.title": "Steam data and privacy",
  "privacy.steam.request":
    "To link your own Steam account, sign in on Steam through OpenID. Steam confirms your SteamID64. CGP never receives or stores your Steam password. Only when you link or manually refresh the account does CGP send that ID to Valve to request your profile name and publicly available CS2 hours.",
  "privacy.steam.stored":
    "CGP stores your SteamID64, name, available hours, verification status, scope of consent and times of linking, verification and synchronization in Cloudflare D1. A temporary record ties the linking request to your CGP session. CGP does not use a shared cache for Steam data.",
  "privacy.steam.storage": "Countries where CGP stores Steam data",
  "privacy.steam.unconfirmed":
    "Storage countries are unconfirmed. Live Steam linking and refresh are unavailable.",
  "privacy.steam.publicTitle": "What other players can see",
  "privacy.steam.public":
    "Your verified Steam name, available CS2 hours and last sync time are public. Changing your Steam privacy settings does not update CGP automatically. The last successful snapshot can remain visible until you refresh it, unlink Steam or delete your CGP account.",
  "privacy.steam.remove":
    "To withdraw consent, unlink Steam in Settings under Linked game accounts. Unlinking or deleting your CGP account removes the Steam link and its data from the active database. Recovery copies expire as described below. You can also use the private request form below.",
  "privacy.steam.termsTitle": "Source and terms of use",
  "privacy.steam.source":
    "Steam data comes from Valve via the Steam Web API for personal use only. CGP is independent of Valve and Steam and has no endorsement from either. CGP does not use Steam data for unsolicited marketing.",
  "privacy.steam.warranty":
    "Use the Steam API, data, branding and links as provided, at your own risk. To the extent allowed by law, Valve, game publishers, developers and suppliers give no express, implied or statutory guarantees, including accuracy, suitability, quality, title, non-infringement or uninterrupted, error-free access.",
  "privacy.steam.liability":
    "Where law permits, Valve and its suppliers exclude liability for all damages, direct or indirect, even if foreseeable, regardless of the legal basis. If you disagree with the terms or have a dispute, your sole remedy is to stop using these resources. Valve may change or end access without notice. Mandatory rights remain unaffected.",
  "privacy.steam.terms": "Steam Web API Terms of Use",
  "privacy.records":
    "A stripped account record remains for 30 days and longer while linked to a conversation, moderation decision or other record. Restrictions on reusing a FACEIT identity can last through the seven-day waiting period, an active ban or a tournament.",
  "privacy.requestData":
    "CGP keeps the request type, reply address and submission time privately until the operator closes the request. Submitting the form does not change your account or send an automatic data export.",
  "privacy.contact": "Privacy requests",
  "privacy.settingsHelp":
    "In Account Settings you can download your data or permanently delete your account using your current password.",
  "privacy.requestHelp":
    "If you cannot sign in, your account is banned, or you need a broader copy of your personal data, contact the CGP operator here. The operator will verify ownership privately before sharing data or erasing an account.",
  "privacy.kind": "Request",
  "privacy.exportRequest": "Download my data",
  "privacy.deleteRequest": "Delete my account",
  "privacy.accessRequest": "Other personal data request",
  "privacy.replyEmail": "Email where we can reach you",
  "privacy.contactSend": "Send private request",
  "privacy.contactSent":
    "Your request has been received. The operator will contact you privately.",
  "privacy.retentionTitle": "What CGP keeps after deletion",
  "privacy.retentionHelp":
    "Your profile and sign-in details are removed. Former chat partners keep their own messages and see placeholders for yours. Moderators can keep the evidence attached to an open report. CGP removes that evidence 90 days after final closure or an appeal decision, unless a documented dispute requires a time-limited hold.",
  "privacy.deletedPlayer": "Deleted player",
  "privacy.backupHelp":
    "Recovery copies expire on rotation. D1 recovery history lasts 7 days on the Free plan or 30 days on the Paid plan. After a restore, the operator reapplies deletions before reopening CGP.",
  "privacy.deletedMessage": "Message deleted",
  "privacy.closedChat":
    "This player deleted their account. You can still read your own messages.",
} as const;

export const privacyContactPl: Record<keyof typeof privacyContactEn, string> = {
  "privacy.policy": "Polityka prywatności",
  "privacy.accountTitle": "Konta i profile publiczne",
  "privacy.account":
    "Do obsługi konta CGP przechowuje w bazie Cloudflare D1 Twój adres e-mail, skrót hasła i ustawienia. Plik cookie utrzymuje sesję po zalogowaniu. CGP ogranicza liczbę żądań, aby zapobiegać nadużyciom, i wysyła wiadomości dotyczące konta za pośrednictwem Resend. Przeglądarka zapamiętuje między innymi wybrany język.",
  "privacy.profile":
    "Każdy może zobaczyć Twój identyfikator gracza, nazwę użytkownika, opis, datę dołączenia, profil gracza, widoczne członkostwa w drużynach i historię turniejów. Łączenie kont gier jest dobrowolne. CGP zapisuje identyfikatory dostawców, aby potwierdzać własność kont i aktualizować statystyki. Zweryfikowane nazwy i dostępne statystyki są widoczne na karcie gracza.",
  "privacy.chatTitle": "Czat i moderacja",
  "privacy.chat":
    "Rozmowę mogą otworzyć wyłącznie jej uczestnicy. CGP przechowuje treść wiadomości w postaci jawnej, informacje o odczytaniu i blokadach. Po zgłoszeniu administratorzy mogą sprawdzić powód zgłoszenia, wskazaną wiadomość i maksymalnie pięć poprzednich. CGP zapisuje decyzje moderatorów na potrzeby rozpatrywania sporów.",
  "privacy.steam.title": "Dane Steam i prywatność",
  "privacy.steam.request":
    "Aby połączyć własne konto Steam, zaloguj się w serwisie Steam przez OpenID. Steam potwierdzi Twój identyfikator SteamID64. CGP nigdy nie otrzymuje ani nie zapisuje hasła do Steam. Tylko gdy łączysz konto lub ręcznie odświeżasz dane, CGP przesyła identyfikator do Valve, aby pobrać nazwę profilu i publicznie dostępną liczbę godzin w CS2.",
  "privacy.steam.stored":
    "W bazie Cloudflare D1 CGP zapisuje SteamID64, nazwę, dostępną liczbę godzin, stan weryfikacji, zakres zgody oraz daty i godziny połączenia, weryfikacji i synchronizacji. Tymczasowy wpis wiąże żądanie połączenia z Twoją sesją w CGP. Dane Steam nie trafiają do współdzielonej pamięci podręcznej.",
  "privacy.steam.storage": "Kraje, w których CGP przechowuje dane Steam",
  "privacy.steam.unconfirmed":
    "Nie potwierdzono krajów przechowywania danych. Nie można połączyć konta Steam ani odświeżyć danych z serwisu Steam.",
  "privacy.steam.publicTitle": "Co widzą inni gracze",
  "privacy.steam.public":
    "Zweryfikowana nazwa profilu Steam, dostępna liczba godzin w CS2 i czas ostatniej synchronizacji są publiczne. Zmiana ustawień prywatności w Steam nie aktualizuje automatycznie profilu CGP. Ostatnie pobrane dane mogą pozostać widoczne do czasu ich odświeżenia, odłączenia Steam lub usunięcia konta CGP.",
  "privacy.steam.remove":
    "Aby wycofać zgodę, odłącz Steam w ustawieniach w sekcji „Powiązane konta gier”. Odłączenie Steam lub usunięcie konta CGP usuwa powiązanie i dane Steam z aktywnej bazy. Kopie zapasowe wygasają na zasadach opisanych poniżej. Możesz również przesłać prywatny wniosek za pomocą formularza poniżej.",
  "privacy.steam.termsTitle": "Źródło danych i warunki korzystania",
  "privacy.steam.source":
    "Dane Steam pochodzą od Valve z interfejsu Steam Web API i są przeznaczone wyłącznie do użytku osobistego. CGP działa niezależnie od Valve i Steam, bez ich rekomendacji. CGP nie wykorzystuje danych Steam do wysyłania niezamówionych treści marketingowych.",
  "privacy.steam.warranty":
    "Z interfejsu Steam API, danych, oznaczeń i odnośników korzystasz w udostępnionej postaci i na własne ryzyko. W zakresie dozwolonym prawem Valve, wydawcy, twórcy gier i dostawcy wyłączają wszelkie gwarancje wyraźne, dorozumiane i ustawowe, w tym dotyczące dokładności, przydatności, jakości, tytułu prawnego, nienaruszania cudzych praw oraz dostępu bez przerw i błędów.",
  "privacy.steam.liability":
    "W zakresie dozwolonym prawem Valve i jego dostawcy wyłączają odpowiedzialność za wszelkie szkody bezpośrednie i pośrednie, nawet przewidywalne, niezależnie od podstawy prawnej. W razie braku zgody na warunki lub sporu jedynym środkiem zaradczym jest zaprzestanie korzystania z tych zasobów. Valve może zmienić lub zakończyć dostęp bez uprzedzenia. Prawa bezwzględnie chronione pozostają w mocy.",
  "privacy.steam.terms": "Warunki korzystania ze Steam Web API",
  "privacy.records":
    "CGP zachowuje wpis konta z ograniczonym zakresem danych przez 30 dni lub dłużej, jeśli nadal jest powiązany z rozmową, decyzją moderatora lub innym wpisem. Ograniczenia ponownego użycia identyfikatora FACEIT mogą obowiązywać przez siedem dni, czas trwania blokady lub turnieju.",
  "privacy.requestData":
    "CGP przechowuje poufnie rodzaj wniosku, adres do kontaktu i czas wysłania do chwili zamknięcia sprawy przez operatora. Wysłanie formularza nie zmienia konta ani nie powoduje automatycznej wysyłki danych.",
  "privacy.contact": "Wnioski dotyczące prywatności",
  "privacy.settingsHelp":
    "W ustawieniach konta możesz pobrać swoje dane lub trwale usunąć konto po podaniu obecnego hasła.",
  "privacy.requestHelp":
    "Jeśli nie możesz się zalogować, Twoje konto zostało zbanowane lub chcesz uzyskać szerszy dostęp do swoich danych osobowych, skontaktuj się tutaj z operatorem CGP. Przed przekazaniem danych lub usunięciem konta operator prywatnie potwierdzi, że konto należy do Ciebie.",
  "privacy.kind": "Rodzaj wniosku",
  "privacy.exportRequest": "Pobranie moich danych",
  "privacy.deleteRequest": "Usunięcie mojego konta",
  "privacy.accessRequest": "Inny wniosek dotyczący moich danych",
  "privacy.replyEmail": "Twój adres e-mail do kontaktu",
  "privacy.contactSend": "Wyślij prywatny wniosek",
  "privacy.contactSent":
    "Wniosek został przyjęty. Operator skontaktuje się z Tobą prywatnie.",
  "privacy.retentionTitle": "Co CGP zachowuje po usunięciu konta",
  "privacy.retentionHelp":
    "Usuwamy Twój profil i dane logowania. Rozmówcy zachowują własne wiadomości, a w miejscu Twoich widzą informację o usunięciu. Moderatorzy mogą zachować materiał dowodowy dołączony do otwartego zgłoszenia. CGP usuwa go 90 dni po ostatecznym zamknięciu sprawy lub rozpatrzeniu odwołania, chyba że udokumentowany spór wymaga przedłużenia tego terminu na określony czas.",
  "privacy.deletedPlayer": "Usunięty gracz",
  "privacy.backupHelp":
    "Kopie zapasowe wygasają w ramach rotacji. Historia odzyskiwania D1 obejmuje 7 dni w planie Free lub 30 dni w planie Paid. Po przywróceniu kopii operator ponownie usuwa wskazane dane przed udostępnieniem CGP.",
  "privacy.deletedMessage": "Wiadomość usunięta",
  "privacy.closedChat":
    "Ten gracz usunął konto. Nadal możesz czytać własne wiadomości.",
};
