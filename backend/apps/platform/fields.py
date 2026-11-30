"""DB-agnostic embedding column: pgvector on Postgres, text JSON on SQLite."""

from __future__ import annotations

import json

from django.db import models


class DirectoryEmbeddingField(models.Field):
    """Store a float vector. Uses `vector(n)` on PostgreSQL and JSON text on SQLite."""

    description = "pgvector embedding"

    def __init__(self, dimensions: int = 1536, **kwargs):
        self.dimensions = dimensions
        kwargs.setdefault("null", True)
        kwargs.setdefault("blank", True)
        super().__init__(**kwargs)

    def deconstruct(self):
        name, path, args, kwargs = super().deconstruct()
        kwargs["dimensions"] = self.dimensions
        return name, path, args, kwargs

    def db_type(self, connection):
        if connection.vendor == "postgresql":
            return f"vector({self.dimensions})"
        return "text"

    def from_db_value(self, value, expression, connection):
        return self.to_python(value)

    def to_python(self, value):
        if value is None:
            return None
        if isinstance(value, list):
            return value
        if hasattr(value, "to_list"):
            return value.to_list()
        if hasattr(value, "tolist"):
            return value.tolist()
        if isinstance(value, str):
            text = value.strip()
            if not text:
                return None
            if text.startswith("["):
                return json.loads(text)
            return [float(part) for part in text.split(",") if part.strip()]
        try:
            return list(value)
        except TypeError:
            return None

    def get_prep_value(self, value):
        if value is None:
            return None
        if isinstance(value, str):
            return value
        floats = [float(x) for x in value]
        return "[" + ",".join(repr(x) for x in floats) + "]"

    def get_db_prep_value(self, value, connection, prepared=False):
        if value is None:
            return None
        if prepared:
            return value
        return self.get_prep_value(value)


class DirectorySearchVectorField(models.Field):
    """Stored tsvector on PostgreSQL, plain text on SQLite."""

    description = "Full-text search vector"

    def __init__(self, **kwargs):
        kwargs.setdefault("null", True)
        kwargs.setdefault("blank", True)
        kwargs.setdefault("editable", False)
        super().__init__(**kwargs)

    def db_type(self, connection):
        if connection.vendor == "postgresql":
            return "tsvector"
        return "text"

    def from_db_value(self, value, expression, connection):
        return value

    def to_python(self, value):
        return value

    def get_prep_value(self, value):
        return value
