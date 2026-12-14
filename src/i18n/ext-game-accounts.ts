export const extGameAccountsEn = {
  "gameAccounts.intro":
    "Link FACEIT, Steam and Riot ID to show verified ranks on your player card and fill in listing levels automatically.",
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
    "Add {code} to your Steam profile name, then press Verify. You can remove it afterwards.",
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
  "error.game_account_code_missing":
    "The verification code is not in your Steam profile name yet.",
  "error.game_account_verification_unavailable":
    "This provider cannot verify ownership yet.",
  "error.game_account_changed":
    "This connection changed. Reload the page and check the linked account.",
  "error.game_account_relink_required":
    "To use live data, unlink this sandbox account and link your real account.",
};

export const extGameAccountsPl: Record<keyof typeof extGameAccountsEn, string> =
  {
    "gameAccounts.intro":
      "Połącz FACEIT, Steam i Riot ID, aby pokazać zweryfikowane rangi na karcie gracza i automatycznie uzupełniać poziom w ogłoszeniach.",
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
      "Dodaj {code} do nazwy profilu Steam i kliknij Zweryfikuj. Potem możesz go usunąć.",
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
    "error.game_account_code_missing":
      "Kodu weryfikacyjnego nie ma jeszcze w nazwie profilu Steam.",
    "error.game_account_verification_unavailable":
      "Ten dostawca nie pozwala jeszcze zweryfikować właściciela.",
    "error.game_account_changed":
      "Połączenie uległo zmianie. Odśwież stronę i sprawdź połączone konto.",
    "error.game_account_relink_required":
      "Aby używać rzeczywistych danych, odłącz konto testowe i połącz swoje prawdziwe konto.",
  };
