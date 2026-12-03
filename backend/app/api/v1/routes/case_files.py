"""Files a lawyer keeps on a case -- private to that lawyer. See services/case_files."""
from __future__ import annotations

from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request, Response
# Starlette's class: `request.form()` returns it, and FastAPI's UploadFile is a
# SUBCLASS, so an isinstance check against FastAPI's would refuse every file.
from starlette.datastructures import UploadFile

from app.core.exceptions import AppValidationError
from app.dependencies import require_lawyer
from app.services import case_files

# Its own prefix, not /cases/...: the cases router owns that space and a new
# path under it could be shadowed by, or shadow, one of its parameters.
router = APIRouter(prefix="/case-files", tags=["case-files"])

_FORM_OVERHEAD = 64 * 1024


@router.post("/{case_id}", status_code=201)
async def upload_case_file(
    case_id: str,
    request: Request,
    current_user: dict = Depends(require_lawyer),
):
    """The body's size is checked BEFORE it is read (2026-12-02).

    The file used to be a declared `File(...)` parameter, which makes FastAPI
    parse and spool the WHOLE multipart body to disk before this handler runs,
    so the size check below came too late -- and a chunked request with no
    Content-Length skipped it entirely, letting any lawyer push an unbounded
    upload to temporary disk. The form is now parsed here, after the check, as
    document_analyses does. (Uvicorn reads exactly the declared length, so a
    body cannot run past what Content-Length says.)
    """
    declared = request.headers.get("content-length")
    if declared is None:
        raise HTTPException(status_code=411, detail="The upload must declare its size.")
    if not declared.isdigit():
        raise AppValidationError("The upload declared an invalid size.")
    if int(declared) > case_files.MAX_BYTES + _FORM_OVERHEAD:
        raise HTTPException(status_code=413, detail="The file is larger than 10 MB.")

    form = await request.form(max_files=1, max_fields=4)
    try:
        file = form.get("file")
        if not isinstance(file, UploadFile):
            raise AppValidationError("Attach the file to upload.")
        data = await file.read(case_files.MAX_BYTES + 1)
        filename = file.filename
    finally:
        await form.close()
    return await case_files.upload(case_id, str(current_user["_id"]), data, filename)


@router.get("/{case_id}")
async def list_case_files(case_id: str, current_user: dict = Depends(require_lawyer)):
    return {"items": await case_files.list_for_case(case_id, str(current_user["_id"]))}


@router.get("/{case_id}/{file_id}/download")
async def download_case_file(case_id: str, file_id: str, current_user: dict = Depends(require_lawyer)):
    row, data = await case_files.read(case_id, file_id, str(current_user["_id"]))
    ascii_name = row["name"].encode("ascii", "ignore").decode() or "file"
    ascii_name = ascii_name.replace('"', "")
    return Response(
        content=data,
        media_type=row["content_type"],
        headers={
            # inline: a PDF or picture opens in the browser's own viewer.
            "Content-Disposition": f"inline; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(row['name'])}",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.delete("/{case_id}/{file_id}", status_code=204)
async def delete_case_file(case_id: str, file_id: str, current_user: dict = Depends(require_lawyer)):
    await case_files.delete(case_id, file_id, str(current_user["_id"]))
    return Response(status_code=204)
