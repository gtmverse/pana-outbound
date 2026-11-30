from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0033_lead_ip_geo"),
    ]

    operations = [
        migrations.AddField(
            model_name="lead",
            name="icp_match_score",
            field=models.IntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="lead",
            name="icp_match_breakdown",
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.AddField(
            model_name="lead",
            name="ai_lead_score",
            field=models.IntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="lead",
            name="ai_lead_breakdown",
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.AddField(
            model_name="lead",
            name="department",
            field=models.CharField(blank=True, default="", max_length=100),
        ),
        migrations.AddField(
            model_name="lead",
            name="tech_stack",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="lead",
            name="interested_in",
            field=models.CharField(
                blank=True,
                choices=[
                    ("product_demo", "Product demo"),
                    ("pricing", "Pricing"),
                    ("integration", "Integration"),
                    ("partnership", "Partnership"),
                    ("more_product_details", "More product details"),
                    ("hiring", "Hiring"),
                    ("investment", "Investment"),
                    ("other", "Other"),
                ],
                max_length=32,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="lead",
            name="purchase_timeline",
            field=models.CharField(
                blank=True,
                choices=[
                    ("immediate", "Immediate"),
                    ("0_30_days", "0–30 days"),
                    ("1_3_months", "1–3 months"),
                    ("3_6_months", "3–6 months"),
                    ("6_plus_months", "6+ months"),
                    ("unknown", "Unknown"),
                ],
                max_length=32,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="lead",
            name="deal_budget_range",
            field=models.CharField(
                blank=True,
                choices=[
                    ("100k_plus", "$100k+"),
                    ("50k_100k", "$50k–$100k"),
                    ("20k_50k", "$20k–$50k"),
                    ("5k_20k", "$5k–$20k"),
                    ("under_5k", "Under $5k"),
                    ("unknown", "Unknown"),
                ],
                max_length=32,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="lead",
            name="meeting_intent",
            field=models.CharField(
                blank=True,
                choices=[
                    ("yes", "Yes"),
                    ("no", "No"),
                    ("unknown", "Unknown"),
                ],
                max_length=16,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="lead",
            name="customer_type",
            field=models.CharField(
                blank=True,
                choices=[
                    ("prospect", "Prospect"),
                    ("customer", "Customer"),
                    ("partner", "Partner"),
                    ("champion", "Champion"),
                    ("unknown", "Unknown"),
                ],
                max_length=16,
                null=True,
            ),
        ),
    ]
