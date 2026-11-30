import uuid

from django.db import models


class ExchangeRate(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    from_currency = models.CharField(max_length=3)
    to_currency = models.CharField(max_length=3)
    rate = models.DecimalField(max_digits=18, decimal_places=8)
    effective_date = models.DateField()
    source = models.CharField(
        max_length=20,
        default="frankfurter",
        help_text="frankfurter | open_er_api | manual",
    )
    fetched_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "exchange_rates"
        constraints = [
            models.UniqueConstraint(
                fields=["from_currency", "to_currency", "effective_date"],
                name="uniq_exchange_rate_pair_date",
            ),
        ]
        indexes = [
            models.Index(
                fields=["from_currency", "to_currency", "effective_date"],
                name="idx_exchange_rate_lookup",
            ),
        ]
        ordering = ["-effective_date"]

    def __str__(self):
        return f"{self.from_currency}/{self.to_currency} @ {self.effective_date}: {self.rate}"
