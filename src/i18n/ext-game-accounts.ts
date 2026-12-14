export const extGameAccountsEn = {
  "gameAccounts.intro":
    "Link game accounts to show verified profiles and available stats on your player card. Supported ranks can also fill in your listing level.",
  "gameAccounts.provider.faceit": "FACEIT",
  "gameAccounts.provider.steam": "Steam",
  "gameAccounts.provider.riot": "Riot ID",
  "gameAccounts.mark.faceit": "FC",
  "gameAccounts.mark.steam": "ST",
  "gameAccounts.mark.riot": "RI",
  "gameAccounts.mode.live": "Live API",
  "gameAccounts.mode.sandbox": "Sandbox data",
  "gameAccounts.identifier.faceit": "FACEIT nickname",
  "gameAccounts.identifier.steam":
    "Steam profile link, custom URL or SteamID64",
  "gameAccounts.identifier.riot": "Riot ID (name#tag)",
  "gameAccounts.placeholder.faceit": "e.g. demo_entry",
  "gameAccounts.placeholder.steam": "https://steamcommunity.com/id/your-name",
  "gameAccounts.placeholder.riot": "Name#EUW",
  "gameAccounts.region": "Riot region",
  "gameAccounts.region.europe": "Europe",
  "gameAccounts.region.americas": "Americas",
  "gameAccounts.region.asia": "Asia",
  "gameAccounts.link": "Link account",
  "gameAccounts.verify": "Verify",
  "gameAccounts.sync": "Sync stats",
  "gameAccounts.unlink": "Unlink",
  "gameAccounts.status.verified": "Verified",
  "gameAccounts.status.pending": "Not verified",
  "gameAccounts.elo": "ELO",
  "gameAccounts.level": "Level",
  "gameAccounts.rank": "Rank",
  "gameAccounts.hours": "CS2 hours",
  "gameAccounts.synced": "Synced {date}",
  "gameAccounts.help.faceit":
    "Connect FACEIT below with this same account, then press Verify.",
  "gameAccounts.help.steam":
    "Unlink Steam and link it again to confirm ownership and review the current storage countries.",
  "gameAccounts.help.sandboxRelink":
    "To use live data, unlink this sandbox account and link your real account.",
  "gameAccounts.help.riot":
    "Riot does not offer an ownership check here, so this account stays unverified.",
  "gameAccounts.help.sandbox":
    "CGP uses sample stats and simulates verification without contacting {provider}.",
  "gameAccounts.help.unavailable":
    "The live service is unavailable. Try again later or unlink this account.",
  "gameAccounts.verified": "Account verified.",
  "gameAccounts.syncedNotice": "Stats updated.",
  "gameAccounts.unlinked": "Account unlinked.",
  "gameAccounts.loadFailed": "Linked game accounts could not be loaded.",
  "gameAccounts.badges": "Verified game accounts",
  "gameAccounts.badgeElo": "{elo} ELO",
  "gameAccounts.badgeLevel": "Level {level}",
  "gameAccounts.badgeHours": "{hours} h",
  "gameAccounts.badgeSandbox": "Sandbox",
  "gameAccounts.verifiedOnly": "Verified accounts only",
  "gameAccounts.autofill":
    "Level {level} filled in from your verified {provider} account.",
  "gameAccounts.autofillSandbox":
    "Sample level {level} filled in from the {provider} sandbox.",
  "error.game_account_not_found":
    "The provider did not confirm this account. Check the identifier.",
  "error.game_account_taken":
    "Another player has already verified this account.",
  "error.game_account_faceit_link_required":
    "Connect the same FACEIT account below first.",
  "error.game_account_verification_unavailable":
    "This provider cannot verify ownership yet.",
  "error.game_account_changed":
    "This connection changed. Reload the page and check the linked account.",
  "error.game_account_relink_required":
    "Reload the page and review the current linking details. If the account is still linked, unlink it before trying again.",
  "steam.disclosure":
    "Sign in on Steam via OpenID. CGP stores your SteamID64, name, public CS2 hours, verification status, consent scope and timestamps in Cloudflare D1. Your name, available hours and last sync time are public until you unlink Steam or delete your CGP account.",
  "steam.consent":
    "I own this Steam account. I ask CGP to fetch my data from Valve and consent to storage and public display as described.",
  "steam.start": "Link via Steam",
  "steam.linked": "Steam account linked.",
  "steam.cancelled": "Steam linking was cancelled.",
  "steam.invalid": "CGP could not confirm the Steam link. Please try again.",
  "steam.taken": "This Steam account is already linked to another player.",
  "steam.unavailable": "Steam linking is unavailable. Please try again later.",
};

export const extGameAccountsPl: Record<keyof typeof extGameAccountsEn, string> =
  {
    "gameAccounts.intro":
      "Połącz konta gier, aby pokazać zweryfikowane profile i dostępne statystyki na karcie gracza. Na podstawie obsługiwanych rang CGP może też uzupełnić poziom w ogłoszeniu.",
    "gameAccounts.provider.faceit": "FACEIT",
    "gameAccounts.provider.steam": "Steam",
    "gameAccounts.provider.riot": "Riot ID",
    "gameAccounts.mark.faceit": "FC",
    "gameAccounts.mark.steam": "ST",
    "gameAccounts.mark.riot": "RI",
    "gameAccounts.mode.live": "API na żywo",
    "gameAccounts.mode.sandbox": "Dane sandbox",
    "gameAccounts.identifier.faceit": "Nick FACEIT",
    "gameAccounts.identifier.steam":
      "Link do profilu Steam, własny adres lub SteamID64",
    "gameAccounts.identifier.riot": "Riot ID (nazwa#tag)",
    "gameAccounts.placeholder.faceit": "np. demo_entry",
    "gameAccounts.placeholder.steam":
      "https://steamcommunity.com/id/twoja-nazwa",
    "gameAccounts.placeholder.riot": "Nazwa#EUW",
    "gameAccounts.region": "Region Riot",
    "gameAccounts.region.europe": "Europa",
    "gameAccounts.region.americas": "Ameryki",
    "gameAccounts.region.asia": "Azja",
    "gameAccounts.link": "Połącz konto",
    "gameAccounts.verify": "Zweryfikuj",
    "gameAccounts.sync": "Synchronizuj statystyki",
    "gameAccounts.unlink": "Odłącz",
    "gameAccounts.status.verified": "Zweryfikowane",
    "gameAccounts.status.pending": "Niezweryfikowane",
    "gameAccounts.elo": "ELO",
    "gameAccounts.level": "Poziom",
    "gameAccounts.rank": "Ranga",
    "gameAccounts.hours": "Godziny w CS2",
    "gameAccounts.synced": "Zsynchronizowano {date}",
    "gameAccounts.help.faceit":
      "Połącz poniżej FACEIT z tym samym kontem, a potem kliknij Zweryfikuj.",
    "gameAccounts.help.steam":
      "Odłącz Steam i połącz konto ponownie, aby potwierdzić jego własność i sprawdzić aktualną listę krajów przechowywania danych.",
    "gameAccounts.help.sandboxRelink":
      "Aby używać rzeczywistych danych, odłącz konto testowe i połącz swoje prawdziwe konto.",
    "gameAccounts.help.riot":
      "Riot nie udostępnia tu sprawdzenia właściciela, więc to konto pozostaje niezweryfikowane.",
    "gameAccounts.help.sandbox":
      "CGP używa przykładowych statystyk i symuluje weryfikację bez łączenia z {provider}.",
    "gameAccounts.help.unavailable":
      "Usługa jest niedostępna. Spróbuj ponownie później lub odłącz konto.",
    "gameAccounts.verified": "Konto zweryfikowane.",
    "gameAccounts.syncedNotice": "Statystyki zaktualizowane.",
    "gameAccounts.unlinked": "Konto odłączone.",
    "gameAccounts.loadFailed": "Nie udało się wczytać połączonych kont gier.",
    "gameAccounts.badges": "Zweryfikowane konta gier",
    "gameAccounts.badgeElo": "{elo} ELO",
    "gameAccounts.badgeLevel": "Poziom {level}",
    "gameAccounts.badgeHours": "{hours} h",
    "gameAccounts.badgeSandbox": "Sandbox",
    "gameAccounts.verifiedOnly": "Tylko zweryfikowane konta",
    "gameAccounts.autofill":
      "Poziom {level} uzupełniony ze zweryfikowanego konta {provider}.",
    "gameAccounts.autofillSandbox":
      "Wpisano przykładowy poziom {level} z trybu testowego {provider}.",
    "error.game_account_not_found":
      "Dostawca nie potwierdził tego konta. Sprawdź identyfikator.",
    "error.game_account_taken": "Inny gracz już zweryfikował to konto.",
    "error.game_account_faceit_link_required":
      "Najpierw połącz poniżej to samo konto FACEIT.",
    "error.game_account_verification_unavailable":
      "Ten dostawca nie pozwala jeszcze zweryfikować właściciela.",
    "error.game_account_changed":
      "Połączenie uległo zmianie. Odśwież stronę i sprawdź połączone konto.",
    "error.game_account_relink_required":
      "Odśwież stronę i sprawdź aktualne warunki łączenia kont. Jeśli konto jest nadal połączone, odłącz je przed kolejną próbą.",
    "steam.disclosure":
      "Zaloguj się w serwisie Steam przez OpenID. CGP zapisze w bazie Cloudflare D1 Twój SteamID64, nazwę, publiczną liczbę godzin w CS2, stan weryfikacji, zakres zgody oraz daty i godziny tych operacji. Nazwa, dostępna liczba godzin i czas ostatniej synchronizacji będą publiczne do odłączenia Steam lub usunięcia konta CGP.",
    "steam.consent":
      "To moje konto Steam. Proszę CGP o pobranie danych od Valve i wyrażam zgodę na ich zapisanie oraz publiczne wyświetlenie na opisanych zasadach.",
    "steam.start": "Połącz przez Steam",
    "steam.linked": "Połączono konto Steam.",
    "steam.cancelled": "Anulowano łączenie konta Steam.",
    "steam.invalid":
      "Nie udało się potwierdzić połączenia ze Steam. Spróbuj ponownie.",
    "steam.taken": "To konto Steam jest już połączone z kontem innego gracza.",
    "steam.unavailable":
      "Łączenie ze Steam jest niedostępne. Spróbuj ponownie później.",
  };
