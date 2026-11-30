"""Tests for Apollo payload normalization helpers."""

from django.test import TestCase

from apps.integrations.services.apollo_mapping import (
    annual_revenue_to_bucket,
    build_person_enrichment_fields,
    employee_count_to_company_size,
    extract_domain_from_email,
    firmographics_from_org,
    merge_firmographics,
    pick_apollo_phone,
)

APOLLO_PERSON = {
    "email": "jane@acme.com",
    "phone_number": "+15551234567",
    "title": "VP Sales",
    "linkedin_url": "https://linkedin.com/in/janedoe",
    "photo_url": "https://cdn.example.com/jane.jpg",
    "city": "San Francisco",
    "country": "US",
    "organization": {
        "name": "Acme Inc",
        "website_url": "https://www.acme.com",
        "primary_domain": "acme.com",
        "industry": "Software",
        "estimated_num_employees": 250,
        "annual_revenue": 25_000_000,
        "annual_revenue_printed": "25M",
        "latest_funding_stage": "Series B",
        "total_funding": 40_000_000,
        "total_funding_printed": "40M",
    },
}


class ApolloMappingTests(TestCase):
    def test_employee_count_to_company_size(self):
        self.assertEqual(employee_count_to_company_size(8), "startup")
        self.assertEqual(employee_count_to_company_size(42), "smb")
        self.assertEqual(employee_count_to_company_size(250), "mid_market")
        self.assertEqual(employee_count_to_company_size(1200), "enterprise")

    def test_annual_revenue_to_bucket(self):
        self.assertEqual(annual_revenue_to_bucket(500_000), "under_1m")
        self.assertEqual(annual_revenue_to_bucket(5_000_000), "1m_10m")
        self.assertEqual(annual_revenue_to_bucket(25_000_000), "10m_50m")
        self.assertEqual(annual_revenue_to_bucket(120_000_000), "50m_plus")

    def test_extract_domain_from_email_skips_generic(self):
        self.assertEqual(extract_domain_from_email("jane@gmail.com"), None)
        self.assertEqual(extract_domain_from_email("jane@acme.com"), "acme.com")

    def test_build_person_enrichment_fields(self):
        fields = build_person_enrichment_fields(APOLLO_PERSON)
        self.assertEqual(fields["company"], "Acme Inc")
        self.assertEqual(fields["employee_count"], 250)
        self.assertEqual(fields["company_size"], "mid_market")
        self.assertEqual(fields["annual_revenue"], "10m_50m")
        self.assertEqual(fields["funding_stage"], "Series B")
        self.assertEqual(fields["company_domain"], "acme.com")
        self.assertEqual(fields["photo_url"], "https://cdn.example.com/jane.jpg")

    def test_prefers_mobile_phone_from_phone_numbers(self):
        self.assertEqual(
            pick_apollo_phone(
                [
                    {
                        "type_cd": "work_direct",
                        "sanitized_number": "+15551111111",
                    },
                    {
                        "type_cd": "mobile",
                        "sanitized_number": "+15552222222",
                    },
                ]
            ),
            "+15552222222",
        )
        fields = build_person_enrichment_fields(
            {
                **APOLLO_PERSON,
                "phone_number": "+15550000000",
                "phone_numbers": [
                    {
                        "type_cd": "work_hq",
                        "sanitized_number": "+15551111111",
                    },
                    {
                        "type_cd": "mobile",
                        "sanitized_number": "+15552222222",
                    },
                ],
            }
        )
        self.assertEqual(fields["phone"], "+15552222222")

    def test_merge_firmographics_fills_gaps(self):
        base = {"company": "Acme", "employee_count": None}
        supplemental = firmographics_from_org(APOLLO_PERSON["organization"])
        merged = merge_firmographics(base, supplemental)
        self.assertEqual(merged["employee_count"], 250)
        self.assertEqual(merged["annual_revenue"], "10m_50m")
