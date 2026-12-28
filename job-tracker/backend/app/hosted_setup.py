"""Makes the two secrets a hosted PrepPilot needs.

    python -m app.hosted_setup

Asks for the sign-in password (it is not shown and never stored), then prints two lines to paste
into the host's environment settings (or into backend/.env for a local test):

    PREPPILOT_PASSWORD_HASH=...   a one-way hash of the password
    PREPPILOT_SESSION_SECRET=...  a random key that signs the session cookies
    PREPPILOT_ENCRYPTION_KEY=...  a random key that encrypts the saved Google and Gemini secrets

Changing the session secret signs everyone out. Changing the password hash changes the password.
Keep the encryption key safe and never change it: secrets saved under another key can't be read, and
you would connect Google and re-enter the Gemini key again.
"""

from __future__ import annotations

import getpass
import secrets
import sys

from app.auth import MIN_PASSWORD_LENGTH, hash_password


def main() -> int:
    password = getpass.getpass("New password (it is not shown): ")
    if len(password) < MIN_PASSWORD_LENGTH:
        print(f"Use at least {MIN_PASSWORD_LENGTH} characters: a long passphrase is best.",
              file=sys.stderr)
        return 1
    if getpass.getpass("Again: ") != password:
        print("The two did not match. Nothing was made.", file=sys.stderr)
        return 1
    print()
    print(f"PREPPILOT_PASSWORD_HASH={hash_password(password)}")
    print(f"PREPPILOT_SESSION_SECRET={secrets.token_urlsafe(48)}")
    print(f"PREPPILOT_ENCRYPTION_KEY={secrets.token_urlsafe(48)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
