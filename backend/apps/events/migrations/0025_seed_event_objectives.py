from django.db import migrations


def seed_system_objectives(apps, schema_editor):
    EventObjective = apps.get_model("events", "EventObjective")
    EventKeyResult = apps.get_model("events", "EventKeyResult")
    Category = apps.get_model("categories", "Category")

    SYSTEM_OBJECTIVES = [
        {
            "slug": "demand_generation",
            "name": "Demand Generation",
            "description": "Get new leads and pipeline from events.",
            "color": "#3B82F6",
            "icon": "Target",
            "sort_order": 1,
            "key_results": [
                ("generate_leads", "Generate Leads"),
                ("generate_mqls", "Generate MQLs"),
                ("generate_sqls", "Generate SQLs"),
                ("pipeline_creation", "Pipeline Creation"),
                ("book_meetings_demos", "Book Meetings / Demos"),
                ("account_penetration_abm", "Account Penetration (ABM events)"),
            ],
        },
        {
            "slug": "customer_marketing",
            "name": "Customer Marketing",
            "description": "Engage and grow existing customers.",
            "color": "#10B981",
            "icon": "Users",
            "sort_order": 2,
            "key_results": [
                ("upsell_revenue", "Upsell Revenue"),
                ("cross_sell_revenue", "Cross-sell Revenue"),
                ("retention_renewal", "Retention / Renewal"),
                ("reduce_churn", "Reduce Churn"),
                ("customer_advocacy", "Customer Advocacy (reviews, referrals)"),
                ("community_building", "Community Building"),
            ],
        },
        {
            "slug": "brand_awareness",
            "name": "Brand Awareness",
            "description": "Increase reach and brand visibility.",
            "color": "#8B5CF6",
            "icon": "Globe",
            "sort_order": 3,
            "key_results": [
                ("increase_brand_reach", "Increase Brand Reach"),
                ("increase_impressions", "Increase Impressions"),
                ("drive_website_traffic", "Drive Website Traffic"),
                ("increase_direct_traffic", "Increase Direct Traffic"),
                ("increase_branded_search_volume", "Increase Branded Search Volume"),
                ("social_engagement_growth", "Social Engagement Growth"),
                ("thought_leadership_positioning", "Thought Leadership Positioning"),
            ],
        },
        {
            "slug": "product_marketing",
            "name": "Product Marketing",
            "description": "Drive product adoption and launches.",
            "color": "#F59E0B",
            "icon": "Briefcase",
            "sort_order": 4,
            "key_results": [
                ("feature_adoption", "Feature Adoption"),
                ("product_activation", "Product Activation"),
                ("increase_product_usage", "Increase Product Usage"),
                ("launch_new_feature_product", "Launch New Feature / Product"),
                ("educate_users", "Educate Users"),
                ("reduce_time_to_value", "Reduce Time-to-Value"),
                ("drive_trial_to_paid_conversion", "Drive Trial-to-Paid Conversion"),
            ],
        },
        {
            "slug": "partner_ecosystem",
            "name": "Partner / Ecosystem",
            "description": "Grow and enable partner relationships.",
            "color": "#EC4899",
            "icon": "Share2",
            "sort_order": 5,
            "key_results": [
                ("partner_acquisition", "Partner Acquisition"),
                ("partner_activation", "Partner Activation"),
                ("co_sell_pipeline_creation", "Co-sell Pipeline Creation"),
                ("partner_sourced_revenue", "Partner-sourced Revenue"),
                ("strengthen_partner_relationships", "Strengthen Partner Relationships"),
                ("enable_partner_sales", "Enable Partner Sales (training, certification)"),
            ],
        },
        {
            "slug": "recruitment_employer_branding",
            "name": "Recruitment / Employer Branding",
            "description": "Attract talent and strengthen employer brand.",
            "color": "#EF4444",
            "icon": "Users",
            "sort_order": 6,
            "key_results": [
                ("increase_job_applications", "Increase Job Applications"),
                ("attract_qualified_candidates", "Attract Qualified Candidates"),
                ("employer_brand_awareness", "Employer Brand Awareness"),
                ("reduce_cost_per_hire", "Reduce Cost per Hire"),
                ("build_talent_pipeline", "Build Talent Pipeline"),
                ("university_campus_engagement", "University / Campus Engagement"),
            ],
        },
    ]

    CATEGORY_NAME_TO_SLUG = {
        "Demand Generation": "demand_generation",
        "Brand Awareness": "brand_awareness",
        "Customer Marketing": "customer_marketing",
        "Product Marketing": "product_marketing",
        "Partner / Ecosystem": "partner_ecosystem",
        "Recruitment": "recruitment_employer_branding",
        "Recruitment / Employer Branding": "recruitment_employer_branding",
    }

    for row in SYSTEM_OBJECTIVES:
        objective, _created = EventObjective.objects.update_or_create(
            slug=row["slug"],
            workspace=None,
            defaults={
                "name": row["name"],
                "description": row["description"],
                "color": row["color"],
                "icon": row["icon"],
                "sort_order": row["sort_order"],
                "is_system_default": True,
                "is_active": True,
            },
        )
        for sort_order, (kr_slug, kr_name) in enumerate(row["key_results"], start=1):
            EventKeyResult.objects.update_or_create(
                objective=objective,
                slug=kr_slug,
                defaults={
                    "name": kr_name,
                    "is_system_default": True,
                    "is_active": True,
                    "sort_order": sort_order,
                },
            )

        for cat_name, slug in CATEGORY_NAME_TO_SLUG.items():
            if slug != row["slug"]:
                continue
            Category.objects.filter(
                name=cat_name,
                is_system_default=True,
                workspace__isnull=True,
            ).update(objective_id=objective.id)


def migrate_event_goals_from_categories(apps, schema_editor):
    Event = apps.get_model("events", "Event")
    Category = apps.get_model("categories", "Category")
    EventObjective = apps.get_model("events", "EventObjective")

    slug_by_category_name = {
        "Demand Generation": "demand_generation",
        "Brand Awareness": "brand_awareness",
        "Customer Marketing": "customer_marketing",
        "Product Marketing": "product_marketing",
        "Partner / Ecosystem": "partner_ecosystem",
        "Recruitment": "recruitment_employer_branding",
        "Recruitment / Employer Branding": "recruitment_employer_branding",
    }

    objectives_by_slug = {
        obj.slug: obj
        for obj in EventObjective.objects.filter(workspace__isnull=True)
        if obj.slug
    }

    for event in Event.objects.filter(category_id__isnull=False).iterator():
        goals = dict(event.event_goals or {})
        if goals:
            continue
        category = Category.objects.filter(pk=event.category_id).first()
        if category is None:
            continue
        objective_key = None
        if category.objective_id:
            objective = EventObjective.objects.filter(pk=category.objective_id).first()
            if objective:
                objective_key = objective.slug or str(objective.id)
        if objective_key is None:
            slug = slug_by_category_name.get(category.name)
            if slug and slug in objectives_by_slug:
                objective_key = slug
        if objective_key is None and not category.is_system_default:
            objective_key = str(category.objective_id) if category.objective_id else None
        if objective_key:
            event.event_goals = {objective_key: []}
            event.save(update_fields=["event_goals"])


def link_custom_categories_to_objectives(apps, schema_editor):
    Category = apps.get_model("categories", "Category")
    EventObjective = apps.get_model("events", "EventObjective")

    for category in Category.objects.filter(
        workspace_id__isnull=False,
        objective_id__isnull=True,
        is_system_default=False,
    ):
        objective = EventObjective.objects.create(
            workspace_id=category.workspace_id,
            name=category.name,
            description=category.description or "",
            color=category.color or "#3B82F6",
            icon=category.icon or "",
            is_system_default=False,
            is_active=True,
        )
        category.objective_id = objective.id
        category.save(update_fields=["objective_id"])


def reverse_seed(apps, schema_editor):
    EventObjective = apps.get_model("events", "EventObjective")
    EventObjective.objects.filter(is_system_default=True, workspace__isnull=True).delete()


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0024_event_objectives"),
        ("categories", "0006_category_objective"),
    ]

    operations = [
        migrations.RunPython(seed_system_objectives, reverse_seed),
        migrations.RunPython(link_custom_categories_to_objectives, migrations.RunPython.noop),
        migrations.RunPython(migrate_event_goals_from_categories, migrations.RunPython.noop),
    ]
