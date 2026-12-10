export const accountMailCopy = {
  en: {
    activation: {
      subject: "Finish creating your CGP account",
      body: "Open this link to choose your username and password. If you did not request a CGP account, you can ignore this email.",
    },
    recovery: {
      subject: "Reset your CGP password",
      body: "Open this link to choose a new password. If you did not request a reset, you can ignore this email. Your password is still the same.",
    },
    "confirm-email": {
      subject: "Confirm your email address for CGP",
      body: "Confirm this address only if you requested it in the account settings for CGP player {username}. If you do not recognize this player, you can ignore this email.",
    },
    "email-changed": {
      subject: "Your CGP email address has changed",
      body: "The email address for your CGP account has changed. If you did not authorize this change, contact the CGP administrator.",
    },
    "password-reset": {
      subject: "Your CGP password has been reset",
      body: "Your CGP password has been reset and all sessions have been signed out. If you did not authorize this reset, contact the CGP administrator.",
    },
  },
  pl: {
    activation: {
      subject: "Dokończ zakładanie konta CGP",
      body: "Otwórz link, aby wybrać nazwę użytkownika i hasło. Jeśli nie zakładasz konta CGP, możesz zignorować tę wiadomość.",
    },
    recovery: {
      subject: "Zresetuj hasło do konta CGP",
      body: "Otwórz link, aby ustawić nowe hasło. Jeśli nie prosisz o zmianę hasła, możesz zignorować tę wiadomość. Twoje hasło nadal działa.",
    },
    "confirm-email": {
      subject: "Potwierdź adres e-mail konta CGP",
      body: "Potwierdź ten adres tylko wtedy, gdy prośba pochodzi z ustawień Twojego konta gracza {username} w CGP. Jeśli nie rozpoznajesz tej nazwy gracza, możesz zignorować tę wiadomość.",
    },
    "email-changed": {
      subject: "Zmieniono adres e-mail konta CGP",
      body: "Adres e-mail Twojego konta CGP został zmieniony. Jeśli nie rozpoznajesz tej zmiany, skontaktuj się z administratorem CGP.",
    },
    "password-reset": {
      subject: "Zresetowano hasło do konta CGP",
      body: "Hasło do Twojego konta CGP zostało zresetowane. Wszystkie sesje zostały zakończone. Jeśli nie rozpoznajesz tej zmiany, skontaktuj się z administratorem CGP.",
    },
  },
} as const;
