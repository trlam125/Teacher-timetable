"""Preserve FastAPI exceptions on server, use the portable base on Android."""
try:
    from fastapi import HTTPException
except ImportError:
    from starlette.exceptions import HTTPException
