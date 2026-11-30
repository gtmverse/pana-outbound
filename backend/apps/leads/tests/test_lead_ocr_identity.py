from django.test import SimpleTestCase

from apps.leads.services.lead_ocr_identity import (
    company_from_email_or_website,
    correct_person_company_fields,
    looks_like_company,
    looks_like_person_name,
    looks_like_ui_chrome,
)
from apps.leads.services.lead_ocr_service import LeadOcrService
from apps.leads.services.lead_vision_ocr_service import normalize_vision_result


class LeadOcrIdentityHeuristicTests(SimpleTestCase):
    def test_org_tokens_detected(self):
        self.assertTrue(looks_like_company('Indian Bank'))
        self.assertTrue(looks_like_company('SHYAM GROUP'))
        self.assertTrue(looks_like_company('Acme Pvt Ltd'))
        self.assertFalse(looks_like_company('S P A. Varadhan'))
        self.assertFalse(looks_like_company('BALAJI BHAGAWAN'))

    def test_person_name_detected(self):
        self.assertTrue(looks_like_person_name('S P A. Varadhan'))
        self.assertTrue(looks_like_person_name('BALAJI BHAGAWAN'))
        self.assertFalse(looks_like_person_name('Indian Bank'))
        self.assertFalse(looks_like_person_name('SHYAM GROUP'))
        self.assertFalse(looks_like_person_name('Save Contact'))
        self.assertFalse(looks_like_person_name('SAVE CONTACT'))
        self.assertFalse(looks_like_person_name('Connect'))
        self.assertTrue(looks_like_person_name('José García'))

    def test_save_contact_is_ui_chrome_not_person_or_company(self):
        self.assertTrue(looks_like_ui_chrome('Save Contact'))
        self.assertTrue(looks_like_ui_chrome('SAVE CONTACT'))
        self.assertTrue(looks_like_ui_chrome('Save Contact.'))
        self.assertTrue(looks_like_ui_chrome('Add to Contacts'))
        self.assertTrue(looks_like_ui_chrome('Connect'))
        self.assertFalse(looks_like_ui_chrome('Contact Manager'))
        self.assertFalse(looks_like_ui_chrome('John Contact'))
        self.assertFalse(looks_like_company('Save Contact'))
        self.assertFalse(looks_like_person_name('Save Contact'))

    def test_company_from_business_email_and_website(self):
        self.assertEqual(
            company_from_email_or_website(
                email='kancheepurammain@indianbank.co.in'
            ),
            'Indianbank',
        )
        self.assertEqual(
            company_from_email_or_website(email='balaji.kb@shyam-group.com'),
            'Shyam Group',
        )
        self.assertEqual(
            company_from_email_or_website(website='www.indianbank.in'),
            'Indianbank',
        )
        self.assertEqual(
            company_from_email_or_website(email='me@gmail.com'),
            '',
        )


class LeadOcrIdentityCorrectionTests(SimpleTestCase):
    def test_swaps_indian_bank_style_mislabel(self):
        result = correct_person_company_fields(
            {
                'display_name': 'Indian Bank',
                'first_name': 'Indian',
                'last_name': 'Bank',
                'company': 'S P A. Varadhan',
                'email': 'kancheepurammain@indianbank.co.in',
                'website': '',
                'emails': [],
            }
        )
        self.assertEqual(result['display_name'], 'S P A. Varadhan')
        self.assertEqual(result['first_name'], 'S')
        self.assertEqual(result['last_name'], 'P A. Varadhan')
        self.assertEqual(result['company'], 'Indian Bank')

    def test_swaps_shyam_group_style_mislabel(self):
        result = correct_person_company_fields(
            {
                'display_name': 'SHYAM GROUP',
                'first_name': 'SHYAM',
                'last_name': 'GROUP',
                'company': 'BALAJI BHAGAWAN',
                'email': 'balaji.kb@shyam-group.com',
                'website': '',
                'emails': [],
            }
        )
        self.assertEqual(result['display_name'], 'BALAJI BHAGAWAN')
        self.assertEqual(result['company'], 'SHYAM GROUP')

    def test_moves_brand_from_name_when_company_empty(self):
        result = correct_person_company_fields(
            {
                'display_name': 'SHYAM GROUP',
                'first_name': 'SHYAM',
                'last_name': 'GROUP',
                'company': '',
                'email': '',
                'website': '',
                'emails': [],
            }
        )
        self.assertEqual(result['company'], 'SHYAM GROUP')
        self.assertEqual(result['display_name'], '')
        self.assertEqual(result['first_name'], '')

    def test_fills_company_from_email_when_missing(self):
        result = correct_person_company_fields(
            {
                'display_name': 'Balaji Bhagawan',
                'first_name': 'Balaji',
                'last_name': 'Bhagawan',
                'company': '',
                'email': 'balaji.kb@shyam-group.com',
                'website': '',
                'emails': [],
            }
        )
        self.assertEqual(result['display_name'], 'Balaji Bhagawan')
        self.assertEqual(result['company'], 'Shyam Group')

    def test_does_not_overwrite_good_extraction(self):
        result = correct_person_company_fields(
            {
                'display_name': 'S P A. Varadhan',
                'first_name': 'S',
                'last_name': 'P A. Varadhan',
                'company': 'Indian Bank',
                'email': 'kancheepurammain@indianbank.co.in',
                'website': 'https://www.indianbank.in',
                'emails': [],
            }
        )
        self.assertEqual(result['display_name'], 'S P A. Varadhan')
        self.assertEqual(result['company'], 'Indian Bank')

    def test_swaps_save_contact_chrome_out_of_name(self):
        result = correct_person_company_fields(
            {
                'display_name': 'Save Contact',
                'first_name': 'Save',
                'last_name': 'Contact',
                'company': 'Alex Rivera',
                'email': 'alex@mathiverse.com',
                'website': '',
                'emails': [],
            }
        )
        self.assertEqual(result['display_name'], 'Alex Rivera')
        self.assertEqual(result['first_name'], 'Alex')
        self.assertEqual(result['last_name'], 'Rivera')
        self.assertEqual(result['company'], 'Mathiverse')
        self.assertNotEqual(result['display_name'].lower(), 'save contact')

    def test_clears_save_contact_name_when_company_is_brand(self):
        result = correct_person_company_fields(
            {
                'display_name': 'Save Contact',
                'first_name': 'Save',
                'last_name': 'Contact',
                'company': 'Indian Bank',
                'email': 'kancheepurammain@indianbank.co.in',
                'website': '',
                'emails': [],
            }
        )
        self.assertEqual(result['display_name'], '')
        self.assertEqual(result['first_name'], '')
        self.assertEqual(result['company'], 'Indian Bank')

    def test_clears_save_contact_from_company_slot(self):
        result = correct_person_company_fields(
            {
                'display_name': 'Alex Rivera',
                'first_name': 'Alex',
                'last_name': 'Rivera',
                'company': 'Save Contact',
                'email': 'alex@mathiverse.com',
                'website': '',
                'emails': [],
            }
        )
        self.assertEqual(result['display_name'], 'Alex Rivera')
        self.assertEqual(result['company'], 'Mathiverse')

    def test_swaps_save_contact_even_when_person_name_is_not_strict(self):
        result = correct_person_company_fields(
            {
                'display_name': 'Save Contact',
                'first_name': 'Save',
                'last_name': 'Contact',
                'company': 'Ramesh K. Sharma, CFA',
                'email': 'ramesh@mathiverse.com',
                'website': '',
                'emails': [],
            }
        )
        self.assertEqual(result['display_name'], 'Ramesh K. Sharma, CFA')
        self.assertEqual(result['first_name'], 'Ramesh')
        self.assertEqual(result['company'], 'Mathiverse')
        self.assertTrue(result['display_name'])

    def test_swaps_save_contact_with_unicode_person_in_company(self):
        result = correct_person_company_fields(
            {
                'display_name': 'Save Contact',
                'first_name': 'Save',
                'last_name': 'Contact',
                'company': 'José García',
                'email': 'jose@mathiverse.com',
                'website': '',
                'emails': [],
            }
        )
        self.assertEqual(result['display_name'], 'José García')
        self.assertEqual(result['company'], 'Mathiverse')


class LeadVisionNormalizeIdentityTests(SimpleTestCase):
    def test_normalize_swaps_misplaced_fields(self):
        result = normalize_vision_result(
            {
                'display_name': 'SHYAM GROUP',
                'company': 'BALAJI BHAGAWAN',
                'email': 'balaji.kb@shyam-group.com',
                'card_type': 'business_card',
            }
        )
        self.assertEqual(result['display_name'], 'BALAJI BHAGAWAN')
        self.assertEqual(result['company'], 'SHYAM GROUP')

    def test_normalize_moves_person_out_of_company_when_name_is_save_contact(self):
        result = normalize_vision_result(
            {
                'display_name': 'Save Contact',
                'first_name': 'Save',
                'last_name': 'Contact',
                'company': 'Alex Rivera',
                'email': 'alex@mathiverse.com',
                'card_type': 'business_card',
            }
        )
        self.assertEqual(result['display_name'], 'Alex Rivera')
        self.assertEqual(result['first_name'], 'Alex')
        self.assertEqual(result['last_name'], 'Rivera')
        self.assertEqual(result['company'], 'Mathiverse')

    def test_normalize_recovers_punctuated_person_from_company(self):
        result = normalize_vision_result(
            {
                'display_name': 'Save Contact',
                'first_name': 'Save',
                'last_name': 'Contact',
                'company': 'Ramesh K. Sharma, CFA',
                'email': 'ramesh@mathiverse.com',
                'card_type': 'business_card',
            }
        )
        self.assertEqual(result['display_name'], 'Ramesh K. Sharma, CFA')
        self.assertEqual(result['company'], 'Mathiverse')


class LeadTextractIdentityTests(SimpleTestCase):
    def test_textract_skips_brand_line_for_person_name(self):
        service = LeadOcrService()
        lines = [
            ('SHYAM GROUP', 0.99),
            ('BALAJI BHAGAWAN', 0.98),
            ('M. : 97310 07191', 0.95),
            ('balaji.kb@shyam-group.com', 0.97),
        ]
        result = service._parse_textract_lines(lines)
        self.assertEqual(result['display_name'], 'BALAJI BHAGAWAN')
        self.assertEqual(result['company'], 'SHYAM GROUP')

    def test_textract_indian_bank_prefers_person_over_bank(self):
        service = LeadOcrService()
        lines = [
            ('Indian Bank', 0.99),
            ('S P A. Varadhan', 0.98),
            ('Assistant General Manager / B M', 0.9),
            ('kancheepurammain@indianbank.co.in', 0.96),
        ]
        result = service._parse_textract_lines(lines)
        self.assertEqual(result['display_name'], 'S P A. Varadhan')
        self.assertEqual(result['company'], 'Indian Bank')

    def test_textract_skips_save_contact_cta_for_person_name(self):
        service = LeadOcrService()
        lines = [
            ('Alex Rivera', 0.99),
            ('Senior Engineer', 0.95),
            ('Mathiverse Corp', 0.97),
            ('Save Contact', 0.99),
            ('alex@mathiverse.com', 0.96),
        ]
        result = service._parse_textract_lines(lines)
        self.assertEqual(result['display_name'], 'Alex Rivera')
        self.assertEqual(result['company'], 'Mathiverse Corp')
        self.assertNotEqual(result['display_name'].lower(), 'save contact')
        self.assertNotEqual((result['company'] or '').lower(), 'alex rivera')

    def test_textract_skips_save_contact_when_it_appears_first(self):
        service = LeadOcrService()
        lines = [
            ('Save Contact', 0.99),
            ('Alex Rivera', 0.98),
            ('Mathiverse Corp', 0.97),
            ('alex@mathiverse.com', 0.96),
        ]
        result = service._parse_textract_lines(lines)
        self.assertEqual(result['display_name'], 'Alex Rivera')
        self.assertEqual(result['company'], 'Mathiverse Corp')

    def test_textract_uses_long_person_line_after_skipping_save_contact(self):
        service = LeadOcrService()
        lines = [
            ('Save Contact', 0.99),
            ('Ramesh Kumar Sharma Iyer III', 0.98),
            ('Mathiverse Corp', 0.97),
            ('ramesh@mathiverse.com', 0.96),
        ]
        result = service._parse_textract_lines(lines)
        self.assertEqual(result['display_name'], 'Ramesh Kumar Sharma Iyer III')
        self.assertEqual(result['company'], 'Mathiverse Corp')
        self.assertTrue(result['display_name'])
