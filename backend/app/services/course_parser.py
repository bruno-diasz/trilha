import re
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

# Zero-width / invisible characters frequently inserted by Telegram upload bots
INVISIBLE_CHARS_REGEX = re.compile(r"[\u200b\u200c\u200d\u2060\ufeff]")

# Hashtag or lesson numbering patterns like:
# #01, #001, #A01, #F001, #M01A01, #Aula01, #EP01
LESSON_CODE_REGEX = re.compile(
    r"(?:^|[\s\-\[\(\,])(#(?:[A-Za-z]{0,5}\d{1,5}(?:[_\-]?[A-Za-z]?\d{1,3})?))(?=$|[\s\-\_\.\:\|\)\]\,\/])"
)

# Standalone hashtags inside an index message (e.g. "#F001 #F002 #F003")
INDEX_HASHTAG_REGEX = re.compile(r"(#[A-Za-z]{0,5}\d{1,5}(?:[_\-]?[A-Za-z]?\d{1,3})?)\b")

# Fallback numeric prefix like "01 - Título", "01. Título", "Aula 01 - Título"
NUMERIC_PREFIX_REGEX = re.compile(
    r"^(?:aula\s*)?(\d{1,3})\s*[\.\-\–\—\:\)]\s*(.+)$",
    re.IGNORECASE,
)

# Uploader watermark prefix at start of a line, e.g. "[iAzazelOfc] - ", "[@Canal] - "
UPLOADER_PREFIX_REGEX = re.compile(r"^\[[^\]]{2,35}\]\s*[\-\–\—\|:]\s*")

# Generic video filenames from HLS/Vimeo/Hotmart rippers where the real title is in the caption hierarchy
GENERIC_VIDEO_TITLES = {"master", "index", "video", "playlist", "chunklist", "stream", "aula"}

# Index header lines like "= 01. Comece por aqui", "== 02.1 Submódulo", "📂 Módulo 1"
INDEX_EQ_HEADER_REGEX = re.compile(r"^(=+)\s*(.+)$")
INDEX_FOLDER_HEADER_REGEX = re.compile(r"^(?:[📂📁📌📦📚🗂️▸▪🔹🔸•]+)\s*(.+)$")

# Module / section header patterns in plain text messages
MODULE_HEADER_REGEX = re.compile(
    r"^(?:[^\w\s]{0,3}\s*)?"
    r"(?:m[oó]dulo|module|se[cç][aã]o|section|cap[ií]tulo|chapter|bloco|etapa|parte|unidade|semana|fase|b[oô]nus|extra)"
    r"(?:\s*#?\d{1,3})?\b",
    re.IGNORECASE,
)

# Module hashtag at start of text-only message like "#M01 - Fundamentos"
MODULE_HASHTAG_REGEX = re.compile(
    r"^(?:[^\w\s]{0,3}\s*)?(#(?:M|MOD|MODULO)\d{1,3})\b",
    re.IGNORECASE,
)

URL_REGEX = re.compile(r"https?://[^\s<>\"'\)\]]+")

VIDEO_EXTENSIONS = {".mp4", ".m4v", ".webm", ".mov", ".mkv", ".avi", ".flv", ".wmv", ".ts"}
BROWSER_PLAYABLE_MIMES = {"video/mp4", "video/webm", "video/ogg", "video/quicktime"}
BROWSER_PLAYABLE_EXTS = {".mp4", ".m4v", ".webm", ".ogg"}


def clean_text(text: str) -> str:
    if not text:
        return ""
    cleaned = INVISIBLE_CHARS_REGEX.sub("", text)
    return unicodedata.normalize("NFC", cleaned)


def strip_uploader_prefix(text: str) -> str:
    if not text:
        return ""
    return UPLOADER_PREFIX_REGEX.sub("", text.strip()).strip()


def normalize_code(code: Optional[str]) -> Optional[str]:
    if not code:
        return None
    return clean_text(code).strip().upper()


@dataclass
class RawTelegramMessage:
    message_id: int
    text: str = ""
    has_video: bool = False
    has_document: bool = False
    file_name: Optional[str] = None
    mime_type: Optional[str] = None
    file_size_bytes: int = 0
    duration_seconds: int = 0


@dataclass
class ParsedAttachment:
    telegram_message_id: Optional[int]
    title: str
    file_name: Optional[str] = None
    mime_type: Optional[str] = None
    file_size_bytes: int = 0
    external_url: Optional[str] = None


@dataclass
class ParsedLesson:
    telegram_message_id: int
    lesson_code: Optional[str]
    title: str
    description_caption: str
    duration_seconds: int
    file_size_bytes: int
    mime_type: str
    file_name: Optional[str]
    attachments: list[ParsedAttachment] = field(default_factory=list)


@dataclass
class ParsedModule:
    title: str
    source_message_id: Optional[int] = None
    lessons: list[ParsedLesson] = field(default_factory=list)


@dataclass
class IndexModuleEntry:
    title: str
    lesson_codes: list[str]
    source_message_id: Optional[int] = None


def is_video_message(msg: RawTelegramMessage) -> bool:
    if msg.has_video:
        return True
    if msg.mime_type and msg.mime_type.lower().startswith("video/"):
        return True
    if msg.file_name:
        ext = Path(msg.file_name).suffix.lower()
        if ext in VIDEO_EXTENSIONS:
            return True
    return False


def is_browser_playable(mime_type: Optional[str], file_name: Optional[str]) -> bool:
    if file_name:
        ext = Path(file_name).suffix.lower()
        if ext in {".mkv", ".avi", ".flv", ".wmv", ".ts"}:
            return False
        if ext in BROWSER_PLAYABLE_EXTS:
            return True
    if mime_type:
        return mime_type.lower() in BROWSER_PLAYABLE_MIMES
    return True


def is_module_separator(text: str) -> Optional[str]:
    """
    Detects whether a text-only message represents a module/section heading.
    Returns the cleaned module title, or None if it is not a module heading.
    """
    cleaned = clean_text(text).strip()
    if not cleaned:
        return None

    first_line = cleaned.splitlines()[0].strip()
    if len(first_line) > 160:
        return None

    # Ignore messages that are full index/TOC blocks (handled separately by extract_index_modules)
    if len(INDEX_HASHTAG_REGEX.findall(cleaned)) >= 2:
        return None

    eq_match = INDEX_EQ_HEADER_REGEX.match(first_line)
    if eq_match:
        title = eq_match.group(2).strip(" =-_")
        return title or None

    if MODULE_HEADER_REGEX.search(first_line) or MODULE_HASHTAG_REGEX.search(first_line):
        title = re.sub(r"^[=\-_*~•\s]+|[=\-_*~•\s]+$", "", first_line).strip()
        return title or first_line

    # Also treat short ALL-CAPS headings (e.g. "INTRODUÇÃO AO PYTHON") as module headers
    alpha_chars = [c for c in first_line if c.isalpha()]
    if (
        len(cleaned.splitlines()) <= 2
        and 5 <= len(alpha_chars) <= 70
        and first_line == first_line.upper()
        and not first_line.startswith("#")
        and "http" not in first_line.lower()
    ):
        return first_line.title()

    return None


def _parse_index_header_line(line: str, next_line: Optional[str] = None) -> Optional[tuple[int, str]]:
    """
    Returns (level, clean_title) if a line inside an index message looks like a
    module/sub-module header, otherwise None.
    Level 0 = root section without `=` (e.g. `26 - WordPress-ZP`),
    Level 1 = `= ...`, Level 2 = `== ...`, Level 3 = `=== ...`, etc.
    """
    s = line.strip()
    if not s or s.startswith("#"):
        return None

    # 1) "= 01. Comece por aqui", "=23 - Vendas", "==6 - Como fechar uma venda", "=[iAzazelOfc] - ..."
    eq = INDEX_EQ_HEADER_REGEX.match(s)
    if eq:
        level = len(eq.group(1))
        title = strip_uploader_prefix(eq.group(2).strip(" =-"))
        if title:
            return level, title

    # 2) "📂 01. Comece por aqui" / "📁 Módulo 1"
    folder = INDEX_FOLDER_HEADER_REGEX.match(s)
    if folder:
        title = strip_uploader_prefix(folder.group(1).strip())
        if title and not title.startswith("#"):
            return 0, title

    # 3) Explicit "Módulo 01 - ..." or "26 - WordPress-ZP" / "01. Nome" (without inline hashtags)
    if not INDEX_HASHTAG_REGEX.search(s) and "http" not in s.lower():
        clean_s = strip_uploader_prefix(s)
        if MODULE_HEADER_REGEX.search(clean_s):
            return 0, re.sub(r"^[=\-_*~•\s]+|[=\-_*~•\s]+$", "", clean_s).strip()
        if re.match(r"^\d{1,3}\s*[\.\-\–\—\)]\s*\S+", clean_s) and len(clean_s) <= 140:
            return 0, clean_s
        # Plain text root title immediately followed by `=...` or lesson hashtags
        if (
            next_line
            and len(clean_s) <= 120
            and (INDEX_EQ_HEADER_REGEX.match(next_line) or INDEX_HASHTAG_REGEX.search(next_line))
        ):
            return 0, clean_s

    return None


def _format_level_stack(level_stack: dict[int, str]) -> str:
    return " · ".join(level_stack[k] for k in sorted(level_stack.keys()))


def extract_index_modules(messages: list[RawTelegramMessage]) -> list[IndexModuleEntry]:
    """
    Scans plain-text messages (including multi-message split indexes) for Telegram
    course Table-of-Contents / Index blocks like:

        = 01. Comece por aqui
        #F001

        = 02. Mapeando Vagas
        #F002 #F003 #F004

    Returns ordered IndexModuleEntry objects mapping module titles to normalized
    lesson codes (e.g. ["#F001"]).
    """
    entries: list[IndexModuleEntry] = []
    # Track heading hierarchy across messages in case a long index is split across 2+ messages
    level_stack: dict[int, str] = {}
    current_entry: Optional[IndexModuleEntry] = None

    for msg in messages:
        if is_video_message(msg) or msg.has_document:
            continue
        raw_text = clean_text(msg.text).strip()
        if not raw_text:
            continue

        # Only consider messages that look like part of an index (have hashtags OR `=` headers)
        lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
        has_hashtags = bool(INDEX_HASHTAG_REGEX.search(raw_text))
        has_eq_headers = any(INDEX_EQ_HEADER_REGEX.match(ln) for ln in lines)
        if not has_hashtags and not has_eq_headers:
            continue

        msg_entries: list[IndexModuleEntry] = []
        local_entry = current_entry

        for idx, line in enumerate(lines):
            next_line = lines[idx + 1] if idx + 1 < len(lines) else None
            # Check if the line is primarily a list of lesson hashtags (e.g. "#F002 #F003 #F004")
            codes = [normalize_code(c) for c in INDEX_HASHTAG_REGEX.findall(line)]
            codes = [c for c in codes if c]
            remainder_without_codes = INDEX_HASHTAG_REGEX.sub("", line).strip(" ,;-|/•·")

            if codes and not remainder_without_codes:
                if local_entry is not None:
                    for c in codes:
                        if c not in local_entry.lesson_codes:
                            local_entry.lesson_codes.append(c)
                continue

            # Check if the line is a module/sub-module heading
            header = _parse_index_header_line(line, next_line=next_line)
            if header:
                level, title = header
                level_stack[level] = title
                # Clear deeper levels
                for deeper in [k for k in level_stack if k > level]:
                    del level_stack[deeper]

                full_title = _format_level_stack(level_stack)

                local_entry = IndexModuleEntry(
                    title=full_title[:250],
                    lesson_codes=[],
                    source_message_id=msg.message_id,
                )
                msg_entries.append(local_entry)
                continue

            # Edge case: header + hashtags on the same line, e.g. "= 01. Intro #F001 #F002"
            if codes and remainder_without_codes:
                header_part = _parse_index_header_line(remainder_without_codes)
                if header_part:
                    level, title = header_part
                    level_stack[level] = title
                    for deeper in [k for k in level_stack if k > level]:
                        del level_stack[deeper]
                    full_title = _format_level_stack(level_stack)
                    local_entry = IndexModuleEntry(
                        title=full_title[:250],
                        lesson_codes=list(dict.fromkeys(codes)),
                        source_message_id=msg.message_id,
                    )
                    msg_entries.append(local_entry)

        # Keep only entries from this message that got codes (or hold current_entry for split messages)
        for ent in msg_entries:
            entries.append(ent)
        current_entry = local_entry

    # Filter out empty parent headers (e.g. "= 01. Parent" that only contained "== 01.1 Child")
    populated = [e for e in entries if e.lesson_codes]
    total_codes = sum(len(e.lesson_codes) for e in populated)
    if total_codes < 2 and len(populated) < 2:
        return []
    return populated


def extract_lesson_code_and_title(caption: str, file_name: Optional[str]) -> tuple[Optional[str], str]:
    """
    Extracts hashtag code (e.g. #01, #F001, #A02) and clean lesson title from caption or filename.
    """
    caption_clean = clean_text(caption or "").strip()
    first_line = caption_clean.splitlines()[0].strip() if caption_clean else ""
    stem = clean_text(Path(file_name).stem).strip() if file_name else ""

    code: Optional[str] = None
    title_source = first_line or stem

    # 1) Try hashtag code in caption first, then filename
    for candidate in (caption_clean, stem):
        if not candidate:
            continue
        match = LESSON_CODE_REGEX.search(candidate)
        if match:
            code = match.group(1)
            break

    # 2) Clean title
    title = title_source
    if code and title:
        title = re.sub(re.escape(code), "", title, count=1).strip()
        title = re.sub(r"^[\s\-\–\—\:\|\.\)_]+", "", title).strip()
    title = strip_uploader_prefix(title)

    # If removing the code left the first line empty, try the second line of caption or filename
    if not title and caption_clean:
        lines = [ln.strip() for ln in caption_clean.splitlines() if ln.strip()]
        if len(lines) > 1:
            title = lines[1]
    if not title and stem:
        title = stem
        if code:
            title = re.sub(re.escape(code), "", title, count=1).strip(" -_.")

    # 3) If no hashtag code found, try numeric prefix like "01 - Introdução"
    if not code and title:
        num_match = NUMERIC_PREFIX_REGEX.match(title)
        if num_match:
            code = f"#{num_match.group(1).zfill(2)}"
            title = num_match.group(2).strip()

    # Replace underscores if title looks like a raw filename
    if title and "_" in title and " " not in title:
        title = title.replace("_", " ").strip()

    if not title:
        title = f"Aula {code}" if code else "Aula sem título"

    return code, title[:250]


def extract_caption_hierarchy(caption: str, current_title: str) -> tuple[Optional[str], str]:
    """
    Detects folder/module hierarchy embedded inside a video's own caption, e.g.:

        #A001 [iAzazelOfc] - master

        [iAzazelOfc] - 01 - Introdução e Informações Importantes
        =[iAzazelOfc] - 1. 001 - Boas-vindas e recados importantes [NÃO PULAR]

    Returns (embedded_module_title_or_None, resolved_lesson_title).
    """
    cleaned = clean_text(caption or "").strip()
    lines = [ln.strip() for ln in cleaned.splitlines() if ln.strip()]
    if len(lines) < 2:
        return None, current_title

    body_lines = lines[1:]
    # Only trigger when the caption body contains explicit `=` hierarchy lines
    if not any(INDEX_EQ_HEADER_REGEX.match(ln) for ln in body_lines):
        return None, current_title

    hierarchy: list[tuple[int, str]] = []
    for idx, ln in enumerate(body_lines):
        nxt = body_lines[idx + 1] if idx + 1 < len(body_lines) else None
        parsed = _parse_index_header_line(ln, next_line=nxt)
        if parsed:
            hierarchy.append(parsed)

    if not hierarchy:
        return None, current_title

    is_generic = current_title.strip().lower() in GENERIC_VIDEO_TITLES or current_title.startswith("Aula #")
    if is_generic and len(hierarchy) >= 2:
        # Last hierarchy level is the real lesson title; previous levels form the module path
        resolved_title = hierarchy[-1][1][:250]
        module_title = " · ".join(item[1] for item in hierarchy[:-1])[:250]
        return module_title, resolved_title

    # Non-generic lesson title: entire hierarchy represents the module path
    module_title = " · ".join(item[1] for item in hierarchy)[:250]
    return module_title, current_title


def extract_urls(text: str) -> list[str]:
    if not text:
        return []
    seen: set[str] = set()
    urls: list[str] = []
    for match in URL_REGEX.findall(text):
        cleaned = match.rstrip(".,;:!?")
        if cleaned not in seen:
            seen.add(cleaned)
            urls.append(cleaned)
    return urls


def _apply_index_to_lessons(
    index_entries: list[IndexModuleEntry],
    all_lessons: list[ParsedLesson],
) -> Optional[list[ParsedModule]]:
    """
    Regroups parsed lessons according to a detected Telegram Index/TOC message.
    Returns None if too few lessons match the index codes.
    """
    if not index_entries or not all_lessons:
        return None

    lessons_by_code: dict[str, list[ParsedLesson]] = {}
    for lesson in all_lessons:
        nc = normalize_code(lesson.lesson_code)
        if nc:
            lessons_by_code.setdefault(nc, []).append(lesson)

    matched_ids: set[int] = set()
    result_modules: list[ParsedModule] = []

    for entry in index_entries:
        mod_lessons: list[ParsedLesson] = []
        for code in entry.lesson_codes:
            for lesson in lessons_by_code.get(code, []):
                if lesson.telegram_message_id not in matched_ids:
                    matched_ids.add(lesson.telegram_message_id)
                    mod_lessons.append(lesson)
        if mod_lessons:
            result_modules.append(
                ParsedModule(
                    title=entry.title,
                    source_message_id=entry.source_message_id,
                    lessons=mod_lessons,
                )
            )

    if not matched_ids:
        return None

    # Keep any remaining lessons not listed in the index so nothing is lost
    leftovers = [l for l in all_lessons if l.telegram_message_id not in matched_ids]
    if leftovers:
        result_modules.append(ParsedModule(title="Outras aulas", lessons=leftovers))

    return result_modules


def parse_course_messages(
    messages: list[RawTelegramMessage],
    default_module_title: str = "Aulas",
) -> list[ParsedModule]:
    """
    Converts a chronologically ordered list of Telegram messages into structured
    modules, video lessons, and attachments (documents + links).

    Supports both:
    1) Telegram Index/TOC messages anywhere in the group (e.g. `= 01. Módulo` + `#F001 #F002`)
    2) Inline text separator messages placed between video lessons
    """
    modules: list[ParsedModule] = []
    modules_by_title: dict[str, ParsedModule] = {}
    all_lessons: list[ParsedLesson] = []
    current_module: Optional[ParsedModule] = None
    last_lesson: Optional[ParsedLesson] = None
    pending_attachments: list[ParsedAttachment] = []

    def ensure_module() -> ParsedModule:
        nonlocal current_module
        if current_module is None:
            current_module = ParsedModule(title=default_module_title)
            modules.append(current_module)
        return current_module

    def get_or_create_named_module(mod_title: str) -> ParsedModule:
        existing = modules_by_title.get(mod_title)
        if existing is not None:
            return existing
        mod = ParsedModule(title=mod_title)
        modules.append(mod)
        modules_by_title[mod_title] = mod
        return mod

    for msg in messages:
        if is_video_message(msg):
            code, title = extract_lesson_code_and_title(msg.text, msg.file_name)
            embedded_mod_title, title = extract_caption_hierarchy(msg.text, title)
            mod = get_or_create_named_module(embedded_mod_title) if embedded_mod_title else ensure_module()
            lesson = ParsedLesson(
                telegram_message_id=msg.message_id,
                lesson_code=code,
                title=title,
                description_caption=clean_text(msg.text or "").strip(),
                duration_seconds=max(0, int(msg.duration_seconds or 0)),
                file_size_bytes=max(0, int(msg.file_size_bytes or 0)),
                mime_type=msg.mime_type or "video/mp4",
                file_name=clean_text(msg.file_name) if msg.file_name else None,
            )

            if pending_attachments:
                lesson.attachments.extend(pending_attachments)
                pending_attachments.clear()

            urls = extract_urls(lesson.description_caption)
            for idx, url in enumerate(urls, start=1):
                lesson.attachments.append(
                    ParsedAttachment(
                        telegram_message_id=msg.message_id,
                        title=f"Link {idx}" if len(urls) > 1 else "Link da aula",
                        external_url=url,
                    )
                )

            mod.lessons.append(lesson)
            all_lessons.append(lesson)
            last_lesson = lesson
            continue

        if msg.has_document and msg.file_name:
            clean_caption = clean_text(msg.text or "").strip()
            caption_first_line = clean_caption.splitlines()[0] if clean_caption else ""
            clean_fname = clean_text(msg.file_name)
            att = ParsedAttachment(
                telegram_message_id=msg.message_id,
                title=(caption_first_line or clean_fname)[:250],
                file_name=clean_fname,
                mime_type=msg.mime_type or "application/octet-stream",
                file_size_bytes=max(0, int(msg.file_size_bytes or 0)),
            )
            if last_lesson is not None:
                last_lesson.attachments.append(att)
            else:
                pending_attachments.append(att)
            continue

        text = clean_text(msg.text or "").strip()
        if not text:
            continue

        mod_title = is_module_separator(text)
        if mod_title:
            current_module = ParsedModule(title=mod_title[:250], source_message_id=msg.message_id)
            modules.append(current_module)
            continue

        urls = extract_urls(text)
        if urls and last_lesson is not None:
            first_line = text.splitlines()[0].strip()
            for url in urls:
                label = first_line if first_line != url and len(first_line) <= 120 else "Material (Link)"
                last_lesson.attachments.append(
                    ParsedAttachment(
                        telegram_message_id=msg.message_id,
                        title=label,
                        external_url=url,
                    )
                )

    # Check if an Index/TOC message exists in the group; if so, organize modules by the Index!
    index_entries = extract_index_modules(messages)
    if index_entries:
        indexed_modules = _apply_index_to_lessons(index_entries, all_lessons)
        if indexed_modules:
            return indexed_modules

    return [m for m in modules if m.lessons]
