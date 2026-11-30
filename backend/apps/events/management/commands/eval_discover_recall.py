"""Compare old hard-filter Discover ranking with the hybrid ranker.

Prints the result count and top 10 names for each sample prompt.
Run from backend/:

    python manage.py eval_discover_recall
"""

from django.conf import settings
from django.core.management.base import BaseCommand
from django.test.utils import override_settings

from apps.events.services.directory_recommend import (
    recommend_directory_for_workspace,
    recommend_directory_legacy,
)

SAMPLE_PROMPTS = [
    "HR tech events in India 2026",
    "jewellery shows in Mumbai",
    "AI conferences in Europe next quarter",
    "fintech events Dubai",
    "talent summits in Bangalore",
    "future of work events",
    "payroll conferences in the UAE",
    "cybersecurity events in the US",
    "SaaS conferences in Europe",
    "marketing events in Singapore",
    "healthcare summits in London",
    "climate tech events in Germany",
    "edtech events in India",
    "retail shows in New York",
    "automotive expos in Germany",
    "blockchain conferences in Singapore",
    "HR events in Abu Dhabi",
    "jewellery exhibitions in Dubai",
    "AI and SaaS events in America",
    "in-person enterprise fintech events in the UK",
    "jewellery trade shows in Kerala 2026-2027",
    "HR tech events in Europe 2027",
    "jewellery trade shows in Kerala",
    "HR tech events in Europe",
    "events in Europe 2027",
]


def _names(rows) -> list[str]:
    return [str(row.get("name") or row.get("event_name") or "") for row in rows[:10]]


def _ids(rows) -> list[str]:
    return [str(row.get("id") or "") for row in rows]


def recall_at(ranked_ids, expected_ids, k: int) -> float | None:
    expected = [item for item in expected_ids if item]
    if not expected:
        return None
    found = len(set(ranked_ids[:k]) & set(expected))
    return found / len(expected)


def load_expected(path: str) -> dict[str, list[str]]:
    import csv

    grouped: dict[str, list[str]] = {}
    with open(path, newline="", encoding="utf-8") as handle:
        for row in csv.DictReader(handle):
            prompt = (row.get("prompt") or "").strip()
            entry_id = (row.get("entry_id") or "").strip()
            if prompt and entry_id:
                grouped.setdefault(prompt, []).append(entry_id)
    return grouped


class Command(BaseCommand):
    help = "Print Discover recall for the legacy hard filter and the new ranker."

    def add_arguments(self, parser):
        parser.add_argument("--limit", type=int, default=50)
        parser.add_argument(
            "--expected",
            default="",
            help="CSV with columns prompt,entry_id. Prints recall@10 and recall@50.",
        )
        parser.add_argument(
            "--min-similarity",
            type=float,
            default=None,
            help="Try a vector-only similarity floor without changing settings.",
        )

    def handle(self, *args, **options):
        limit = max(50, int(options["limit"]))
        workspace_id = "00000000-0000-0000-0000-000000000000"
        expected = load_expected(options["expected"]) if options["expected"] else {}
        prompts = list(expected) or SAMPLE_PROMPTS
        threshold = int(getattr(settings, "DISCOVERY_MIN_RESULTS", 8) or 8)
        overrides = {"DISCOVER_INTENT_USE_LLM": False}
        if options["min_similarity"] is not None:
            overrides["DISCOVER_VECTOR_MIN_SIMILARITY"] = options["min_similarity"]
        self.stdout.write(
            f"{'prompt':<48} {'old':>5} {'new':>5} {'strong':>6} {'related':>7} {'thin':>4}"
        )
        with override_settings(**overrides):
            for prompt in prompts:
                old = recommend_directory_legacy(workspace_id, q=prompt, limit=limit)
                new = recommend_directory_for_workspace(
                    workspace_id, q=prompt, limit=limit
                )
                strong = sum(1 for row in new if row.get("strong"))
                related = sum(1 for row in new if not row.get("strong"))
                thin = "yes" if strong < threshold else "no"
                self.stdout.write(
                    f"{prompt:<48} {len(old):>5} {len(new):>5} {strong:>6} {related:>7} {thin:>4}"
                )
                self.stdout.write("  old top 10: " + " | ".join(_names(old)))
                self.stdout.write("  new top 10: " + " | ".join(_names(new)))
                wanted = expected.get(prompt) or []
                if wanted:
                    for label, rows in (("legacy", old), ("new", new)):
                        at_10 = recall_at(_ids(rows), wanted, 10)
                        at_50 = recall_at(_ids(rows), wanted, 50)
                        self.stdout.write(
                            f"  {label} recall@10={at_10:.2f} recall@50={at_50:.2f}"
                        )
