
import json,sys
from pathlib import Path
i=int(sys.argv[1])
base=Path(r"d:\HK - GFQR\QR project\raw\_mcp_payloads\_finish\_mcp_args")
print((base/f"job_{i:03d}.json").read_text(encoding="utf-8"))
