import hashlib
import secrets

from fastapi import APIRouter, Depends, HTTPException
from psycopg.errors import UniqueViolation
from pydantic import BaseModel, Field

from database import query
from responses import ok
from sessions import create_session, current_session, delete_session
from tokens import create_tokens

router = APIRouter(prefix="/auth", tags=["Autenticação"])


class RegisterBody(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: str = Field(min_length=5, max_length=150)
    password: str = Field(min_length=6)


class LoginBody(BaseModel):
    email: str
    password: str


def hash_password(password, salt=None):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 100_000)
    return f"{salt}${digest.hex()}"


def check_password(password, stored):
    salt = stored.split("$")[0]
    return secrets.compare_digest(hash_password(password, salt), stored)


@router.post("/register", status_code=201)
def register(body: RegisterBody):
    try:
        user = query(
            "INSERT INTO users (name, email, password_hash) VALUES (%s, %s, %s) "
            "RETURNING id, name, email",
            (body.name, body.email.lower(), hash_password(body.password)),
        )[0]
    except UniqueViolation:
        raise HTTPException(409, "E-mail já cadastrado")
    return ok(user)


@router.post("/login")
def login(body: LoginBody):
    users = query("SELECT * FROM users WHERE email = %s", (body.email.lower(),))
    if not users or not check_password(body.password, users[0]["password_hash"]):
        raise HTTPException(401, "E-mail ou senha inválidos")
    user_id = users[0]["id"]
    session_id = create_session(user_id)
    return ok({"user_id": user_id, "session_id": session_id, **create_tokens(session_id)})


@router.post("/logout")
def logout(session=Depends(current_session)):
    delete_session(session["session_id"], session["user_id"])
    return ok({"logged_out": True})


@router.get("/validate")
def validate(session=Depends(current_session)):
    return ok(session)
