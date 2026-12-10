import re

PASSWORD_POLICY = ("Password must be 8 to 72 characters and include a number, an uppercase letter "
                   "and a special character (such as @ # ! -)")

# bcrypt rejects secrets longer than 72 bytes, so cap here to fail with a clear
# message instead of a 500 from the hashing layer.
_MAX_PASSWORD_BYTES = 72


def validate_cnic(cnic: str) -> bool:
    return bool(re.fullmatch(r"\d{13}", cnic))


def validate_pk_phone(phone: str) -> bool:
    return bool(re.fullmatch(r"(03\d{9}|\+923\d{9})", phone))


PK_PHONE_HINT = "Enter a Pakistani phone number, e.g. +92 300 1234567 or 042 35761234"


def normalize_pk_phone(raw: str | None) -> str | None:
    """A Pakistani phone number as +92 followed by the national digits, or a
    ValueError (2026-12-08).

    The server used to store any text in `phone`. Same reading as the
    frontend's `toPkPhone`: spaces, dashes and brackets are ignored; a leading
    +92 / 92 / 0 is the country or trunk prefix. A national number is 9 or 10
    digits (mobile 3XXXXXXXXX, landline e.g. 42XXXXXXXX). Blank means none.
    """
    if raw is None:
        return None
    s = str(raw).strip()
    if not s:
        return None
    if re.search(r"[^\d\s()+\-.]", s):
        raise ValueError(PK_PHONE_HINT)
    digits = re.sub(r"\D", "", s)
    digits = digits.lstrip("0")                      # 0 trunk / 00 international
    if digits.startswith("92") and len(digits) > 10:  # the country code
        digits = digits[2:]
    digits = digits.lstrip("0")
    if not (9 <= len(digits) <= 10):
        raise ValueError(PK_PHONE_HINT)
    return "+92" + digits


def validate_password_strength(password: str) -> bool:
    return (
        len(password) >= 8
        and len(password.encode("utf-8")) <= _MAX_PASSWORD_BYTES
        and any(c.isdigit() for c in password)
        and any(c.isupper() for c in password)
        # A special character (2026-12-10): anything that is not a letter,
        # a digit or a space. Existing passwords still sign in; this applies
        # whenever a password is set or changed.
        and any(not c.isalnum() and not c.isspace() for c in password)
    )
