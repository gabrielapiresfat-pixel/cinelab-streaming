from fastapi.responses import JSONResponse


def ok(data=None):
    return {"success": True, "data": data, "error": None}


def error(status, message, headers=None):
    body = {"success": False, "data": None, "error": message}
    return JSONResponse(status_code=status, content=body, headers=headers)
