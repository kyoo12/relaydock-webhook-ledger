from __future__ import annotations

from flask import Flask

from app.db import init_db, remove_session
from app.routes import api_bp


def create_app(database_url: str | None = None) -> Flask:
    app = Flask(__name__)
    init_db(database_url)
    app.register_blueprint(api_bp)

    @app.teardown_appcontext
    def shutdown_session(_exception: BaseException | None = None) -> None:
        remove_session()

    return app
