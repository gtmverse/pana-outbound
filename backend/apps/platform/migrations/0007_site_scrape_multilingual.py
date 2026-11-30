# Multilingual fields for site scrape pages/entities

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("platform", "0006_site_scrape_models"),
    ]

    operations = [
        migrations.AddField(
            model_name="sitescrapepage",
            name="language",
            field=models.CharField(
                blank=True,
                db_index=True,
                default="",
                help_text="ISO 639-1 detected page language",
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name="sitescrapeentity",
            name="language",
            field=models.CharField(
                blank=True,
                db_index=True,
                default="",
                help_text="ISO 639-1 source language",
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name="sitescrapeentity",
            name="name_en",
            field=models.CharField(blank=True, default="", max_length=512),
        ),
        migrations.AddField(
            model_name="sitescrapeentity",
            name="title_en",
            field=models.CharField(blank=True, default="", max_length=512),
        ),
        migrations.AddField(
            model_name="sitescrapeentity",
            name="company_en",
            field=models.CharField(blank=True, default="", max_length=512),
        ),
        migrations.AddField(
            model_name="sitescrapeentity",
            name="tier_en",
            field=models.CharField(blank=True, default="", max_length=128),
        ),
        migrations.AddField(
            model_name="sitescrapeentity",
            name="bio_en",
            field=models.TextField(blank=True, default=""),
        ),
    ]
