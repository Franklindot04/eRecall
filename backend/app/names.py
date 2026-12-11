"""Cleaning a display name before it is saved or put in the reply instruction."""

import re
import unicodedata

_LINE_BREAKS = {"\n", "\r", "\t", "\v", "\f", "\u0085", " ", " "}
_SPACES = re.compile(r"\s+")


def clean_display_name(value: str) -> str:
    """Turn line breaks and tabs into spaces, drop other control characters,
    collapse repeated spaces and trim the ends.

    Control characters are those in the Unicode categories Cc and Cf, such as
    NUL, escape and the invisible direction marks.
    """
    kept = []
    for character in value:
        if character in _LINE_BREAKS:
            kept.append(" ")
        elif unicodedata.category(character) not in {"Cc", "Cf"}:
            kept.append(character)
    return _SPACES.sub(" ", "".join(kept)).strip()
