import os
import sys

DEFAULT_UID = 10001
DEFAULT_GID = 10001
DATA_DIR = "/app/data"


def resolve_target_ids() -> tuple[int, int]:
    """Use DEFAULT_UID/GID on fresh or root-owned volumes; preserve non-root bind-mount UID in local dev."""
    try:
        st = os.stat(DATA_DIR)
        if st.st_uid not in (0, DEFAULT_UID):
            return st.st_uid, st.st_gid
    except OSError:
        pass
    return DEFAULT_UID, DEFAULT_GID


def ensure_data_ownership(uid: int, gid: int) -> None:
    for sub in (DATA_DIR, f"{DATA_DIR}/storage", f"{DATA_DIR}/sessions"):
        os.makedirs(sub, exist_ok=True)

    for root, dirs, files in os.walk(DATA_DIR):
        candidates = [
            root,
            *(os.path.join(root, d) for d in dirs),
            *(os.path.join(root, f) for f in files),
        ]
        for path in candidates:
            try:
                st = os.lstat(path)
                if st.st_uid != uid or st.st_gid != gid:
                    os.lchown(path, uid, gid)
            except OSError:
                pass


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit("Usage: docker-entrypoint.py <command> [args...]")

    if os.geteuid() == 0:
        target_uid, target_gid = resolve_target_ids()
        ensure_data_ownership(target_uid, target_gid)
        os.setgroups([])
        os.setgid(target_gid)
        os.setuid(target_uid)
        os.environ["HOME"] = "/home/appuser" if target_uid == DEFAULT_UID else "/tmp"

    os.execvp(sys.argv[1], sys.argv[1:])


if __name__ == "__main__":
    main()
