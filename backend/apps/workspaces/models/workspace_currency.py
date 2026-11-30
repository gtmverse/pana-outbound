import uuid

from django.db import models


class WorkspaceCurrency(models.Model):
    """
    A currency the workspace may use. Exactly one row per workspace should have
    is_base=True; Workspace.currency must match that row's code.
    """

    class Format(models.TextChoices):
        AUTO = "auto", "Default (Intl)"
        SYMBOL_BEFORE = "symbol_before", "Symbol before amount"
        SYMBOL_AFTER = "symbol_after", "Symbol after amount"
        CODE_PREFIX = "code_prefix", "Code before amount"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="currencies",
    )
    code = models.CharField(max_length=3, db_index=True)
    symbol = models.CharField(max_length=16)
    name = models.CharField(max_length=128)
    decimal_places = models.PositiveSmallIntegerField(null=True, blank=True)
    format = models.CharField(
        max_length=32,
        choices=Format.choices,
        default=Format.AUTO,
    )
    is_base = models.BooleanField(default=False)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "workspace_currencies"
        ordering = ["code"]
        constraints = [
            models.UniqueConstraint(
                fields=["workspace", "code"],
                name="uniq_workspace_currency_code",
            ),
        ]

    def __str__(self):
        return f"{self.code} ({self.workspace_id})"


def _connect_workspace_currency_signal():
    from django.db.models.signals import post_save
    from django.dispatch import receiver
    from apps.workspaces.models.workspace import Workspace

    @receiver(post_save, sender=Workspace)
    def _ensure_default_workspace_currency(sender, instance, created, **kwargs):
        if not created:
            return
        from apps.workspaces.currency_utils import ensure_workspace_has_base_currency

        ensure_workspace_has_base_currency(instance)


_connect_workspace_currency_signal()
