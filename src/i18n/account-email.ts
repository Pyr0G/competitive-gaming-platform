export const accountEmailEn = {
  "email.activation": "Activate your account",
  "email.activateHelp":
    "Enter the email address you used to request this link, then choose a username and password.",
  "email.alreadySignedIn":
    "You are signed in. To create another account, sign out and reopen the activation link.",
  "error.activation_email_mismatch":
    "Enter the email address you used to request this activation link.",
  "email.sendActivation": "Send activation link",
  "email.activationSent":
    "If this address is available, check your inbox for an activation link.",
  "email.forgot": "Forgot your password?",
  "email.reset": "Reset password",
  "email.forgotHelp": "Enter the verified email address on your CGP account.",
  "email.sendReset": "Send reset link",
  "email.resetSent":
    "If an account has verified this address, check your inbox for a password reset link.",
  "email.setPassword":
    "Choose a new password. You’ll use it the next time you sign in.",
  "email.passwordReset":
    "Your password has been reset. Sign in with your new password.",
  "email.switchAccount": "Sign out of {username} to switch accounts",
  "email.resend": "Send another link",
  "email.confirm": "Confirm email address",
  "email.confirmHelp":
    "Confirm this address to use it for sign-in and password recovery.",
  "email.confirmed": "Email address verified.",
  "email.requestAgain": "Request a new link",
  "email.settings": "Account email",
  "email.verified": "Verified email address",
  "email.unverifiedHelp":
    "Verify your address to enable password recovery. You can keep signing in while you do this.",
  "email.change": "Change email address",
  "email.changeHelp":
    "Enter your new address and your current password. Your existing address works until you confirm the replacement.",
  "email.sendVerification": "Send verification link",
  "email.verificationSent":
    "If this address is available, open the verification link in your inbox to confirm it.",
  "error.invalid_email_token":
    "This email link is invalid, has expired, or has already been used.",
} as const;

export const accountEmailPl: Record<keyof typeof accountEmailEn, string> = {
  "email.activation": "Aktywuj konto",
  "email.activateHelp":
    "Podaj adres e-mail użyty przy zamawianiu linku aktywacyjnego, a następnie wybierz nazwę użytkownika i hasło.",
  "email.alreadySignedIn":
    "Jesteś już na swoim koncie. Aby utworzyć kolejne, wyloguj się i ponownie otwórz link aktywacyjny.",
  "error.activation_email_mismatch":
    "Podaj adres e-mail użyty przy zamawianiu tego linku aktywacyjnego.",
  "email.sendActivation": "Wyślij link aktywacyjny",
  "email.activationSent":
    "Jeśli ten adres jest dostępny, w skrzynce znajdziesz wiadomość z linkiem aktywacyjnym.",
  "email.forgot": "Nie pamiętasz hasła?",
  "email.reset": "Ustaw nowe hasło",
  "email.forgotHelp": "Podaj adres e-mail zweryfikowany na swoim koncie CGP.",
  "email.sendReset": "Wyślij link do zmiany hasła",
  "email.resetSent":
    "Jeśli ten adres został zweryfikowany na koncie CGP, w skrzynce znajdziesz link do zmiany hasła.",
  "email.setPassword":
    "Wybierz nowe hasło, którego użyjesz przy następnym logowaniu.",
  "email.passwordReset": "Hasło zostało zmienione. Zaloguj się nowym hasłem.",
  "email.switchAccount": "Wyloguj się z konta {username}, aby zmienić konto",
  "email.resend": "Wyślij link ponownie",
  "email.confirm": "Potwierdź adres e-mail",
  "email.confirmHelp":
    "Potwierdź adres, aby używać go do logowania i odzyskiwania hasła.",
  "email.confirmed": "Adres e-mail został potwierdzony.",
  "email.requestAgain": "Poproś o nowy link",
  "email.settings": "Adres e-mail konta",
  "email.verified": "Zweryfikowany adres e-mail",
  "email.unverifiedHelp":
    "Potwierdź adres, aby włączyć odzyskiwanie hasła. Już teraz możesz logować się na swoje konto.",
  "email.change": "Zmień adres e-mail",
  "email.changeHelp":
    "Podaj nowy adres i obecne hasło. Dotychczasowy adres działa do czasu potwierdzenia nowego.",
  "email.sendVerification": "Wyślij link weryfikacyjny",
  "email.verificationSent":
    "Jeśli ten adres jest dostępny, w skrzynce znajdziesz link do jego potwierdzenia.",
  "error.invalid_email_token":
    "Link jest nieprawidłowy, wygasł lub został już użyty.",
};
